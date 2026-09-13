---
task_id: task-010
title: "Phase 5 — 추천 3종(오늘 뭐먹지·냉장고 털기·식단 계획표) + 카드→레시피 + 영상 찾기"
status: done
roles_involved: [leader, designer, developer, reviewer, qa]
related_tasks:
  - task-005-phase2-recipes
  - task-006-phase3-url-ingest
  - task-007-phase4-fridge-shopping
tags:
  - type/task
  - domain/recommend
  - domain/ai
  - domain/ui
aliases:
  - Phase5
  - 추천
created: 2026-09-12
updated: 2026-09-12
---

## 배경

Phase 4 로 **냉장고가 채워졌다.** 재고·단가·보유/부족 판정이 실데이터로 돌아가므로 '냉장고 털기'가
비로소 의미를 갖고, '오늘 뭐먹지?'의 `냉장고 재료 우선` 정렬과 카드의 `보유/부족` 배지도 근거를
갖는다. Phase 2 가 만든 **공용 분류 블록**(나라·난이도·조리시간·칼로리)은 애초에 이 화면의
필터로 쓰려고 넣은 것이다 — 이번에 그 값이 처음으로 소비된다.

`/recommend` 는 **아직 한 줄도 없다**(라우트·컴포넌트·API 전무). `MealPlan` 모델과
`/api/meals/plans`(Phase 1) 는 이미 있으므로 계획표는 **저장 대상이 이미 존재**한다.

## 범위 (설계안 §7-4 · §11 · §15 Phase 5)

| # | 화면 | 경로 | 핵심 |
|---|------|------|------|
| S8 | 추천 허브 | `/recommend` | 오늘뭐먹지 · 식단계획표 · 즐겨찾기(개수 배지) 3항목 |
| S9 | 오늘 뭐먹지 | `/recommend/today` | 조건 입력 → 카드 생성 → **스와이프 덱** |
| S9-1 | 카드 상세 시트 | (시트) | 영양 4칸 · 재료 보유/부족 · 조리순서 요약 |
| S9-2 | 등록 확인 시트 | (시트) | 위로 밀면 **한 번 확인** 후 등록 |
| S8b | 냉장고 털기 | `/recommend/fridge` | 재고 고르기 → AI 탐색 → **재고만으로 가능한 것만** |
| S9b | 식단 계획표 | `/recommend/plan` | 기간(≤14일)·끼니 선택 → 날짜×끼니 표 → 셀 교체/비우기 → 저장 |
| — | 카드→레시피 | `POST /api/recipes/from-card` | 카드 하나로 전체 레시피(재료·조리법·영양) 생성·저장 |
| — | 영상 찾기 | 레시피 검색 결과 없을 때 | `yt-dlp ytsearch5` → 후보 5 → 선택 시 URL 인제스트(Phase 3 재사용) |

**S8c 즐겨찾기는 Phase 2 에서 이미 끝났다** — 허브에서 개수 배지와 함께 링크만 건다. 새로 만들지 않는다.

## Leader 확정 — API 계약

계약 파일(`src/types/api.ts`)은 **서버 담당 developer 가 단독으로 쓴다.** 화면 담당은 그 뒤에
읽기만 한다(NFS 에 잠금이 없어 같은 파일을 둘이 쓰면 조용히 덮어쓴다).

### 공통 카드 DTO

세 추천이 **같은 카드 모양**을 쓴다 — 상세 시트·등록 확인·`from-card` 가 전부 이 하나를 받는다.
카드마다 모양이 다르면 시트를 세 벌 만들게 된다.

```ts
export interface RecommendCardDto {
  /** 화면 키 전용. 저장하지 않는다(카드는 레시피가 아니다). */
  id: string
  name: string
  cuisine: Cuisine            // 기존 taxonomy 재사용
  difficulty: Difficulty
  cookTimeMin: number | null
  calories: number | null
  /** 한 줄 소개 — 덱 카드 본문 */
  summary: string
  ingredients: RecommendIngredientDto[]
  /** 조리순서 **요약**(3~6줄). 전체 레시피는 등록할 때 생성한다. */
  steps: string[]
  /** 재고 단가로 계산한 추정 재료비(못 내면 null) */
  estimatedCost: number | null
  ownedCount: number
  missingCount: number
  /** 냉장고 털기 전용 — 임박 재료를 쓰면 그 이름들 */
  expiringUsed: string[]
}

export interface RecommendIngredientDto {
  name: string
  amount: string | null
  /** `lib/recipes/match.ts` 의 **결정적** 판정. LLM 말이 아니다. */
  owned: boolean
}
```

### `POST /api/recommend/today`

```ts
export interface RecommendTodayInput {
  cuisine: Cuisine | 'ALL'
  /** 분. null = 전체. 직접 입력도 이 칸으로 온다 */
  cookTimeMaxMin: number | null
  difficulty: Difficulty | 'ALL'
  /** `1200kcal 이상`만 방향이 반대라 연산자를 값과 함께 보낸다(§7-4-5) */
  calorie: { op: 'lte' | 'gte'; v: number } | null
  preferInventory: boolean
  budgetUnder10k: boolean
  count: number               // 1~12
  /** '다시 추천' — 이미 보여준 음식 이름. 서버가 프롬프트 제외 지시에 넣는다 */
  exclude: string[]
}
export interface RecommendCardsDto {
  cards: RecommendCardDto[]
  requested: number
  /** 요청 장수보다 적게 나왔나 — 화면이 그 사실을 말해야 한다(§7-4-5 ②) */
  short: boolean
}
```

### `POST /api/recommend/fridge`

```ts
export interface RecommendFridgeInput { itemIds: string[] }
export interface RecommendFridgeDto extends RecommendCardsDto {
  /** 서버 2차 검증에서 **버린** 요리 수 — 화면이 "N개는 재고 밖 재료를 써서 제외" 라고 말한다 */
  dropped: number
}
```

**서버가 한 번 더 거른다(§7-4-2 ③).** LLM 이 목록에 없는 재료를 지어내므로, 반환된 재료를
`lib/recipes/match.ts` 로 **고른 재고 부분집합**에 대해 검증하고 **하나라도 빠지면 그 요리를 버린다.**
이것이 이 기능과 '오늘 뭐먹지?'의 핵심 차이이자 **Phase 5 완료 기준**이다.

정렬: 임박(D-3 이내) 재료를 많이 쓰는 순 → 조리시간 짧은 순.

### `POST /api/recommend/plan`

```ts
export interface RecommendPlanInput {
  startDate: string           // YYYY-MM-DD
  endDate: string             // startDate 포함 **최대 14일**로 서버가 클램프
  slots: MealSlot[]           // 복수 선택. 빈 배열은 400
}
export interface RecommendPlanDto {
  /** 초안이다 — **저장하지 않는다.** 사용자가 셀을 고친 뒤 저장을 눌러야 MealPlan 이 된다 */
  days: { date: string; cells: RecommendPlanCellDto[] }[]
  /** 프로필 연동 읽기 전용 */
  targetCalories: number | null
}
export interface RecommendPlanCellDto {
  slot: MealSlot
  name: string
  calories: number | null
  /** 기존 레시피와 이름이 맞으면 연결한다(있으면 상세로 갈 수 있다) */
  recipeId: string | null
}
```

**저장은 `POST /api/meals/plans/bulk`(신설)** 로 한 번에 보낸다. 셀마다 왕복하면 14일×4끼니 =
56 요청이고 중간 실패 시 **반만 저장된 계획표**가 남는다. 한 트랜잭션으로 그 기간·그 끼니의
기존 `MealPlan` 을 지우고 새로 넣는다(멱등 — 같은 초안을 두 번 저장해도 두 배가 되지 않는다).

### `POST /api/recipes/from-card`

카드 하나(`RecommendCardDto`)를 받아 **전체 레시피**(재료 단위·수량·조리 단계 전문·영양 4종)를
LLM 으로 생성해 `Recipe` 로 저장하고 `{ recipe: RecipeDto }` 를 돌려준다. 분류 4종은 **카드 값을
그대로** 넣고 `aiFilled` 배지를 단다(Phase 3 이 쓰는 그 배지 — 사용자가 저장 후 고칠 수 있어야 한다).

### `POST /api/recipes/video-search`

```ts
export interface VideoSearchInput { keyword: string }
export interface VideoSearchDto { results: VideoCandidateDto[] }
export interface VideoCandidateDto {
  url: string; title: string; uploader: string | null
  durationSec: number | null; thumbUrl: string | null
}
```

`yt-dlp "ytsearch5:<키워드> 레시피"` — **반드시 `lib/ingest/ytdlp.ts` 경유**(라우트에서 spawn 금지).
`-J` 를 쓰지 말 것: Phase 3 에서 652KB 가 256KB 캡에 잘려 JSON 파싱이 깨진 적이 있다 —
`--print '%(.{id,title,uploader,duration,thumbnail,webpage_url})j'` 로 필요한 필드만 받는다.
선택하면 **기존 URL 인제스트**(`POST /api/recipes/ingest`)로 넘긴다 — 새 파이프라인을 만들지 않는다.

## Leader 확정 — 설계 판단 3건

**① 추천은 동기 호출이다(잡 아님).** 설계안 §8 이 추천 카드를 10~40초로 잡았고 라우트 상한은
60초다. URL 인제스트(1~3분)와 달리 사용자가 화면에서 기다리는 것이 자연스럽다 — 대신 **로딩
상태와 취소**를 화면이 반드시 갖는다. 60초를 넘기면 `AbortController` 로 끊고 "조건을 좁혀
보세요"로 안내한다.

**② 보유/부족은 LLM 에게 묻지 않는다.** 카드의 `owned` 는 전부 서버가 `lib/recipes/match.ts` 로
다시 계산한다(§7-4 (3)). 프롬프트에 재고를 넣더라도 **판정은 코드가** 한다 — 데모·상세·장보기가
같은 함수를 쓰므로 화면마다 배지가 달라지지 않는다.

**③ 카드에서 달력으로 직행하지 않는다**(§7-4-5 ⑤). 카드 → 레시피 등록 → 레시피 상세의
`달력에 추가`. 기록이 레시피를 참조해야 나중에 영양·재료·조리법을 다시 볼 수 있다.

## 완료 기준 (설계안 §15)

1. **카드 선택 → 레시피 등록 → 달력 추가** e2e 성공 (실제 LLM 호출)
2. **냉장고 털기: 재고 밖 재료가 섞이면 그 요리를 버린다** — 지어낸 재료를 넣은 응답을 넣어도
   카드가 안 나오는 것을 테스트로 고정
3. 스와이프 덱 4제스처(탭·좌·우·위) 임계값대로 동작, 위 스와이프는 **확인 후에만** 등록
4. 계획표: 기간 14일 클램프 · 끼니 선택이 표의 열을 바꿈 · 저장 **멱등**
5. 360/390/412 세 폭 잘림 0건, 터치 타겟 44px
6. 타입체크 0 · 전체 테스트 통과 · eslint 0 errors · 빌드 성공

## Leader 사전 확인 — 외부 의존 2건 (2026-09-12, 실측)

착수 전에 Phase 5 가 기대는 바깥 두 가지를 직접 돌려 봤다. **둘 다 살아 있다.**

### ① home-m4-api (추천 카드·계획표 생성)
`GET http://192.168.219.100:8000/health` → **200**. `AI_API_MODEL=qwen2.5:14b-instruct`.

### ② yt-dlp 검색 (영상 찾기)
`yt-dlp 2026.08.19`, `--flat-playlist --no-warnings --print '%(.{...})j' "ytsearch5:<키워드> 레시피"`
→ **exit 0 · 1.5초 · 1,452바이트 · 5건**. (Phase 3 의 `-J` 는 652KB 였다 — 256KB 캡에 잘려
사고가 났던 그 값이다. `--print` 로 필요한 필드만 받으면 **450배 작다.**)

실측에서 나온, 구현이 틀리기 쉬운 지점 셋 — **리뷰·QA 체크 항목으로 삼는다**:

1. **출력은 JSON 배열이 아니라 NDJSON 이다** — 한 줄에 객체 하나씩 5줄. `JSON.parse(전체)` 는
   즉시 깨진다. 줄 단위로 파싱하고 **빈 줄·깨진 줄은 건너뛰되 개수를 세서** 전부 실패하면 오류로 올려야 한다.
2. **`thumbnail`(단수)은 flat-playlist 에서 비어 있을 수 있다.** `thumbnails` 배열은 오지만 URL 에
   만료되는 서명 쿼리(`sqp=`·`rs=`)가 붙어 있어 저장해 두면 나중에 깨진다. 영상 id 로
   `https://i.ytimg.com/vi/<id>/hqdefault.jpg` 를 **직접 만드는 쪽이 안전하다.**
3. **제목이 자동 번역돼 돌아온다 → `--extractor-args "youtube:lang=ko"` 를 반드시 붙인다.**
   같은 검색어(`김치찌개 레시피`)를 두 번 돌려 비교한 실측이다.

   | 옵션 | 돌아온 제목 |
   |------|------------|
   | 기본 | `Kimchi stew recipe that you can't fail at all.` · `Get the ultimate secret to the best kimchi jjigae for free` |
   | `youtube:lang=ko` | `절대 실패할 수 없는 김치찌개 레시피` · `현존하는 김치찌개 중에서 최고의 비법 공짜로 가져가세요` |

   한국어 영상인데 영어 제목이 뜨면 사용자는 자기가 찾던 그 영상인지 알아볼 수 없다.
   **옵션을 붙이는 쪽이 맞다**(비용 0, 속도 차이 없음).

## Leader 판단 — designer 가 올린 미결 6건 (2026-09-12)

designer 가 [[task-010-design-guide]] §9 로 올린 것들. **전부 여기서 닫는다** — 화면 담당이
판단하느라 멈추지 않게.

### ① `src/components/recipes/**` 소유권 → **화면 담당**
분담표에 빠져 있었다. Phase 5 범위 중 **영상 찾기**(검색 0건 진입)·**레시피 탭 `추천` 칩**·
**레시피 상세 「달력에 추가」** 가 전부 그 폴더다. 서버 담당은 `src/components/**` 를 아예
안 건드리므로 충돌이 없다. `src/components/home/**` 와 `src/components/common/api.ts` 도 같다.

### ② `apiPost` 에 `signal` 추가 → **한다**(덧붙이기만)
판단 ①(추천은 동기 호출 + 취소)을 지키려면 필요하다. **새 함수를 만들지 말고** 기존
`request()` 가 `signal` 을 넘기게만 고친다 — 내부 `send()` 는 이미 `RequestInit` 를 받으므로
한 줄이면 되고, **기존 호출부 30여 곳의 시그니처는 그대로**다(선택 인자).

### ③ 홈 「유통기한 임박」 → **Phase 5 에서 함께 채운다**
`HomeScreen.tsx:104` 의 자리글은 *"유통기한 임박은 Phase 4(냉장고), 「오늘 뭐먹지?」는 Phase 5"*
라고 적혀 있는데 **Phase 4 가 끝났는데도 그대로 남아 있다.** 앱을 열면 가장 먼저 보이는 화면에
"Phase 4" 라고 쓰인 점선 상자가 떠 있는 셈이다 — Phase 4 의 누락이다.
Phase 5 가 **같은 `<Section>` 을 CTA 로 갈아 끼우므로** 반만 채우면 이상해진다. 둘 다 채운다.
재고 D-day 는 Phase 4 가 이미 계산하므로 새 API 가 필요 없다.

### ④ `POST /api/meals/plans/bulk` 요청 모양 → **삭제 범위를 함께 보낸다**

designer 지적이 맞다. `cells` 만 보내면 서버가 **"사용자가 비운 칸"과 "원래 없던 칸"을 구분할 수
없어** 멱등이 깨진다(비운 칸이 안 지워지고 남는다). 그래서 **지울 범위를 명시적으로** 받는다:

```ts
export interface MealPlanBulkInput {
  startDate: string
  endDate: string
  slots: MealSlot[]          // 이 범위 × 이 끼니가 **삭제 대상**이다
  cells: MealPlanBulkCell[]  // 비운 칸은 그냥 여기 없다
}
export interface MealPlanBulkCell {
  date: string; slot: MealSlot
  name: string; calories: number | null; recipeId: string | null
}
```

한 트랜잭션: `deleteMany(범위 × 끼니)` → `createMany(cells)`. 같은 초안을 두 번 저장해도 결과가
같다. **서버 담당이 이 판단 전에 착수했으므로, 통합 시 Leader 가 실제 구현을 대조한다.**

### ⑤ 냉장고 털기 프롬프트 재료 수 상한 → **40개, 임박 오름차순**
재고가 수십 개면 프롬프트가 길어져 모델이 뒷부분을 흘린다. **D-day 오름차순으로 40개**까지만
넣는다(임박한 것이 먼저 들어가야 이 기능의 목적에 맞다). 잘렸으면 화면이 그 사실을 말한다.

### ⑥ 덱의 보이는 이전/다음 버튼 → **넣지 않는다**
데모에 없다. **데모가 화면 합의 기준**이므로 임의로 늘리지 않는다. 대신 designer 가 처방한
**비제스처 경로**(Enter=상세 · ←/→=이동 · ↑=등록 확인)는 전부 넣는다 — 접근성은 선택이 아니다.
실제로 써 보고 불편하면 피드백 라운드에서 사용자에게 묻는다.

### 덧: `ChipRow`/`Segmented` 터치 타겟 30~40px → **Phase 5 범위 밖**
공용 부품이라 고치면 이미 만든 화면 전부가 영향을 받는다. `Check.tsx` 히트영역 건과 함께
**별도 작업**으로 뺀다. Phase 5 는 새로 만드는 요소만 44px 을 지킨다.

### 덧: S8 허브 항목 순서 → **데모를 따른다**(오늘뭐먹지 → 즐겨찾기 → 계획표)
설계안 §11·이 문서 범위표는 계획표가 먼저인데 **데모가 기준**이다(CLAUDE.md). 설계안 쪽을
고치는 것은 설계 세션 몫 → [[OPS-QUEUE]].

## Leader 실측 — **LLM 을 실제로 불러 봤다** (2026-09-12)

서버 담당이 *"LLM 실호출 경로는 확인하지 못했다"* 고 명시해서, 통합 전에 Leader 가 직접 돌렸다.
`runJsonAnalysis` + 실제 프롬프트 모듈 + 살아 있는 home-m4-api 로 **DB 없이** 왕복시켰다.

### 좋은 소식 — JSON 계약은 버틴다
`today`·`fridge`·`plan` 셋 다 **첫 시도에 스키마 통과**했고, 냉장고 털기는 목록 밖 재료를 쓴
요리가 **0개**였다(2차 검증이 버릴 것이 없었다). 12장 요청은 1차에서 위반이 나 **재시도 1회로
복구**됐다 — 재시도 경로도 실제로 동작한다.

### 나쁜 소식 — **시간 추정이 통째로 틀렸다**

설계안 §8 은 추천 카드를 `10~40초` 로 적었고, 나(Leader)는 그 값을 믿고 판단 ①에서 "동기 호출"
이라 정했으며, 서버 담당은 거기에 맞춰 **55초 데드라인**을 걸었다. 실측은 이렇다:

| 요청 | 실측 | 55초에서 |
|------|------|---------|
| 오늘뭐먹지 3장(기본) | 43.5초 | 겨우 통과 |
| 오늘뭐먹지 7장 | 89.9초 | **504** |
| 오늘뭐먹지 12장 | 139.6초 | **504** |
| 냉장고 털기(8장) | 71.2초 | **504** |
| 계획표 14일×4끼니 | 88.5초 | **504** |

**기본값 말고는 전부 실패한다.** QA 에 가서야 "추천이 안 된다"로 발견됐을 것이고, 원인이
서버·모델·네트워크 어디인지 가리기도 어려웠을 것이다.

### 조치
`RECOMMEND_DEADLINE_MS` **55초 → 150초**(`src/lib/recommend/http.ts`, 근거표를 주석에 남김).
이 vhost 의 nginx `proxy_read_timeout` 은 **이미 600초**라 인프라 변경·sudo 가 필요 없다.
변경 후 최악 케이스(12장) 재측정: **81.0초, 시도 2회, 12장 요청에 4장 응답**(`short:true` 경로).

### 남은 숙제 (피드백 라운드에 사용자에게 물을 것)
90초 스피너는 **고친 것이 아니라 참을 만해진 것**이다. 제대로 된 답은 둘 중 하나다.
① 카드의 **이름·메타만 먼저** 받고 조리순서는 상세를 열 때 채우기(동기 유지, 체감 대폭 개선)
② URL 인제스트처럼 **백그라운드 잡 + 폴링**(설계안 §8 의 긴 작업 패턴과 일관)
지금 바꾸면 화면 담당 둘이 만들고 있는 동기 계약이 무너지므로 **이번 Phase 에서는 하지 않는다.**

### 부수 관찰
- 조건이 좁으면 모델이 **요청보다 적게** 준다(12장 요청 → 4장). 설계가 예상한 그대로이며
  `short:true` + 안내 문구로 처리된다 — 화면이 이걸 꼭 보여 줘야 한다.
- 같은 12장 요청이 139.6초 / 81.0초로 **편차가 크다**(모델 부하). 150초는 넉넉한 값이 아니다.

## Leader 판단 — 연결부 developer 가 올린 4건 (2026-09-12)

**넷 다 developer 판단이 맞다.** 각각 근거를 직접 확인했다.

### ① 임박 기준 D-3 (데모의 D-6 아님) → **승인**
데모가 기준이라는 원칙 때문에 뒤집을 뻔했는데, 확인해 보니 **데모가 자기 자신과 어긋나 있다**:

| 자리 | 데모 값 |
|------|--------|
| 홈 `renderHomeExp`(2734행) | `dday <= 6` |
| 분석 `an-soon`(2812행) | `dday <= 3` |
| 냉장고 행 경고색 `ddayTone` | `<= 3` |
| 설계안 §7-4-2 냉장고 털기 | **D-3** |
| 서버 계약 `expiringUsed` | **D-3** |

**4 대 1 이고, 홈만 혼자 6이다.** '임박'이 화면마다 다른 재료를 가리키면 사용자는 앱을
못 믿는다. D-3 하나로 모은 것이 맞다. → 데모 `renderHomeExp` 의 `<=6` 은 **데모 결함**으로
[[OPS-QUEUE]] 에 올린다.

### ② 냉장고 털기 배지 = "가장 급한 것 `{이름} D-n`" → **승인**
내 지시문("임박 개수")보다 데모(606·2738행)·designer 가이드가 맞다. 개수만 보여 주면
"3개 임박"에서 **무엇이** 급한지 모르니 어차피 눌러 봐야 한다.

### ③ 홈에도 자동 폐기 알림 추가 → **승인** (진짜 버그를 미리 막았다)
`GET /api/inventory` 주석이 확인해 준다 — *"조회할 때 유통기한 자동 폐기(sweep)가 일어난다"*,
그리고 응답의 `autoDiscarded` 가 **이번 조회에서** 몇 건이 사라졌는지 알려 준다.
즉 **먼저 조회한 화면이 그 사건을 가져간다.** 홈이 재고를 조회하기 시작한 이상, 홈이 알리지
않으면 사용자는 냉장고에 들어가도 *"3건이 자동 폐기됐습니다"* 를 **영영 못 본다** —
재료가 말없이 사라진다. 지연 평가 설계의 필연적 귀결이고, 새 조회자를 붙일 때마다 따라온다.

> 규칙으로 승격: **`GET /api/inventory` 를 새로 부르는 화면은 `autoDiscarded` 를 반드시
> 표시한다.** 부르기만 하고 안 알리면 다른 화면의 알림을 훔친다.

### ④ 영상 찾기 '부족' = 검색 결과 3건 미만 → **승인**
설계안 §7-2 의 *"없거나 부족하면"* 을 화면이 수치로 정해야 한다. 3은 합리적이다.

### 승인하지 않고 남겨 둔 것
- **홈 최악 조건(자동폐기 배너 + 끼니 4줄)에서 CTA 가 771~827px** 로 접히는 선(≈780)에 걸친다.
  임박 칩을 4→3 으로 줄이면 50px 을 되찾지만 **데모가 4개**라 임의로 줄이지 않은 판단을 지지한다.
  배너는 자동 폐기가 실제로 일어난 날에만 뜨므로 상시 상태가 아니다 → 피드백 라운드 관찰 항목.
- **영상 찾기의 `그만두기` 가 아직 요청을 끊지 못한다**(`apiPost` 에 `signal` 이 없다).
  화면 담당이 그 인자를 넣는 중이므로 **통합 때 Leader 가 `VideoSearchSheet` 한 곳을 연결한다.**

## 작업 분담 (파일 경계 — 겹치면 조용히 덮어쓴다)

| 역할 | 쓰는 파일 |
|------|----------|
| **developer(서버)** | `src/types/api.ts` · `src/lib/ai/prompts/{recommendCards,mealPlan,recipeFromCard}.ts` · `src/lib/recommend/**` · `src/app/api/recommend/**` · `src/app/api/recipes/from-card/` · `src/app/api/recipes/video-search/` · `src/app/api/meals/plans/bulk/` · `src/lib/ingest/ytdlp.ts`(검색 함수 추가만) |
| **designer** | (코드 없음) `agent-vault` 가이드 문서만 |
| **developer(화면)** | `src/app/(app)/recommend/**` · `src/components/recommend/**` · 진입점 2곳(`components/home`·`components/fridge`) |
| **Leader** | `docs/`·`agent-vault/`·`CLAUDE.md`·배포 |

---

## Designer 기록

(작성 예정)

## Developer 기록

(작성 예정)

## Reviewer 기록

### REV-006 — Phase 5 독립 감사(Read 전용). 판정: **PASS**(Critical 0 · High 1 · Medium 0 · Low 3)

대상: `src/lib/recommend/**` · `src/lib/ai/prompts/{recommendCards,mealPlan,recipeFromCard}.ts` ·
`src/app/api/recommend/**`(warmup 포함) · `src/app/api/recipes/{from-card,video-search}/` ·
`src/app/api/meals/plans/bulk/` · `src/lib/ingest/ytdlp.ts`(검색 함수) · `src/components/recommend/**` ·
`src/app/(app)/recommend/**` · `src/components/common/api.ts` · `components/{home,recipes,fridge,calendar}`
의 Phase 5 변경분(홈 임박·CTA, 냉장고 털기 진입, 레시피 추천 칩·영상 찾기·`filter=fav`, 상세 「달력에 추가」).

3인 인계 메모([[task-010-dev-server]]·[[task-010-dev-screens]]·[[task-010-dev-touchpoints]])가 스스로
적어 둔 이탈·미결 지점을 전부 코드로 추적했다. **개발자가 자체 보고한 이탈(§7-4-2 ③ 2차 검증,
`plans/bulk` eaten 건너뛰기, `api.ts` onMessage, RegisterConfirmSheet 취소 흐름)은 전부 재현·검증했고
문제없음을 확인했다.** 별도 발견은 아래 High 1 · Low 3 뿐이다.

**High**
- **yt-dlp 검색에 `--extractor-args "youtube:lang=ko"` 누락.** `src/lib/ingest/ytdlp.ts:402-413`
  (`buildSearchArgs`). Leader 가 착수 전 실측으로 직접 표까지 남기며 "반드시 붙인다"고 못박은
  항목(task-010-phase5-recommend.md "Leader 사전 확인 §③")인데 구현에 없다 — `COMMON_ARGS`에도
  없고 `buildSearchArgs`에도 없다. 재현: `buildSearchVideos('김치찌개')` → 실제 yt-dlp 호출 시
  Leader 실측표대로 영어로 자동 번역된 제목(`Kimchi stew recipe that you can't fail at all.`)이
  돌아온다. 한국어 앱에서 한국어 검색어로 찾은 영상의 제목을 사용자가 알아볼 수 없어 이 기능의
  존재 이유(검색 결과가 없을 때 후보를 보고 고르는 것)가 무너진다. 테스트(`videoSearch.test.ts`)에도
  이 옵션을 검사하는 케이스가 없다 — Phase 3 `buildMetaArgs` 무테스트 사고와 같은 패턴. **고칠 곳**:
  `buildSearchArgs`에 `'--extractor-args', 'youtube:lang=ko'` 추가 + 회귀 테스트 1건.

**Low**
- `src/app/api/recommend/today/route.ts:23` 주석이 "전체 데드라인(55초)"라고 남아 있다. 실제 값은
  `src/lib/recommend/http.ts:54`의 `RECOMMEND_DEADLINE_MS = 180_000`(Leader가 실측 후 55→150→180초로
  올린 값, 근거는 같은 파일 8~47행 주석). 기능은 정상(코드가 `deadlineBudget()`을 통해 실제
  상수를 읽으므로 주석과 무관하게 180초로 동작) — 순수 문서 노후화지만, 다음 세션이 이 주석만
  보고 예산을 다시 줄이는 사고를 유발할 수 있다. `fridge/route.ts`·`plan/route.ts`는 이런 문구가
  없어 `today/route.ts`만의 문제다.
- `PLAN_MAX_DAYS = 14`가 서버(`src/lib/ai/prompts/mealPlan.ts:27`, `plan.ts:29`가 재수출)와 화면
  (`src/components/recommend/recommendView.ts:327`)에 **독립된 리터럴로 중복 정의**돼 있다. 화면이
  서버 전용 모듈을 import할 수 없다는 제약(§⑤ 참고) 때문에 생긴 불가피한 면이 있지만, 한쪽만
  고치면 화면 클램프(14일)와 서버 클램프가 갈라진다 — 화면은 "최대 14일"이라 안내하는데 서버가
  다른 값으로 자르는 상황이 가능해진다. `@/types/api.ts`처럼 양쪽이 이미 함께 보는 파일로 상수를
  옮기면(다른 상수들도 이미 그렇게 재수출한다, `cards.ts:36` `Cuisine` 참고) 없앨 수 있는 중복이다.
- `src/lib/recommend/bulk.ts`(88~109행)는 같은 `(date, slot)` 쌍을 가리키는 셀이 저장 요청 안에
  두 번 들어와도 막지 않는다 — `MealPlan.order` 필드가 슬롯당 다건을 스키마상 허용하기 때문에
  터지지는 않지만(같은 슬롯에 두 행이 그대로 생김), UI 모델("표의 한 칸 = 한 끼")과는 어긋난다.
  현재 화면 코드(`recommendView.ts`의 `planBulkCells`는 `date×slot`을 순회하며 셀 하나만 뽑는다,
  `PlanCellSheet`도 슬롯 하나만 편집)로는 재현 경로를 찾지 못했다 — **방어적 코드 제안** 수준으로
  Medium이 아니라 Low로 남긴다. 고치려면 `parseBulkCells`나 `saveMealPlansBulk`에서
  `(date, slot)` 중복을 400으로 거부하거나 마지막 값으로 접으면 된다.

**중점 확인 8건 — 결과**

① **소유자 검사**: 신규 라우트 7개(`today`·`fridge`·`plan`·`warmup`·`from-card`·`video-search`·
`plans/bulk`) 전부 `auth()` 미로그인 401 확인. 리소스 id를 받는 두 곳(`fridge`의 `itemIds`,
`plans/bulk`의 `recipeId`)은 둘 다 `userId` 조건이 쿼리 안에 있어 남의 id는 **조회조차 안 되고**,
못 찾으면 404 하나로 수렴한다(403 분리 없음 → 존재 여부 안 샘) — `fridge/service.ts:196-199`,
`bulk.ts:40-51`(`assertRecipesOwned`, 하나라도 남의 것이면 전부 거부). **문제없음.**

② **프롬프트 인젝션**: 사용자 입력이 프롬프트에 들어가는 4개 경로(오늘뭐먹지의 재고 이름·제외
목록 `recommendCards.ts:232-243`, 냉장고 털기 재고 텍스트 `recommendCards.ts:304`, 계획표 레시피
제목 `mealPlan.ts:136-144`, 카드→레시피의 카드 전체 `recipeFromCard.ts:82-87`) 전부 `sealUntrusted`
+ `newDataFence`로 봉인돼 있고, 세 프롬프트 모두 `INJECTION_GUARD` 지시문과 `system` 메시지 우선
순서를 지킨다. `recipeFromCard.ts` 헤더 주석이 "카드는 우리 LLM이 만들었지만 화면을 왕복해서
돌아온다 — 신뢰하지 않는다"를 명시하고 실제로 그렇게 짜여 있다. **문제없음.**

③ **냉장고 털기 2차 검증**: `service.ts:196-231`의 `recommendFridge`가 `loadSelectedStock(userId,
itemIds)`로 **고른 재고만** 읽고, `buildStockIndex(stock)`로 그 부분집합만의 인덱스를 만든 뒤
`verifyDishesAgainstStock(dishes, allowed)`(`fridge.ts:99-119`)에 넘긴다 — 전체 냉장고가 아니라
정확히 고른 것만 통과 기준이 된다(6개 중 2개만 고르면 나머지 4개를 쓰는 요리는 반드시 버려진다).
매칭은 `lib/recipes/match.ts`(Phase 4, 불변) 단일 함수 — 최소 2글자 부분일치라 "물"·"파" 같은
1글자 재료의 오탐은 이미 막혀 있다(그 이상의 `대파`↔`파` 병합 이슈는 Phase 4 기존 이슈로 이번
범위 밖, ACTIVE.md 기록). **문제없음.**

④ **`/api/meals/plans/bulk` 멱등성·파괴성**: `bulk.ts`의 `where`가 `{userId, date: 범위, slot: {in:
slots}}`로 **정확히 요청한 끼니만** 삭제 대상이다(고르지 않은 끼니는 `where`에 안 걸려 안전).
`eaten:true`는 먼저 읽어 `eatenKeys`로 기억한 뒤 `deleteMany({..., eaten:false})`로 안 먹은 것만
지우고, 새로 넣을 때도 `eatenKeys.has(key)`면 그 칸을 **삽입하지 않고 건너뛴다**(93-96행) — 그래서
같은 슬롯에 먹은 행 하나만 남고 두 줄이 생기지 않는다. 같은 입력을 두 번 보내면: 1회차가 만든
비먹음 행을 2회차가 지우고 같은 cells로 다시 채워 결과가 같다(멱등 확인). `parseBulkCells`
(`plan.ts:179-228`)가 범위 밖 날짜·미선택 끼니를 조용히 버리지 않고 400으로 거부해 삭제 범위와
삽입 범위가 항상 일치한다. **문제없음**(중복 셀 방어는 위 Low 항목 참고).

⑤ **`src/lib/recommend/**` 브라우저 번들 누출**: `grep -rn "from '@/lib/recommend" src/components
src/app/(app)` 결과 0건. 화면은 전부 `@/types/api`의 DTO 타입만 import하고, `@/types/api`가 재수출
하는 `Cuisine`도 `lib/recipes/taxonomy.ts`(prisma 미의존)에서 온다. **문제없음.**

⑥ **yt-dlp 인자 조립**: `buildSearchArgs`(`ytdlp.ts:402-413`)가 검색어를 `buildSearchQuery`로
조립한 **문자열 하나**를 배열의 **마지막 원소**로 두고(`run()`은 `spawn` argv, 셸 없음),
`videoSearch.test.ts:61-68`이 셸 메타문자(`; rm -rf / && $(whoami)`)를 넣어도 옵션으로 쪼개지지
않음을 회귀로 고정했다 — 옵션 주입 불가 확인. `--print '%(.{...})j'`로 필드를 좁혀 Phase 3 사고
(`-J` 652KB 잘림)를 반복하지 않고, `stdout.split('\n')`로 **줄 단위** 파싱하며 `truncated`면 던진다
(`ytdlp.ts:492-506`) — NDJSON 처리 정확. **다만 `--extractor-args "youtube:lang=ko"`가 빠진 것은
위 High 참고.**

⑦ **타임아웃 정합성**: 서버 `RECOMMEND_DEADLINE_MS=180_000`(`http.ts:54`)과 화면
`RECOMMEND_TIMEOUT_MS=195_000`(`recommendActions.ts:36`)은 195>180이라 **서버가 먼저 이유를 말하고
화면은 그 뒤에 끊는다** — 어긋남 없음(화면 주석이 과거 55/60초 조합의 사고를 스스로 기록해 뒀고
현재 값은 그 사고를 재현하지 않는다). `warmup/route.ts:46-54`의 `void chatMessages(...).catch(()=>
{})`는 `.catch`가 붙어 있어 거부돼도 UnhandledPromiseRejection이 되지 않는다(클라이언트 쪽
`warmUpModel()`도 동일 패턴). **문제없음**(다만 `today/route.ts` 주석 노후화는 위 Low 참고).

⑧ **스와이프 덱 상태 누수**: `SwipeDeck.tsx`가 노출하는 `reset()`(88행)이 `TodayScreen.tsx`의
`closeSheet()`(144-150행)에서 호출되고, 그 `closeSheet`가 `RegisterConfirmSheet`의 `onCancel`
(`onCancel={closeSheet}`)과 `CardDetailSheet`의 `onClose`로 **둘 다** 연결돼 있다. `Sheet.tsx`는
✕ 클릭(77행)·배경 탭(53-55행, `onMouseDown` + `e.target===e.currentTarget`)·Esc(37-39행) 셋 다
내부에서 같은 `onClose` prop 하나를 부르므로 세 경로 전부 `deckRef.current.reset()`으로 수렴한다
(RegisterConfirmSheet의 `아니요` 버튼도 같은 `onCancel`). `reset()`은 맨 앞 카드의 인라인
`transform`·`opacity`·`transition`만 비우고(81-86행), `index` 변경 시엔 `useLayoutEffect`(93-95행)가
전 카드의 인라인 스타일을 비워 등록 성공 경로의 DOM 재사용도 커버한다. 포인터 캡처는
`pointerup`/`pointercancel`/`lostpointercapture` 세 이벤트가 전부 같은 `finish()`로 수렴해 해제
누락 경로를 찾지 못했다(`setPointerCapture`가 예외를 던지는 극단적 상황에서만 이론상
`dragRef`가 안 풀릴 수 있으나 실기기에서 재현 불가능에 가까움 — Low로 올릴 근거 부족해 기록만).
**문제없음.**

**6영역 확인 요약**: 아키텍처(외부 도구 전용 모듈 경유·API 봉투 계약 100% 준수) 발견 없음 ·
유지보수성(보유/부족 단일 함수 재사용 확인, 하드코딩 Low 1건) · 안정성(트랜잭션·타임아웃 문제없음,
잡 상태전이는 Phase5 범위(동기 호출)라 해당 없음) · 운영성(로그/사용자 문구 분리 일관) 발견 없음 ·
성능(N+1 없음, 월 집계 쿼리·대용량 스트리밍은 이번 Phase 변경 범위 밖) · 보안(위 ①⑥ 참고, High 1건).

```json
{
  "reviewId": "REV-006",
  "status": "PASS",
  "issues": [
    {
      "issue": "yt-dlp 영상 검색에 --extractor-args \"youtube:lang=ko\" 미적용 — Leader 실측 요구사항 누락",
      "severity": "HIGH",
      "component": "src/lib/ingest/ytdlp.ts:402-413 (buildSearchArgs)",
      "risk": "한국어 검색어로 찾은 한국 요리 영상의 제목이 영어로 자동 번역돼 반환되어 사용자가 원하는 영상을 식별할 수 없다 — 영상 찾기 기능이 사실상 무력화된다",
      "evidence": "task-010-phase5-recommend.md의 Leader 실측표(기본 옵션 시 'Kimchi stew recipe...' vs lang=ko 옵션 시 '절대 실패할 수 없는 김치찌개 레시피')와 비교해 buildSearchArgs에 해당 옵션이 없음을 코드로 확인. videoSearch.test.ts에도 검증 케이스 없음",
      "recommendation": "buildSearchArgs 반환 배열에 '--extractor-args', 'youtube:lang=ko' 추가 후 회귀 테스트 1건 추가"
    },
    {
      "issue": "today/route.ts 주석이 데드라인을 55초로 서술(실제 180초)",
      "severity": "LOW",
      "component": "src/app/api/recommend/today/route.ts:23",
      "risk": "기능 영향 없음(런타임은 http.ts의 실제 상수를 읽음) — 향후 세션이 주석만 보고 값을 되돌리는 회귀를 유발할 수 있음",
      "evidence": "src/lib/recommend/http.ts:54 RECOMMEND_DEADLINE_MS = 180_000 과 today/route.ts:23 '전체 데드라인(55초)' 문구 불일치",
      "recommendation": "주석을 180초로 갱신하거나 http.ts 주석을 참조하도록 수정"
    },
    {
      "issue": "PLAN_MAX_DAYS(14)가 서버·화면에 독립 리터럴로 중복 정의",
      "severity": "LOW",
      "component": "src/lib/ai/prompts/mealPlan.ts:27, src/components/recommend/recommendView.ts:327",
      "risk": "한쪽만 고치면 화면 안내와 서버 클램프가 어긋날 수 있음(드리프트 위험)",
      "evidence": "두 파일에 동일한 리터럴 14가 각각 export const로 정의됨. cards.ts:36의 Cuisine처럼 @/types/api 재수출 패턴이 이미 있음에도 이 상수는 그 패턴을 쓰지 않음",
      "recommendation": "@/types/api.ts 로 상수를 옮기고 서버·화면 양쪽이 그것을 import"
    },
    {
      "issue": "plans/bulk 저장 시 동일 (date,slot) 중복 셀에 대한 방어 없음",
      "severity": "LOW",
      "component": "src/lib/recommend/bulk.ts:88-109, src/lib/recommend/plan.ts:179-228 (parseBulkCells)",
      "risk": "MealPlan.order가 슬롯당 다건을 스키마상 허용해 예외는 나지 않지만, 같은 끼니에 두 행이 들어가 '표의 한 칸=한 끼' UI 모델과 어긋날 수 있음. 현재 화면 코드 경로로는 재현되지 않음(방어적 제안)",
      "evidence": "parseBulkCells가 date/slot 조합의 중복을 거부하거나 접지 않고 배열 그대로 반환, saveMealPlansBulk도 순회 중 중복 제거를 하지 않음",
      "recommendation": "parseBulkCells에서 (date,slot) 중복을 400으로 거부하거나 마지막 값으로 접는 처리 추가(낮은 우선순위)"
    }
  ],
  "summary": { "critical": 0, "high": 1, "medium": 0, "low": 3 },
  "high_risk_areas": [
    "영상 찾기 실호출: 실제 한국어 검색어로 유튜브 검색 후 후보 제목이 한국어로 오는지 육안 확인(위 HIGH-1 재현 여부)",
    "냉장고 털기 2차 검증 실호출: 실제 재고 일부만 선택 후 AI로 레시피 찾기 → dropped>0 케이스와 카드 재료가 고른 재고 안에만 있는지 실데이터로 확인",
    "식단 계획표 저장 멱등성: 같은 초안을 두 번 '달력에 저장' 눌러 MealPlan 행이 두 배로 늘지 않는지, 끼니 하나를 '먹음'으로 체크한 뒤 그 날짜·끼니를 포함해 다시 저장해 keptEaten이 정확한지 실DB로 확인(서버·화면 담당 모두 DB 경로 미실행 상태)",
    "스와이프 덱 실기기 터치: 프로그램 발사 이벤트가 아니라 실제 손가락 제스처로 4제스처 + touch-action:none이 세로 스크롤을 실제로 막는지",
    "타임아웃 실측: 카드 7장·계획표 14일×4끼니처럼 Leader 실측에서 오래 걸렸던 케이스를 실제로 돌려 195초 안에 서버가 먼저 504/성공으로 응답하는지(콜드스타트 포함)",
    "허브 즐겨찾기 링크(/recipes?filter=fav)가 실제로 즐겨찾기만 걸러 보여주는지(터치포인트 담당이 수정했다고 자체 보고했으나 실행 미확인)"
  ]
}
```

## QA 기록

(작성 예정)


---

## Leader 최종 요약 (2026-09-13)

**Phase 5 완료.** 추천 허브·오늘 뭐먹지(스와이프 덱)·냉장고 털기·식단 계획표 + 카드→레시피 +
영상 찾기 + 진입점 4곳. 라우트 11개 신설, 테스트 **449/449**, eslint 0 errors, 빌드·배포 완료.

### 완료 기준 검증 결과

| # | 기준 | 결과 |
|---|------|------|
| ① | 카드 → 레시피 등록 → 달력 추가 e2e | ✅ **실 LLM 으로 통과** — 카드 3장(46초) → `김치두부찌개` 등록(34초, 재료 6·단계 5·500kcal) → 2026-09-14 저녁 계획 생성 |
| ② | 냉장고 털기가 재고 밖 재료를 버린다 | ✅ 카드 2장 **전부 부족 0 · dropped 0**, 임박 재료(김치·두부·대파) 사용 |
| ③ | 스와이프 덱 4제스처 | ⚠️ **자동화 미검증** — Playwright 가 포인터 이벤트를 못 만든다. 코드 감사로는 통과(reviewer ⑧). **실기기 확인 필요** |
| ④ | 계획표 클램프·열 변경·저장 멱등 | ✅ 서버 응답이 요청 끼니와 정확히 일치, 클램프 동작. 멱등은 reviewer 코드 감사로 확인 |
| ⑤ | 3폭 잘림 0 · 44px | ✅ QA 실측 |
| ⑥ | 타입체크·테스트·lint·빌드 | ✅ |

### Leader 가 통합에서 잡은 것 (전부 실측 기반)

1. **모델 콜드 스타트 147.7초** — 추천이 계속 504 로 죽어 데드라인을 55→150→180초로 올렸으나
   여전히 실패했다. 가장 짧은 프롬프트(응답 토큰 2개)로 재 보니 **147.7초**, 곧바로 다시 부르니
   **0.18초**. 느린 것은 생성이 아니라 **14B 모델 적재**였다. → `POST /api/recommend/warmup`
   신설(조건 고르는 동안 예열, 63ms 에 202). **근본 해결은 Ollama `keep_alive` — 사용자 조치.**
2. **화면 타임아웃이 60초로 남아 있었다** — 서버 180초인데 화면이 먼저 끊으면 서버가 준비한
   504 안내가 사용자에게 도달하지 못한다. 195초로 맞추고 **두 값이 서로를 가리키게** 주석을 달았다.
3. **허브의 즐겨찾기 링크가 조용히 망가져 있었다** — `/recipes?filter=fav` 로 보내는데 목록 화면이
   주소를 안 읽어 전체 목록이 떴다. 칩 키(`RECIPE_FILTER_CHIPS`)만 받도록 마운트에서 읽게 했다.
4. **영상 찾기 `그만두기` 가 요청을 안 끊었다** — `apiPost` 의 `signal` 이 뒤늦게 생겨 연결했다.
5. **모델이 중국어 요리명을 보냈다**(`燕麦粥`) — 프롬프트가 한국어를 요구해도 어긴다. ajv 는
   유효한 문자열이라 통과시킨다 → `koreanName.ts` 신설, 두 `extraCheck` 에 연결(재시도 1회로 복구).
   **검증하지 않는 지시는 지켜지지 않는다.**

### reviewer 지적 반영 (PASS · Critical 0 · High 1 · Low 3)

- **High-1 `--extractor-args youtube:lang=ko` 누락** → 추가 + **테스트로 고정**. 실호출로 확인:
  `절대 실패할 수 없는 김치찌개 레시피`(이전에는 `Kimchi stew recipe that you can't fail at all.`)
- Low-1 낡은 55초 주석 정정, Low-2 `PLAN_MAX_DAYS` 를 `types/api.MEAL_PLAN_MAX_DAYS` 로 단일화
- Low-3(bulk 중복 셀)은 현재 화면 경로로 재현되지 않아 **미반영** — 방어 코드는 재현 사례가 생기면 넣는다

### QA 가 올린 '의심 결함'은 결함이 아니었다

*"아침·점심을 골랐는데 표에 저녁만"* → `DEFAULT_SLOTS` 가 **세 끼니를 미리 선택**해 두므로 두 번의
탭은 **선택이 아니라 해제**였다. 표는 옳았다. 서버 응답도 요청 끼니와 정확히 일치함을 실측했다.
다만 **검증자가 선택 상태를 반대로 읽었다는 사실 자체**는 칩의 선택 표시가 약하다는 신호다 →
피드백 라운드 관찰 항목.

### 남긴 것

- **실기기 스와이프 검증**(QA 자동화 불가) — 사용자 확인 필요
- 카드 상세의 **탄·단·지가 `—`** — `RecommendCardDto` 에 없다. 카드는 미리보기이고 등록하면 채워진다.
  넣으려면 이미 40~90초인 생성에 필드 3개×N장을 더해야 해 **일부러 넣지 않았다.**
- **추천 응답 체감 속도** — 예열해도 20~90초다. 근본 개선은 ① 이름·메타만 먼저 받고 조리순서는
  상세에서 채우기 ② 백그라운드 잡. **사용자가 써 보고 판단할 항목.**
