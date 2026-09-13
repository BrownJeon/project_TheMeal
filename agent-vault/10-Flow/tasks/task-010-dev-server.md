---
task_id: task-010
title: "Phase 5 서버측 구현 기록 — 추천 3종 · 카드→레시피 · 영상 찾기 · 계획 일괄 저장"
status: done
role: developer(server)
related_tasks:
  - task-010-phase5-recommend
  - task-006-phase3-url-ingest
  - task-007-phase4-fridge-shopping
tags:
  - type/note
  - domain/recommend
aliases:
  - Phase5 서버
created: 2026-09-12
updated: 2026-09-12
---

# Phase 5 서버측 구현 기록

작업지시서: [[task-010-phase5-recommend]] · 화면(React)은 **다른 developer** 담당이라 손대지 않았다
(`src/components/**`·`src/app/(app)/**` 무수정).

## 만든 파일과 하는 일

### 계약 (단독 소유)
| 파일 | 하는 일 |
|------|---------|
| `src/types/api.ts` | Phase 5 절 추가. `RecommendCardDto`·`RecommendIngredientDto`·`RecommendTodayInput`·`RecommendCardsDto`·`RecommendFridgeInput/Dto`·`RecommendPlanInput/Dto/CellDto`·`RecipeFromCardInput`·`MealPlanBulkInput/CellInput/Dto`·`VideoSearchInput/Dto/VideoCandidateDto`. `Cuisine` 을 `taxonomy.ts` 에서 **type-only 재수출**(목록을 두 벌 적지 않으려고) |

### 프롬프트 모듈 (스키마 + 프롬프트 + 검사가 한 파일)
| 파일 | 하는 일 |
|------|---------|
| `src/lib/ai/prompts/recommendCards.ts` | 카드 덱 스키마 하나를 **두 모드가 공유**(today/fridge). 다른 것은 방향 지시문뿐 |
| `src/lib/ai/prompts/mealPlan.ts` | 계획표 초안. **날짜가 아니라 `dayIndex`** 를 받는다(모델이 날짜를 반드시 틀린다) |
| `src/lib/ai/prompts/recipeFromCard.ts` | 카드 → 전체 레시피. **`RECIPE_DRAFT_SCHEMA` 를 그대로 재사용**해 저장 코드를 한 벌로 유지 |

### 판정·정렬 (순수 함수 — 라우트에 넣지 않았다)
| 파일 | 하는 일 |
|------|---------|
| `src/lib/recommend/cards.ts` | LLM 응답 정규화 · 카드 조립(보유/부족·재료비·임박) · '오늘 뭐먹지' 조건 재검사 · 정렬 · `parseTodayInput` |
| `src/lib/recommend/fridge.ts` | **2차 검증**(`verifyDishesAgainstStock`) · 재고 인덱스 조립 · 임박 우선 정렬 · `parseFridgeItemIds` |
| `src/lib/recommend/plan.ts` | 기간 14일 클램프 · 끼니 검증 · 초안 정규화 · 일괄 저장 셀 검증 |
| `src/lib/recommend/http.ts` | 동기 경로 **전체 데드라인 55초** + 오류→HTTP 매핑(라우트 6개 공용) |

### 조립 (DB + LLM)
| 파일 | 하는 일 |
|------|---------|
| `src/lib/recommend/service.ts` | `recommendToday`·`recommendFridge`·`recommendPlan` |
| `src/lib/recommend/fromCard.ts` | 카드 검증 → 전체 레시피 생성 → `createRecipeFromDraft` 저장 |
| `src/lib/recommend/bulk.ts` | 계획표 일괄 저장(한 트랜잭션·멱등) |
| `src/lib/recommend/videoSearch.ts` | yt-dlp 검색 래퍼 + `IngestError` → HTTP 상태 변환 |
| `src/lib/ingest/ytdlp.ts` | **검색 함수만 추가**(`normalizeSearchKeyword`·`buildSearchQuery`·`buildSearchArgs`·`toSearchHit`·`searchVideos`). 기존 시그니처 무수정 |

### 라우트 (전부 `auth()` + 소유자 조건이 쿼리 안에)
`POST /api/recommend/{today,fridge,plan}` · `POST /api/recipes/from-card` ·
`POST /api/recipes/video-search` · `POST /api/meals/plans/bulk`

## 계약에서 벗어난 부분과 그 이유 (Leader 확인 필요)

1. **`RecommendPlanDto` 에 `startDate`·`endDate`·`clamped` 3칸을 더했다.**
   서버가 기간을 14일로 자르는데 응답에 자른 결과가 없으면 화면은 사용자가 고른 기간이
   저장된 줄 안다. 조용히 자르는 것이 가장 나쁜 선택이라 판단했다.

2. **`/api/meals/plans/bulk` 는 "이미 먹은 칸"을 지우지 않는다.** ← **가장 중요한 이탈**
   지시서는 "그 범위의 기존 `MealPlan` 을 지우고 새로 넣어라"였지만, `eaten:true` 인 계획에는
   `MealLog` 가 매달려 있다(`meals/day.updateMealPlan` 불변식). 그걸 지우면 스키마가
   `MealLog.mealPlanId` 를 `SetNull` 로 두므로 **기록만 붕 뜨고**, 새 계획이 `eaten:false` 로
   들어와 `getDaySummary` 가 그날을 **두 번 센다**(먹은 기록 + 예정 칼로리). 그래서 그
   날짜·그 끼니는 통째로 건너뛰고 `keptEaten` 으로 몇 칸을 건너뛰었는지 돌려준다.
   멱등성은 그대로다(안 먹은 계획은 전부 지우고 새로 넣는다).

3. **`MealPlanBulkInput/Dto` 는 지시서에 모양이 없어 내가 정했다**(`startDate`·`endDate`·
   `slots`·`cells[]` → `saved`·`removed`·`keptEaten`·`plans[]`). 화면 담당이 이 모양을 본다.

4. **냉장고 털기의 `requested` 는 서버가 8로 정한다.** 사용자가 장수를 고르지 않는 화면이라
   공용 DTO 의 `requested`/`short` 를 채울 값이 없었다. `dropped` 가 이 화면의 진짜 신호다.

5. **`short` 일 때의 안내는 DTO 가 아니라 봉투 `message` 로 보낸다.** 계약의 DTO 를 늘리지
   않으려고 이미 있는 `{success,data,message}` 칸을 썼다.

## 프롬프트가 요구하는 JSON

```jsonc
// recommendCards (today · fridge 공용)
{ "dishes": [ {
  "name": "두부김치", "cuisine": "한식|일식|양식|중식|동남아|기타",
  "difficulty": "EASY|NORMAL|HARD",
  "cookTimeMin": 15,        // integer|null
  "calories": 420,          // integer|null
  "summary": "80자 이내 한 줄",
  "ingredients": [ { "name": "두부", "amount": 1, "unit": "모" } ],  // unit 은 taxonomy.UNITS 닫힌 enum|null
  "steps": ["3~6줄", "요약", "만"]
} ] }

// mealPlan — **날짜를 쓰지 않는다**
{ "days": [ { "dayIndex": 1, "cells": [ { "slot": "BREAKFAST", "name": "토스트", "calories": 320 } ] } ] }

// recipeFromCard — 인제스트와 **같은** RECIPE_DRAFT_SCHEMA
```
세 프롬프트 모두 `withJsonOnly` 로 "응답은 JSON 객체 하나뿐" 지시문 + 스키마를 싣고,
system 이 첫 번째이며 하나뿐이다(`llmClient.assertSystemFirst` 가 런타임에 또 막는다).
재고 이름·레시피 제목·제외 목록·카드 본문은 전부 `sealUntrusted` 로 봉인했다.

**`extraCheck` 에는 "빈 응답"만 넣었다.** 거기 걸리면 재시도 → 재시도도 실패 시 `runJsonWithRetry`
가 **던져서 카드가 0개**가 된다. 냉장고 털기의 "목록 밖 재료 금지"를 여기 넣으면 멀쩡한 요리
3개까지 함께 잃으므로, 그 검증은 순수 함수(폐기)로만 한다.

## 테스트로 고정한 것

`src/lib/recommend/__tests__/{recommend,plan,videoSearch}.test.ts` (신규 40개) +
`src/lib/ai/__tests__/aiContracts.test.ts` (추가 9개). **LLM·DB 없이 돈다.**

- **지어낸 재료가 섞인 가짜 LLM 응답 → 카드 0개**(Phase 5 완료 기준, 3케이스: 지어냄/혼합/빈 재고)
- 부분 일치는 `match.ts` 규칙 그대로(`찌개용두부` ← `두부`)
- 임박(D-3) 재료 → `expiringUsed`, 정렬은 임박 많은 순 → 시간 짧은 순 → 시간 모름은 맨 뒤
- 보유/부족은 LLM 이 아니라 재고 인덱스로 다시 센다 / 가격을 하나도 모르면 `0` 이 아니라 `null`
- 조건 재검사: **모르는 값(null)은 조건을 걸었을 때 탈락**(모르면서 짧다/싸다고 하지 않는다)
- 기간 14일 클램프 · 끼니 빈 배열 400 · 표에 구멍을 내지 않음 · 저장 입력은 범위 밖이면 400
- **`buildSearchArgs`: `-J` 없음 · 검색 URL 이 마지막 인자 · 셸 메타문자가 한 원소로 남음**

## 트러블슈팅 · 실측

- **`-J` 금지를 검색에도 적용했고 실측으로 확인했다.** Phase 3 사고(652KB → 256KB 캡 → 파싱
  실패 → "주소를 확인해 주세요")를 검색에서 다시 내지 않으려고 `--print '%(.{...})j'` +
  `--flat-playlist` 를 썼다. 실측(2026-09-12, yt-dlp 2026.08.19): **5건 2,071바이트 · 2.1초**.
  결과 없음은 **1.2초 · 빈 배열**(예외 아님). `RunResult.truncated` 가 서면 예외를 던진다.
- **`--flat-playlist` 모드에서는 `thumbnail` 이 아예 오지 않는다**(실측). 그래서 `id` 로
  `https://i.ytimg.com/vi/<id>/hqdefault.jpg` 를 만들어 채운다 — 안 그러면 후보 카드가 전부
  회색 칸이라 무엇을 고를지 알 수 없다.
- **`--no-playlist` 를 검색에 붙이면 안 된다.** 그건 "플레이리스트 URL 이면 그 안의 영상
  하나만"이라는 뜻인데 **검색 결과 자체가 플레이리스트**다. `COMMON_ARGS` 를 그대로 쓰지 않고
  검색 전용 인자를 따로 만든 이유다.
- **템플릿 리터럴 안에 백틱을 쓰면 TS1005 로 빌드가 깨진다.** 프롬프트 본문에 ``` `대파` ```
  를 적었다가 문자열이 조기 종료됐다. 프롬프트 안의 강조는 큰따옴표로 쓴다.
- **`node --import tsx` 로 돌리는 단발 스크립트는 top-level await 을 못 쓴다**(cjs 변환).
  `async function main(){} void main()` 으로 감싼다.

## 화면 담당이 알아야 할 것

1. **모두 `POST` 다**(GET 아님). 외부 LLM·프로세스를 실행하므로 프록시가 미리 가져가는
   경로에 두지 않았다.
2. **동기 호출이고 서버 상한은 55초다.** 로딩 상태와 **취소(`AbortController`)** 를 화면이
   반드시 가져야 한다. 실측 예상: 추천 카드 10~40초, 카드→레시피 10~40초, 영상 찾기 **2초**.
3. **오류는 전부 `{success:false, message}` 한국어 한 줄**이고 상태 코드로 성격이 갈린다:
   - `400` 입력이 잘못됐다(고쳐서 다시) · `401` 로그인 필요 · `404` 대상 없음(남의 것 포함)
   - `502` AI 게이트웨이·yt-dlp 실패(그대로 재시도할 만하다)
   - `504` 우리 시간 예산 초과 → *"시간이 너무 오래 걸려 중단했습니다. 조건을 좁히거나 카드
     수를 줄여 다시 시도해 주세요."*
4. **성공(200)인데 `message` 가 오는 경우가 있다** — 그대로 띄우면 된다:
   - today: 조건에 맞는 것이 요청보다 적을 때(`short:true`)
   - fridge: `dropped>0` 일 때 "N개는 재고에 없는 재료를 써서 제외했습니다"
   - plan: 기간을 잘랐을 때 / 못 채운 칸이 있을 때
   - bulk: "N칸을 저장했습니다. … M칸은 이미 먹은 끼니라 그대로 두었습니다."
5. **`budgetUnder10k` 는 냉장고 단가가 없으면 카드를 전부 지운다**(모르면서 싸다고 하지 않는다).
   그때 `message` 가 이유를 설명하므로 빈 화면에 그 문구를 꼭 보여 줘야 한다.
6. **카드 `id` 는 화면 키 전용**이다. 저장되지 않으며 재요청하면 바뀐다.
7. **`POST /api/recipes/from-card` 는 `{ card: RecommendCardDto }` 를 통째로** 보낸다.
   응답은 `{ recipe: RecipeDetailDto }`. **달력 추가는 레시피 상세에서** 한다(카드→달력 직행 금지).
8. **계획표 저장은 `POST /api/meals/plans/bulk` 한 번**으로. 셀마다 `POST /api/meals/plans` 를
   부르지 마라(56 요청 + 반만 저장되는 실패). 같은 초안을 두 번 눌러도 계획이 두 배가 되지 않는다.
9. **`src/lib/recommend/**` 는 전부 서버 전용**(prisma 가 딸려 온다). 화면은 `@/types/api` 의
   DTO 만 import 한다 — `cards.ts` 를 import 하면 PrismaClient 가 브라우저 번들에 들어가려다
   빌드가 깨진다.
10. 영상 찾기 후보를 고르면 **기존 `POST /api/recipes/ingest`** 에 그 `url` 을 넘긴다
    (새 엔드포인트를 만들지 않았다).

## 실행해 확인한 것 / 확인하지 못한 것

**확인함(미러에서 실행)**
- `tsc --noEmit` 0 오류 · `eslint .` 0 error(경고 29건은 Phase 0~4 기존 `set-state-in-effect`)
- 전체 테스트 **411 pass / 0 fail**(신규 49개 포함)
- yt-dlp 검색 **실제 호출** 2회(위 실측)

**확인 못 함**
- **LLM 을 실제로 부르는 경로**(추천 3종·카드→레시피) — home-m4-api 호출은 안 했다.
  프롬프트·스키마·재시도 계약은 테스트로만 고정했다.
- **DB 를 쓰는 경로**(`bulk` 멱등·`recommendFridge` 재고 조회) — 사용자 0명이라 통합 실행은
  못 했다. 순수 로직만 테스트로 고정했다.
- `npm run build` — **지시에 따라 돌리지 않았다**(운영 서버가 그 산출물로 돌고 있다).
  라우트 6개가 Next 빌드를 통과하는지는 Leader 통합 빌드에서 처음 확인된다.
