---
task_id: task-007
title: "Phase 4 — 냉장고 재고·사용/폐기 이력·유통기한 자동폐기·장보기·보유/부족 매칭·식재료 단가"
status: done
roles_involved: [leader, developer, reviewer, qa]
related_tasks: [task-003-inventory-usage-discard-history, task-005-phase2-recipes, task-006-phase3-url-ingest]
tags:
  - type/task
  - domain/inventory
  - domain/ui
aliases:
  - Phase4
created: 2026-09-12
updated: 2026-09-12
---

## 목표 (Leader 작성)

완료 기준(설계안 §15): **상세화면 보유/부족 배지 정확 · 폐기→되돌리기→재폐기 왕복과 sweep 멱등 통과 · 장보기 체크 해제 시 단가까지 이전 값으로 복원.**

**설계는 이미 확정돼 있다** — [[task-003-inventory-usage-discard-history]] 에서 사용자 승인까지 끝났고 데모 v11 이 그 기준이다. 이번 Phase 는 **그 데모를 실데이터로 옮기는 일**이다.

**범위** (§7-3 · §7-5 차감 제안 · §11)
1. **재고**: 냉장/냉동/상온 탭 · 수량·단위·유통기한 · D-day 색상 · 정렬 3종 · 행마다 `사용`/`폐기`
2. **사용/폐기 시트**: 사용은 전량/일부, 폐기는 **사유 필수**(6종) + 기타면 메모 필수
3. **유통기한 자동 폐기**: 스케줄러 없는 **지연 평가**(`sweepExpired`) — 조회할 때 처리, **멱등**, 배너로 알림
4. **되돌리기**: 재고 복원 + `revertedAt` + **새 유통기한 필수**
5. **이력 화면(S6c)**: 기간·유형 칩 · 날짜 그룹 · 요약(사용/폐기/폐기율)
6. **장보기**: 레시피 부족분 자동 담기 · 출처 배지 · 금액 · **완료 시 재고 반영(전량 재계산·멱등·되돌리기)**
7. **식재료 단가**: 총액 입력 → 단가 저장 · 레시피 재료 총액(**아는 만큼만**) · 장보기 가중평균 합치기
8. **식사기록 차감 제안**(§7-5)

**범위 밖**: 추천(Phase 5) · 사진 칼로리·분석(Phase 6) · 공유(Phase 7)

## Leader 가 먼저 해 둔 것 (2026-09-12)

### 1. API 계약 (`src/types/api.ts`, Leader 소유 — 먼저 읽을 것)

`StorageLocation`·`STORAGE_LABEL` · `InventoryEventType`·`EVENT_LABEL` · `DiscardReason`·`DISCARD_REASONS`·`DISCARD_REASON_LABEL`·`discardNeedsNote()` · `InventoryItemDto` · `InventoryListDto` · `InventoryListQuery`·`InventorySort` · `InventoryInput`·`InventoryPatch` · `InventoryMutationDto` · `ConsumeInput`·`DiscardInput`·`RevertInput` · `InventoryEventDto`·`HistoryQuery`·`HistoryDayDto`·`HistoryDto` · `ShoppingItemSource`·`SHOPPING_SOURCE_LABEL` · `ShoppingItemDto`·`ShoppingListDto`·`ShoppingListMutationDto`·`ShoppingItemInput`·`ShoppingItemPatch`·`ShoppingCompleteDto` · `RecipeCostDto`

계약에 박아 둔 판단 — **구현이 다시 정하지 말 것**:
- **금액은 총액으로 받고 단가로 저장한다.** 사용자는 영수증 총액을 알지 단가를 모른다. 서버가 나누므로 화면이 계산을 중복 구현하지 않는다.
- **`unitPrice` 를 모르면 `null` 이다. `0` 이 아니다** — 0 은 "공짜"로 계산돼 총액이 조용히 틀린다.
- **폐기율의 분모가 0 이면 `null`** — `0%` 로 쓰면 "안 버렸다"로 읽힌다.
- **`RevertInput.expiresAt` 은 생략 불가.** 과거 기한 그대로 되살리면 다음 sweep 에서 또 폐기돼 **무한 반복**이 된다.
- **목록 응답이 `autoDiscarded` 를 함께 준다** — 말없이 사라지면 재고가 왜 줄었는지 알 수 없다.
- **변경 응답은 목록을 통째로 준다**(부분 갱신 금지). 파생값이라 전량 재계산이 원칙이다.
- **`RecipeCostDto` 는 아는 만큼만 말한다** — 뺀 재료 수와 이유(`noStock`·`noPrice`·`unitMismatch`)를 함께 준다.

### 2. 스키마 (`prisma db push` 완료, 데이터 0건)

`InventoryItem`·`InventoryEvent`·`ShoppingList`·`ShoppingItem` 은 Phase 0 에 이미 들어가 있다. 이번에 **`ShoppingItem` 에 되돌리기 스냅샷 4개를 추가**했다:

```prisma
appliedItemId  String?    // 반영된 재고 행
prevQuantity   Float?     // 합치기 직전 수량. 신규 생성이면 null = 되돌리기는 행 삭제
prevUnit       String?
prevUnitPrice  Decimal?   // 모르던 상태였으면 null 이며, 그 null 자체가 복원 대상이다
```

**왜 필요한가**: 새로 만든 재고는 `InventoryItem.shoppingListId` 로 찾아 지우면 되지만 **기존 재고에 합쳐 넣은 경우는 그 필터로 못 찾는다**(행이 원래 있던 것이다). 스냅샷이 없으면 두 번 완료할 때마다 수량이 계속 불어난다.

### 3. 이미 있는 것 — 새로 만들지 말 것

- **보유/부족 매칭은 `src/lib/recipes/match.ts`** 에 있다(`loadInventoryIndex`). 설계안이 `inventory/match.ts` 라고 적었지만 **실제 위치는 recipes 쪽**이다 — 중복 구현 금지. Phase 4 는 이 인덱스가 읽는 `InventoryItem` 을 **채우는** 일이다.
- 이름 정규화는 `src/lib/recipes/normalize.ts` 의 `normalizeIngredientName`. **같은 함수를 써야** 레시피 재료와 재고가 같은 키로 만난다.
- 단위 목록은 `src/lib/recipes/taxonomy.ts` 의 `UNITS` **단일 출처**. 냉장고가 다른 목록을 쓰면 매칭이 어긋난다(Phase 3 에서 AI 가 `스푼` 을 내 실제로 겪었다 → [[ingest-toolchain-budgets]]).

## 알아 둘 것 (Leader)

- **데모가 기준이다.** `docs/demo/themeal-demo.html` 의 냉장고·S6c·장보기는 **흉내가 아니라 실제로 동작한다**(원장 파생·왕복·멱등까지). 구현이 데모와 다르게 동작하면 데모가 맞다.
- **파생상태 원칙** → [[derived-state-not-incremental]]. 재고·요약·폐기율·재료비가 전부 원장에서 나온다. 증분 갱신으로 만들면 되돌리는 경로가 빠진다 — **데모 v5 에서 실제로 발생했다**(요약 숫자만 바뀌고 개별 배지는 `보유` 에 남음).
- **단위 환산은 같은 계열끼리만**(질량 g↔kg, 부피 ml↔L). `1큰술` 이 `1통` 의 몇 분의 일인지 알 수 없으므로 **계열이 다르면 금액을 추정하지 않고 제외**한다.
- **Phase 1~3 에서 실제로 틀렸던 것 — 반복 금지**:
  1. 계약에 **변경 응답까지** 먼저 적는다
  2. 문자열 상한 = 앱 상수 = `@db.VarChar(n)` → [[db-column-width-matches-validation]]
  3. `place-items-center` grid item 은 **자식에게 `max-w-full`** → [[mobile-viewport-checklist]]
  4. 360/390/412 세 폭, 전수 검사에서 **가로 스크롤 레일 내부 제외**
  5. 날짜는 전부 KST 고정(`todayIso()`), DB 저장은 `toDbDate()`
- **금액 입력란에 천단위 콤마를 넣지 않는다**(숫자 키패드 수정 방해). 합계·총액 **표시**에만 쓴다.
- **장보기 완료 후에는 들어온 화면으로 돌아간다** — 냉장고/레시피 상세/추천 세 경로가 있다. 복귀 대상을 한 곳으로 고정하면 안 된다.

## Leader 지시사항

- **developer(data)**: `src/lib/inventory/**`(신규: sweep·events·cost·convert) · `src/app/api/inventory/**` · `src/app/api/shopping/**` · `src/lib/recipes/match.ts` 확장(재료비)
- **developer(ui)**: `src/components/fridge/**`(신규) · `src/components/shopping/**`(신규) · `src/app/(app)/fridge/**` · 레시피 상세의 재료비 표시
- **공통 금지**: `npm`·`next build`·`typecheck`·`sync-local.sh` 실행 금지(미러가 깨진다). `src/types/api.ts` 는 Leader 소유 — 모양이 부족하면 고치지 말고 보고한다.

## Developer 기록

- [14:05] **데이터·API 계층 구현 완료** (developer(data)). 신규 `src/lib/inventory/**` 8개 + 라우트 13개 + 단위 테스트 1개. 실행한 검증: 미러의 `tsc --noEmit`(임시 tsconfig, 내 파일 9개 + 라우트 13개 전이 포함) **통과**, 미러의 `eslint` **통과**. `npm`·`next build`·`npm run typecheck`·`sync-local.sh` 는 **돌리지 않았다** — 검증은 미러 node_modules 의 바이너리를 직접 호출했고, 파일은 `cp` 로만 넣어 `rsync --delete` 를 태우지 않았다(임시 tsconfig 는 지웠다). **단위 테스트는 지시대로 실행하지 않았다** — 다만 테스트 파일도 같은 tsc 에 포함시켜 Prisma 필드명·서비스 시그니처가 맞는 것까지는 정적으로 확인했다.

### 만든 것

| 파일 | 역할 |
|---|---|
| `src/lib/inventory/convert.ts` | 단위 환산(질량 g↔kg, 부피 ml↔L). **계열이 다르면 `null`, 추정 없음.** 표기(`L`/`l`/`ML`)는 소문자로 접어 같은 단위로 본다 |
| `src/lib/inventory/dto.ts` | 행↔DTO · 입력 검증 · KST 날짜 헬퍼(`kstDateOf`·`kstDayStart`·`dDayOf`) · 총액→단가 |
| `src/lib/inventory/sweep.ts` | `sweepExpired(userId)` — 한 트랜잭션, **멱등**, 처리 건수 반환 |
| `src/lib/inventory/items.ts` | 재고 목록·등록·수정·삭제. 변경 응답은 **목록 통째로** |
| `src/lib/inventory/events.ts` | 사용·폐기·되돌리기 + 이력(S6c) 조회 |
| `src/lib/inventory/cost.ts` | 레시피 재료 총액(`RecipeCostDto`) — 제외 사유 3종 + `note` 문자열까지 서버가 생성 |
| `src/lib/inventory/shopping.ts` | 목록 생성(부족분 자동 담기)·항목 CRUD·**완료 반영(전량 재계산)** |
| `src/lib/inventory/deduct.ts` | §7-5 재료 차감 **제안** + 일괄 CONSUME |
| `src/lib/recipes/match.ts` | **확장만 했다.** `loadInventoryIndex(userId)` 시그니처 그대로. 인덱스에 `rows`(키→행)·`InventoryRow.{id,unit,unitPrice}` 추가 + `matchInventoryRow()` 신설 |

라우트 13개: `GET|POST /api/inventory` · `PATCH|DELETE /api/inventory/:id` · `POST /api/inventory/:id/{consume,discard}` · `GET /api/inventory/events` · `POST /api/inventory/events/:id/revert` · `GET|POST /api/inventory/deduct` · `GET|POST /api/shopping` · `GET /api/shopping/:id` · `POST /api/shopping/:id/items` · `PATCH|DELETE /api/shopping/:id/items/:itemId` · `POST /api/shopping/:id/complete` · `GET /api/recipes/:id/cost`. 전부 `auth()` 먼저, **소유자 조건을 Prisma `where` 안에** 두고(확인 후 다시 쓰는 것이 아니라 쓰기 쿼리 자체가 막는다), 남의 것은 404.

### 설계 판단과 이유

1. **장보기 완료의 되돌리기는 "적용의 역순"으로 돈다.** 두 항목이 같은 재고에 차례로 합쳐지면 뒤 항목의 스냅샷은 "앞 항목까지 반영된 상태"다 — 앞에서부터 되돌리면 그 중간 상태가 최종값으로 남아 라운드트립이 깨진다. `(order, id)` 오름차순으로 적용하고 그 역순으로 되돌린다.
2. **장보기가 남기는 `ADD` 이벤트의 id 를 `shop_<shoppingItemId>` 로 결정적으로 만들었다.** 되돌릴 때 "이 항목이 남긴 이벤트"를 정확히 집어야 하는데 `InventoryEvent` 에는 장보기를 가리키는 컬럼이 없다. **컬럼을 늘리지 않고**(스키마 변경은 Leader 승인 사항) 정확히 집어내려는 선택이고, 같은 항목을 두 번 반영하려 하면 유니크 충돌로 드러난다는 부수 효과도 있다. → **Leader 확인 요청**: 컬럼(`InventoryEvent.shoppingItemId`)을 두는 편이 낫다고 보시면 바꾸겠다.
3. **가중평균에서 "한쪽 가격을 모르면 아는 쪽 몫만"은 Leader 지시를 따랐다 — 데모 코드와는 다르다.** 데모 `applyShopping` 의 `((p0 ?? up) * q0 + (up ?? p0) * qty) / newQ` 는 한쪽이 null 일 때 **아는 쪽 단가로 전체를 매긴다**(주석은 반대로 적혀 있다). 설계안 §7-3 본문과 Leader 지시는 "아는 쪽 몫만 반영"이라 `knownValue / totalQty` 로 구현했다. 검증: 계란 4개(가격 모름) + 10개 4,900원 → **350원/개**(490 이 나오면 없는 돈 4,900원이 생긴 것). → **데모 코드 쪽이 설계안과 어긋나므로 설계 세션에 알릴 항목.**
4. **합치기 대상은 정규화 이름 "완전일치"로만 찾는다**(읽기는 기존대로 부분일치 허용). 보유/부족 배지는 관대해도 되지만 **쓰기는 잘못 합치면 수량·단가가 조용히 망가지고 되돌릴 근거도 남지 않는다.** 데모의 `invMatch`(부분일치)를 그대로 쓰면 `대파` 구매가 `파` 재고에 합쳐진다.
5. **PATCH 에서 단위를 바꿀 때**: 같은 계열이면 수량·단가를 실제로 환산(180g→0.18kg), 계열이 다르면 **단가를 버린다**(`null`). 환산 불가한 단가를 들고 있으면 재료 총액이 화면에 드러나지 않는 형태로 틀린다.
6. **삭제(`DELETE /api/inventory/:id`)는 이력을 남기지 않는다.** 삭제는 "잘못 적었다"를 지우는 동작이고, 이벤트를 남기면 폐기율 분모가 흔들려 "덜 버리려고 보는 숫자"를 못 믿게 된다. 실제로 먹거나 버린 것은 사용/폐기 버튼을 쓴다. PATCH 도 `ADJUST` 이벤트를 만들지 않는다(이력 필터 칩 4종에 ADJUST 가 없어 '전체'에만 노이즈로 뜬다).
7. **sweep 순서**: 조회는 **정리한 뒤** 보여주고, 변경은 **사용자 동작을 먼저 처리한 뒤** 정리한다. 반대로 하면 "폐기를 누르려는 항목이 방금 자동 폐기돼 404" 가 난다.
8. **되돌리기는 새 유통기한이 과거면 400 이다**(생략도 400). 과거 날짜를 허용하면 다음 sweep 이 다시 버려 무한 반복이 된다 — 계약이 막으려던 고리를 날짜 값으로 우회할 수 있어서 막았다.
9. **되돌린 재고의 단가는 복원되지 않는다**(`null`). `InventoryEvent` 가 금액을 스냅샷하지 않는다. 되돌린 재료는 '가격 미입력'으로 남아 재료비에서 빠진다 — 지어내지 않는 쪽을 택했다.

### 🔴 Leader 확인이 필요한 것 (계약 모호·보강)

1. **`HistoryDto.summary.discardRate` 의 척도.** 계약의 식(`폐기 / (사용 + 폐기)`)을 그대로 구현해 **0~1 비율**(소수 4자리 반올림)을 돌려준다. 그런데 데모의 `discardRate()` 는 `Math.round(d/t*100)` 으로 **퍼센트 정수**를 만든다. 화면이 `${rate}%` 로 그리면 `0.32%` 가 나온다 — **UI developer 에게 ×100 이 필요하다는 것을 반드시 전달해 주세요.** 계약을 퍼센트로 정하시면 즉시 바꾸겠다.
2. **`GET /api/shopping` 응답 DTO 가 계약에 없다.** 집 규약(`InventoryListDto`·`RecipeListDto`·`IngestListDto`)대로 `{ items: ShoppingListDto[] }` 로 감쌌다.
3. **§7-5 차감 제안 DTO 가 계약에 없다.** `src/lib/inventory/deduct.ts` 에 `DeductSuggestionDto`·`DeductSuggestionListDto` 를 두고 `GET|POST /api/inventory/deduct` 로 냈다. 계약에 옮기실지 결정 필요.
4. **`RecipeCostDto.excluded` 에 "수량·단위 미상" 버킷이 없다.** `소금 약간` 처럼 `amount`/`unit` 이 비어 계산이 성립하지 않는 재료는 `unitMismatch`("환산이 성립하지 않는다")로 세고 있다 — 화면에는 `단위 다름 N` 으로 보인다. 버킷을 하나 더 두실지 판단 필요.
5. **`HistoryDto` 에 페이징이 없어 최신 500건으로 자른다**(`period=all` 이 몇 년치를 통째로 읽는 것을 막기 위해). 잘림을 알릴 필드가 없다.
6. **장보기로 담은 재고의 보관 위치는 `FRIDGE` 고정**이다 — `ShoppingItem` 에 위치 칸이 없다(§7-3 등록 폼에도 없다). 사용자가 냉장고 화면에서 나중에 고친다.

### 막힌 곳 / 주의

- **`npm run typecheck` 를 못 돌리므로 UI 쪽 파일과의 통합 타입 검증은 안 돼 있다.** 내가 확인한 범위는 `src/lib/inventory/**` · `src/lib/recipes/match.ts` · 내가 만든 라우트 13개와 그 전이 의존성뿐이다.
- **미러(`~/.node-local/themeal`)에 내 파일을 `cp` 로 넣어 두었다**(rsync 아님). Leader 가 `sync-local.sh` 를 돌리면 NFS 기준으로 동일하게 맞춰지므로 그대로 두어도 된다.
- `match.ts` 변경은 **추가만** 했다: `InventoryIndex` 에 `rows` 필드가 늘었으므로 `EMPTY_INVENTORY_INDEX` 를 직접 만들어 쓰는 코드가 있으면 `rows: new Map()` 이 필요하다(현재는 `match.ts` 안의 상수뿐이라 영향 없음).
- 테스트 실행 명령(Leader 용):
  ```bash
  cd ~/.node-local/themeal && set -a && . <NFS>/.env && set +a \
    && NODE_PATH=$PWD/node_modules TSX_TSCONFIG_PATH=<baseUrl=NFS루트 tsconfig> \
       node --import tsx --test <NFS>/src/lib/inventory/__tests__/inventory.test.ts
  ```
  DB 테스트는 `dev-inventory-*@example.invalid` 사용자를 만들고 `after` 에서 지운다.


---

- [11:58] **화면 계층 구현 완료** (developer(ui)). 신규 `src/components/fridge/**` 12개 · `src/components/shopping/**` 6개 · 라우트 3개 + 단위 테스트 2개. 레시피 상세는 **재료비 카드 + 장보기 진입 두 곳만** 손댔다. 실행한 검증: `tsc --noEmit`(src 전체, 다른 developer 의 lib·api 포함) **통과** / `eslint`(내 파일 21개 + RecipeDetailScreen) **통과** / 단위 테스트 **21개 전부 통과** / 360·390·412 세 폭 정적 렌더 실측 **가로 이탈 0**. `npm`·`next build`·`npm run typecheck`·`sync-local.sh` 는 **돌리지 않았다** — 스크래치패드에 `src`·`node_modules` **심볼릭 링크만** 건 별도 디렉터리를 만들어 미러의 `tsc`/`tsx` 바이너리를 직접 호출했다(미러에는 아무것도 쓰지 않았다).

### 만든 것

| 파일 | 역할 |
|---|---|
| `src/components/fridge/fridgeView.ts` | 순수 표시 규칙 — D-day 색·유통기한 문구·정렬·기한 프리셋·단가 안내·이력 시각(KST)·폐기율·재료비 |
| `src/components/fridge/inventoryActions.ts` | 재고/이력/되돌리기/재료비 API 호출 한 곳 |
| `src/components/fridge/FridgeScreen.tsx` | S6 — 위치 탭·정렬 시트·자동 폐기 배너·재료값 합계·장보기 바로가기·FAB |
| `src/components/fridge/InventoryRow.tsx` | 재고 한 줄(이름/수량·총액·기한 · D-day · 사용 · 폐기) |
| `src/components/fridge/InventoryFormSheet.tsx` | S6b 등록·수정 시트(총액→단가 안내, 기한 프리셋, 삭제) |
| `src/components/fridge/ConsumeSheet.tsx` · `DiscardSheet.tsx` · `RevertSheet.tsx` | S6d 사용 / 폐기(사유 필수) / 되돌리기(새 기한 필수) |
| `src/components/fridge/HistoryScreen.tsx` · `EventRow.tsx` | S6c — 기간·유형 칩, 서버 날짜 그룹, 요약, 되돌리기 진입 |
| `src/components/fridge/icons.tsx` | 이력·정렬·장보기·이벤트 유형 아이콘(데모 path 그대로) |
| `src/components/fridge/RecipeCostCard.tsx` | 레시피 상세 재료 총액(부분값 `원~` + 제외 사유) |
| `src/components/shopping/shoppingView.ts` | 복귀 경로·합계 순수 규칙 |
| `src/components/shopping/shoppingActions.ts` | 장보기 API 호출(계약 미정 모양 3건을 관용 처리) |
| `src/components/shopping/ShoppingScreen.tsx` · `ShoppingItemRow.tsx` · `ShoppingItemSheet.tsx` | S7 — 체크·출처 배지·대체 재료·금액·총액·완료→복귀 |
| `src/components/shopping/CreateShoppingListButton.tsx` | 레시피 상세 → 장보기 목록 만들기 |
| `src/app/(app)/fridge/{page,history/page,shopping/[id]/page}.tsx` | 라우트 3개 |
| `src/components/fridge/__tests__/fridgeView.test.ts` · `src/components/shopping/__tests__/shoppingView.test.ts` | 단위 테스트 21개 |

### 판단한 것 — 되짚을 수 있게 남긴다

- **목록은 항상 `location=ALL` 로 받고 거르기·정렬은 화면이 한다.** 탭 개수(냉장 5·냉동 4·상온 3)를 띄우려면 세 칸을 다 알아야 하고, 무엇보다 **변경 응답(`InventoryMutationDto.items`)에는 위치·정렬 조건이 없다** — 요청 본문(`ConsumeInput` 등)이 그것을 싣지 않으므로 서버는 사용자가 무엇을 보고 있는지 모른다. 그대로 그리면 사용·폐기 한 번에 목록이 서버 기본 순서로 튄다. `fridgeView.sortItems` 가 조회 쿼리(`sort=`)와 **같은 규칙**을 한 번 더 들고 있는 이유다(테스트로 고정).
- **자동 폐기 배너는 응답이 0 을 준다고 내리지 않는다.** sweep 이 멱등이라 두 번째 조회부터는 `autoDiscarded=0` 이 오는데, 그때 배너를 지우면 "왜 줄었는지"를 한 번도 못 본 채 재고만 줄어 있다. 사용자가 닫거나 화면을 뜰 때까지 남긴다(닫기 ✕ 추가).
- **폐기 시트는 값이 빠져 있으면 `ConfirmButton` 을 아예 내보내지 않는다.** `ConfirmButton` 은 첫 탭에 무조건 무장하므로, 사유를 안 고른 채 눌러도 `정말 버릴까요?` 가 떠서 "안 골라도 되는 것"처럼 읽힌다. 그 자리에는 무엇이 빠졌는지 말하는 같은 모양의 버튼을 둔다.
- **장보기 복귀는 출처 *이름*만 주소로 받는다**(`?from=fridge|recipe|recommend`). 경로를 통째로 싣는 `?back=/...` 는 `//evil.com` 을 넣어 딴 데로 보내는 손잡이가 된다. 경로 생성은 `returnPathOf` 한 곳(테스트로 고정).
- **장보기 금액·대체 재료는 포커스를 뗄 때 저장한다.** 글자마다 PATCH 하면 응답이 목록을 통째로 주므로 치는 중에 값이 되돌아간다. 저장 전에는 화면이 든 draft 가 보이고, 합계도 그 값으로 따라간다(`displayTotal` — 저장이 끝나면 서버 `checkedTotal` 과 같아진다).
- **재고 삭제(`DELETE`)를 등록 시트에 넣었다.** 잘못 친 줄을 폐기로 지우면 폐기율이 오염된다 — 삭제는 원장에 남기지 않는다는 뜻을 버튼 문구·확인 문구에 적었다.
- 장보기는 `/fridge/shopping/[id]` 아래 둔다 — 탭바가 `startsWith('/fridge')` 로 활성 탭을 고르므로 **냉장고 탭이 켜진 채** 남는다. 최상위 경로로 빼면 탭이 꺼져 "다른 데로 나왔다"처럼 보인다.

### 모바일 3폭 실측 (360 / 390 / 412)

미러가 스테일이라 `next dev` 로는 확인할 수 없어, **컴포넌트를 실제로 정적 렌더**해서 쟀다(Phase 2 하네스 방식). 극단 입력(**띄어쓰기 없는 200자 재료 이름**)을 재고·이력·장보기 세 곳에 넣었다.

- **가로 이탈 0 · `scrollWidth === clientWidth`** — 세 폭 · 8개 화면 전부. 레일(칩 줄) 조상은 스캔에서 제외했다.
- 첫 화면 높이: 냉장고 682px(접히는 선 780 안) · 이력 739~756 · 장보기 837(스크롤).
- **실제로 잡은 결함 3건**:
  1. **장보기 금액칸에서 `127,200` 이 잘렸다**(96px). 장보기 금액은 10만 원을 넘기 쉽다 → **104px** 로 넓히고 여섯 자리가 들어가는 것을 재서 확인(47/62px).
  2. 등록 시트 유통기한 프리셋 칩이 34px 였다 → **44px**(폐기 사유·되돌리기 칩과 같은 높이). 시트는 한 번에 정확히 눌러야 한다.
  3. 자동 폐기 배너의 `보기`·`✕` 가 36px 였다 → **44px**. `보기` 는 무엇이 사라졌는지 확인하는 유일한 경로다.
- **이력 행은 두 줄로 나눴다.** `유통기한 경과` + `자동` + `되돌림` 이 겹치면 배지만 180px 을 먹는데 `Badge` 는 `flex-none` 이라 줄지 않는다 → 360px 에서 이름 자리가 70px 밖에 안 남았다. 요구된 요소(아이콘·이름·수량·사유 배지·시각)는 전부 그대로 두고 줄만 나눴다.
- 남은 스캐너 경고 2종은 **오탐**이다: ① `ChipRow` 칩 34px — Phase 2부터 쓰는 공용 컴포넌트(레시피 필터와 같은 것) ② 장보기 체크 `<span>` 24px — `Check` 의 `inRow` 가 `::before` 로 히트영역을 넓힌다. `elementFromPoint` 로 중심 ±14px 까지 체크박스가 잡히는 것을 실측 확인했다.

### 계약 반영 — Leader 12:10 보강을 받아 넣었다

구현 중에는 계약이 단위를 안 정해 **두 표현을 다 받는 분기**를 뒀었는데, Leader 가 12:10 에
`formatDiscardRate()` 를 계약에 넣어 확정해 줬다. 그 분기를 **지우고 계약 함수로 갈아탔다**:

- `fridgeView.discardRateText` **삭제** → `HistoryScreen` 이 계약의 `formatDiscardRate()` 를 직접 쓴다. 테스트도 "0~1 비율"로 고쳤다(`0.32 → 32%`). 화면이 이 함수를 안 거치면 `32%` 가 `0.32%` 로 나가는 종류라, 테스트가 그 경로를 붙잡아 둔다.
- `GET /api/shopping` → 계약의 **`ShoppingListsDto`(`{ items }`)** 로 확정. 임시로 두었던 배열/`{lists}` 관용 처리를 지웠다.

### Leader 확인 요청 — 아직 계약에 없는 것 (관용 처리 중)

1. **`POST /api/shopping` 본문.** 레시피에서 만들 때 `{ recipeId }` 를 보내도록 가정했다(**부족분 판정은 서버**가 한다 — 화면이 `owned` 로 골라 보내면 보내는 사이 재고가 바뀌었을 때 이미 산 것이 또 담긴다). `ShoppingListCreateInput` 으로 임시 선언해 뒀다.
2. **`GET /api/shopping/:id` 봉투 여부**(`{list}` vs bare). `shoppingActions.unwrapList` 가 둘 다 받는다.
3. **`POST /api/inventory/events/:id/revert` 응답.** `InventoryMutationDto` 로 가정했다. 이력 목록은 그 응답에 없으므로 화면이 이어서 `GET /api/inventory/events` 를 다시 부른다(되돌림 배지·폐기율은 서버만 안다).
4. **재료 차감 제안(§7-5 · 계약 `DeductSuggestionDto`)의 화면은 만들지 않았다.** 내 지시서의 구현 항목(A~F)에 없었고, 진입점이 식사기록 저장 직후라 `src/components/calendar/**`(내 담당 밖)에 붙는다. 누가 맡을지 지정 필요.

### 사양과 다르게 한 것 1건 — 승인 필요

지시는 `RecipeDetailScreen.tsx` 를 **재료비 표시 추가만** 이었는데, 같은 파일의 `PhasePlaceholder`("장보기 목록은 Phase 4 … 이 자리에 들어옵니다") 를 **`장보기 목록 만들기` 버튼으로 교체**했다. 구현 항목 E 가 "레시피 상세 → 부족분만 담김"을 요구하고 복귀 경로 세 갈래 중 `recipe` 가 이 진입점에서만 생기기 때문이다. 바꾼 것은 그 자리표시자 한 덩어리뿐이고 나머지(영상·재료·조리순서·영양·평가·수정/삭제)는 손대지 않았다. 되돌리길 원하면 `CreateShoppingListButton` 한 줄만 빼면 된다.

### 테스트 환경 (Reviewer·QA 인계)

```
서버: http://localhost:3009 (npm run dev — 미러 동기화가 필요하므로 Leader/QA 가 실행)
변경 파일: 위 표 21개 + src/components/recipes/RecipeDetailScreen.tsx(2곳)
화면: /fridge · /fridge/history · /fridge/shopping/<listId>?from=fridge|recipe&recipeId=<id>
테스트 명령:
  cd ~/.node-local/themeal && node --import tsx --test \
    <NFS>/src/components/fridge/__tests__/fridgeView.test.ts \
    <NFS>/src/components/shopping/__tests__/shoppingView.test.ts     # 21 pass
기대 결과:
  - 냉장고 첫 진입에 기한 지난 재료가 사라지고 배너 `유통기한이 지나 N건이 자동 폐기됐습니다 [보기]`
  - 배너 [보기] → 이력, 폐기 행 탭 → 되돌리기 시트(새 기한 필수) → 재고 복귀 + 행에 `되돌림`
  - 폐기 시트: 사유 안 고르면 `폐기 사유를 골라 주세요`, `기타` 는 메모 없으면 저장 불가
  - 폐기율은 사용·폐기가 둘 다 0 이면 `0%` 가 아니라 `-`
  - 장보기 완료 → 왔던 화면으로 복귀(냉장고/레시피 상세). 체크 모두 풀고 다시 완료 → 재고 원복
  - 레시피 상세 재료 총액: 하나라도 빠지면 `5,100원~` + `3/7개 기준 · 제외 …`
```

---

- [12:31] **§7-5 식사기록 차감 제안 화면 완료** (developer(meal-flow)). 서버는 이미 있었고 **띄울 진입점이 없던 조각**을 채웠다 — `MealLogSheet` 에 `레시피 선택` 탭을 붙이고, 저장 직후 **평가(S11b) → 재료 차감 제안(S11a)** 이 차례로 뜬다. 신규 7파일 · 수정 2파일 · 단위 테스트 15개.

실행한 검증: `tsc --noEmit`(src 전체, 다른 developer 의 lib·api·fridge·shopping 포함) **통과** / `eslint` — **내 신규 파일 6개는 지적 0** / 단위 테스트 **15개 전부 통과** / 360·390·412 세 폭 실측 **가로 이탈 0**. `npm`·`next build`·`npm run typecheck`·`sync-local.sh` 는 **돌리지 않았다** — 스크래치패드에 `src`·`node_modules` **심볼릭 링크만** 건 디렉터리를 만들어 미러의 바이너리를 직접 호출했다(`cp -r` 로 소스를 복사하지 않았다 — `src/src` 사고 재발 방지). 작업 후 `ls src/` → `app components lib middleware.ts types` 다섯 개 확인. 미러에는 아무것도 쓰지 않았다.

### 만든 것

| 파일 | 역할 |
|---|---|
| `src/components/calendar/mealFlow.ts` | **순수 규칙 한 곳** — 인분 배수(0.5 눈금·0~5)·영양 환산·시트 전이(`beginFlow`/`afterRating`/`afterDeduct`)·차감 입력 초안 |
| `src/components/calendar/RecipePickPane.tsx` | S11 `레시피 선택` 탭 — 검색·목록·인분 배수·합계·저장 |
| `src/components/calendar/RecipePickRow.tsx` | 목록 한 줄(썸네일·제목·1인분 kcal·−/+·환산 kcal). 3폭 실측 대상이라 따로 뺐다 |
| `src/components/calendar/MealRatingSheet.tsx` | S11b 평가(0.5 단위, `RateStars` 재사용) |
| `src/components/calendar/DeductSuggestSheet.tsx` | S11a/S6d 재료 차감 **제안** |
| `src/components/calendar/MealFollowUpSheets.tsx` | 세 시트를 **상태 하나**로 돌리는 오케스트레이터 |
| `src/components/calendar/deductActions.ts` | `GET|POST /api/inventory/deduct` 호출 |
| `src/components/calendar/__tests__/mealFlow.test.ts` | 15개 |
| (수정) `MealLogSheet.tsx` | `create` 모드에만 탭(`직접 입력`·`레시피 선택`) 추가. 나머지 모드·직접입력 폼은 그대로 |
| (수정) `CalendarScreen.tsx` | `flow` 상태 + `MealFollowUpSheets` 연결, `refresh` 를 `useCallback` 으로(콜백이 매 렌더 바뀌면 시트 간격 타이머가 계속 되감긴다) |

**차감 시트를 `fridge/` 가 아니라 `calendar/` 에 뒀다**(지시서가 "어디 뒀는지 보고만 하라"고 한 항목): 진입점이 식사기록 흐름 하나뿐이고, 작업 중 `src/components/fridge/InventoryRow.tsx` 가 **다른 세션에서 바뀌는 것을 실제로 목격**했다 — NFS 에 잠금이 없어 같은 파일을 두 곳에서 쓰면 조용히 덮어쓰므로 `inventoryActions.ts` 에 손대지 않고 `deductActions.ts` 를 새로 뒀다. 차감 시트에 **두 번째 진입점**(추천·홈)이 생기면 두 함수를 `inventoryActions.ts` 로 합치고 시트도 `fridge/` 로 옮기는 것이 맞다.

### 판단한 것 — 되짚을 수 있게 남긴다

1. **"지금 어떤 시트인지"를 값 하나(`Flow`)로 뒀다.** 시트마다 열림 플래그를 두면 닫기·열기 순서가 한 번만 어긋나도 두 개가 겹친다. 값이 하나면 둘을 동시에 가리킬 수 없어 **겹침이 구조적으로 불가능**하다. 데모의 `closeSheets() + setTimeout(…,450)` 에 해당하는 **사이 구간을 `kind:'wait'` 라는 상태로** 표현했다(그 구간엔 시트가 없다).
2. **차감 제안은 `wait` 동안 미리 받아 온다.** 제안이 비면 시트를 아예 열지 않아야 하는데(빈 시트는 "뭘 하라는 거지"가 된다) 그건 조회해 봐야 안다. 조회와 450ms 간격을 `Promise.all` 로 **함께** 돌려 빈 화면이 길어지지 않게 했다. 조회가 실패하면 **조용히 건너뛴다** — 기록은 이미 남았고, 여기서 오류를 띄우면 "기록이 실패했나"로 읽힌다.
3. **단위가 다른 항목의 수량을 화면이 채우지 않는다.** 서버가 `quantity=null`·`checked=false`·`note` 를 주면 칸을 비우고 `note` 를 그대로 쓴다. 다만 **사용자가 값을 치면 그 줄을 자동으로 켠다** — 값만 넣고 체크를 잊으면 아무것도 차감되지 않는데 화면에는 숫자가 보여 "했는데 왜 안 되지"가 된다. 근거가 사용자가 넣은 값이라 추정이 아니다.
4. **재고보다 많이 쳐도 본문에서 자르지 않는다.** 서버 `takeFromItem` 이 `min(요청, 재고)` 로 자르므로 화면이 같은 규칙을 또 두면 두 곳이 갈라진다. 대신 줄에 `재고보다 많습니다 — 재고만큼만 차감됩니다` 를 띄운다(데모는 화면에서 잘랐다).
5. **평가를 건너뛰거나 ✕ 로 닫아도 차감 제안으로 이어진다.** 데모의 `나중에` 는 `data-close` 라 시트만 닫고 끝나 **차감 제안이 영영 안 뜬다** — 설계안 §11 S11b("저장/건너뛰기 후 S11a 로 이어짐")가 맞다고 보고 설계안을 따랐다. 데모의 중복 건너뛰기(칩 `건너뛰기` + 버튼 `나중에`)도 하나로 합쳤다.
6. **별점 0 은 "평가 없음"과 같게 취급**해 건너뛰기로 넘긴다(계약 `RecipeRatingInput` 이 지우기를 `null` 로 쓴다 — 0 을 저장하면 "0점을 줬다"가 되어 목록 정렬이 뒤틀린다).
7. **여러 레시피를 한 끼니로 남길 수 있다**(데모 `pick-save` 가 `x>0` 인 것을 전부 저장한다). 기록은 **한 건씩 차례로** 보내고, 평가·차감도 레시피마다 차례로 띄운다(`2개 중 1번째`). 클라이언트에서 제안을 **합치지 않는** 이유가 여기 있다 — 같은 재고를 두 레시피가 쓰면 합치는 쪽은 클램프·단위 판정을 화면이 다시 구현하게 되는데, 차례로 돌리면 두 번째 조회가 **첫 차감이 반영된 재고**를 보므로 서버 규칙 그대로다.
8. **일부만 저장된 채 실패하면 시트를 닫고 그만큼으로 이어 간다**(`2개만 기록했습니다 — …`). 열어 두면 다시 눌렀을 때 같은 레시피가 두 번 기록된다. 하나도 못 남겼으면 시트를 열어 둔다.
9. **탄·단·지는 목록 응답에 없다**(`RecipeSummaryDto` 는 `calories` 뿐). 배수를 0 보다 올린 레시피만 상세를 받아 둔다 — 목록 전체를 미리 받으면 시트를 열 때마다 수십 번 왕복한다.
10. **탭 기본값은 `직접 입력`.** 데모의 첫 탭 `사진 촬영` 은 Phase 6 이라 아직 없다. 그게 들어오면 맨 앞·기본이 되고, 그때까지는 Phase 1 부터 쓰던 경로를 말없이 바꾸지 않는다. 끼니 선택은 두 탭이 **같은 상태를 나눠 써서** 탭을 오가도 유지된다.

### 모바일 3폭 실측 (360 / 390 / 412)

미러가 다른 세션 소유라 `next dev` 를 쓸 수 없어, **실제 컴포넌트를 정적 렌더**해 headless Chrome 으로 쟀다. 극단 입력(**띄어쓰기 없는 200자 레시피 제목·재료 이름**, `작은술` 처럼 긴 단위, 재고 초과 입력)을 넣었다.

> ⚠️ **`chrome --dump-dom` 은 `--window-size` 를 무시하고 항상 500px 뷰포트로 그린다.** 처음엔 세 폭 모두 `W:500` 이 나와 측정이 통째로 무의미했다(값은 나오는데 전부 같은 폭 — 눈치채기 어렵다). 폭마다 **`transform` 을 건 프레임**에 넣어 해결했다(transform 조상은 `position:fixed` 의 컨테이닝 블록이 되므로 시트 오버레이가 프레임 안에 갇힌다). 측정도 뷰포트가 아니라 **프레임 기준 좌표**로 한다. → [[mobile-viewport-checklist]] 에 추가할 항목.
> 단, `max-h-[88dvh]` 의 `dvh` 는 여전히 **진짜 뷰포트**(493px)를 따르므로 **높이는 근사치**다. 대신 `panel.scrollHeight`(뷰포트 무관)로 쟀다.

- **가로 이탈 0 · 5개 케이스 × 3폭 전부.** 레일(칩 줄) 조상은 스캔에서 제외.
- 시트 내용 높이: 평가 **319px** · 차감 제안 **592px**(360폭, 200자 재료명 포함) · 기록 시트(탭 추가 후) **624px**. 접히는 선 기준 `88dvh ≈ 686px` 안 — 세 시트 모두 내부 스크롤 없이 들어온다.
- **실제로 잡은 결함 1건**: **차감 시트가 360px 에서 통째로 밀려났다.** 레시피 제목을 `Sheet` 의 `subtitle` 에 넣었는데 **부제에는 줄수 제한이 없어** 200자 제목이 8줄로 번졌다. 제목을 본문의 **한 줄 잘림**으로 옮기고 부제는 `1.5인분 · 2개 중 1번째` 만 남겼다(평가 시트와 같은 모양). 스크린샷으로 전후를 확인했다.
- 44px 미달로 잡힌 것은 전부 **기존 공용 패턴**이다: `Check` 24px(`inRow` 가 `::before` 로 44px 확보 — 냉장고·장보기 행과 같은 것) · `Segmented` 36px(Phase 1 끼니 선택부터 쓰는 공용 컴포넌트, 내 탭 줄도 같은 것을 쓴다). 내가 새로 만든 −/+ 버튼·수량 입력칸은 **44px**.

### 🔴 Leader 확인이 필요한 것

1. **`PUT /api/meals/:id/rating` 이 없다.** 설계안 §10 에 "끼니 평가 → `Recipe.rating` 갱신"으로 적혀 있는데 라우트가 없어, 화면이 `PATCH /api/meals/:id {rating}` 과 `PUT /api/recipes/:id/rating` **두 번**을 부른다. 두 번째가 실패하면 끼니 점수만 남고 레시피 점수는 안 바뀌는 중간 상태가 된다(시트는 열려 있고 재시도 가능). 전용 라우트를 두면 한 트랜잭션으로 끝난다.
2. **`DeductSuggestionListDto` 에 `note` 의 문구 규칙이 서버에 있고 화면은 그대로 쓴다** — 계약대로다. 다만 `재고보다 많습니다` 는 **화면이 만든 문구**다(서버는 초과 여부를 모른다 — 사용자가 친 값이라서). 서버 문구와 섞이는 자리라 적어 둔다.
3. **데모와 다르게 한 것 2건**(위 판단 5·4): 평가 `나중에` 가 차감으로 **이어지게** 했고, 재고 초과 입력을 화면에서 **자르지 않는다**. 둘 다 설계안 근거가 있으나 "데모가 기준"이라 보고한다 → 설계 세션 이관 여부 판단 필요.
4. **탭을 오가면 고른 인분 배수가 사라진다**(데모는 `hidden` 으로 패널을 남겨 유지된다). 두 탭을 동시에 마운트하면 시트를 열 때마다 레시피 목록을 **항상** 받게 되어 그쪽이 더 나쁘다고 보고 remount 를 택했다.

### 막힌 곳 / 주의

- **미러가 다른 세션에서 돌고 있다**(`.next/turbopack` 갱신 확인). 내 파일은 **NFS 에만** 있으므로 Leader 가 `sync-local.sh` 를 돌려야 화면에 뜬다.
- `react-hooks/set-state-in-effect` 는 **프로젝트 전역에서 나는 기존 오류**다(Phase 0~4 전 화면 22개 파일). 내 신규 파일 6개는 0 이고, `RecipePickPane` 의 1건은 `void load(q)` — 목록·냉장고·장보기 화면과 **같은 패턴**이다. 규칙을 끌지 고칠지는 프로젝트 차원 결정이라 손대지 않았다.
- 테스트 실행 명령(Reviewer·QA 용):
  ```bash
  cd ~/.node-local/themeal && TSX_DISABLE_CACHE=1 node --import tsx --test \
    <NFS>/src/components/calendar/__tests__/mealFlow.test.ts     # 15 pass
  ```

## Reviewer 기록

## QA 기록

## Leader 통합·검증 (2026-09-12)

developer 3인(데이터 / 화면 / 식사기록·차감 진입점)을 순차·병렬로 돌린 뒤 Leader 가 통합했다.

### 계약 공백 9건 보강

데이터 developer 6건 + 화면 developer 4건(중복 1) 을 계약에 넣었다. 가장 중요한 것:

**`formatDiscardRate()`** — 서버는 폐기율을 **0~1 비율**로 주는데 데모(`discardRate()`)는 **퍼센트 정수**를 만든다. 화면이 그대로 찍으면 **`32%` 가 `0.32%` 로 나간다.** 숫자가 나오니까 맞나 보다 하고 넘어가기 쉬운 종류라, 문자열 조립을 **계약 한 곳**에 뒀다. 그 외 `ShoppingListsDto`·`ShoppingListInput`·`DeductSuggestionDto`·`DeductApplyInput`·`HISTORY_MAX`.

### 스키마 보강 1건 (착수 전)

`ShoppingItem` 에 되돌리기 스냅샷 4개(`appliedItemId`·`prevQuantity`·`prevUnit`·`prevUnitPrice`). 새로 만든 재고는 `shoppingListId` 로 찾아 지우면 되지만 **기존 재고에 합쳐 넣은 것은 그 필터로 못 찾는다** — 스냅샷이 없으면 완료를 누를 때마다 수량이 불어난다.

### 신설 라우트 1건 (통합 중)

**`PUT /api/meals/:id/rating`** — 설계안 §10 에 있는데 없었다. 화면이 `PATCH /api/meals/:id` + `PUT /api/recipes/:id/rating` **두 번**을 부르고 있었고, **둘째가 실패하면 끼니 점수만 남는 중간 상태**가 된다. 목록 타일 크기·정렬·즐겨찾기가 전부 `Recipe.rating` 에서 파생되므로 사용자에게는 "별점을 줬는데 목록이 그대로"로 보인다. 한 트랜잭션으로 묶고 화면을 한 번 호출로 바꿨다.

### 데모 산술 결함 발견 → 설계 세션 이관

`themeal-demo.html:2057` 의 가중평균이 **없는 돈을 만든다**:
```js
((p0 ?? up) * q0 + (up ?? p0) * qty) / newQ   // p0(기존 단가)를 모르면 구매 단가로 전체를 매긴다
```
계란 4개(가격 모름) + 10개 4,900원 → 데모 **490원/개 × 14 = 6,860원**, 실제로 쓴 돈은 4,900원 → **1,960원이 허공에서 생긴다.** 설계안 §7-3 은 "아는 쪽 몫만 반영"이라 `4,900÷14 = 350원/개` 가 맞다. 양쪽을 다 아는 예시는 데모도 맞게 나와서 눈에 안 띄었다. → [[OPS-QUEUE]]

데모 `invMatch` 의 **부분일치**도 같이 넘겼다 — 표시(배지)에는 괜찮지만 **합치기(쓰기)에 쓰면 `대파` 구매가 `파` 재고에 합쳐진다.** 구현은 쓰기만 완전일치로 좁혔다.

### 터치 타겟 결함 3건 (Leader 실측)

**44px 은 행 높이가 아니라 눌리는 요소의 높이다.** 재고 행은 `min-h-[56px]` 인데 정작 버튼은 글자 높이(37px)만 잡혀서 **행 위아래 여백을 눌러도 아무 일이 안 생겼다** — 화면만 봐서는 절대 안 보인다. `사용·폐기 이력` 링크 **16px**, 탭 38px. `self-stretch`·`::before` 확장·44px 로 고쳤고 측정법을 [[mobile-viewport-checklist]] 에 넣었다.

> 남은 미달은 앱바 아바타 32px·공용 `ChipRow` 30~40px 로 **전 화면 공통 기존 패턴**(Phase 2 REV-003 LOW-1). 시각 리듬이 바뀌므로 설계 세션 판단 사항.

### Leader 자신이 낸 사고 1건

`npm run build` 출력을 `| grep … | head` 로 자르다가 **SIGPIPE 로 빌드가 중간에 죽었다.** `sync-local.sh` 가 이미 미러를 갈아엎은 뒤라 `.next` 가 사라져 pm2 가 36회 재시작 실패했다. 게다가 잘린 출력이 **내 라우트의 타입 오류(`Date` → `string`)까지 가려** "build ok" 로 오독했다. **빌드 출력은 파일로 받고 그 파일을 grep 한다** — developer 들에게 경고했던 바로 그 함정이다.

### 완료 기준 실측 (실데이터)

| 확인 | 결과 |
|------|------|
| sweep 멱등 | 1차 1건 → 2차 0건, 자동폐기 이벤트 **정확히 1개** |
| 되돌리기 | 기한 없이·과거 날짜 **둘 다 거절**, 미래 기한만 성공 → 재조회 시 재폐기 0 |
| **장보기 라운드트립** | 계란 20개 395원 → 체크 해제 후 **10개 490원**, 두부 4모 500원 → **2모 `null`** |
| 완료 멱등 | 두 번 눌러도 20개/4모 (안 불어남) |
| 가중평균 | 두부 2,000원 ÷ 4모 = **500원**(1,000 아님 — 모르는 쪽에 값을 안 매긴다) |
| 총액→단가 | 계란 10개 4,900원 → 490원/개 · 가격 미입력은 `null`(0 아님) |
| 보유/부족 | 2/4 정확, 매칭 이름까지 |
| 재료비 | 1,470원 · `1/4개 기준 · 제외 재고 없음 1·가격 미입력 1·단위 다름 1` |
| 레시피→장보기 | 부족분(소금·참치액)만 담김 |
| 끼니 평가 | 4.5 → 레시피 최신 점수 동시 갱신, `null` 로 지우면 `ratedAt` 도 함께 |
| **차감 제안** | 계란 3개 체크 / **참치액 1큰술 vs 1병 → `quantity:null`·체크 해제·"단위가 달라 직접 입력"**. 2인분에서도 `null` 유지(2병을 지어내지 않는다) |
| 차감 적용 | 계란 10→7(단가 490 유지) · 두부 2→1 · 이력에 `CONSUME` 2건 |
| 3폭(360/390/412) | 냉장고·이력·장보기·달력·기록 시트·레시피 탭 **전부 이탈 0** |
| 테스트 | **270/270** |

### 화면 developer 판단 3건 — 승인

1. `RecipeDetailScreen` 의 장보기 자리표시자를 실제 버튼으로 교체(지시는 "재료비 표시만"이었다) — 항목 E 의 진입점이라 필요하다. **승인.**
2. 평가 `나중에` 가 차감 제안으로 **이어지게** 했다(데모는 거기서 끊겨 차감이 영영 안 뜬다). 설계안 §11 S11b 근거가 맞다 — 데모 쪽을 맞춰야 한다 → [[OPS-QUEUE]]
3. 재고 초과를 화면에서 자르지 않는다(`takeFromItem` 이 자른다). **화면이 같은 규칙을 두면 갈라진다** — 맞는 판단.

## 최종 요약 (사용자용)

**Phase 4 완료** — 냉장고가 채워졌습니다. Phase 2·3에서 레시피 재료는 다 모았는데 냉장고가 비어 있어 전부 `부족`으로 보이던 것이 이제 실제로 판정됩니다.

- **재고**: 냉장·냉동·상온 탭, 유통기한 D-day 색상, 행마다 `사용`/`폐기`. **이름만 넣어도 저장**되고 나머지는 나중에 채웁니다.
- **금액은 영수증 총액으로 넣으면 단가로 바꿔 저장**합니다. 입력하는 동안 `단가 490원 / 개`가 바로 보여서 자릿수를 잘못 넣으면 그 자리에서 눈에 띕니다.
- **유통기한이 지나면 자동으로 폐기**됩니다. 화면을 볼 때 처리되고(따로 도는 프로그램 없이), `유통기한이 지나 N건이 자동 폐기됐습니다`로 알려 줍니다 — 말없이 사라지면 재고가 왜 줄었는지 알 수 없으니까요.
- **되돌릴 수 있습니다.** 다만 **새 유통기한을 반드시 다시 받습니다** — 안 그러면 되살리자마자 또 자동 폐기돼 무한 반복이 됩니다.
- **사용/폐기 이력**: 기간·유형으로 걸러 보고, 폐기는 **사유가 항상 보입니다**(자동 폐기는 `자동` 배지). 무엇을 왜 버렸는지가 남아야 다음에 덜 버립니다.
- **장보기**: 레시피에서 만들면 **부족한 것만** 담깁니다. 완료하면 재고로 들어가고, **체크를 풀고 다시 완료하면 단가까지 정확히 이전 값으로 돌아갑니다.**
- **같은 재료를 또 사면 양 대비 평균으로 합쳐집니다.** 한쪽 가격을 모르면 **아는 쪽 몫만** 반영합니다 — 모르는 것에 값을 붙여 총액을 부풀리지 않습니다.
- **레시피 재료비는 아는 만큼만** 말합니다. `1,470원`이 아니라 `1/4개 기준 · 제외 재고 없음 1·가격 미입력 1·단위 다름 1`을 함께 보여 줍니다. 총액만 덩그러니 보여주면 그게 전체 비용인 줄 알게 됩니다.
- **레시피로 끼니를 기록**할 수 있고, 먹은 직후에 **별점**을 묻고 그다음 **재료 차감을 제안**합니다. 자동으로 빼지 않습니다 — 고른 것만 뺍니다. **단위가 다르면(`1큰술` vs `1병`) 수량을 추측하지 않고 비워 둡니다.**

**다음은 Phase 5**(추천 3종 — 오늘 뭐먹지·냉장고 털기·식단 계획표)입니다. 냉장고가 채워졌으니 "냉장고 털기"가 이제 의미를 갖습니다.
