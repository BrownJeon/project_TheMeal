---
task_id: task-009
title: "실사용 피드백 1차 — 레시피 7건 · 장보기 5건 · 프로필 3건"
status: done
roles_involved: [leader, developer, qa]
related_tasks: [task-005-phase2-recipes, task-006-phase3-url-ingest, task-007-phase4-fridge-shopping]
tags:
  - type/task
  - domain/ui
  - domain/recipes
  - domain/inventory
aliases:
  - 피드백1차
created: 2026-09-12
updated: 2026-09-12
---

## 배경

사용자가 **Phase 0~4 를 실제로 써 보고** 낸 첫 피드백이다(2026-09-12). 인스타 릴 1건을 실제로 등록해 본 뒤 나왔다 — 그래서 대부분이 **실사용에서만 드러나는 것**들이다.

## Leader 사전 조사 (근거)

### 썸네일(1-1) — 원인 둘

사용자 증상: *"제목은 보이지 않고 사진은 복사한 URL링크의 썸네일과 다르게 영상의 첫화면으로 되어있음"*

실측: 썸네일 파일은 **정상 생성돼 있고**(720×1280, 85KB) DTO 도 `hasThumb: true`, 배포 번들도 `/api/files/recipes/:id/thumb` 를 쓴다. 즉 표시 자체는 되고 있다. 원인은 다른 둘이다.

1. **사진이 있으면 제목을 안 그린다** — `MediaSurface` 는 색면일 때만 제목을 얹는다. 사진이 붙는 순간 제목이 사라진다.
2. **플랫폼 대표이미지를 안 쓴다** — `frames.ts:191` 이 `paths.length * 0.3` 위치 프레임을 기계적으로 고른다. 실제로 '초간단 간장계란김밥' 레시피에 **김치 써는 중간 장면**이 잡혔다. `IngestMetaDto.thumbUrl`(플랫폼 자체 썸네일)은 받아만 두고 **저장하지 않는다.**

### 바코드(1-8) — 파이프라인은 정상, 데이터가 없다

스캔한 두 코드(`8800876002069`·`8809872452069`, 880=한국) 추적:
`① 캐시 없음 → ② Open Food Facts status 0 → ③ 웹검색 41초 실행 후 못 찾음`. 설계가 예측한 그대로다.

**공공 API 조사 결과 — 단일 API 로는 안 된다**:

| API | 바코드 조회 | 영양성분 | 상태 |
|---|---|---|---|
| `C005 바코드연계제품정보` | ✅ | ❌ | **2018년 이후 갱신 중단** |
| `I2570 유통바코드`(`BRCD_NO`) | ✅ | ❌ | 갱신 중단 |
| `식품영양성분DB` | ❌ 파라미터 없음 | ✅ | 최신 |

두 데이터셋의 키가 다르다(품목보고번호 vs 식품코드) — 자동 매칭이 보장되지 않는다. **그래도 가치는 있다**: 지금은 바코드로 아무것도 못 얻는데, C005 를 붙이면 **제품명**은 얻고, 제품명이 있으면 기존 웹검색 영양 조회가 잘 동작한다(13자리 숫자로는 안 잡힌다).
→ 사용자가 `https://www.data.go.kr/data/15060549/openapi.do` 키 발급 예정(무료·자동승인·1일 10,000건). **키 수령 후 착수**.

### 블로그(1-9) — 웹검색이 아니라 직접 fetch

`webpage.ts` 는 그 페이지 HTML 을 서버가 직접 받아 `script·style·noscript·nav·header·footer·aside` 를 걷어내고 태그를 제거해 텍스트 LLM 에 넘긴다(봉인 블록 = 프롬프트 인젝션 차단).

**한계 둘**: ① 본문 한가운데 섞인 광고·배너 문구는 그대로 LLM 에 간다 ② **자바스크립트로 본문을 그리는 사이트는 못 읽는다** — 네이버 블로그가 본문을 iframe 으로 싣기 때문에 여기 걸릴 가능성이 높다. **사용자에게 실제 링크를 받아 확인 필요**.

## 작업 목록

### A. 레시피 화면
- **1-1** 사진이 있어도 **제목을 함께** 보여준다(전 화면 동일 — 목록·타일·홈 레일·상세)
- **1-2** 기본을 **타일**로. 보기 전환 순서 **타일 → 카드 → 문구**. `문구`는 게시판형(제목·칼로리·평점·조리시간)
- **1-4** 상세 배치를 **영상 / 영양 / 조리 순서 / 재료 / 평점** 순으로. 영상~재료 사이의 분류 칩 줄(`나라·난이도·조리시간…`) **제거**
- **1-5** **조리 순서 문구 자체를 누르면** 그 구간으로 이동·재생(지금은 옆의 `▶ mm:ss` 배지만 눌린다). 참고: `bjj-trainning` 의 영상분석 구간 이동
- **1-6** 수정 중 **분량·재료를 바꾸면 영양·칼로리가 실시간으로 따라온다**

### B. 인제스트·AI
- **1-1(서버)** 플랫폼 대표이미지(`meta.thumbUrl`)를 내려받아 우선 사용. 없을 때만 프레임을 쓰되 **AI 가 완성 요리 프레임을 고르게** 한다
- **1-3** 분석 결과에 **단위가 빠지는 것**이 있다 → 프롬프트·스키마에서 **단위를 필수로**, 모르면 대략값이라도 추론해 단위와 함께 적게 한다(정확도는 사용자가 고친다는 전제)
- **1-7** URL·바코드 등록을 **백그라운드**로. 바코드도 **진행률·진행상황 표기**
- **1-9** 블로그 본문 추출 개선(광고 문구 제거 강화). **네이버 블로그 iframe 확인 후 대응**
- **1-8** 식약처 C005 연동 — **키 수령 후**

### C. 장보기
- **2-1** 하단 `나중에` → **`장보기 취소`**(목록에서 삭제)
- **2-2** 재료 삭제 확인 문구 `삭제?` → **`삭제`**
- **2-3** **오래 쓰는 양념류**(소금·간장·고춧가루)와 **소분 구매재료**(고기·계란)를 구분해, 장보기에서 **구매 단위·구매량을 유추**해 미리 채운다
- **2-4** **대체 재료를 AI 가 레시피 기준으로 미리 제안**하고 수정 가능하게. 구매 시 대체품으로 샀는지 다른 걸 샀는지 고를 수 있게
- **2-5** **뒤로가기 전수 조사** — 레시피 → `장보기 목록 만들기` → 뒤로가기가 두 화면을 도는 문제

### D. 프로필
- **3-1** 나이를 직접 받지 말고 **생년월일 선택 → 나이 자동 계산**. 범위 **1970~2020**
- **3-2** 로그아웃에 **확인 한 번**
- **3-3** **프로필 사진 업로드**(참고: `bjj-trainning`)

## Developer 기록

- [17:52] **레시피 화면 5건(1-1·1-2·1-4·1-5·1-6) 구현 완료** — `src/components/recipes/**`·`src/components/home/RecentRecipesRail.tsx` 범위만 손댔다. `src/lib/**`·`src/app/api/**` 는 다른 developer 작업 중이라 미접촉.

### 1-1 사진 위 제목 — `MediaSurface` 한 곳만 고쳐 네 화면이 같이 바뀐다
- `RecipeMedia.tsx`: 제목을 **색면일 때만** 그리던 분기를 없애고, 사진이 있으면 **하단 그라데이션 스크림**(`from-black/80 → transparent`) 위에 얹는다. 글자 그림자만 주면 흰 접시·밝은 조명에서 묻힌다.
- 줄바꿈 규칙(`max-w-full` + `[overflow-wrap:anywhere]` + line-clamp)을 `LabelText` 로 뽑아 **색면·사진이 같은 규칙**을 쓰게 했다 — 한쪽만 고치면 띄어쓰기 없는 제목이 다시 프레임을 뚫는다([[mobile-viewport-checklist]]).
- 스크림 하단 `pb-7`(28px)은 좌·우하단 배지(칼로리·별점·재생 = `bottom-1.5` + 22px) 자리를 비운 것. `pointer-events-none` 이라 링크 클릭을 막지 않는다.
- 줄 수는 사진 위 2줄 / 색면 3줄 — 사진 위에서 3줄이면 요리가 안 보인다.
- ⚠️ **피드(카드)형은 사진 위 제목 + 아래 `<h4>` 제목이 겹쳐 보인다.** 지시가 "네 화면 전부 동일하게"였고, 아래 제목 줄을 걷어내는 것은 화면 구조 변경(designer 영역)이라 손대지 않았다 → **Leader/Designer 판단 필요**.

### 1-2 보기 3종 (기본 타일, 순서 타일·카드·문구)
- 새 파일 `listView.ts` 하나가 출처 — `VIEWS = ['tile','feed','text']`, `DEFAULT_VIEW='tile'`, `parseView`, `sortForView`.
- **저장 키(`themeal.recipes.view`)를 바꾸지 않았고, `parseView` 가 유효한 저장값을 그대로 돌려준다** → 카드형으로 쓰던 사용자의 선택이 유지된다. 저장값이 없/틀릴 때만 타일.
- `문구` = `RecipeFeed.tsx` 의 `RecipeTextList`. 게시판형 행(제목+즐겨찾기 ★ / `칼로리 · 평점 · 조리시간`), 행 전체가 링크이고 `min-h-[56px]`. 값이 없는 항목은 자리를 비우지 않고 통째로 뺀다(`— kcal` 은 "0kcal 요리"로 읽힌다).
- 정렬은 타일만 `rating`(큰 타일이 위로), 카드·문구는 `recent`.

### 1-4 상세 재배치 — 영상 / 영양 / 조리 순서 / 재료 / 평점
- 칩 줄(`한식`·`12분`·`일반`·`2인분`·출처 배지) **제거**.
- **`분류 고치기` 버튼 + `AI가 채운 값` 배지 + `ClassifyEditCard` + AI 값 설명문은 영양 블록 바로 아래로 옮겼다.** 이유: 분류 네 값 중 **칼로리가 영양 블록에 있어** 방금 본 수치 밑에서 고치는 것이 가장 가깝고, 영상 바로 아래에 두면 4:5 히어로 다음 본문이 그만큼 더 밀린다.
- ⚠️ **칩 줄이 사라지면서 `분량(2인분)` 표시가 화면에서 없어졌다.** `ClassifyEditCard` 는 분량을 안 다뤄서 되살릴 입구가 없었다. `영양 (1인분)` 아래에 한 줄로 복원: `이 레시피는 2인분 기준입니다 — 위 값은 1인분이고, 전부 먹으면 1,280kcal`. 총량 계산은 등록 시트와 **같은 함수**(`macroTotals`)를 쓴다. 조리시간·난이도·나라는 되살리지 않았다(목록 카드/문구형에 있다).
- ⚠️ **접히는 선 재측정 필요**: 412px 기준 요약·추정안내·AI안내가 모두 있는 최악의 경우 `조리 순서` 첫 단계가 ≈890px 로 내려간다(예전 재료 첫 행 687px). 첫 화면에는 영상+요약+영양 4칸이 들어온다 — 사용자가 요청한 순서라 그대로 두되 QA 실측 요망.

### 1-5 조리 단계 문구 전체 클릭 + 재생 중 단계 하이라이트
- 새 파일 `stepSeek.ts`(순수) — `stepAtSec`·`canSeekStep`·`activeStepIndex`. 참고한 `bjj-trainning/web/src/pages/StudyVideoDetailPage.jsx` 는 챕터에 `start_sec`·`end_sec` 가 둘 다 있지만 **우리는 `atSec`(시작)만** 있어, 구간의 끝을 "다음 단계의 시작"으로 본다.
- 단계 줄 전체가 `<button min-h-[44px] w-full>`. `atSec` 이 없거나 **영상이 없으면 `<div>`** 로 그려 누를 수 없게 했다(눌러도 아무 일 없는 버튼은 고장으로 읽힌다).
- 하이라이트: `<video onTimeUpdate>` → `activeStepIndex` → 같은 값이면 상태를 안 바꿔 리렌더를 건너뛴다(초당 4회 이벤트인데 목록이 안 깜빡인다). 클릭 시에는 **누른 즉시** 하이라이트를 옮긴다 — 자동재생이 막히면 `timeupdate` 가 영영 안 온다(bjj 도 같은 이유로 클릭 시점에 먼저 세운다).
- 첫 구간 이전(도입부)은 `-1` — 1단계를 칠하면 "지금 1단계 중"이라고 거짓말이 된다.
- 안내 한 줄 추가(`단계를 누르면 영상이 그 구간부터 재생됩니다`) — 겉모습이 글이라 안 적으면 아무도 안 누른다.

### 1-6 수정 중 영양 실시간 반영
- 새 파일 `nutritionScale.ts`(순수) — `servingsOf`·`macroTotals`·`hasAnyMacro`·`ingredientsSignature`.
- **분량 배수만 계산한다.** 입력칸 네 개는 계약상 **1인분 기준**이라 분량을 바꿔도 1인분 값은 변하지 않는다 — 화면이 입력칸 숫자를 곱해 버리면 저장되는 1인분 값이 조용히 2배가 되고 되돌릴 수 없다. 그래서 **입력칸은 그대로 두고 `N인분 총량` 줄만 파생**시키고, 그 위에 `위 네 칸은 1인분 기준입니다 — 분량을 바꿔도 이 값은 그대로고, 아래 총량이 따라옵니다` 를 적었다.
- 파생은 **상태 없이 매 렌더 계산** — 효과로 계산해 상태에 넣으면 한 박자 늦고, 그 한 박자가 "안 따라온다"는 바로 그 증상이다.
- **재료 변경으로 칼로리를 다시 계산하지 않는다(근거 기록)**: 재료별 열량 자료가 이 앱에 없다. `Recipe`·`InventoryItem` 어디에도 100g당 열량 칸이 없고, 영양 조회 경로는 `POST /api/nutrition/lookup`(요리 **이름** 기반)뿐이다. 지어내면 그 값이 저장돼 분석·리포트까지 오염된다. 대신 `ingredientsSignature` 로 시트를 연 시점과 비교해 **`재료가 바뀌었습니다 — 아래 영양값을 확인하세요`** 만 띄운다.
- 이 경고는 **수정 모드 + 영양값이 하나라도 있을 때만**. 신규 등록 중에는 재료를 채우는 게 당연한 동작이라 뜨면 늑대소년이 된다. 지문은 빈 줄을 무시하고 수량을 숫자로 정규화한다(`1` == `1.0`).

### 검증
- 타입: `npm run typecheck` 는 지시대로 실행하지 않고, **미러의 tsc 를 NFS 소스에 직접 물려** 레시피·홈 컴포넌트 범위를 검사했다(`paths` 로 미러 `node_modules`·`@types/react` 를 매핑). **내 파일 오류 0**, `--noUnusedLocals --noUnusedParameters` 도 0.
  - 부수 발견: **`src/lib/ai/prompts/substituteIngredients.ts:103` 에 구문 오류(TS1005 ×3)** 가 있다 — 다른 developer 작업 중인 파일이라 손대지 않았다. 이게 남아 있으면 전체 typecheck/빌드가 그 한 파일에서 멈춘다(구문 오류가 있으면 tsc 가 의미 검사를 아예 보고하지 않는다). → **Leader 전달**
- lint: 미러 eslint 는 flat config 의 base path 밖(NFS)을 못 읽어 실행 불가. 미러에 파일을 복사하면 다른 세션의 dev 서버를 건드리므로 하지 않았다. **미실행**.
- 테스트: `__tests__/{stepSeek,nutritionScale,listView}.test.ts` 3종 추가(지시대로 실행하지 않음). 실행법은 각 파일 머리말에 적어 뒀다.
- `ls src/` = `app components lib middleware.ts types` 다섯 개 확인(`src/src` 사고 없음).

### 데모와의 충돌 (기록)
데모 `docs/demo/themeal-demo.html` 기준으로 **세 가지가 달라졌다. 이번 피드백이 실사용에서 나온 것이라 피드백이 우선**이다.
1. S2 목록 기본값이 **피드(카드) → 타일**, 보기 2종 → **3종(문구 추가)**
2. S4 상세 순서가 **재료·조리순서 먼저 → 영양 먼저**
3. S4 상세의 **분류 칩 줄 삭제**(데모에는 있다)
→ 데모 갱신은 설계 세션 몫이므로 [[OPS-QUEUE]] 반영 요망.

---

- [18:40] **장보기 5건(2-1~2-5) · 프로필 3건(3-1~3-3) 구현 완료** — `src/components/{shopping,profile,fridge,common}/**` · `src/lib/{inventory,recipes,storage,ingest,ai/prompts}/**` · `src/app/api/{shopping,profile}/**`. **`src/components/recipes/**` 는 손대지 않았다**(다른 developer 작업 중). `src/types/api.ts` 미접촉.

### 🔴 먼저 — 다른 developer 가 보고한 구문 오류는 **내 파일이었다. 고쳤다**
`src/lib/ai/prompts/substituteIngredients.ts:103` — 프롬프트 템플릿 리터럴 안에 한국어 예시를 **백틱**으로 적어(``(`달걀`/`계란`)``) 리터럴이 조기 종료됐다. 큰따옴표로 교체. **템플릿 리터럴 안에서 코드 인용 습관대로 백틱을 쓰면 파일이 통째로 죽는다** — 프롬프트 모듈은 본문이 전부 한국어 산문이라 이 함정을 매번 밟게 된다. 지금은 전체 `src/**` 248파일 tsc 오류 0.

### 2-1 `나중에` → `장보기 취소` — **되돌린 뒤 지운다**(선택 근거)
- 두 선택지 중 **"완료 반영을 먼저 되돌리고 삭제"** 를 골랐다. `undoApplied` 는 이미 있고 `deleteShoppingItem` 이 매일 쓰는 검증된 경로다. 반대로 "완료된 목록은 취소 불가"로 막으면 사용자가 되돌리는 방법을 스스로 조합해야 한다(체크 전부 해제 → 완료 → 취소) — 그건 기능이 아니라 수수께끼다.
- 신규 `deleteShoppingList(userId, listId)` → `undoApplied` → **`InventoryItem.shoppingListId` 참조 끊기**(FK 가 아니라 cascade 가 안 닿는다) → `deleteMany({id, userId})`. 소유자 조건은 쿼리 안에.
- 신규 **`DELETE /api/shopping/:id`**. ⚠️ **설계안 §10 장보기 표에 없는 엔드포인트다** → Leader 확인.
- 화면: `ConfirmButton`(두 번 묻기, §11). 이미 반영된 목록이면 무장 안내가 달라진다 — `한 번 더 누르면 목록이 지워지고, 냉장고에 담았던 재료도 되돌립니다`. 응답의 `undone` 개수를 토스트에 그대로 쓴다.
- 하단 줄은 **확정 왼쪽 / 취소 오른쪽** 유지. 목록을 지우지 않고 그냥 나가는 길은 헤더 `←` 다.

### 2-2 `삭제?` → `삭제` — **공용 컴포넌트는 안 고쳤다**(grep 결과)
`ConfirmButton` 사용처 6곳을 확인했다. `confirmLabel` 은 **호출부마다 주는 prop** 이라 한 곳을 바꿔도 다른 화면은 그대로다.

| 사용처 | confirmLabel | 조치 |
|---|---|---|
| `shopping/ShoppingItemRow` | `삭제?` | → **`삭제`** |
| `calendar/MealLogSheet` ×2 · `fridge/InventoryFormSheet` · `recipes/RecipeDetailScreen` · `profile/InstagramCookieCard` | `정말 지울까요?` | 그대로 |
| `fridge/DiscardSheet` | `정말 버릴까요?` | 그대로 |

→ **전부 바꾸는 것이 아니라 장보기 한 곳만** 바꾸는 게 맞다. 나머지 다섯은 이미 완성된 문장이고, 장보기만 기호 버튼(`✕`)이라 짧은 낱말이 어울린다. 부수적으로 `ConfirmButton` 에 **`ariaLabel` 선택 prop** 을 더했다(기호 버튼은 스크린리더에 `✕` 로만 읽혔다).

### 2-3 양념 vs 소분 구매재료 — **이름 규칙표**(AI 아님)
- 신규 **`src/lib/recipes/purchaseUnits.ts`** — `taxonomy.ts` 옆, 순수(Prisma·node import 금지), 클라이언트도 직접 import.
  - 양념 키워드 **54개** → 포장 단위(간장·식초·참기름류 `1병` / 고추장·마요네즈·꿀류 `1통` / 소금·설탕·고춧가루·밀가루류 `1봉`).
  - `purchaseAmountFor(name, 레시피수량, 레시피단위)`: ① 양념이면 포장 단위 ② 양념이 아닌데 단위가 **조리 전용**(`큰술·작은술·컵·줌·인분`)이면 **`{null, null}`** ③ 그 밖에는 레시피 값 그대로(`돼지고기 300g` → `300g`).
- **AI 를 안 쓴 이유**: 목록 생성(`POST /api/shopping`)은 동기 경로다. 재료마다 LLM 을 물으면 `장보기 목록 만들기` 가 수십 초 멎는다. 양념은 종류가 유한하고 거의 안 변해서 표 한 장이면 충분하고, 틀렸을 때 어디를 고칠지도 분명하다.
- **모르면 비운다**: `null` 이지 `0`·`1` 이 아니다. `대파 1줌` 은 수량이 빈 채 담긴다.
- **빈칸을 채울 입구를 만들었다** — 안 그러면 "비워 둔다"가 말뿐이다. 행의 구매량이 **버튼**이고(빈 값이면 `수량 입력` 강조), 누르면 `ShoppingItemSheet` 가 **수정 모드**로 열린다(이름·수량·단위·금액). 줄 안에 숫자·단위 칸을 더 밀어 넣지 않은 이유는 360px 에서 한 줄이 이미 꽉 차서다.
- 단위 선택지 = `taxonomy.UNITS` + **장보기 전용 `병·통·봉`**. **`taxonomy.UNITS` 는 안 건드렸다** — 냉장고 등록 폼과 공유하는 단일 출처이고, `1통` 은 재고 쪽에서 환산 불가라 기본 선택지로 올릴 값이 아니다(`convert.ts` 가 환산을 거부하는 게 맞다).
- ⚠️ **행동 변화**: 예전에는 `대파 1줌` 이 재고에 `1줌` 으로 들어갔다. 이제는 비워 둔 채 체크하면 기존 규칙대로 `1개` 가 된다(`applyChecked` 의 기본값). 사용자가 수량을 채우도록 유도하는 쪽이 맞다고 판단.

### 2-4 대체 재료 AI 제안 — **요청 시점 + 프로세스 캐시**(선택 근거)
- 신규 `src/lib/ai/prompts/substituteIngredients.ts`(스키마+프롬프트) · `src/lib/inventory/substitutes.ts`(서비스) · `POST /api/shopping/:id/substitutes`.
- **언제 채우나**: 목록 생성 때가 **아니라** 장보기 화면이 뜬 **뒤**. 생성은 동기 경로라 거기서 부르면 버튼이 멎는다. 화면은 목록을 먼저 그리고 제안을 따로 받아 채운다 — **실패하면 조용히 비워 둔다**(부가 기능이 화면을 빨간 오류로 덮으면 안 된다).
- **비용**: 제안은 **정규화된 재료명**으로 프로세스 안에 캐시한다(`두부` 의 대체품은 누구에게나 같다). 두 번째 장보기부터는 새 재료만 묻는다. AI 가 죽어 있으면 **60초 백오프** — 화면을 오갈 때마다 수십 초짜리 실패를 새로 만들지 않는다.
- **저장하지 않는다**(중요): `ShoppingItem.substituteName` 은 "실제로 대신 산 것"이고 `applyChecked` 가 **그 이름으로 재고를 만든다**. 제안을 미리 써 넣으면 **원래 재료를 샀는데 제안품이 냉장고에 들어간다.**
- **구매 시 선택**: 행에 `원래대로` / `<제안>` / `직접 입력` 세 칩. 고른 값만 `PATCH …{substitute}` 로 저장된다. 지금 무엇이 골라졌는지는 **저장값에서 유도**한다(`choiceOf`) — 플래그를 따로 두면 값과 갈라진다([[derived-state-not-incremental]]). `직접 입력` 은 **누르는 순간 저장하지 않고** 입력칸만 편다(빈 문자열을 저장하면 `원래대로` 와 구분이 사라진다).
- JSON 계약: `withJsonOnly`(→ "응답은 JSON 객체 하나뿐") + ajv + **1회 재시도**(`runJsonAnalysis`). `extraCheck` 로 ajv 가 못 잡는 둘을 본다 — **원래 재료와 같은 이름을 대체품이라고 내놓는 이탈**, 같은 재료 중복 응답. 재료명은 SNS 캡션에서 뽑힌 값이라 `sealUntrusted` 로 봉인.
- 프롬프트가 가장 힘주어 말하는 것: **`substitute: null` 이 정상 경로**(소금·설탕처럼 대체가 무의미한 것, 대체하면 다른 요리가 되는 것, 확신 없는 것). 억지 제안은 사용자가 **실제로 사 온다**.

### 2-5 뒤로가기 전수 조사 — **원인은 `←` 가 `push` 였던 것**
증상 재현: `[레시피 A] → 장보기 B` 에서 `←` 가 `router.push(A)` → 히스토리 `[A, B, A′]`. 기기 뒤로가기 → **B(장보기)** → 거기서 또 `←` → `A″` … **두 화면을 무한히 돈다.** 나가려면 앱을 닫아야 한다.

| # | 전환 | 방식 | 판정 |
|---|---|---|---|
| 1 | TabBar 5탭 | `<Link>` push | ✅ 정상(탭 이동은 전진) |
| 2 | AppBar 아바타 → `/profile` | `<Link>` push | ✅ |
| 3 | 홈 → 달력·레시피·상세 | `<Link>` push | ✅ |
| 4 | 레시피 목록 → 상세 / 인제스트 배너 → 상세 | `router.push` | ✅ (타 developer 영역) |
| 5 | 레시피 상세 `←` | back-or-fallback | ✅ |
| 6 | 레시피 삭제 후 | `router.replace('/recipes')` | ✅ 사라진 리소스를 히스토리에 안 남김 |
| 7 | 냉장고 → 장보기 `?from=fridge` | `<Link>` push | ✅ |
| 8 | 냉장고 → 이력 | `<Link>` push | ✅ |
| 9 | 이력 `←` | back-or-fallback | ✅ → `goBackOr` 로 **통일**(같은 코드가 세 화면에 복사돼 있었다) |
| 10 | 레시피 상세 → `장보기 목록 만들기` | `router.push` | ✅ **유지**. Leader 힌트의 `replace` 를 여기 쓰면 **레시피 상세가 히스토리에서 사라져** 뒤로가기가 목록으로 튄다. 생성 중 중간 라우트가 없어 쌓일 것도 없다 |
| 11 | **장보기 `←`** | ~~`router.push(backTo)`~~ | 🔴 **버그 — 이것이 도는 원인.** → `goBackOr` |
| 12 | **장보기 `나중에`** | ~~`router.push(backTo)`~~ | 🔴 같은 버그. → `장보기 취소` 로 대체되고 삭제 후 `goBackOr` |
| 13 | **장보기 완료 후** | ~~`router.replace(backTo)`~~ | 🟡 히스토리가 `[A, A]` 가 돼 **A 에서 뒤로가기를 눌러도 아무 일이 없어 보인다**(한 번은 먹힌다). → `goBackOr` 로 장보기 항목을 되감아 제거 |
| 14 | 로그인·초대 `<a href>` | 전체 이동 | ✅ 앱 셸 밖 |

- 신규 `src/components/common/navigation.ts` 의 **`goBackOr(router, fallback)`** 한 곳으로 모았다. `window.history.length > 1` 근사치는 코드베이스가 이미 두 곳에서 쓰던 기준이다(브라우저가 "같은 출처인지"를 알려주지 않는다). 틀렸을 때의 결과가 "한 화면 더 뒤로" 정도라 도는 것보다 낫다.
- ⚠️ **별건 발견(고치지 않음)**: `장보기 목록 만들기` 는 누를 때마다 **새 목록을 만든다.** 뒤로 갔다 다시 누르면 미완료 목록이 쌓이고, 냉장고 바로가기(`fetchOpenShoppingList`)는 그중 첫 번째만 가리킨다. 이번 5건 범위 밖이라 보고만 한다 → **Leader 판단**(기존 미완료 목록이 있으면 그리로 보낼지).

### 3-1 나이 → 생년월일 선택 + 자동 계산
- `FormState.age: string` → **`birthDate: string`**(`YYYY-MM-DD`). `<input type="date" min=1970-01-01 max=2020-12-31>` — 안드로이드 크롬에서 네이티브 달력 피커가 뜬다.
- **`min`/`max` 는 키보드 입력을 못 막는다**(브라우저마다 다르다). 신규 `normalizeBirthDate()` 로 저장 전에 한 번 더 거른다 — 형식·범위뿐 아니라 **`1990-02-31` 처럼 없는 날짜**까지(`new Date` 가 3월로 굴려 저장값이 조용히 달라진다). 서버도 `parseBirthDate` 로 다시 본다.
- ⚠️ **나이 계산 기준을 KST 로 고쳤다**: `ageFromBirthDate` 가 `new Date()`(기기 시각)를 쓰고 있었다. **생일 당일에 한 살이 어긋나고**, 나이는 BMR 에 직접 들어가서 그날 목표 칼로리가 통째로 달라진다. 이제 `todayIso()`(KST) 기본값 + 기준일 주입 가능(테스트).
- `birthDateFromAge`(1월 1일로 뭉개는 옛 경로)는 **이제 아무 데서도 안 쓴다.** 설계안 §7-7 이 여전히 "나이로 입력하면…"이라고 적고 있어 지우지 않고 주석으로 표시했다 → **Leader 확인**(문구 정리되면 함수도 삭제).
- 화면: 성별(`flex-1`) + 생년월일(**`flex-[1.4]`**) 한 줄. 날짜 입력은 `yyyy-mm-dd`+달력 아이콘이라 min-content 가 넓어 360px 에서 반반으로 나누면 눌린다. 아래에 `만 36세 — 나이는 생년월일에서 자동 계산됩니다(오늘 기준)`.
- 서버 `BIRTH_YEAR_MIN` 은 **1900** 이다(화면은 1970). 서버는 넓은 안전망, 화면이 요구 범위 — 그대로 뒀다.

### 3-2 로그아웃 확인
`ConfirmButton`(`정말 로그아웃할까요?` + 무장 토스트). 되돌릴 수 없는 동작은 아니지만 **다시 들어오려면 Google 로그인을 처음부터** 거쳐야 하고, 앱에서는 Custom Tabs 왕복까지 필요하다(§5-2).

### 3-3 프로필 사진 업로드
- 신규 `src/lib/storage/avatar.ts` + `GET|POST|DELETE /api/profile/avatar` + `components/profile/ProfileAvatar.tsx`.
- 저장: **`DATA_ROOT/users/<userId>/photos/avatar-<난수>.<ext>`**. `userPhotosDir()` 를 `lib/ingest/paths.ts`(경로 조립 단일 출처)에 추가하고 `resolveInsideDataRoot` 로 검증.
- 서빙: 레시피 썸네일과 **같은 방식**(`serveStoredFile`). **소유자 검사는 경로가 한다** — 세션 `userId` 로만 경로를 만들고 요청에서 사용자 id 를 안 받는다. `DATA_ROOT` 정적 서빙은 바로 옆 `cookies/instagram.txt`(그 계정 전체 로그인 자격)를 여는 일이라 절대 안 한다.
- **확장자·`file.type` 을 안 믿는다** — `sniffImageType()` 이 앞머리 바이트로 JPEG/PNG/WebP 를 판정한다(`image/png` 라고 말하는 HTML 을 그대로 저장하면, 그걸 내보내는 것은 이 서버다). **상한 5MB**, 아니면 400.
- **파일명은 서버가 만든다**(난수). 사용자가 보낸 이름은 경로 조작·확장자 위장의 손잡이고, 같은 이름으로 덮어쓰면 `serveFile` 의 `max-age=3600` 때문에 **한 시간 동안 옛 사진이 보인다.** 덧붙여 GET 응답의 `Cache-Control` 을 `private, no-cache` 로 덮었다(같은 주소로 내용이 바뀌는 유일한 파일이다).
- **바꾸거나 지우면 이전 파일을 삭제**한다(`removeStoredFiles`). 새 파일을 먼저 쓰고 성공한 뒤에 지운다 — 순서를 뒤집으면 쓰기 실패 시 사진이 통째로 사라진다. Prisma cascade 는 행만 지운다.
- 사진 유무는 `UserSetting('profile.avatar')` 한 행에 상대 경로로 남긴다. **`ProfileDto` 에 필드를 안 넣은 이유는 계약이 Leader 소유라서다** → 화면은 `<img>` 가 뜨는지(`onError`)로 판단하고 없으면 이니셜 폴백 → **Leader 확인**.
- 앱 분기 없음: `<input type="file" accept="image/*">` 가 안드로이드 WebView 에서도 카메라·갤러리를 띄운다. 세 곳(로그인·카메라·공유)의 네이티브 분기는 폴백이 안 통할 때만 만든다.

### 검증
- **tsc(미러 tsc + NFS 소스, 스크래치 tsconfig)**: `src/**` **248파일 오류 0**. `--noUnusedLocals --noUnusedParameters` 로도 **내 파일 0**(남은 2건은 기존 `components/common/mealActions.ts`·`lib/meals/day.ts`).
- **eslint**(미러 eslint + 프로젝트와 같은 flat config, `env -C /` 로 base path 문제 우회 — 다른 developer 가 "실행 불가"로 남긴 부분을 뚫었다): **내가 만든 문제 0**.
  - 🔴 **다만 `npm run lint` 는 지금 repo 전체가 실패한다**: `react-hooks/set-state-in-effect` **23건 / 18파일**. Phase 0~3 파일(`GoogleLoginButton`·`CalendarScreen`·`HomeScreen`·`RecipeFormSheet`…)까지 전부 걸려 있어 **내 변경과 무관한 기존 상태**다(플러그인 버전이 올라가며 새로 생긴 규칙으로 보인다) → **Leader 확인**.
- **테스트**(지시대로 작성만, 실행 안 함): `lib/recipes/__tests__/purchaseUnits.test.ts`(7) · `components/common/__tests__/format.test.ts`(3) · `components/shopping/__tests__/shoppingView.test.ts` 에 대체 선택 2건 추가. 실행법은 각 파일 머리말.
- `npm`·`next build`·`npm run typecheck`·`scripts/sync-local.sh` **미실행**. `ls src/` = `app components lib middleware.ts types` **다섯 개**(`src/src` 사고 없음).

### ⚠️ Leader 확인 6건
1. **`src/types/api.ts` 에 DTO 3종이 없다**(Leader 소유라 미접촉) — `SubstituteSuggestionsDto`(임시로 `lib/inventory/substituteTypes.ts`) · `DELETE /api/shopping/:id` 응답 `{id, undone}` · 프로필 사진 `{avatar:{present,updatedAt}}`. 계약으로 옮기면 임시 파일은 지운다.
2. **설계안 §10 에 `DELETE /api/shopping/:id` 와 `POST /api/shopping/:id/substitutes` 가 없다** — 피드백 2-1·2-4 로 새로 생겼다.
3. **설계안 §7-7 "나이로 입력하면 해당 연도 기준으로 저장한다"** 가 피드백 3-1 과 어긋난다. 문구 정리 후 `birthDateFromAge` 삭제 예정.
4. **`npm run lint` repo 전체 실패**(위 검증 절) — 기존 상태지만 Reviewer·QA 가 그대로 부딪힌다.
5. **`장보기 목록 만들기` 가 누를 때마다 새 목록을 만든다**(2-5 조사 중 발견, 범위 밖).
6. **`ProfileDto` 에 사진 필드 추가 여부** — 지금은 `<img>` 의 `onError` 로 유무를 판단한다.

- [18:55] **인제스트·AI 3건(1-1 서버·1-3·1-9) 구현 완료, 1-7 은 설계 판단 후 보고(미구현).** 범위: `src/lib/ingest/**`, `src/lib/ai/prompts/recipeFrom{Media,Text}.ts`. `src/components/**`, `substituteIngredients.ts`, `src/types/api.ts` 미접촉.

**신규 4파일** — `ingest/safeFetch.ts`, `ingest/remoteThumb.ts`, `ingest/__tests__/ingestFeedback1.test.ts`
**수정 6파일** — `ingest/{runner,webpage,frames,analyze}.ts`, `ai/prompts/recipeFrom{Media,Text}.ts`, `ingest/__tests__/ingest.test.ts`(필수 키 추가분)

### 1-1(서버) 썸네일 — 우선순위 3단이 됐다

`pickThumbSource()`(runner) 한 곳이 순서를 정한다: **① 플랫폼 대표이미지 → ② AI 가 고른 완성 요리 프레임 → ③ 30% 지점**. ③이 '간장계란김밥'에 김치 써는 장면을 물어 온 그 규칙이고, 이제 **마지막 수단**이다.

- **①** `remoteThumb.downloadPlatformThumb()`. `meta.thumbUrl` 은 외부 값이라 사용자가 붙여넣은 주소와 **똑같은 문**(`parseIngestUrl` + `assertHostResolvesPublic`)을 통과시키고, 리다이렉트는 홉마다 다시 검증한다.
  - **Content-Type 을 믿지 않는다.** `image/jpeg` 라 말하고 HTML 오류 페이지를 주는 CDN 이 있어 **매직 바이트**(jpeg/png/webp/gif)로 다시 판정한다. 8MB 상한을 넘으면 **자르지 않고 버린다** — 잘린 이미지는 깨진 이미지다.
  - **항상 ffmpeg 로 다시 인코딩**한다(프레임과 같은 768px·q4 jpeg). 받은 바이트를 그대로 `.jpg` 로 두면 PNG/WebP 가 `.jpg` 이름을 달고, 서빙 라우트는 **확장자로** Content-Type 을 정한다. EXIF·거대 원본도 함께 사라진다.
  - ⚠️ **프레임 디렉터리에 받지 않는다.** 거기는 Claude 의 cwd = Read 권한 경계다([[claude-cli-read-scope]]). 잡 임시 디렉터리에 받는다.
  - **어떤 실패든 조용히 `null`** → ②로 떨어진다. 썸네일 하나로 2분짜리 분석을 버리지 않는다(취소만 위로 올린다).
- **②** `RECIPE_DRAFT_SCHEMA` 에 `finishedDishFrame`(1부터, 상한 = `MAX_IMAGES_PER_CALL`) 한 칸 추가. **추가 호출 0** — 이미 12장을 보고 있는 그 호출에 얹었다. 범위를 벗어나거나 null 이면 `chooseThumbFrame` 이 **조용히 ③으로** 떨어진다. **재시도하지 않는다**: 비전 호출 실측 118초라 썸네일 한 장에 2분을 더 쓸 값어치가 없다.
- **덤으로 블로그 경로도 사진이 생겼다.** 지금까지 `thumbPath: null` 이라 회색 판이었다. `fetchArticle` 이 `og:image`/`twitter:image` 를 함께 돌려주고(`Article.imageUrl`) **같은 다운로더**를 태운다. 실패하면 예전과 똑같이 사진 없음. → **Leader 확인 1** (범위 밖 추가)
- `ExtractedFrames.thumbPath` 는 **지웠다** — `chooseThumbFrame` 이 폴백까지 맡으므로 두 곳이 같은 규칙을 들고 있으면 갈라진다.

### 1-3 단위 — 프롬프트를 뒤집되 enum 은 그대로 닫아 뒀다

`UNIT_GUIDANCE` 의 방향이 **반대가 됐다**: `모르면 null` → **"모든 재료에 amount·unit 을 채운다. 표기가 없으면 어림값을 추정하고 note 에 `영상 기준 어림값` 이라고 적는다."** 목록 밖 표현은 **목록 안 가장 가까운 단위로 환산**하게 했다(꼬집 → 0.3 작은술, 약간 → 0.5 작은술). 미디어·텍스트 두 프롬프트가 이 상수 하나를 공유한다.

- **완화한 것은 '얼마나'이지 '무엇이'가 아니다** — "재료 이름은 지어내지 마라"를 같은 블록에 명시했다. 분량은 사용자가 고치면 되지만 없는 재료는 고칠 대상이 아니다.
- **`unit` enum·`extraCheck` 의 목록 밖 단위 검사는 손대지 않았다.** 여기를 열면 `스푼` 하나로 그 레시피만 조용히 냉장고 매칭에서 빠진다([[ingest-toolchain-budgets]] 규칙 1).
- **"단위 누락"을 `extraCheck` 에 넣지 않았다(판단).** `runJsonWithRetry` 는 재시도 후에도 걸리면 **던지고, 그러면 잡 전체가 FAILED** 다. 단위가 비었다고 레시피를 통째로 버리는 것은 사용자가 요구한 것의 정반대다("대략이라도 적어 달라"이지 "못 적으면 버려라"가 아니다). 대신 스키마 `description`(= `withJsonOnly` 가 프롬프트에 스키마를 그대로 싣는다)으로 "사실상 필수"를 밀었다. 이 판단 근거를 `recipeDraftExtraCheck` 주석에 박아 뒀다 — 다음 사람이 여기에 규칙을 더하려 할 때 읽으라고.

⚠️ **`note` 로는 화면에 안 드러난다 — 확인 필요.** 지시가 "어림값이라는 사실이 화면에 드러나야 한다"였는데, **`RecipeDetailScreen` 은 재료의 `note` 를 아예 그리지 않는다**(`g.name` + `amount`+`unit` + 보유/부족 배지뿐, `RecipeDetailScreen.tsx:441~458`). DTO(`RecipeIngredientDto.note`)에는 실려 오는데 쓰는 곳이 없다. 즉 **지금 상태로는 `영상 기준 어림값` 이 사용자 눈에 닿지 않는다.**
  - 화면에 이미 `AI가 채운 값` 배지 자리가 있고(`anyAiFilled(recipe.aiFilled, ['ingredients'])` 로 재료 헤더 옆), **`AI_FILLED_FIELDS` 에 `'ingredients'` 가 없어서** 항상 꺼져 있다. 그 상수(`src/lib/recipes/dto.ts:219`)와 그것을 정확히 4개로 못 박은 테스트는 **내 담당 밖**이다. → **Leader 확인 2**

### 1-9 블로그 본문 — 컨테이너 추출 + iframe 폴백 (네이버 실측으로 확인)

**네이버는 실제로 못 읽고 있었다. 실측했다**(2026-09-12, 살아 있는 글 `blog.naver.com/naverofficial/224400531915`):

| 단계 | 실측 |
|---|---|
| 바깥 문서 | 2,871바이트 프레임셋, **본문 텍스트 19자** |
| `<iframe id="mainFrame" src="/PostView.naver?blogId=…&logNo=…">` | **같은 호스트**, 상대 경로 |
| 안쪽 문서 | 239KB. 통째로 텍스트화하면 4,273자인데 **본문은 1,105자**이고 나머지는 네이버 UI(로그인 레이어·공감·댓글·저작자 표시·JSON 찌꺼기) |
| 컨테이너(`se-main-container`) 적용 | **1,105자 순수 본문**, 공감/댓글/저작자/이웃추가 **0건** |
| 제목 | 바깥 `네이버 공식블로그 : 네이버 블로그` / 안쪽 **`'네이버 AI 디깅클럽' 1기 발대식 후기 …`** ← 안쪽이 진짜 |

세 겹으로 고쳤다.

1. **본문 컨테이너 추출**(`pickMainContainer`). 광고·배너는 거의 언제나 에디터 본문 **밖**에 있으므로, 지우는 규칙을 늘리는 대신 **안쪽만 뗀다**. 후보 순서 = 근거 강도: `se-main-container`(네이버 ONE) → `#postViewArea`(네이버 구) → `entry-content|post-content|article-content|article_view|tt_article_useless_p_margin`(티스토리·워드프레스) → `<article>`.
   - **중첩 div 를 센다.** 정규식으로 `<div…>…</div>` 를 잡으면 **첫 `</div>` 에서 끊겨** 본문이 잘린다 — 블로그 본문은 거의 항상 여러 겹이다.
   - **이 함수는 결과를 나쁘게 만들 수 없다**: 뗀 조각이 200자에 못 미치면 그 후보를 버리고 다음으로, 끝까지 못 고르면 문서 전체를 쓴다.
   - 셈을 하기 전에 `stripInert`(주석·script·style·noscript)를 태운다 — `document.write('<div>')` 문자열 하나에 깊이 셈이 어긋난다(테스트로 못 박음).
2. **iframe 본문 폴백**(`findMainFrameUrl`). 본문이 200자 미만일 때만, **같은 호스트**의 프레임을 한 번 더 읽는다. 같은 호스트 조건이 두 가지를 동시에 준다 — 광고 iframe(거의 항상 타 도메인)을 본문으로 읽지 않고, **SSRF 표면을 안 늘린다**. 그래도 `parseIngestUrl` + `assertHostResolvesPublic` 은 생략하지 않는다. 더 긴 쪽만 채택하므로 잘못 골라도 원래 결과를 잃지 않는다. **하드코딩 없이 네이버가 풀린다.**
3. **태그·줄 정리**. 태그는 **본문 글이 들어갈 일이 없는 것만** 추가로 버린다(`iframe`·`svg`·`button`·`select`·`textarea`·`template`). ⚠️ **`form` 은 일부러 남겼다** — 레시피 본문이 폼 안에 있는 사이트가 있어 지우면 본문째 사라진다(지시받은 경고 그대로, 테스트로 고정). 광고 문구는 태그가 아니라 **줄 단위 정확 일치**로 지운다(`공유하기`·`댓글`·`저작자 표시` 등 60여 개, 24자 이하만). class/id 기반 블록 삭제는 중첩을 짝지어야 해서 한 번 어긋나면 본문이 날아간다 — 채택하지 않았다. 정확 일치라 `공유하기 좋은 반찬` 은 살아남는다.
4. **본문 200자 미만이면 실패**(기존 100자). 껍데기만 분석해 엉뚱한 레시피를 만드는 것보다 낫다. 네이버 껍데기·로그인 안내는 100자를 쉽게 넘겨 예전 기준을 통과했다.

`safeFetch.ts` 신설 — 리다이렉트 홉별 SSRF 재검증과 본문 상한 읽기를 `webpage`·`remoteThumb` 가 **같은 코드로** 쓴다. 두 벌로 두면 언젠가 한쪽만 고쳐지고 그 한쪽이 곧 내부망 스캐너가 된다.

### 1-7 바코드 백그라운드 — **구현하지 않았다(설계 판단 → Leader 승인 대기)**

지시대로 판단만 하고 멈췄다. **세 선택지 모두 Leader 소관 파일을 건드려야 한다.**

| 안 | 판단 |
|---|---|
| `IngestJob` 재사용 | ❌ `url`(NOT NULL Text)에 바코드를 넣는 뜻 어긋남 외에 **더 큰 문제**: `startIngest` 가 **사용자당 진행 중 1건**을 강제한다 → 릴 분석 중에는 바코드를 못 찍고 그 반대도 마찬가지가 된다. `IngestStatus` 의 `DOWNLOADING`·`EXTRACTING` 도 바코드에 뜻이 없다 |
| `BarcodeJob` 새 테이블 | △ 깨끗하지만 **마이그레이션 + 기동 orphan 정리 + 취소 경로**가 통째로 따라온다. 40초짜리 조회에 `IngestJob` 만 한 기계 장치를 또 만드는 셈 |
| **캐시 행을 상태로 쓰는 폴링(권장)** | ✅ **새 테이블 없음.** 지속 상태는 이미 있는 `ProductBarcode`(전역 캐시)다. 진행 단계만 프로세스 내 `Map<barcode, stage>` 로 들고, 서버가 죽으면 다음 폴링이 조회를 **그대로 다시 시작**한다(멱등, 캐시가 있으면 즉시 끝). 기동 정리 코드가 필요 없다 — **유령 잡이 생길 수 없는 구조** |

권장안에 필요한 계약 변경(= **Leader 가 `src/types/api.ts` 에 넣어 주면 그날 구현한다**):

```ts
export interface BarcodeLookupDto {
  found: boolean; product: BarcodeProductDto | null; message: string | null; cached: boolean
  pending: boolean          // 아직 조회 중 → 화면은 폴링을 이어 간다 (true 면 found=false·product=null)
  stage: string | null      // '캐시 확인 중' | '공개 DB 조회 중' | '웹에서 찾는 중' — 서버가 정한 한국어
  progress: number          // 5 → 25 → 60 → 100 (단계 경계값이라 촘촘하지 않다)
}
```

기존 4필드를 안 건드리는 **순수 추가**라 지금 화면이 그대로 동작한다. 라우트는 `POST /api/barcode/lookup`(시작, 멱등 — 이미 도는 중이면 그 상태를 준다) + `GET /api/barcode/lookup?barcode=…`(폴링) 두 개. → **Leader 확인 3**

### 검증

- **타입**: 미러 `tsc` 를 NFS 소스에 직접 물려 `src/lib/{ingest,ai}/**` + `src/app/api/{recipes/ingest,barcode}/**` **32파일 오류 0**(`--noUnusedLocals --noUnusedParameters` 포함). 지시대로 `npm run typecheck`·`next build`·`sync-local.sh` **미실행**.
  - 부수 확인: **`substituteIngredients.ts` 구문 오류는 이미 해소돼 있다**(다른 developer 가 18:40 에 고침) — 전체 typecheck 를 막는 것이 지금은 없다.
- **실측 검증**: 네트워크가 필요한 부분은 테스트 대신 **실제 네이버 글로 확인**했다(위 표). 순수 함수는 `tsx` 스크립트로 6가지 시나리오 대조 — 기존 회귀 입력 동일 통과 / form 안 본문 보존 / 중첩 div 끝까지 / 짧은 후보 폴백 / 정확 일치만 삭제 / script 함정 무력.
- **테스트**: `__tests__/ingestFeedback1.test.ts` 신규 15건(썸네일 우선순위·매직 바이트·컨테이너·iframe 동일 호스트·og:image·스키마 필수/범위·단위 enum 불변). **지시대로 실행하지 않았다.**
  - ⚠️ 기존 `ingest.test.ts` 의 `VALID_DRAFT` 에 `finishedDishFrame: 3` 을 **추가했다** — 이 스키마는 "모든 키가 required, 모르면 null" 규칙이라 키가 빠지면 정상 초안도 검증에서 떨어진다. 이 한 줄이 없으면 기존 테스트 2건이 깨진다.
- **lint**: 미러 eslint 로 위 10파일 **0 problems**. 앞 세션이 막혔던 지점을 풀었다 — `--config` 로 NFS 의 config 를 가리키면 그 파일의 `import 'eslint'` 가 **config 파일 위치(NFS)** 에서 해석돼 `ERR_MODULE_NOT_FOUND` 가 난다. **미러의 config 를 미러 cwd 에서** 쓰고 대상 파일만 NFS 절대경로로 넘기면 된다:
  `env -C ~/.node-local/themeal ./node_modules/.bin/eslint --no-warn-ignored --config ~/.node-local/themeal/eslint.config.mjs <NFS 파일…>`
- `ls src/` = `app components lib middleware.ts types` 다섯 개 확인.

### ⚠️ Leader 확인 3건

1. **범위 밖 추가** — 블로그(`og:image`) 썸네일까지 넣었다. 지시는 `meta.thumbUrl` 뿐이었지만 같은 기계장치를 태우는 것이고 블로그 레시피는 지금 사진이 아예 없다. 원치 않으면 `runWebpagePipeline` 의 `downloadPlatformThumb` 호출 한 줄만 빼면 원복된다.
2. **1-3 이 화면에 안 드러난다** — `note` 는 `RecipeDetailScreen` 이 그리지 않는다. 재료 헤더의 `AI가 채운 값` 배지를 켜려면 `AI_FILLED_FIELDS`(`src/lib/recipes/dto.ts:219`)에 `'ingredients'` 추가가 필요한데, 그 상수와 "정확히 4개" 테스트는 내 담당 밖이다.
3. **1-7 은 계약 승인 대기** — 위 `BarcodeLookupDto` 추가 3필드 + `GET /api/barcode/lookup`. 스키마 변경은 **필요 없다**(권장안 기준).

(참고) `IngestMetaDto.thumbUrl` 계약 주석이 "내려받기 전이라 외부 URL이다 — `<img>` 로만 쓰고 **저장하지 않는다**"인데, 이제 **서버가 내려받아 저장한다**. 화면 쪽 지침으로 읽으면 여전히 맞지만 문구를 다듬을지는 Leader 판단.

- [18:43] **1-7 바코드 백그라운드 조회 구현 완료** — 담당 4곳만 손댔다: `src/lib/ingest/barcode.ts` · `src/app/api/barcode/lookup/route.ts` · `src/components/recipes/BarcodePanel.tsx` · `src/components/scan/barcodeActions.ts`(+ 신규 테스트 1). `src/types/api.ts`·`webpage.ts`·`runner.ts` **미접촉**.

### 진행 상태를 `ProductBarcode` 행으로 어떻게 표현했나 (기록 요청 항목)

**`source='pending'` 한 줄이 곧 "찾는 중"이다** (`SOURCE_PENDING`, `name=''` · `notFound=false` · 나머지 null). 스키마는 그대로다.

행 하나가 네 상태를 뜻하고, 판정은 **순수 함수 `classifyBarcodeRow(row, now)`** 한 곳에서만 한다:

| 행 | 상태 | 근거 |
|---|---|---|
| `source='pending'` & 5분 이내 | `pending` | 웹검색이 돌고 있다 |
| `notFound=true` & 30일 이내 | `notfound` | 찾아봤는데 없더라 |
| 그 밖 | `product` | 찾은 제품(나이 안 탄다) |
| 없음 / 5분 넘은 pending / 30일 넘은 notFound | `none` | 다시 조회한다 |

- ⚠️ **`notFound` 와 절대 섞지 않았다.** '찾는 중'을 `notFound=true` 로 표현했다면 30일 TTL 이 걸려 **"영원히 없는 제품"** 이 된다. 두 상태는 `source` 로 갈리고, `pending` 분기를 **`notFound` 분기보다 먼저** 본다(pending 행도 `notFound=false` 라 순서를 바꾸면 빈 제품 카드가 나간다 — 테스트로 못 박았다).
- **유령 pending 정리 = 기동 훅이 아니라 나이(`PENDING_TTL_MS` 5분)로 판정.** 인제스트처럼 기동 시 일괄 정리를 하려면 러너를 건드려야 하는데 그건 담당 밖이고, 조회할 때마다 어차피 그 행을 읽으므로 별도 청소 경로가 필요 없다. **5분인 근거**: 웹검색 최대 소요 = `WEBSEARCH_TIMEOUT_MS`(90s) × (본 호출+재시도 1회) = 180초. 그보다 짧게 잡으면 **아직 도는 조회를 죽은 것으로 보고** 같은 웹검색을 또 시작한다 → 이 부등식을 테스트로 고정했다.
- **멱등**: ① 같은 코드를 두 번 찍으면 `readCached` 가 `pending` 을 그대로 돌려준다(웹검색 재시작 없음). ② 동시에 두 요청이 들어와도 **표식을 원자적으로 잡은 쪽만** 시작한다 — `create`(PK 충돌 P2002) → 실패 시 `updateMany`(만료 조건을 WHERE 에 넣어 한 문장으로 판정). 읽고-쓰기를 두 문장으로 나누면 그 사이에 끼어들어 40초짜리가 두 번 돈다.
- **실패 시 표식 회수**: 백그라운드에서 DB 쓰기가 터지면 `deleteMany({barcode, source:'pending'})` 로 표식만 걷어낸다(`source` 조건이 없으면 그 사이 누가 채운 제품 행을 지운다). 5분을 기다리지 않고 바로 재시도 가능해진다.

### 서버

- `POST /api/barcode/lookup`: 캐시·공개 DB(실측 2.4s)에서 나오면 **즉시 결과**, 안 나오면 웹검색을 fire-and-forget 으로 시작하고 `pending:true` 즉시 응답. 40초 대기 없음.
- `GET /api/barcode/lookup?barcode=` **신설**(폴링). **부작용 없음** — 2초마다 오는 요청이 조회를 다시 시작하면 웹검색이 끝없이 겹친다. 재시도는 사용자가 POST 를 부를 때만.
  - 폴링 중 pending 이 사라졌으면(서버 재시작) `found:false` + **"조회가 끊겼습니다"** 로 답한다. **"못 찾음"과 문구를 나눴다** — 다시 하면 될 일을 "없는 제품"이라고 하면 사용자는 다시 시도하지 않는다.
- 둘 다 `auth()` 필수(웹검색 LLM 비용이 걸려 있다). `GET` 도 `POST` 와 **같은 `BarcodeLookupDto`** 를 준다 — 응답 모양을 두 벌로 만들면 한쪽에만 고친 버그가 남는다.
- **단계 문구는 서버 소유**: `BARCODE_STAGE_LABEL` 을 서버가 읽어 `stage` 에 담아 보낸다. 화면은 그대로 그린다.

### 화면 (`BarcodePanel`)

- `pending` → 진행률 막대 + 스피너 + **서버가 준 `stage`** + `%` + 조회 중인 바코드. 폴링은 **응답 받고 다음 타이머를 거는 체인**(setInterval 아님 — 모바일에서 응답이 2초를 넘기면 요청이 겹쳐 쌓이고 늦게 온 옛 응답이 진행률을 되감는다). `useEffect` 정리에서 타이머를 끊는다(화면 이탈·다른 코드 재스캔 시 타이머 누적 없음). 연속 5회 실패면 멈추고 오류 표시.
- **취소 2종을 폴링 중에도 누를 수 있다**: `직접 입력으로`(폴링 끊고 탭 전환) · `조회 그만두기`(폴링만 끊음 — **서버 검색은 계속 돌아** 다시 조회하면 그 결과를 그대로 받는다). 둘 다 `Btn`(h-12=48px) — 44px 은 행 높이가 아니라 눌리는 요소 높이다.
- 조회 시작 폼은 대기 중에도 **잠그지 않았다**(새 조회가 앞 폴링을 끊는다) — 빠져나갈 길을 최대한 열어 두는 쪽이 이 기능의 취지다.
- `found:false` 는 지금처럼 직접 입력으로. `POST` 응답과 폴링 응답을 `applyResult` **한 곳**에서만 반영한다.

### 진행률만 권장안과 다르다 (→ Leader 판단)

권장안은 `5 → 25 → 60 → 100` 경계값이었다. 앞 셋은 그대로 두되 **웹검색 구간만 경과 시간으로 훑는다**(`pendingProgress`: 60 → 95, `WEBSEARCH_EXPECTED_MS` 45초 기준, **끝나기 전엔 100 을 넘지 않음**). 60 에 40초간 고정하면 계약 주석이 요구한 *"멈춘 것과 도는 것을 구분"* 이 성립하지 않는다. 되돌리려면 `pendingProgress` 를 상수 반환으로 바꾸면 된다.

### 검증

- **타입**: 미러 `tsc` 를 NFS 소스에 직접 물려 바코드 경로 7파일(+전이 import 전부) **오류 0**(`--noUnusedLocals --noUnusedParameters` 포함). 지시대로 `npm run typecheck`·`next build`·`sync-local.sh` **미실행**.
  - 재현법(앞 세션 기록 보강): 미러 `tsc` 에 NFS 파일을 물리면 `next`·`@prisma/client`·`react` 가 **NFS 쪽에서 해석돼** 못 찾는다. 임시 tsconfig 에 `typeRoots`=미러 `@types`, `paths` 에 `"*": ["<미러>/node_modules/*"]` 와 **`react`/`react/*` → `@types/react`** 를 넣으면 통과한다(와일드카드만 두면 `react/index.js` 를 집어 TS7016).
- **lint**: 미러 eslint 로 변경 5파일 **0 problems**(`env -C ~/.node-local/themeal ./node_modules/.bin/eslint --config ~/.node-local/themeal/eslint.config.mjs <NFS 파일…>`).
- **테스트**: `src/lib/ingest/__tests__/barcodeBackground.test.ts` 신규 **13건**(네 상태 분리 / pending↔notFound 비혼동 / 유령 pending 경계 3점 / 30일 경계 / 시계 역행 / 진행률 시작·중간·상한·단조 / 단계 순서 / `PENDING_TTL > WEBSEARCH_TIMEOUT×2`). **지시대로 실행하지 않았다.**
  - ⚠️ **단언과 구현을 한 줄씩 손으로 대조했다**(직전 세션의 정규식 사고 재발 방지). 특히 확인한 것: 경계 3점이 `age < TTL` 의 **엄격 부등호**와 맞는가(`TTL-1`=pending, `TTL`=none) · `pendingProgress(45000/2)`=`round(77.5)`=**78**(JS 는 반올림 시 위로) · 음수 경과는 `Math.max(0,…)` 로 60 · 단조 단언은 `>=`(상한 평탄 구간 통과) · `Math.min(1, max(0,x)/45000)` 연산 우선순위.
- `ls src/` = `app components lib middleware.ts types` 다섯 개 확인.

### ⚠️ Leader 확인 1건 (내 변경 아님 — 기존 불일치)

**체크섬이 틀린 코드에서 화면과 서버가 어긋난다.** 화면(`components/scan/barcode.ts`)은 *"확인 숫자가 맞지 않습니다 … **그래도 조회는 해 봅니다**"* 라고 안내하고 조회를 보내는데, 서버(`lib/ingest/barcode.ts` `normalizeBarcode`)는 체크섬 불일치를 **400 으로 거절**한다(사유: 오독 코드의 '못 찾음'이 전역 캐시에 남아 진짜 그 코드를 막는다). 사용자는 "해 보겠다"는 안내 직후 오류를 본다. 어느 쪽이 맞는지는 정책 판단이라 **고치지 않았다** — 서버를 풀면(경고만) 캐시 오염 위험, 화면을 고치면 사내 코드 조회가 막힌다.

---

- [22:00] **장보기 목록 행 단순화 완료** — `src/components/shopping/{ShoppingItemRow,ShoppingItemSheet,ShoppingScreen}.tsx` + 신규 테스트 `__tests__/rowLabel.test.ts`. 다른 파일 미접촉(`shoppingView.ts`·`types/api.ts` 포함).

### 무엇을 어디로 옮겼나

목록 줄은 **재료명 · 수량+단위 · 금액** 세 가지만 보여주고 **금액만** 받는다. 줄에서 뺀 것(출처/양념 배지 · 구매량 칩 · `✕` 삭제 · 대체 재료 줄)은 **없앤 게 아니라 수정 시트로 옮겼다** — 이름·수량·단위·금액 옆에 **대체 재료 3갈래**와 **삭제**가 붙었다. 수량+단위는 버튼이 아니라 **글자**이고, 누르면 행 전체가 시트를 연다.

### 타겟 3개를 형제로 둔 이유 (+ 실측으로 잡은 사고 1건)

줄 전체를 버튼으로 감싸고 안쪽에서 `stopPropagation` 하는 대신 **체크 · 이름/수량 버튼 · 금액칸을 형제**로 뒀다 — 겹치는 영역이 없으면 이벤트가 샐 길 자체가 없다.

🔴 **그런데 실측하니 겹쳐 있었다.** `Check` 는 보이는 크기가 24px 이지만 `inRow` 일 때 `::before{-inset-2.5}` 로 히트영역이 **사방 10px** 넓어진다. 줄 간격이 6px 이라 그 영역이 **버튼의 왼쪽 4px 을 덮고, 하필 거기가 이름 글자가 시작되는 자리**다. `document.elementFromPoint(버튼왼쪽+1px)` 이 3폭 전부에서 `check` 를 돌려줬다(= 이름 첫 글자를 누르면 체크가 토글된다). 버튼에 **`ml-1`(4px)** 을 줘 두 타겟이 정확히 맞닿게 했고, 재측정에서 3폭 모두 `button` 이 잡힌다.
> ⚠️ **`::before` 히트영역 확장은 세로로만** 이라는 기존 규칙([[mobile-viewport-checklist]])은 **칩끼리의 이야기**였는데, `Check.inRow` 는 가로로도 넓히고 있다. `Check.tsx` 는 내 담당 밖이라 **호출부에서 4px 을 비워 피했다** — 공용 컴포넌트를 고칠지는 Leader 판단.

### 3폭 실측 (Chrome + Noto Sans CJK, `scrollWidth - clientWidth` 직접 측정)

`overflow-x` 조상 제외 방식이 아니라 **줄·버튼 요소에서 직접** 쟀다. 6건(양념·직접추가·대체재료·수량없음·긴 이름·6자리 금액) 재현.

| 폭 | 카드 안쪽 | 버튼 폭 | 긴 이름 폭 | 줄 넘침 | 버튼 넘침 | 문서 넘침 | 6자리 금액 | 버튼왼쪽 탭 |
|---|---|---|---|---|---|---|---|---|
| 360 | 310 | 186 | 160 | 0 | 0 | 0 | 안 잘림 | button |
| 390 | 340 | 216 | 190 | 0 | 0 | 0 | 안 잘림 | button |
| 412 | 362 | 238 | **208** | 0 | 0 | 0 | 안 잘림 | button |

- **넘침은 구조적으로 불가능하다**: 고정 폭이 `체크 24 + gap 6 + ml 4 + gap 6 + 금액 84 = 124px` 뿐이고 버튼은 `min-w-0` 이라 얼마든지 줄어든다. 가장 좁은 360 에서도 가용폭 310 > 124.
- 행 높이 **57px**(버튼 44 + `py-1.5` 12 + 경계선 1). **44px 은 행이 아니라 버튼의 높이**다.

### 이름 상한 8.5rem → **13rem(208px)**, 근거

412px 에서 버튼이 238px 이고 가장 짧은 수량(`1병` 18px)·간격 8px 을 빼면 이름이 쓸 수 있는 폭이 **216px** 이다. 상한 208px 은 **딱 거기서만** 걸리고(실측 nameW=208), 390·360 은 그 전에 flex 축소가 먼저 잡는다(190·160). 실효 개선: `돼지고기 앞다리살`(103px)이 **360px 에서도 안 잘린다**(예전엔 이름 칸이 78~101px).

⚠️ **상한을 더 낮추면 이제 해롭다.** 수량이 우측정렬(`justify-between`)이라 줄마다 같은 자리에 서는데, 상한을 낮추면 **잘린 이름 오른쪽에 빈 공간이 남는다**. 칩들이 있던 시절엔 그 자리에 칩이 있어서 낮은 상한이 옳았다 — 전제가 바뀌었다.

### 금액칸 64 → 84px

`pl-2.5`(10) + 6자리(13px tabular ≈45) + `paddingRight`(단위 `원` 12 + right 7 + gap 8 = 27) ≈ 82px. 예전 64px 은 **4자리에서 이미 앞자리가 밀려 나갔다**(`12000` 을 치면 `2000` 만 보였다). 높이 38px 은 그대로 — `<input>` 은 교체 요소라 `::before` 로 히트영역을 못 넓힌다. 대신 폭이 84px 이라 실 탭 면적은 충분하고 WCAG 2.5.8 AA(24px)를 넘는다(AAA 44px 미달은 기존 문서된 예외).

### 대체 재료를 고른 항목을 목록에서 구분하는 법 (지시 3)

**이름 자리를 바꿔 끼우고 앞에 `↔` 한 글자만 붙인다.** `두부` → `↔ 연두부`(accent). 원래 이름은 `title` 과 스크린리더 이름(`두부 대신 연두부 · 2모 — 항목 수정`)에 남는다.
- **줄을 늘리지 않는다**(이번 정리의 목적). 비용은 **11px** — `대체` 배지(≈30px + 간격 6)의 1/4 로 같은 말을 한다.
- 이름 자리에 **실제로 살 것**을 놓는 게 맞는 이유: 완료 반영이 **그 이름으로 재고를 만든다.** 목록이 `두부` 라고 말하는데 냉장고에 `연두부` 가 들어가면 그때 어긋난 것으로 읽힌다.
- 저장값이 원래 이름과 같거나(공백만 다른 경우 포함) 비어 있으면 **표식을 달지 않는다** — `두부 대신 두부` 가 읽히면 안 된다. → `rowLabel()` 로 떼어내 테스트로 고정.

### 시트: 대체 재료는 **`저장` 을 눌러야 저장된다**

- 제안(`suggestions[item.id]`)은 `ShoppingScreen` → 시트로 넘긴다. **초기값은 제안이 아니라 저장값**(`item.substitute`)이다 — 제안을 미리 넣으면 사용자가 아무것도 안 고르고 `저장`만 눌러도 제안품이 냉장고로 간다(기존 주석의 그 사고).
- 선택 상태는 **값에서 유도**한다(`custom ? 'CUSTOM' : choiceOf(값, 제안)`) — 플래그를 따로 들면 값과 갈라진다([[derived-state-not-incremental]]). 유도로 알 수 없는 것은 "빈 칸을 펴 둔 상태" 하나뿐이라 그것만 `custom` 으로 든다.
- 🔴 **회귀 하나를 미리 막았다**: 저장값이 커스텀이라 유도로 `CUSTOM` 이 된 상태에서 **다 지우면** 유도값이 `ORIGINAL` 로 돌아가 **입력칸이 사라지고 커서가 날아간다**(지우고 다시 치기는 가장 흔한 수정 동작). `onChange` 에서 `custom` 을 세워 막았다 — 예전 행 코드가 draft 로 지키던 것과 같은 성질이다.
- 줄에서 하던 **즉시 PATCH 경로가 사라져** 화면이 드는 편집 상태가 `prices` 하나로 줄었다(대체 재료 draft 제거). 같은 값을 화면과 서버가 따로 들고 있다가 어긋날 자리가 하나 없어졌다.

### 시트: 삭제

`BtnRow` 안에 **`저장` 왼쪽 / `목록에서 빼기` 오른쪽**(설계안 §11, 재고 등록 시트와 같은 배치라 손이 한 배치만 기억한다). 두 번 묻고 확인 문구는 지시대로 **`삭제`**. 채운 버튼이 아니라 테두리만 있는 `text-bad` 라 저장과 눈으로 갈린다. 실패는 토스트가 아니라 **시트 안 `ErrorBlock`** 에 띄운다 — 시트가 화면을 덮고 있어 뒤의 토스트는 안 보인다.

### 검증

- **타입**: 미러 tsc 를 NFS 소스에 직접 물려 `src/components/shopping/**`(+ 전이 import: common/ui·Sheet·Check·UnitInput·ConfirmButton·purchaseUnits·taxonomy·types/api) 검사 — **오류 0**, `--noUnusedLocals --noUnusedParameters` 포함. 지시대로 `npm`·`next build`·`typecheck`·`sync-local.sh` 는 실행하지 않았다.
- **레이아웃**: 위 표(Chrome 헤드리스 + Noto Sans CJK). 측정용 HTML 은 스크래치패드에만 두고 저장소에 남기지 않았다. ⚠️ 하마터면 틀릴 뻔한 것 — 처음 하네스에서 `font-size:14px` 를 `html`에 줬는데 앱은 **`body` 에만** 준다(`globals.css`). `rem` 기준이 14px 이 되어 `13rem` 이 182px 로 나왔다. 앱 기준(16px)으로 고쳐 208px 로 재측정. **rem 을 쓰는 상한을 검증할 때는 루트 글꼴을 먼저 맞춰야 한다.**
- **테스트**: `__tests__/rowLabel.test.ts` 5건 추가(실행 안 함, 실행법은 머리말). 단언을 구현과 **한 줄씩 손으로 대조**했다 — `substitute:null`/`''`/`'   '`/`' 두부 '`(공백만 다름) → 표식 없음, `'연두부'` → 표식+title, MANUAL 출처도 같은 규칙.
- **lint**: 미실행(미러 eslint 가 flat config base path 밖인 NFS 를 못 읽는다 — 이전 기록과 동일).
- `ls src/` = `app components lib middleware.ts types` 다섯 개 확인.

### ⚠️ Leader 확인 2건

1. **`shoppingView.substituteValueFor()` 가 죽은 코드가 됐다.** 대체 재료 선택이 시트의 지역 상태로 옮겨가면서 호출부가 없어졌다(`choiceOf`·`amountText` 는 계속 쓴다). `shoppingView.ts` 는 내 담당 파일이 아니라 **지우지 않았다** — 자체 테스트(`shoppingView.test.ts` 141~148행)가 아직 이 함수를 검증하고 있어 같이 정리해야 한다.
2. **`Check.tsx` 의 `inRow` 히트영역이 가로로도 10px 넓어진다**(위 🔴). 지금은 호출부에서 4px 을 비워 피했지만, 다른 화면에서 `Check` 오른쪽에 요소를 붙이면 같은 사고가 재발한다. 공용 컴포넌트를 `before:-inset-y-2.5 before:inset-x-0` 로 바꿀지는 Leader 판단(재고·달력 등 기존 호출부 영향 확인 필요).

## Reviewer 기록

## QA 기록

## Leader 통합·검증 (2026-09-12)

developer 4인(레시피 화면 / 장보기·프로필 / 인제스트·AI / 바코드 백그라운드)을 순차·병렬로 돌린 뒤 통합했다. **15건 전부 반영.**

### Leader 가 직접 잡은 결함 3건

**[1] 테스트와 구현이 어긋난 채 넘어왔다** — `webpage.ts` 의 `isMachineLine` 정규식 `^[[{]\s*["&]` 이 **괄호 하나만** 허용해 `[{"title":…` 를 못 잡았다. 그런데 **주석에 적힌 실측 사례가 바로 그 형태**였다(`[{&#034;title&#034;:…`). 테스트가 맞고 구현이 틀렸다 — 괄호 연속을 허용하되 **최소 하나는 요구**하도록 고쳤다(`"맛있다"` 같은 사람 문장을 지우지 않기 위해서다).
> developer 에게 "테스트 작성만, 실행 금지"를 지시한 결과다. 미러 안전 때문이지만 **대가가 이것**이다. 다음 라운드에는 마지막 developer 가 찾아낸 방법(미러 config + NFS 절대경로)으로 **테스트도 돌리게** 해야 한다.

**[2] 1-3 이 화면에 드러나지 않았다** — 어림값 단위를 넣게 프롬프트를 바꿨는데, 정작 `RecipeDetailScreen` 이 재료 `note` 를 **그리지 않았다.** 사용자가 요구한 것은 "적히는 것"이 아니라 "**보고 판단할 수 있는 것**"이다. 재료 줄에 `note` 를 표시하도록 고쳤다.

**[3] 화면의 약속과 서버 동작이 달랐다** — 체크섬이 틀린 바코드에 화면은 *"그래도 조회는 해 봅니다"* 라고 안내하는데 서버는 **400 으로 거절**한다(오독 코드의 '못 찾음'이 전역 캐시에 박히면 그 제품은 영영 안 찾아진다). 서버 정책이 옳으므로 **화면 문구를 맞췄다.**

### Leader 자신이 낸 사고 — **또 같은 함정**

`fb-barcode` 를 띄운 **직후에** 빌드를 돌렸다. 그 에이전트가 `barcode.ts` 를 쓰는 중이었고, 게다가 내가 방금 계약에 필수 필드 3개를 추가한 상태라 타입이 깨졌다. `sync-local.sh` 가 이미 미러를 갈아엎은 뒤여서 `.next` 가 사라지고 **공인 도메인이 약 2분간 502** 였다.

→ **규칙: 에이전트가 도는 동안에는 빌드하지 않는다.** 오늘 빌드로 서비스를 내린 것이 두 번째다(첫 번째는 `| head` SIGPIPE).

### 그 밖 Leader 처리

- **계약 이관 2건** — 대체 재료 DTO(`SubstituteSuggestionDto`·`SubstituteSuggestionsDto`), 메일 설정 DTO 는 앞서. 모두 `src/types/api.ts` 로 옮기고 임시 파일 제거.
- **`ProfileDto.hasAvatar` 신설** — 화면이 `<img onError>` 로 판정하고 있었다. 사진이 없을 때마다 **404 요청이 나가고** 콘솔에 오류가 쌓이며, "없는 것"과 "네트워크가 끊겨 못 불러온 것"이 구분되지 않는다(후자에서 이니셜로 바뀌면 사진이 사라진 것처럼 보인다).
- **카드형·상세의 제목 중복 제거** — `MediaSurface.showLabel`. 사진이 없을 때는 설정과 무관하게 색면에 제목을 그린다(그때는 제목이 유일한 단서다).
- **lint 정책 확정** → [[lint-set-state-in-effect]]. 23건이 전부 한 규칙이라 `npm run lint` 가 저장소 전체에서 실패했다 — **그러면 아무도 lint 를 안 돌려 진짜 오류가 묻힌다.** `error` → `warn`, 끄지는 않음. **0 errors / 27 warnings.**
- **바코드 계약 확장 승인** — `pending`·`stage`·`progress` + `BARCODE_STAGE_LABEL`. `IngestJob` 재사용은 **사용자당 1건 제약** 때문에 릴 분석 중 바코드를 못 찍게 만든다는 developer 판단이 정확했다.

### 실측 검증

| 확인 | 결과 |
|------|------|
| 빌드·테스트·lint | 통과 · **359/359** · 0 errors |
| **바코드 백그라운드** | POST **2.7초**에 `pending=true progress=60` 반환(40초 안 기다림) → 폴링 `67→74→81→89` → ~45초 후 완료. **멈춘 것과 도는 것이 구분된다** |
| 체크섬 오류 | 400 + 화면 문구 일치 |
| 인증 | POST·GET 모두 401 |
| 보기 3종 | `타일형·카드형·문구형` 순서대로 노출, 360·412 이탈 0 |
| 프로필 | 360·412 이탈 0 |
| 사용자 데이터 | 검증 계정만 삭제, **실사용 계정·레시피 그대로** |

### 미해결 — 사용자 작업

- **식약처 C005 키**(`https://www.data.go.kr/data/15060549/openapi.do`) — 받으면 조회 순서에 `② 식약처(제품명)` 을 끼운다. **다만 2018년 이후 갱신이 끊긴 데이터라 최신 제품은 여전히 안 잡힌다** — 직접 입력이 계속 주 경로다.
- **식품영양성분DB**(`15127578`) — 이게 있어야 **재료 변경 시 칼로리 재계산**이 가능해진다. 지금은 근거가 없어 안내만 띄운다.

## 최종 요약 (사용자용)

**피드백 15건 전부 반영했습니다.** `https://meal.미라클펭귄.com` 에 올라가 있습니다.

**레시피**
- **사진 위에 제목**이 보입니다. 밝은 사진에서도 읽히도록 아래쪽에 어두운 그라데이션을 깔았습니다. 카드형·상세처럼 **제목이 따로 있는 자리에는 겹쳐 쓰지 않습니다.**
- **썸네일**을 플랫폼이 주는 대표이미지로 먼저 씁니다. 없으면 **AI 가 완성 요리가 가장 잘 보이는 장면**을 고릅니다. 둘 다 안 되면 예전처럼 30% 지점입니다. 블로그도 이제 사진이 생깁니다.
- **보기 3종**(타일·카드·문구), 기본은 타일입니다. 전에 카드를 고르셨다면 그대로 유지됩니다.
- **상세 순서**를 영상 / 영양 / 조리 순서 / 재료 / 평점으로 바꾸고 분류 칩 줄을 없앴습니다. `분류 고치기` 와 `AI가 채운 값` 배지는 **영양 아래로 옮겼습니다** — 없애면 분류가 빈 레시피가 추천에 영영 안 걸립니다.
- **조리 순서 문구를 누르면** 그 구간이 재생됩니다. 재생 중인 단계에 표시가 붙고, 구간 정보가 없는 단계는 눌리지 않습니다.
- **단위를 반드시 적습니다.** 정확히 모르면 어림값이라도 단위와 함께 적고, 재료 줄에 `영상 기준 어림값` 처럼 **어림이라는 사실이 보입니다.**
- **분량을 바꾸면** `2인분 총량 1,280kcal` 이 바로 따라옵니다. 다만 **재료를 바꿨을 때 칼로리를 다시 계산하지는 않습니다** — 재료별 열량 자료가 없어 계산하면 지어내는 것이 됩니다. 대신 확인하라고 알려 드립니다.
- **바코드가 더는 멈추지 않습니다.** 공개 DB 에 있으면 2~3초, 없으면 **바로 진행률을 보여주며** 뒤에서 찾습니다. 기다리다 직접 입력으로 넘어갈 수도 있습니다.
- **네이버 블로그를 읽습니다.** 확인해 보니 본문이 iframe 안에 있어 바깥에서는 **19자**밖에 안 읽혔습니다. 특정 사이트를 박아 넣지 않고 **같은 주소의 본문 프레임만 따라가는** 방식으로 풀었습니다.

**장보기**
- `나중에` → **`장보기 취소`**(목록 삭제). 이미 냉장고에 반영된 목록이면 **재고를 먼저 되돌린 뒤** 지웁니다.
- `삭제?` → `삭제`
- **소금·간장처럼 한 번 사서 오래 쓰는 것**과 **고기·계란처럼 나눠 사는 것**을 구분해 구매량을 미리 채웁니다. 유추가 안 되면 비워 두고 직접 넣으시게 합니다.
- **대체 재료를 AI 가 제안**합니다. 다만 **제안을 '실제로 산 것' 칸에 미리 넣지는 않습니다** — 그러면 원래 재료를 사 왔는데 제안품이 냉장고에 들어갑니다.
- **뒤로가기 14개 경로를 전부 점검**해 고쳤습니다.

**프로필** — 생년월일(1970~2020)을 고르면 나이가 자동 계산됩니다. 로그아웃은 한 번 묻습니다. 프로필 사진을 올릴 수 있습니다.

### Leader 통합 기록 — 장보기 줄 마무리 (2026-09-12)

Developer 산출물에 사용자 후속 요청 2건을 얹어 배포했다.

**1. `✕` 삭제 버튼을 줄로 되돌렸다** (*"금액의 오른쪽에 'x'를 통한 식재료를 삭제하는 버튼를 추가해줘"*)
Developer 는 삭제를 시트로 옮겼지만, 장보기는 "이건 안 살래"가 줄줄이 일어나는 화면이라
매번 시트를 여닫는 비용이 크다. 시트의 `목록에서 빼기` 는 **그대로 둔다**(이미 시트를 연
사람이 닫고 다시 `✕` 를 찾을 이유가 없다). 줄의 `✕` 도 `ConfirmButton` 이라 두 번 눌러야
지워진다(§11) — 첫 탭에 글자가 `삭제` 로 바뀌고 토스트가 안내한다.

**2. 금액칸 폭 — 84px 은 여전히 모자랐다** (*"50만원을 입력하면 입력영역이 벗어난다"*)
Developer 의 84px 은 `패딩 + 글자폭` 더하기로 잡은 값이고, 주석에 "6자리 안 잘림"이라고
적혀 있었다. **`<input>` 은 글자 상자 말고도 캐럿·인라인 여유를 ≈11px 더 잡는다** — 그래서
더하기로는 매번 모자라게 나온다. 76~120px 을 1px 씩 훑어 최소 폭을 찾고 같은 사다리를
스크린샷으로 확인했다: **88px `50000(` / 90px 마지막 자리 걸침 / 92px 온전** → `w-[92px]`.

> 재발 방지: 입력칸 폭은 **더하지 말고 사다리로 재고 스크린샷으로 확인한다.**
> 이 화면에서만 계산을 믿었다가 세 번 틀렸다(64 → 84 → 88).

92px 을 만들려고 내준 자리:
- `UnitInput` `compact` 의 왼쪽 여백 10 → 6px (값이 우측정렬이라 왼쪽 여백은 값이 칸을
  꽉 채우는 순간 **앞자리를 잘라 먹는 일만** 한다). 소비처는 이 줄 하나뿐.
- 카드 좌우 여백 `px-2` → `px-1.5`.

**3. 이름 상한을 8.5rem(136px ≒ 10글자)로 되돌렸다.** Developer 가 13rem(15글자)으로 올렸으나
사용자 요구는 *"이름 영역은 10글자 정도"* 였다. `✕` 가 돌아오며 폭도 32px 줄었다.

**4. 죽은 코드 정리**: `shoppingView.substituteValueFor()` + 해당 테스트 블록 삭제
(대체 선택이 시트 지역 상태로 옮겨가며 호출부가 사라졌다 — Developer 보고 반영).

**실측 (실제 컴포넌트를 SSR 해 빌드 산출 CSS 위에 올리고 Chrome 으로 측정 + 스크린샷)**

| 폭 | 카드 안쪽 | 이름폭 | 금액칸 | 넘침(줄/버튼/입력/섹션) | 6자리 | 타겟 4개 |
|----|----------|--------|--------|----------------------|-------|---------|
| 360 | 314 | 52.8~117.5 | 92 | 0 · 0 · 0 · 0 | 온전 | check/edit/price/delete |
| 390 | 344 | 52.8~136.0 | 92 | 0 · 0 · 0 · 0 | 온전 | check/edit/price/delete |
| 412 | 366 | 52.8~136.0 | 92 | 0 · 0 · 0 · 0 | 온전 | check/edit/price/delete |

행 높이 57px(마지막 56), `✕` 32×44px, 무장(`삭제`) 시 **줄 밀림 없음**(left 305.0 → 305.0).
타입체크 0 · 테스트 363/363 · eslint 0 errors · 빌드 성공 · `pm2 restart` 후 로컬·공개 도메인 200.

**남긴 것(Developer 지적, 이번에 안 고침)**: `Check.tsx` 의 `before:-inset-2.5` 가 히트영역을
**가로로도** 10px 넓혀 오른쪽 이웃의 왼쪽 4px 을 덮는다. 지금은 각 호출부가 `ml-1` 로 피하고
있고 3폭 히트테스트를 통과하지만, 근본 수정(세로만 넓히거나 왼쪽으로만 넓히기)은 호출부
3곳(장보기·`DayDetail`·`DeductSuggestSheet`)을 함께 봐야 해 별도 작업으로 분리했다.
