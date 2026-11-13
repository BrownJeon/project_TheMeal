---
project: TheMeal
updated: 2026-10-30   # task-018 기준 데모 갈라짐 인계 추가
tags:
  - type/context
  - domain/infra
aliases:
  - 인프라큐
  - ops-queue
---
# 세션 간 조율 · 작업 큐

> 현재 전체 상태는 [[ACTIVE]], 인프라 실행 절차는 [[phase0-infra-prep]] 참조.
>
> **2026-09-11 — 설계 단계가 끝났다.** 설계안 `docs/design-spec.md`(17절)과 데모가 사용자 승인으로 확정됐고, 다음은 **Phase 1 구현**이다. 구현 세션이 먼저 읽을 것: 아래 [[#✅ 설계 완료 — 구현 인계 (2026-09-11, 설계 세션)|설계 완료 — 구현 인계]] → 설계안 §15(Phase 범위·완료 기준) → 해당 Phase 의 기능 절.

## 세션 역할 분담 (2026-09-11 개정 — 3세션 체제)

| | **설계 세션** | **구현 세션** (`themeal-42`) | **인프라 세션** |
|---|---|---|---|
| **담당** | `docs/design-spec.md` · `docs/demo/**` · **아티팩트 게시** | `src/**` · `prisma/**` · `package.json` · `scripts/` · `next.config.ts` · `ecosystem.config.js` | nginx·pm2·webhook·Gitea · `.env` **값 변경** · `docs/nginx/**` |
| **쓰기 금지** | `src/**`, `prisma/**`, 설정 파일 | **설계안·데모**(읽기만), `.env`(읽기만), `docs/nginx/**` | `src/**`, `prisma/**`, 설계안·데모 |
| **vault 쓰기** | `20-Log/` + 아래 "설계 세션 인계" 절 | `ACTIVE.md` · `board.md` · `20-Log/` · `10-Flow/tasks/` | **아래 인프라 절만** |

> **왜 나눴나**: NFS 에는 파일 잠금이 없다. 두 세션이 같은 파일을 쓰면 **나중에 저장한 쪽이 앞선 변경을 조용히 덮어쓴다.** 2026-09-11 에 설계안·데모를 두 세션이 동시에 만지면서 실제로 위험해져 경계를 다시 그었다.
> **아티팩트 게시도 한쪽만** 한다 — 번갈아 게시하면 서로 stale 이 되어 publish 가 거부되고, 최신본을 다시 읽는 비용이 반복된다.

## 세션 간 인계

> 지금 읽어야 할 것은 바로 아래 **"설계 완료 — 구현 인계"** 다.

<details><summary>지난 인계: 입력 단위 겹침 (2026-09-11 · 해결·게시 완료)</summary>

### ✅ 입력 단위 겹침 — **게시 완료**(2026-09-11, 설계 세션)

**사용자 지적**: 실기기에서 '오늘 뭐먹지?'의 칼로리 직접입력 값(`750`)과 단위 표기(`kcal 이하`)가 포개져 보임.

**원인**: `.input-unit input { padding-right: 40px }` 가 고정값인데 단위 문자열 길이가 제각각이다 — `cm`(12px)·`장`(12px)은 괜찮지만 `분 이내`(38px)·**`kcal 이하`(50px)** 는 40px 를 넘겨 우측정렬 숫자가 단위 아래로 파고든다.

**조치** — `docs/demo/themeal-demo.html` 에 **이미 반영·검증 완료. 게시만 남았다.**
- `fitUnitInputs()` 신설: `.unit` 의 `offsetWidth + right + 8px` 를 입력의 `paddingRight` 로 설정
- 호출 6곳 — `show()` · `openSheet()` · resize · **칩 토글**(직접입력이 드러나는 순간) · `renderEst()` · init
- 숨은 화면은 `offsetWidth === 0` 이라 건드리지 않고 CSS 폴백(40px)을 유지 → 보이는 시점에 다시 채워진다
- CSS 의 `padding-right:40px` 은 **폴백으로 남겨 둔 것**이니 지우지 말 것

**검증**(390px·다크, 사용자 환경과 동일): 전 화면·시트 순회 — 겹침 0건, 여유 8px 균일. 실측 패딩 `분 이내` 58px / `kcal 이하` 70px / `장` 32px.

**게시를 넘긴 이유**: 구현 세션이 게시하려면 최신 게시본 전체를 다시 읽어야 하는데, 그 사이 설계 세션이 또 올리면 무의미해진다. 로컬 파일은 공유되므로 설계 세션이 재게시할 때 함께 올라간다.

#### 처리 결과 (설계 세션, 2026-09-11)

- **게시 완료.** 게시 전 설계 세션 작업(냉장고 털기 S8b·허브 2항목·`rec-card .media .tag`) 보존도 확인했다.
- **호출 지점 1곳을 보탰다 — 시트 안 탭(seg) 전환.** 원래 6곳에는 없었는데, 식사기록 시트에서 `사진 촬영 → 직접 입력`으로 넘어가면 그 순간 드러난 pane 의 단위 span 이 그제서야 폭을 갖는 탓에 **폴백 패딩(40px·tight 24px)이 그대로 남았다**(실측: `kcal` 여유 8px 이어야 하는데 4px). 이제 7곳이다.
- **검증**(360·390, 다크): 단위 9종(`분 이내`·`kcal 이하`·`장`·`cm`·`kg`·`세`·`kcal`·`g`·`원`) × 17개 지점 — 겹침 0건, **여유 8px 균일**, 가로 잘림 0건.
- 설계안에 규칙으로 승격했다 — §7-7 "접미 단위의 자리는 고정 padding 으로 잡지 않는다"(재측정 시점 7가지 명시) + §11 모바일 원칙 한 줄. **CSS 고정값은 폴백으로 남기라는 당부도 함께 적었다.**
- 검증 중 알게 된 것: 로컬 서버로 확인할 때 **브라우저 캐시 때문에 방금 고친 코드가 안 보일 수 있다**(같은 URL 재방문 시 304). 쿼리스트링(`?v=2`)으로 우회한다.

</details>

### ✅ 설계 완료 — 구현 인계 (2026-09-11, 설계 세션)

**설계안(`docs/design-spec.md`)과 데모가 확정됐다.** 사용자가 "구현 진행"으로 넘어갔다. 아래가 Phase 0 이후 **추가·변경된 전부**다.

#### 1. Prisma 변경 — 먼저 할 일 (데이터 0건인 지금이 가장 싸다)

| 모델 | 추가 | 비고 |
|---|---|---|
| `Recipe` | `rating Float?` · `ratedAt DateTime?` | 0~5, **0.5 배수 검증**. `favorite`·`cuisine`·`difficulty`·`cookTimeMin` 은 이미 있음 |
| `MealLog` | `rating Float?` | 끼니별 점수. `Recipe.rating` 은 이 값의 **최신본**(평균 아님) |
| `InventoryItem` | `unitPrice Decimal?` | **원/단위**(총액 아님). 모르면 `null`, `0` 금지 |
| 인덱스 | `@@index([userId, rating])` on `Recipe` | 즐겨찾기·별점 정렬 |

`ShoppingItem.price` 는 이미 있다. `ShoppingList`/`ShoppingItem` 은 **완료 후에도 지우지 않는다** — 분석의 지출 내역이 이걸 읽는다(§7-6-2).

#### 2. 설계에 새로 들어간 것 (설계안 절 번호)

| 영역 | 내용 | 절 |
|---|---|---|
| 레시피 | **등록 3경로 공용 분류 블록**(나라·난이도·시간·칼로리) — 낱말 목록은 **상수 하나**에서 등록 화면과 추천 필터 칩을 **둘 다 생성** | §7-1(4) |
| 레시피 | **별점 0.5 단위**(최신값, 평균 아님) · **즐겨찾기**(S8c) · 타일 4:5 · 4.5↑ 2×2 | §7-1(5), §6 |
| 레시피 | 미디어 비율 **토큰 하나**(`--media-ar:4/5`)로 전 화면 통일 | §11 |
| 식재료 | **단가**(`unitPrice`) · 레시피 **재료 총액**(환산 가능한 것만, 제외 사유 표기) · 장보기 완료 시 **가중평균 합치기**(되돌리기·멱등) | §7-3 |
| 달력 | 월 그리드·일 상세가 **`MealLog` 에서 파생** · **기록 수정/삭제 S11c** | §7-5 |
| 분석 | **기간 선택**(4종 + 날짜 2칸) → 전 항목 재계산 · 막대 **가로 스크롤** · 막대 클릭 → 그날 달력 | §7-6 |
| 분석 | **부족 영양소 리포트**: `periodKey` 캐시 · **자동 생성 없음** · 기록 바뀌면 배지 · 사용자가 누를 때만 재생성 · `?` 도움말 | §7-6-1 |
| 분석 | **장보기 지출 내역**: 완료 시 목록 통째 저장 · 상세 시트 · **5건 페이징**(합계·건수는 구간 전체) | §7-6-2 |

#### 3. 구현할 때 반드시 지킬 5가지 — 전부 **실제로 틀렸던 것**들이다

1. **파생값은 저장하지 않는다.** 보유/부족·재료 총액·일별 합계·분석 통계는 전부 조회 시점 계산이다. 증분 갱신하면 되돌리는 경로가 빠진다 → [[derived-state-not-incremental]]. 데모에서 홈 910kcal / 달력 1,240kcal 로 **같은 날이 화면마다 달랐던** 것이 이 원인이었다.
2. **왕복·멱등이 완료 기준이다.** 장보기 체크 해제 → **단가까지** 이전 값 복원, 완료를 두 번 눌러도 같은 결과. 폐기→되돌리기→재폐기도 마찬가지.
3. **모르면 지어내지 않는다.** 단위 환산이 안 되는 재료는 금액에서 **빼고 그 사실을 적는다**. 가격 모르는 재료가 있으면 '1만원 이하' 필터에서 제외. LLM 이 재고에 없는 재료를 반환하면 그 요리를 **버린다**.
4. **낱말 목록은 한 곳에서만.** 나라·난이도를 등록 화면과 필터가 따로 들고 있으면 조용히 갈라져, 등록한 레시피가 어떤 조건으로도 안 걸린다.
5. **모바일은 360/390/412 세 폭**에서 검증 → [[mobile-viewport-checklist]]. 비율을 키우면 **그 아래가 접히는 선 밖으로 밀린다** — 뒤따르는 섹션 위치도 같이 잰다.

#### 4. UI 규약 (설계안 §11 에 전부 있음)

- **버튼 순서는 확정 → 취소**(저장/취소, 추가/취소, 기록 저장/취소…). 문구는 화면마다 다르되 순서는 전 화면 동일.
- **한 줄에 두 동작이면 작은 쪽을 먼저 가로챈다**(체크박스 = 토글, 나머지 = 상세). 보이는 크기는 두고 **히트영역만 44px**.
- `role="checkbox"` 요소는 **키보드를 직접 받아야 한다**(스페이스·엔터 → 클릭).
- **수치 옆에는 단위**. 안 먹은 끼니도 칼로리를 보여주되 `예정` 으로 구분.
- **접미 단위는 폭을 실측해 패딩을 채운다**(§7-7). CSS 고정값은 폴백으로 남긴다.
- 전역에 `[hidden]{display:none!important}` — UA 규칙은 `.feed{display:flex}` 에 밀린다.
- **삭제처럼 되돌릴 수 없는 동작은 두 번 묻는다.**

#### 5. 데모를 기준으로 삼는 법

데모(`docs/demo/themeal-demo.html`, 게시본 https://claude.ai/code/artifact/dd59200d-3c37-4b85-9210-94e1e75f1a3d)는 **흉내가 아니라 실제로 동작한다** — 원장에서 파생하고, 왕복하고, 멱등이다. 화면 문구·배치·상태 전이는 데모를 그대로 옮기면 된다. **구현이 데모와 다르게 동작하면 데모가 맞다고 보고** 설계 세션에 알려라(데모를 고쳐 맞춘다).

흉내만 내는 부분은 세 가지뿐이다: **AI 호출**(진행 단계·응답 표), **영상 재생**(색 배경 + 재생 버튼), **카메라**(색 배경).

#### 6. 남은 인프라 (아래 "인프라 세션 작업 큐" 참조)

nginx vhost 적용(사용자 sudo) · Gitea+자동배포 · JDK17/Android SDK(Phase 7) · 공용 AI 키 교체.

---

### ⬜ 구현 세션 → 설계 세션 질의 2건 (2026-09-11, Phase 1 구현 중 발견)

설계안에 규정이 없어 구현이 임시로 메운 부분이다. **설계안에 명문화해 주면 좋겠다** — 지금 동작은 그대로 두었으니 급하진 않다.

**1. 활동량 단계가 몇 개인가**
- Prisma `Profile.activityLevel` 과 API 계약은 **1~5**, 그런데 설계안 §7-7 과 데모 칩은 **4단계**뿐(거의 없음 1.2 / 가벼움 1.375 / 보통 1.55 / 많음 1.725).
- 구현은 5를 통용값 **1.9**(매우 많음)로 채웠다. 4단계로 확정하려면 데모·설계안을 그대로 두고 스키마만 1~4 로 좁히면 되고, 5단계로 갈 거면 **데모에 칩을 하나 더** 넣어야 한다.

**2. 그 날짜 이전에 체중 기록이 없을 때 권장 칼로리를 어떻게 하나**
- `GET /api/profile/target?date=` 는 "그 날짜 이전의 최신 체중"을 쓴다(§7-7). 그런데 **가입 이전 날짜**에는 그런 기록이 없다.
- 비워 두면 그 날짜들이 전부 `incomplete` 이 되어 **달력을 과거로 넘길 때 링이 죽는다.** 구현은 **가장 이른 실측 체중**으로 대신했다(지어낸 값은 아니다).
- 이 동작이 맞다면 §7-7 에 한 줄 적어 주면 되고, 다른 처리를 원하면 알려 달라.

**3. 영양소에 "모름"이 필요한가**
- 기록 시트에서 탄단지를 비우면 **0 으로 저장**된다(스키마가 non-null). 화면은 원래 "모름으로 남습니다"라고 안내했는데 사실과 달라 **"비워 두면 0 으로 기록됩니다"로 문구를 고쳤다**(REV-002 Medium).
- 설계 원칙은 "모르면 지어내지 않는다"인데, 0 으로 저장하면 **모르는 것과 진짜 0 이 구분되지 않는다**(합계에는 영향이 없지만 나중에 "이 기록은 영양정보가 없다"를 말할 수 없다).
- 구분이 필요하면 스키마를 nullable 로 바꿔야 한다(지금이 가장 싸다 — 데이터 0건). 불필요하면 지금 문구대로 두면 된다.

### ⬜ 구현 세션 → 설계 세션 반영 요청 3건 (2026-09-12, Phase 1·2 완료 시점)

구현이 확정했으니 **설계안에만 반영해 주면 되는** 것들이다. 동작은 이미 들어가 있다.

**4. `DELETE /api/meals/plans/:id` 가 §10 에 없다**
- QA LOW-4(계획만 세우고 안 먹은 날을 지울 방법이 없음)로 신설했다. 응답은 `{ day: DaySummaryDto }`.
- **먹은 기록은 살아남는다** — `MealLog.mealPlanId` 가 `onDelete: SetNull` 이라 계획을 지워도 그날 합계가 줄지 않는다(실측 확인). 이 성질을 §10 에 한 줄 적어 주면 좋겠다.

**5. §8 의 Claude CLI 호출이 `--permission-mode bypassPermissions` 로 적혀 있다 → `dontAsk` 로 바뀌었다**
- 이유·실측표는 [[claude-cli-read-scope]]. 요지: `bypassPermissions` 는 **경로 검사까지 꺼서** 프롬프트 인젝션이 `.env`·남의 쿠키를 읽을 수 있었다(카나리 파일로 실측 재현). `dontAsk` 는 비대화 모드에서 멈추지 않으면서 **cwd 밖 읽기를 거부**한다(`../`·심볼릭 링크 포함).
- 설계안에 적어야 할 성질 하나: **cwd 가 곧 권한 경계**다. 그래서 Phase 3 잡은 cwd 를 "그 잡이 읽어야 하는 디렉터리"로 좁혀야 하고, 사용자 디렉터리 전체를 주면 안 된다.
- `WebSearch`(§8-1 영양정보 조회)는 `dontAsk` 에서 기본 거부라 `--allowedTools WebSearch` 로 되살린다 — 설계안이 "웹검색 가능"이라고만 적어 두면 구현이 또 막힌다.

**6. 문자열 상한은 설계안 숫자 = 앱 상수 = DB 컬럼 폭, 셋이 같아야 한다**
- Phase 2 에서 제목 199자가 400 이 아니라 **500** 으로 떨어졌다 — Prisma MySQL 기본값이 `VARCHAR(191)` 인데 `TITLE_MAX=200` 이었다 → [[db-column-width-matches-validation]].
- 설계안이 새 문자열 필드에 상한을 정할 때 **그 숫자를 §6 데이터 모델에도 같이 적어** 주면 구현이 `@db.VarChar(n)` 를 빠뜨리지 않는다.

### 🔴 구현 세션 → 설계 세션: **데모에 산술 결함 1건** (2026-09-12, Phase 4 구현 중 발견)

`docs/demo/themeal-demo.html:2057` 의 장보기 가중평균이 **없는 돈을 만들어 낸다.**

```js
const merged = (p0 == null && up == null) ? null : ((p0 ?? up) * q0 + (up ?? p0) * qty) / newQ;
```

기존 재고의 단가를 **모르는**(`p0 == null`) 경우 `p0 ?? up` 가 구매 단가를 대신 넣어, **가격을 모르던 수량까지 구매 단가로 매긴다.**

- 계란 4개(가격 모름) + 10개 4,900원 구매 → 데모는 **490원/개 × 14개 = 6,860원**
- 실제로 쓴 돈은 4,900원뿐 → **1,960원이 허공에서 생긴다**

설계안 §7-3 은 이 경우를 명시하고 있다: *"한쪽 가격을 모르면 아는 쪽 단가로 전체를 매기지 않고 **아는 쪽 몫만 반영**한다."* 즉 `4,900 ÷ 14 = 350원/개` 가 맞다. (양쪽을 다 아는 경우의 예시 `4개 350 + 10개 490 → 450원/개` 는 데모도 맞게 나온다 — 그래서 눈에 안 띄었다.)

**구현은 설계안대로 했다.** CLAUDE.md 의 "구현이 데모와 다르면 데모가 맞다" 규칙에 해당하지만, **이번은 데모가 설계안과 어긋나고 산술적으로도 틀린 경우**라 예외로 판단했다. 데모 쪽을 고쳐 주면 둘이 다시 일치한다.

> 덧붙여, 데모 `invMatch` 는 **부분일치**로 재고를 찾는다. 표시(배지)에는 괜찮지만 **합치기(쓰기)에 부분일치를 쓰면 `대파` 구매가 `파` 재고에 합쳐져** 수량·단가가 조용히 망가지고 되돌릴 근거도 사라진다. 구현은 **쓰기만 정규화 이름 완전일치**로 좁혔다 — 데모도 같은 구분을 두면 좋겠다.

### ⬜ 구현 세션 → 설계 세션 반영 요청 4건 (2026-09-12, 실사용 피드백 1차)

사용자가 Phase 0~4 를 **실제로 써 보고** 낸 피드백을 반영하면서 설계안과 어긋난 것들이다.

**7. §10 에 없는 라우트 4개** — `PUT /api/meals/:id/rating`(§10 에 있는데 구현이 없어 신설) · `DELETE /api/shopping/:id`(장보기 취소) · `POST /api/shopping/:id/substitutes`(대체 재료 AI 제안) · `GET|POST|DELETE /api/profile/avatar`(프로필 사진)

**8. §7-7 의 나이 입력 방식이 피드백과 어긋난다** — 설계안은 "나이로 입력", 사용자는 **"생년월일을 고르면 나이 자동 계산(1970~2020)"** 을 요구했다. 구현은 피드백을 따랐다.

**9. 데모와 충돌 3곳(레시피)** — ①목록 기본값 **카드 → 타일**, 보기 **3종**(타일·카드·문구) ②상세 순서 **영상/영양/조리순서/재료/평점** ③상세의 분류 칩 줄 **삭제**(`분류 고치기`·`AI가 채운 값` 배지는 영양 블록 아래로 이동 — 이 둘은 없애면 분류가 빈 레시피가 추천에 영영 안 걸린다)

**10. 데모 S6d 차감 시트 — 평가 `나중에` 가 차감으로 이어지지 않는다** → Phase 4 에서 이미 올린 항목. 데모는 거기서 끊겨 차감 제안이 영영 안 뜬다.

> 모두 **실사용에서 나온 것이라 피드백을 우선**했다. 데모 갱신은 설계 세션 몫이다.

### 🔴 구현 세션 → 설계 세션: **기준 데모와 토큰 값이 갈라졌다** (2026-10-30, task-018)

[[task-018-contrast-tokens-app-wide]] 에서 **사용자 승인**(발화 `B안 + W1`)으로 디자인 토큰
네 값을 바꿨다. `globals.css` 머리말이 *"승인된 데모(`docs/demo/themeal-demo.html`)의 값을
그대로 옮긴다"* 고 적어 뒀으므로 **지금 두 파일이 갈라져 있다.**

| 토큰 | 기준 데모(옛 값) | `globals.css`(현재·승인됨) |
|---|---|---|
| 라이트 `--ink2` | `#5A6359` | **`#434942`** |
| 라이트 `--ink3` | `#8B948A` | **`#656e65`** |
| 라이트 `--warn` | `#C98A12` | **`#8f630d`** |
| 다크 `--ink3` | `#7E877D` | **`#8e968d`** |

**기준 데모에서 고칠 위치 — 실측했다(인계 과정에서 두 번 틀렸던 값이다)**
`themeal-demo.html` **5 · 7 · 20 · 28행**(3개 블록: `:root` / `@media dark` / `:root[data-theme="dark"]`).
⚠️ **대문자 표기**(`#8B948A`)라 **소문자로 grep 하면 0건이 나온다** — "값이 없다"로 오독하기 쉽다.
다크 블록이 **둘**이라 다크 `--ink3` 는 20·28 **두 곳**이다.

**왜 구현 세션이 고치지 않았나**: 기준 데모는 [[task-001-design-and-demo]] 에서 사용자가
승인한 **화면 합의 정본**이라 승인 절차 밖에서 덮어쓸 수 없다. 또 그 파일은 원격 폰트를
참조해 현행 데모 lint 를 통과하지 못하므로 수정이 곧 재검토를 부른다.

**설계 세션이 할 일**: 위 4값을 기준 데모에 반영하고 재게시할지 판단한다. 반영하면
`globals.css` 머리말의 "갈라져 있다" 단락도 함께 정리해야 한다(그 수정은 구현 세션 몫).
**근거 데모**: `docs/demo/task-018-contrast-tokens-v1.html`(v1, 2026-10-30 승인,
`sha256: e50c6c5c1bca…`) — 전/후 대비값과 선택 근거가 전부 들어 있다.

### 설계 세션이 알아 둘 것

- **데모는 흉내가 아니라 실제로 동작해야 한다**(사용자 합의 기준). 새 화면을 얹을 때 기존 고정 숫자가 남아 있으면 [[derived-state-not-incremental]] 결함이 그대로 재현된다 — 파생값은 전량 재계산.
- **모바일은 360/390/412 세 폭에서 검증**한다(앱 WebView 는 ≈390px) → [[mobile-viewport-checklist]]
- 설계안을 고치면 **Phase 로드맵(§15)의 해당 Phase 범위**도 같이 갱신해야 구현 세션이 범위를 안다.
- **Phase 0 은 이미 구현 완료**다(pm2 `themeal` 로 3009 가동 중). 설계가 바뀌면 **이미 만들어진 것과의 차이**를 명시해 주면 구현 세션이 반영한다 — 특히 `prisma/schema.prisma`(17테이블 적용 완료, 데이터 0건이라 지금이 바꾸기 가장 싼 시점).

## 인프라 세션 작업 큐

> 충돌 방지 규칙: NFS에는 잠금이 없다. **같은 파일을 두 세션이 동시에 쓰지 않는 것**이 유일한 안전장치다.
> 상대 세션에 급히 알릴 일은 파일 대신 세션 메시지를 쓴다(`ListAgents`로 이름 확인 후 `SendMessage`).

### 대기 중인 조작

### 0. ⚠️ `meal.미라클펭귄.com` 이 **관리 패널 + Authelia 로그인**으로 튕긴다 — 원인 규명 완료 (2026-09-12)

사용자가 구현 확인차 접속했다가 `auth.미라클펭귄.com/?rd=…` OTP 화면을 봤다. **TheMeal 이 OTP 를 구현한 것이 아니다 — 요청이 TheMeal 에 닿지도 못했다.**

**연쇄 (라이브 재현 완료)**
1. DNS 가 와일드카드라 `meal.미라클펭귄.com` → `125.177.194.26` 으로 **도달은 한다**
2. 그런데 `meal` **vhost 가 아직 설치돼 있지 않다**(아래 1번, Phase 0 부터 sudo 대기)
3. 그리고 **443 에 `default_server` 가 없다** → nginx 는 "설정 순서상 첫 번째 443 블록"으로 보낸다
4. 그게 하필 `admin.미라클펭귄.com.conf`(Portainer·Grafana)이고, 루트가 `return 302 /grafana/` 다
5. admin 은 `snippets/authelia-auth.conf` 를 include → `auth_request` 401
6. → `error_page 401 =302 https://auth.미라클펭귄.com/?rd=$target_url` = **스크린샷 그 화면**

```
$ curl -sI --resolve meal…:443:127.0.0.1 https://meal…/
HTTP/1.1 302 → Location: https://meal…/grafana/          # ← admin vhost 가 받았다는 증거
$ curl -sI … https://meal…/grafana/
HTTP/1.1 302 → Location: https://auth…/?rd=https://meal…/grafana/
```

**Authelia 적용 범위 실측**: `admin` · `api` · `git` **3곳뿐**. 프로젝트 앱(bjj·career·climb·coin·stock·thinker·voice)은 **한 곳도 안 걸려 있다.** TheMeal 도 마찬가지이며, 우리가 준비한 vhost 에 Authelia include 는 **없다**(확인함).

**문서 정정 완료**(HOME-SERVER_CONFIG): "모든 웹 서비스 TOTP 2FA 통합"·"모든 서비스에 2FA 적용"·"모든 `*.미라클펭귄.com` 도메인에 TOTP 강제" 를 전부 **관리 도구 전용**으로 고쳤고, Authelia `configuration.yml` 의 와일드카드 규칙 `*.xn--…: two_factor` 를 `admin`·`api`·`git` 명시로 바꿨다. **프로젝트 앱 vhost 에 `authelia-auth.conf` 를 include 하지 말 것**을 문서에 못 박았다.

> ⚠️ **저장소만 고쳤고 운영에는 아직 반영 안 됨**(`/opt/authelia/config/configuration.yml` 은 sudo 필요). 반영 전까지도 **앱 동작은 그대로다** — nginx 가 앱에 `auth_request` 를 안 걸기 때문. 반영은 아래 3번.

---

### 1. nginx vhost 적용 — ✅ **완료**(2026-09-12, 사용자가 sudo 실행)

적용 후 실측: `https://meal.…/` → `307 → /home` (`X-Powered-By: Next.js`), `/api/health` → `ok`, degraded 0.
구현 세션이 이어서 `.env` `OAUTH_CALLBACK_BASE` 를 `https://meal.xn--lh0b87pnudm10a4vd.com` 로 바꾸고 `sync-local.sh` + `pm2 restart` 로 반영했다 — **`pm2 reload --update-env` 만으로는 안 바뀐다**(당시엔 앱이 미러에서 돌아 NFS `.env` 를 안 봤다). ⚠️ *이 설명은 2026-09-21 blue/green 전환 **이전** 기준이다 — 지금 운영 `.env` 는 `apps/themeal/shared/.env` 이고 재배포로도 안 바뀐다(2026-10-31 실측 정정).*

#### 1-a. ⬜ **사용자 작업: 구글 클라우드 콘솔에 리디렉션 URI 등록**

```
https://meal.xn--lh0b87pnudm10a4vd.com/api/auth/google/callback
```

한글 도메인은 등록할 수 없다 — **퓨니코드로 넣어야 한다.** 등록 전에는 구글 로그인이 `redirect_uri_mismatch` 로 떨어진다.

<details><summary>이전 내용(참고)</summary>

**(원래 대기 항목)**
설정 파일은 저장소에 있음: `docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf` (modsecurity id `9001009`, 충돌 없음 확인 완료)

```bash
sudo cp docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf /etc/nginx/sites-available/ && sudo ln -sf /etc/nginx/sites-available/meal.xn--lh0b87pnudm10a4vd.com.conf /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

**적용 후 반드시**:
1. `.env` 의 `OAUTH_CALLBACK_BASE` 를 `https://meal.미라클펭귄.com` 으로 변경
2. `pm2 reload themeal --update-env` (env 를 다시 읽어야 반영된다)
3. 실기기에서 `https://meal.미라클펭귄.com` → Google 로그인 → 하단 탭 5개 이동 확인. **첫 로그인은 초대코드가 필요하다**(`.env` 의 `SIGNUP_INVITE_CODE`). 첫 사용자가 OWNER 가 된다(현재 DB 사용자 0명).
4. 구현 세션에 알릴 것 — 이 시점에 Phase 0 완료 기준이 전부 충족된다.

</details>

### 1-b. 443 catch-all 추가 — ⬜ 대기 · **sudo 필요** (위 0번 재발 방지)

vhost 를 안 만든 도메인이 `admin` 으로 흘러드는 구조 자체를 막는다. 파일은 준비돼 있다:
`HOME-SERVER_CONFIG/servers/linux/nginx/default-443-catchall.conf`

```bash
sudo cp ~/NFS/homes/brownjeon/project/HOME-SERVER_CONFIG/servers/linux/nginx/default-443-catchall.conf /etc/nginx/sites-available/
sudo ln -sfn /etc/nginx/sites-available/default-443-catchall.conf /etc/nginx/sites-enabled/000-default-443-catchall.conf
sudo nginx -t && sudo systemctl reload nginx
```

### 1-c. Authelia 와일드카드 규칙 제거 반영 — ⬜ 대기 · **sudo 필요** (선택, 급하지 않음)

저장소 사본은 이미 고쳤다. 운영에 반영하려면:

```bash
sudo cp ~/NFS/homes/brownjeon/project/HOME-SERVER_CONFIG/servers/linux/authelia/configuration.yml /opt/authelia/config/configuration.yml
sudo docker restart authelia
```

반영하지 않아도 **앱 동작은 달라지지 않는다**(nginx 가 앱에 `auth_request` 를 안 건다). 반영하면 "누군가 스니펫을 잘못 include 해도 앱에 OTP 가 켜지지 않는다"는 보장이 하나 더 생긴다.

### 2. Gitea `project_TheMeal` + 자동배포 — ⬜ Phase 0 막바지
- Gitea에서 저장소 생성(웹 UI, 사용자)
- `git init` + 첫 커밋 + push — **`.env`·`files/`가 커밋되지 않는지 확인**(`.gitignore` 이미 설정됨)
- `~/.local/webhook-deploy/deploy-themeal.sh` 작성(`deploy-bjj.sh` 기준) + `server.js`의 `REPOS`에 `'project_TheMeal'` 추가 후 `pm2 reload webhook-deploy`
- webhook 등록 시 Secret 칸 = `~/.local/webhook-deploy/.secret` 파일 값
- 참고: 이 서버 `~/.git-credentials`에 gitea 항목이 없어 push 자격 설정이 필요할 수 있음

### 3. pm2 등록·자동기동 — ✅ **완료**(2026-09-11, 구현 세션이 처리)
`pm2 start ecosystem.config.js` → 동작 확인 → `pm2 save` 까지 끝났다. pm2 id 15 `themeal`, 3009 에서 온라인. **다시 등록하지 마라**(중복 기동).

### 4. JDK 17 + Android SDK — ⬜ Phase 7 전까지
서버 설치(sudo, ~2GB) vs PC Android Studio 중 결정. 현재 서버는 JDK 11만 있어 Capacitor 7 빌드 불가.

### 5. 노출된 공용 AI 키 교체 — ⬜ 보류(급하지 않음) · **참고: Phase 0 감사에서 같은 키가 `.env.example` 에서도 발견돼 제거했다**
`mk_Fng…j2E`가 VoiceVault·bjj 공유이며 대화에 노출됨. **두 서비스는 그 키로 정상 동작 중이므로 서두르지 말 것.**
반드시 순서 지킬 것: 새 키 발급 → 각 `.env` 교체 → `pm2 reload` → **실제 AI 기능 1회 호출 확인** → 그때 옛 키 비활성화.
(`DELETE`는 삭제가 아니라 비활성화이고 캐시가 없어 **즉시 401**, 재활성화 API 없음. 평문 키는 발급 순간에만 보임.)

### 완료된 조작

- ✅ **NAS MariaDB** `themeal` DB·계정 (2026-09-10) — MariaDB 10.11.11 @ `brownjeon_nas`, `themeal@'%'`, utf8mb4, 권한 왕복 검증. NAS 비밀번호 정책상 특수문자 필수(`-_.` 사용, URL 인코딩 불필요)
- ✅ **Google OAuth 클라이언트** (2026-09-10) — `.env` 반영, 리디렉션 URI 2개
- ✅ **home-m4-api themeal 전용 키** (2026-09-10) — `/v1/chat` 2.0초 정상 응답 검증. 헤더는 `X-API-Key`
- ✅ **`.env` 생성**(600, git 제외) + `files/themeal/{tmp,users}` 생성
- ✅ DNS·TLS는 원래 준비돼 있었음(와일드카드 인증서 2026-11-15까지)

### 구현 세션 → 인프라 세션 요청

<!-- 구현 세션이 여기에 추가. 처리 후 인프라 세션이 위 "완료된 조작"으로 옮긴다. -->

- (없음)

### ⬜ 구현 세션 → 설계 세션: Phase 5 착수 중 발견한 데모↔설계안 불일치 (2026-09-12)

designer 가 데모 JS 를 실제로 읽고 대조해 7건을 찾았다(전문은 [[task-010-design-guide]] §8).
**전부 데모를 채택해 구현했다**(CLAUDE.md 원칙). 설계안 쪽을 맞추는 것은 설계 세션 몫이다.

특히 셋:

1. **S8 추천 허브 항목 순서** — 데모는 `오늘 뭐먹지 → 즐겨찾기 → 식단 계획표` 인데
   설계안 §11 화면표는 `오늘뭐먹지 / 식단계획표 / 즐겨찾기` 로 적혀 있다. §11 을 데모에 맞출 것.
2. **데모의 임박 칩 배지 결함** — 냉장고 털기 재료 칩이 `soon && !on` 일 때만 D-day 를 붙이는데,
   **기본이 전체 선택**이라 첫 진입에서 임박 배지가 **하나도 안 보인다.** 구현은 항상 표시로
   고쳤다 — 데모도 같이 고쳐야 둘이 어긋나지 않는다.
3. **`bjj-trainning/web/src/components/SwipeCardDeck.jsx` 의 힌트 문구가 자기 동작과 반대**
   (`← 이전 … 다음 →` 인데 코드는 `dx<0 → index++`). 데모는 이미 바로잡혀 있다 — 원본을
   그대로 베끼면 퇴행하므로 이식 가이드에 못박았다. bjj 프로젝트 쪽 결함으로 별도 통지 필요.

기존 큐(데모 가중평균 산술 결함 · `invMatch` 부분일치)와 함께 처리하면 된다.

### ⬜ 데모 결함 추가 — 홈 '유통기한 임박'만 D-6 (2026-09-12, Phase 5 구현 중)

데모 안에서 '임박' 기준이 **두 가지**다: 홈 `renderHomeExp`(2734행)는 `dday <= 6`, 분석
`an-soon`(2812행)과 행 경고색 `ddayTone` 은 `<= 3`. 설계안 §7-4-2(냉장고 털기)도 D-3 이다.

구현은 **D-3 하나로** 통일했다(`fridgeView.EXPIRING_MAX_DDAY`). 같은 낱말이 화면마다 다른
재료를 가리키면 안 되기 때문이다. **데모 2734행의 `<=6` 을 `<=3` 으로 고쳐야** 둘이 맞는다.

### ✅ Ollama `keep_alive` — 적용 완료 (2026-09-13, 사용자 조치)

**증상**: TheMeal 추천이 504 로 죽어 데드라인을 55→150→180초로 올려도 실패했다. 응답 토큰
2개짜리 프롬프트로 재 보니 **147.7초**, 곧바로 재요청은 **0.18초** — 느린 것은 생성이 아니라
**모델 적재**였다. Ollama 기본 `keep_alive` 가 **5분**이라 그 뒤 처음 부르는 사람이 전부 뒤집어썼다.
게이트웨이(`home-m4-api/app/ollama_client.py`)는 `keep_alive` 를 **한 번도 보내지 않는다**(확인).

**조치**(사용자가 m4-api-server 에서 직접):
```
launchctl setenv OLLAMA_KEEP_ALIVE "8h"
pkill -f 'Ollama.app'; pkill -x ollama
OLLAMA_KEEP_ALIVE=8h nohup ollama serve > ~/ollama.log 2>&1 &
```
**검증**: 적재 08:52:37 → `expires_at` **16:52:37**(정확히 8시간). 게이트웨이 `/v1/chat` 1.18초.

**⚠️ 남은 문제 두 가지 — 아직 안 끝났다**

1. **재부팅하면 Ollama 가 안 올라온다.** 메뉴바 앱을 죽이고 터미널에서 `nohup` 으로 띄운
   상태다. 부팅 자동 시작이 사라졌다.
2. **11434 가 LAN 에 노출되지 않는다.** 메뉴바 앱은 `0.0.0.0`, 맨손 `ollama serve` 는
   `127.0.0.1` 이 기본이다. 보안상으로는 **더 낫고** TheMeal 은 게이트웨이(8000) 경유라 무관하지만,
   다른 기기가 11434 를 직접 부르고 있었다면 끊긴다.

**영구 해법(권장)**: `home-m4-api` 의 `/api/chat`·`/api/generate` 페이로드에 `"keep_alive"` 를
넣는다. 그러면 **요청마다 수명이 갱신**되므로 Ollama 를 원래 메뉴바 앱으로 되돌려도(= 부팅
자동 시작·기존 바인딩 복구) 효과가 유지되고, 환경변수가 어느 launchd 도메인에 걸렸는지
신경 쓸 필요가 없어진다. → **home-m4-api 프로젝트 작업으로 이관.**

**부수 정정**: 147.7초는 *모든* 콜드 스타트가 아니라 **파일 캐시까지 식었을 때**의 값이다.
막 내려간 직후 재적재는 1.6초였다(같은 모델·같은 요청). 아침 첫 사용이 전자에 해당한다.

### ⛔ Claude CLI 인증 만료 — **사용자 조치 필요** (2026-09-13 발견, 미해결)

Phase 6 착수 전 Leader 실측에서 잡았다. 비전 호출이 8.2초 만에 조용히 실패(`exit=1`, stderr 없음)
해서 CLI 를 직접 돌려 보니:

```
Failed to authenticate: OAuth session expired and could not be refreshed
```

`src/lib/ai/claudeCli.ts:264` 가 **일부러 `ANTHROPIC_API_KEY` 를 환경에서 지워** CLI 가 구독
인증(OAuth)만 쓰게 한다. 즉 **폴백이 없고, 세션이 만료되면 그 경로 전체가 멈춘다.**

**지금 깨져 있는 것 — Phase 6 신규 기능만이 아니다**

| 기능 | 경유 | Phase |
|------|------|-------|
| URL 레시피 등록의 **분석 단계** | `ingest/analyze.ts` → `visionClient` | 3 (배포됨) |
| **바코드** 제품 조회 | `ingest/barcode.ts` → WebSearch | 3 (배포됨) |
| 사진 칼로리 / 영양 웹검색 | `visionClient` / WebSearch | 6 (제작 중) |

**home-m4-api(Ollama) 경로는 영향 없다** — 추천 3종·영양 리포트·레시피 텍스트 생성은 정상.

**조치(사용자만 가능 — 대화형 로그인)**: 서버(`home-dev-x600`)에서
```
claude          # 대화형으로 실행해 로그인 안내를 따른다
# 또는
claude /login
```
로그인 후 확인:
```
cd <DATA_ROOT 안 아무 디렉터리> && echo "1+1은?" | claude --print --permission-mode dontAsk --tools ''
```
`2` 가 나오면 복구된 것이다.

> **재발 방지 제안**: 구독 세션은 만료된다. `/api/health` 에 Claude CLI 인증 상태를 함께 싣거나,
> 인제스트 잡이 인증 오류로 실패했을 때 **사용자에게 보이는 문구를 "인증 만료"로 구분**하면
> 다음엔 "레시피 등록이 안 된다"로 헤매지 않는다. → Phase 6 서버 담당에게 문구 분리를 지시했다.

### ⛔ Capacitor 빌드에 **JDK 21** 이 필요하다 — 사용자 조치 (2026-09-13)

설계안 §12 는 *"Capacitor 7 은 JDK 17+ 필요"* 라고 적었는데 **실측에서 틀렸다.**
사용자가 JDK 17 을 설치해 준 뒤 `./gradlew assembleDebug` 를 돌리니:

```
Cannot find a Java installation ... matching this tasks requirements: {languageVersion=21}
```

출처를 따라가 보니 **`@capacitor/android` 모듈 자체**가 선언한다:
`node_modules/@capacitor/android/capacitor/build.gradle:67` → `JavaVersion.VERSION_21`.
우리 `android/` 설정이 아니라 **플러그인 쪽 요구**라, 내려서 맞출 수 있는 값이 아니다
(맞추려면 Capacitor 모듈을 고쳐야 하고 그건 다음 설치에서 되돌아간다).

**조치**: `sudo apt install openjdk-21-jdk` (apt 후보 `21.0.12+8-1~22.04` 확인)

→ 설치되면 Leader 가 `JAVA_HOME` 을 21 로 잡고 이어서 빌드한다. **여기까지는 이미 끝났다**:
JDK 17 설치 · Android SDK(458MB, `~/.node-local/android-sdk`, platform 35 · build-tools 35) ·
Capacitor 10개 패키지 · `capacitor.config.ts` · `npx cap add android` · **딥링크
`themeal://` intent-filter + 카메라 권한** · `android/` 를 NFS 에 보존 + `sync-local.sh` 연동.

> 설계안 §12 의 "JDK 17+" 를 **"JDK 21"** 로 고쳐야 한다 → 설계 세션.


---

## 🔴 사용자 작업 — Gitea 저장소 + webhook (자동배포 마지막 한 칸, 2026-09-13)

**서버 쪽은 전부 끝났다.** 남은 것은 **Gitea 토큰이 필요한 두 가지**뿐이다.

| 완료 | 항목 |
|---|---|
| OK | `git init` + 초기 커밋(552파일, `main`) — **`.env`·시크릿 7종 미포함 확인** |
| OK | `deploy-themeal.sh` 작성(미러 빌드·테스트 게이트·health) |
| OK | `server.js` 의 `REPOS` 에 `project_TheMeal` 추가 · receiver 재시작 |
| OK | 서명된 push 이벤트로 **체인 실호출 검증**(200 -> 스크립트 실행 -> 로그 기록) |
| 대기 | **Gitea 저장소 `project_TheMeal` 생성** <- 토큰 필요 |
| 대기 | **webhook 등록 + Actions 비활성화** <- 토큰 필요 |
| 대기 | `git remote add origin` + 첫 push |

### 사용자가 실행할 것

`<TOKEN>` 에 **write:repository 권한 PAT** 를 넣는다(Gitea -> 설정 -> 애플리케이션 -> 토큰 생성).

```bash
TOKEN=<여기에_PAT>
SECRET=$(cat /home/brownjeon/.local/webhook-deploy/.secret)
G=http://192.168.219.154:3000/api/v1

# 1) 저장소 생성 (비공개)
curl -sS -X POST -u "brownjeon:$TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"project_TheMeal","private":true,"auto_init":false}' $G/user/repos

# 2) webhook 등록
curl -sS -X POST -u "brownjeon:$TOKEN" -H "Content-Type: application/json" \
  -d "{\"type\":\"gitea\",\"config\":{\"url\":\"http://125.177.194.26:9999/deploy/project_TheMeal\",\"content_type\":\"json\",\"secret\":\"$SECRET\",\"http_method\":\"POST\"},\"events\":[\"push\"],\"branch_filter\":\"main\",\"active\":true}" \
  $G/repos/brownjeon/project_TheMeal/hooks

# 3) Actions 비활성화 (빨간 X UI 방지)
curl -sS -X PATCH -u "brownjeon:$TOKEN" -H "Content-Type: application/json" \
  -d '{"has_actions":false}' $G/repos/brownjeon/project_TheMeal

# 4) 첫 push
cd /home/brownjeon/NFS/homes/brownjeon/project/TheMeal
git remote add origin http://brownjeon:$TOKEN@192.168.219.154:3000/brownjeon/project_TheMeal.git
git push -u origin main
```

**토큰을 알려주면 1~4 를 대신 실행할 수 있다.** 다만 토큰은 채팅에 남으므로, 쓰고 나서
Gitea 에서 **폐기(revoke)** 하는 편이 낫다.

### 검증 방법
`git push` 후 `tail -f /home/brownjeon/.local/webhook-deploy/logs/project_TheMeal.log` -
`>>> OK` 로 끝나면 성공이다. 지금은 원격이 없어 `git fetch origin` 에서 `exit=128` 로 멈춘다
(그것이 현재 로그의 마지막 줄이고, **정상적인 실패**다).

### 주의 — push 전에 알아 둘 것
배포 스크립트는 원격 기준으로 작업트리를 되돌리고 추적되지 않는 파일을 청소한다.
`.env`·`node_modules`·`.next`·android 빌드 산출물은 예외로 보존하지만, **NFS 작업트리에
커밋되지 않은 변경이 있으면 날아간다.** 배포는 커밋된 것만 반영한다는 뜻이다.
