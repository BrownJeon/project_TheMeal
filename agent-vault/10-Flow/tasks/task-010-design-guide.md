---
task_id: task-010-design-guide
title: "Phase 5 추천 3종 — 화면 구현 가이드 (S8 · S9 · S9-1 · S9-2 · S8b · S9b)"
status: ready
role: designer
tags:
  - type/guide
  - domain/recommend
  - domain/ui
related_tasks:
  - task-010-phase5-recommend
aliases:
  - Phase5 화면 가이드
  - 추천 화면 가이드
created: 2026-09-12
updated: 2026-09-12
---

# Phase 5 추천 3종 — 화면 구현 가이드

> 작업지시서는 [[task-010-phase5-recommend]] 다. API 계약·설계 판단 3건은 거기 있고, 이 문서는
> **화면**만 다룬다. 둘이 어긋나면 task-010 이 맞다.
>
> **데모(`docs/demo/themeal-demo.html`)가 화면 합의 기준이다.** 이 문서의 모든 수치는 데모의 CSS·JS 를
> 실제로 읽어서 계산했고, 근거 줄 번호를 함께 적었다. 데모와 다르게 가는 지점은 §8 에 따로 모아 뒀다 —
> 그 목록 밖에서 데모와 다르게 구현하면 그것은 결함이다.

---

## 0. 읽는 순서

1. 이 문서 §1(숫자) · §2(공용 부품) — 여기 없는 것을 새로 만들지 마라.
2. 만들 화면의 §3-x.
3. 스와이프 덱은 §4 를 통째로.
4. 코드 쓰기 직전에 §6(하지 말 것).

---

## 1. 확정한 숫자 — 한 표

| 항목 | 값 | 근거 |
|------|-----|------|
| 기준 뷰포트 | 412×892, **접히는 선 ≈780px** | [[mobile-viewport-checklist]] |
| 검증 폭 | **360 / 390 / 412** 세 폭 | 앱 WebView ≈390px |
| 덱 카드 폭 | `84%` / `max-width:236px` | 데모 337행 `.deck` |
| 덱 카드 전체 높이 | **445px** (`aspect-ratio: 236/445`) | 데모 337행 — §5-1 에서 산술 검증 |
| 덱 미디어 | `aspect-[var(--media-ar)]` = 4/5 → **295px** | 236 × 5/4 |
| 덱 본문 예산 | **150px** (445 − 295), **여유 0px** | §5-1 |
| 카드 배지(부족 N / 전부 보유) | `absolute left-2.5 top-2.5` | 데모 353행 주석(겹침 사고) |
| 계획표 날짜 열 | **40px** 고정 (sticky left) | §5-2 |
| 계획표 끼니 열 최소 폭 | **90px** | 360px에서 3열까지 가로 스크롤 없음 (§5-2) |
| 계획표 셀 최소 높이 | 셀 52px, **누르는 `<button>` 자체가 44px↑** | 체크리스트 "44px 은 행 높이가 아니다" |
| 계획표 최대 기간 | **14일** (서버 클램프 + 화면 클램프 둘 다) | 데모 2153행 |
| 냉장고 털기 칩 접힘 | **5줄(194px)** 넘으면 접고 `+N개 더 보기` | §5-3 |
| 추천 호출 타임아웃 | **60초** → `AbortController` 중단 | task-010 판단 ① |
| 본문 글자 | 14px, 보조 12.5px, 최소 11px | 모바일 UI 원칙 |
| 터치 타겟 | 44px↑ (리스트 행 56px) | 〃 |

### 접히는 선(780px) 안에 들어와야 하는 것 — 화면별

계산은 전부 `AppBar 52px + 콘텐츠 상단 여백 8px` 부터 누적했다.

| 화면 | 780px 안에 반드시 | 실측(412폭) | 여유 |
|------|------------------|------------|------|
| S8 허브 | 3개 항목 카드 전부 + 안내문 | 안내문 끝 **≈360px** | 420px |
| S9 조건 입력 | 6개 조건 그룹 + `카드 생성` 버튼 | 버튼 하단 **≈590px** | 190px |
| S9 조건 입력(직접입력 3칸 모두 열림) | 〃 | 버튼 하단 **≈752px** | 28px — **경계** |
| S9 덱 | 카드 전체(445) + 힌트 + 버튼 줄 | 버튼 줄 하단 **≈628px** | 152px |
| S8b 재료 고르기 | 접힌 칩 5줄 + `AI로 레시피 찾기` | 버튼 하단 **≈486px** | 294px |
| S8b 결과 | **첫 카드 전체** | 첫 카드 하단 **≈777px** | 3px — **경계** |
| S9b 기간 설정 | 기간 카드 + `계획표 만들기` | 버튼 하단 **≈400px** | 380px |
| S9b 초안 | 접힌 조건 줄 + 요약 + 표 머리 + 3행 이상 | 3행 하단 **≈384px** | 9행 보임 |

> **경계 두 곳은 QA 체크 항목이다.** S9 조건입력에서 조리시간·칼로리·카드장수 직접입력을 **셋 다**
> 열면 CTA 가 752px 이다 — 여기서 조건 그룹 간 여백을 1px 라도 키우면 CTA 가 접히는 선 밖으로 나간다.
> S8b 결과 첫 카드도 같다(777px) — 카드 본문에 줄이 하나 더 붙으면 바로 넘어간다.

---

## 2. 공용 부품 — 새로 만들지 말 것

| 필요한 것 | 쓸 것 | 경로 |
|-----------|-------|------|
| 하단 시트 | `Sheet` (✕ 44px·배경탭·Esc·포커스 복귀·배경 스크롤 잠금 내장) | `src/components/common/Sheet.tsx` |
| 카드·섹션·배지·버튼·필드·빈상태·로딩·오류 | `Card` `Section` `SectionHeader` `Badge` `Btn` `BtnRow` `Field` `EmptyBlock` `LoadingBlock` `ErrorBlock` | `src/components/common/ui.tsx` |
| 토스트 | `useToast()` + `<Toast/>` | `src/components/common/Toast.tsx` |
| 체크 표시(히트영역 44px·키보드 내장) | `Check` (`inRow` 로) | `src/components/common/Check.tsx` |
| 두 번 눌러야 실행 | `ConfirmButton` | `src/components/common/ConfirmButton.tsx` |
| 접미 단위 숫자칸 (분·kcal·장) | `UnitInput` (**폭 실측 내장 — 패딩 직접 계산 금지**) | `src/components/common/UnitInput.tsx` |
| 단일선택 칩 줄(가로 스크롤·블리드 내장) | `ChipRow` | `src/components/recipes/ChipRow.tsx` |
| 끼니·소수 선택 | `Segmented` | `src/components/common/Segmented.tsx` |
| 카드 썸네일 면(4:5·색면 폴백·제목 얹기) | `MediaSurface` + `KcalTag`/`RatingTag` | `src/components/recipes/RecipeMedia.tsx` |
| `←` 뒤로 | `goBackOr(router, fallback)` — **`router.push` 금지** | `src/components/common/navigation.ts` |
| API 호출·봉투 해제·401 처리 | `apiGet/apiPost/errorMessage` | `src/components/common/api.ts` |
| 나라·난이도·시간/칼로리 구간 낱말 | `CUISINES` `DIFFICULTIES` `COOK_TIME_BUCKETS` `CALORIE_BUCKETS` | `src/lib/recipes/taxonomy.ts` |
| 끼니 낱말 | `MEAL_SLOTS` `SLOT_LABEL` | `src/types/api.ts` |
| 숫자 표기 | `fmtNum` | `src/components/common/format.ts` |
| 레시피 목록/상세 조회 | `fetchRecipes` `fetchRecipe` | `src/components/recipes/recipeActions.ts` |
| 재고 조회 | 냉장고의 조회 함수 재사용 | `src/components/fridge/inventoryActions.ts` |

> **조건 칩을 손으로 적지 마라.** 나라·난이도는 `taxonomy.ts` 에서 그려 낸다. 데모도 그렇게 했고
> (`buildFilterChips()`, 1561행) 그 이유를 주석에 적어 뒀다 — 등록 화면과 필터가 각자 목록을 들면
> **등록한 레시피가 어떤 조건으로도 안 걸린다.**

---

## 3. 화면별 구현 가이드

### 3-1. S8 추천 허브 `/recommend`

**목적** 추천 3종의 입구. **진입** 홈 CTA·홈 앱바 ✨·레시피 탭 앱바 `추천` 칩. **복귀** `goBackOr(router,'/home')`.

**UI 구조** (데모 760~770행 그대로)

```
header  ← (44px) | 추천                       ← AppBar 아님. 스택 화면용 자체 헤더(장보기와 같은 모양)
content px-4
  [Card button]  오늘 뭐먹지?      ›          → /recommend/today
                 카드 고르고 스와이프로 골라 담기
  [Card button]  즐겨찾기        (배지 N)     → /recipes?filter=fav
                 별표한 레시피만 모아보기
  [Card button]  식단 계획표 만들기  ›         → /recommend/plan
                 기간·끼니 골라 한 번에
  divider
  안내문 2단락 (12.5px, text-ink3)
```

- **항목 순서는 오늘뭐먹지 → 즐겨찾기 → 식단계획표다**(데모 764~766행). 설계안 §11·task-010 표는
  다른 순서를 적어 두었다 → §8-① 참조. **데모를 따른다.**
- **냉장고 털기는 여기 없다.** 안내문 둘째 단락이 "냉장고에 남은 재료만으로 찾고 싶다면 **냉장고 화면의
  냉장고 털기**를 쓰세요" 라고 길을 알려 준다(데모 768행). 링크를 추가하지 마라 — 재료 고르기가
  재고 화면 맥락 안에 있어야 의미가 있어서 입구를 하나로 둔 것이다.
- 각 항목은 `<Card>` 를 `<Link>` 로 감싸지 말고 **`<Link>` 자체에 카드 스타일**을 준다(중첩 인터랙티브 금지).
  높이는 자연히 72px 이 나온다(≥56px ✓).

**API**

| 언제 | 엔드포인트 | 파라미터 | 쓰는 필드 | 실패 처리 |
|------|-----------|---------|----------|----------|
| 마운트 1회 | `GET /api/recipes` | `favorite=1&limit=1` (`fetchRecipes({chip:{favorite:'1'},limit:1})`) | `total` | **배지를 아예 그리지 않는다.** `0` 으로 표시하면 거짓말이다 |

**상태** `favCount: number | null`(null=아직/실패) 하나. 로딩 블록 없음 — 배지 자리만 비운다.

---

### 3-2. S9 오늘 뭐먹지 `/recommend/today`

**목적** 조건 → 카드 생성 → 스와이프 덱. **진입** 허브·홈 CTA. **복귀** `goBackOr(router,'/recommend')`.

**단계(`phase`)는 3개다 — 한 화면 안에서 갈아 끼운다** (데모 1699~1701행과 같은 구조).

```
phase 'form'   조건 입력           ┐
phase 'busy'   생성 중 + 취소       ├ 한 라우트, 한 스크롤
phase 'deck'   스와이프 덱          ┘
```

**UI 구조 — `form`** (데모 777~796행)

```
content px-4 pt-2
  Field 나라        ChipRow  [전체][한식][일식][양식][중식][동남아][기타]   ← taxonomy.CUISINES
  Field 조리 시간   ChipRow  [전체][15분 이내][30분 이내][1시간 이내][직접 입력]
                   ↳ 'custom' 일 때만 UnitInput unit="분 이내" max-w-[170px] (1~240)
  Field 난이도      ChipRow  [전체][초간단][일반][복잡]                      ← taxonomy.DIFFICULTIES
  Field 칼로리      ChipRow  [전체][600kcal 이하][900kcal 이하][1200kcal 이상][직접 입력]
                   ↳ 'custom' 일 때만 UnitInput unit="kcal 이하" max-w-[190px] (100~3000, step 50)
  Field 그 밖의 조건 (복수 선택)  토글칩 [냉장고 재료 우선(기본 on)][1만원 이하]
  Field 카드 장수   ChipRow  [3장][5장][7장][직접 입력]
                   ↳ 'custom' 일 때만 UnitInput unit="장" max-w-[150px] (1~12)
  Btn primary h-[54px]  「카드 생성」
  안내문 xs  "조건에 맞는 음식을 AI가 탐색해 카드로 만듭니다. 마음에 드는 카드를 위로 밀면 레시피로 등록돼요."
```

- **성격이 다른 축은 그룹을 나눈다**(§7-4-5 ①). 한 줄에 섞으면 배타인지 아닌지 알 수 없다.
- **칼로리만 연산자가 따라간다**: `1200kcal 이상` = `{op:'gte', v:1200}`, 나머지·직접입력 = `{op:'lte', v}`.
  전체는 `null`. 데모 `readFilters()`(1570행)와 같은 판정.
- `그 밖의 조건`은 **복수 선택**이라 `ChipRow`(라디오)를 못 쓴다 — 같은 모양의 토글 칩을 이 화면에서
  만들되 `role="button"` + `aria-pressed`. `ChipRow` 를 복수선택까지 하도록 고치지 마라(목록 필터가
  라디오라는 계약을 깬다).

**UI 구조 — `busy`** (데모엔 없다. 데모는 즉시 반환이고 실제는 LLM 10~40초다)

```
Card flat  role="status" aria-live="polite"
  「조건에 맞는 음식을 찾는 중이에요」   · 경과 12초 (tabular-nums, 1초마다)
  xs faint 「보통 10~40초 걸립니다. 오래 걸리면 조건을 줄여 보세요.」
  Btn ghost 「취소」  → abort() → phase 'form'
```

**UI 구조 — `deck`** (데모 799~805행)

```
row   조건 요약(ellipsis, flex-1)            2 / 5 (tabular-nums, flex-none)
deck-wrap  (flex justify-center)
  deck   w-[84%] max-w-[236px] aspect-[236/445] touch-action:none select-none   ← §4
hint  (aria-hidden)  ← 다음   ↑ 선택   이전 →   · 탭 상세
BtnRow   [조건 변경(ghost)] [다시 추천(primary)]      ← 데모 803행 순서 그대로
안내문 xs  "다시 추천하면 같은 조건으로 새로 탐색해 못 본 음식 위주로 다시 뽑습니다."
```

> 힌트 줄의 `← 다음` / `이전 →` 는 **오타가 아니다.** 카드를 **왼쪽으로 밀면 다음**이다(데모 1660행:
> `dx<0 → deckIdx++`). 이식 원본인 `SwipeCardDeck.jsx` 는 **동작은 같은데 힌트 문구가 반대로**
> 적혀 있다(`← 이전 … 다음 →`, 237~239행) — 원본을 베끼지 말고 데모 문구를 쓴다.

**API**

| 언제 | 엔드포인트 | 파라미터 | 쓰는 필드 | 실패 처리 |
|------|-----------|---------|----------|----------|
| `카드 생성` / `다시 추천` | `POST /api/recommend/today` | `RecommendTodayInput` — `exclude` 에 이번 세션에서 이미 보여준 카드 **이름** | `cards` `requested` `short` | 아래 표 |
| 등록 확인 → `레시피로 등록` | `POST /api/recipes/from-card` | 카드 DTO 통째로 | `recipe.id` | 시트 안 `ErrorBlock`, 시트 유지 |

**생성 응답 분기**

| 응답 | 화면 |
|------|------|
| `cards.length === 0`, `exclude` 가 비어 있었음 | `phase='form'` + toast `조건에 맞는 음식이 없어요 — 조건을 줄여보세요` (데모 1605행 문구) |
| `cards.length === 0`, `exclude` 가 있었음 | **한 번만** `exclude: []` 로 재호출. 성공하면 toast `본 적 없는 음식이 떨어져서 처음부터 다시 뽑았어요` |
| `short === true` | 덱은 그린다 + toast `조건에 맞는 음식이 ${cards.length}개뿐이라 그만큼만 뽑았어요` (데모 1612행 문구) |
| 60초 초과(abort) | `phase='form'` + `ErrorBlock` `시간이 너무 걸려 멈췄어요. 조건을 좁히거나 카드 장수를 줄여 보세요.` |
| 그 밖의 오류 | `phase='form'` + `ErrorBlock(errorMessage(e))` + `다시 시도` |

**상태**

```ts
phase   : 'form' | 'busy' | 'deck'
filters : { cuisine, cookTimeMaxMin, difficulty, calorie, preferInventory, budgetUnder10k, count }
custom  : { time:boolean, kcal:boolean, count:boolean }      // 직접 입력 칸 열림
cards   : RecommendCardDto[]
index   : number
seen    : Set<string>          // 이름. '다시 추천'의 exclude 로 나간다
condLabel: string              // 생성 시점에 고정한다 — 조건을 바꿔도 덱 위 문구가 흔들리면 안 된다
sheet   : { kind:'detail'|'confirm', card: RecommendCardDto } | null
registering: boolean
elapsed : number               // busy 초
error   : string | null
```

- `condLabel` 은 **생성 시점에 얼려서** 들고 있는다(데모 `deckCond`, 1611행). 실시간 파생으로 두면
  `조건 변경` 으로 돌아갔다 온 뒤 덱 위 문구가 덱과 안 맞는다.
- `seen` 은 **화면 상태**다. 새로고침하면 비는 게 맞다(서버가 기억할 값이 아니다).

**빈 상태 / 접근성**
- 덱을 다 넘기면(`index >= cards.length`) 덱 자리에 점선 박스: `✓ / 카드를 모두 확인했어요 / 다시 추천을 눌러보세요` (데모 1627행).
- 진행 표시 `n / N` 은 `aria-live="polite"` 로 읽어 준다.

---

### 3-3. S9-1 카드 상세 시트 (`Sheet`)

**진입** 덱 카드 **탭**(총 이동 10px 미만) / S8b 결과 카드의 `상세` 버튼. **두 화면이 같은 시트를 쓴다**
(§7-4-2 ⑤) — `RecommendCardDto` 하나만 받으면 되므로 시트를 두 벌 만들 이유가 없다.

```
Sheet title={card.name}
  메타 줄  640 kcal · 25분 · 일반 · 한식 · 약 9,000원        ← estimatedCost===null 이면 「재료비 모름」
  영양 4칸 (kcal / 탄수화물 / 단백질 / 지방)                  ← 데모 .nut 와 같은 4칸 그리드
  SectionHeader 「재료」  right=[Badge good 보유 N][Badge bad 부족 M]
  칩 나열  보유=중립칩 · 부족=accent칩 「{name} 부족」
  SectionHeader 「조리 순서」 right=「AI 요약」(xs faint)
  번호 목록 (3~6줄, items-start)
  BtnRow  [Btn primary 「레시피로 등록」]          ← 하단 취소 없음. §8-③
```

- **하단에 `닫기` 를 두지 마라.** `Sheet` 가 ✕(44px)·배경탭·Esc 세 경로를 이미 준다. 데모는
  `닫기` 를 두었지만 `Sheet.tsx` 의 계약(주석에 명시)이 우선이다 → §8-③.
- 여기서 `레시피로 등록` 을 누르면 **S9-2 를 거치지 않고 바로 등록한다**(데모 `card-register` → `registerCard`,
  1703행). 상세를 열어 읽은 것 자체가 이미 한 번의 확인이다.
- **키보드·스크린리더 사용자의 유일한 등록 경로가 이 버튼이다** — §4-6 참조.

---

### 3-4. S9-2 등록 확인 시트 (`Sheet`)

**진입** 덱 카드 **위 스와이프**(dy < −80) 또는 키보드 `↑`/`Enter`. 여기서만 "한 번 더 묻는다"(§7-4-5 ③).

```
Sheet title="이 레시피로 등록할까요?"
  Card flat  [썸네일 64×64] [이름 / 640 kcal · 25분 · 일반 / 부족한 재료 2개: 돼지고기, 고추장]
                                                          ↳ 부족 0 이면 「재료가 모두 있어요」(faint)
  xs faint 「등록하면 레시피 목록에 저장되고, 상세에서 달력에 추가로 식사 기록·계획에 넣을 수 있어요.」
  registering 일 때: xs 「AI가 재료·조리법·영양을 만들고 있어요 (최대 40초)」
  error 일 때: ErrorBlock
  BtnRow  [Btn primary 「레시피로 등록」(registering 이면 「등록하는 중…」+disabled)]
          [Btn ghost   「아니요」(registering 이면 disabled)]
```

- **`아니요` 는 남긴다.** §11 의 "확정 → 취소" 짝이고, 여기서는 취소가 "카드를 제자리로 되돌린다"는
  **고유한 뜻**을 갖는다(단순 닫기가 아니다). ✕/배경탭/Esc 도 같은 처리로 묶는다.
- **취소하면 인덱스가 그대로다.** 카드가 제자리로 돌아온다(§7-4-5 ③). 구현 함정은 §4-4.
- 등록 성공: `deck` 을 다음 카드로 넘기고 → toast `'{이름}'을(를) 레시피에 등록했어요 · 상세에서 달력에 추가하세요`
  → 700~900ms 뒤 `router.push('/recipes/' + id)` (데모 1696~1697행, 장보기의 `LEAVE_DELAY_MS` 와 같은 방식).
- 등록 실패: 시트 유지 + `ErrorBlock`. **인덱스를 넘기지 않는다** — 넘기면 실패한 카드가 사라진다.

---

### 3-5. S8b 냉장고 털기 `/recommend/fridge`

**목적** 지금 있는 재료만으로 가능한 요리. **진입 — 냉장고 화면 하단 버튼 하나뿐**(데모 606행).
**복귀** `goBackOr(router,'/fridge')`.

`phase: 'pick' | 'busy' | 'result'`.

**UI — `pick`** (데모 733~748행)

```
header  ← | 냉장고 털기
content px-4
  Card flat small  「지금 냉장고에 있는 재료만으로 만들 수 있는 요리를 AI가 찾아옵니다.
                    부족한 재료가 하나라도 있으면 제외하고, 유통기한이 임박한 재료를 쓰는 것을
                    먼저 보여줍니다.」
  SectionHeader 「쓸 재료 고르기」 right=[전체 선택 / 전체 해제 링크]
  칩 블록  flex-wrap gap-1.5
    - 기본 **전체 선택**(§7-4-2 ①). 임박만 켜면 가능한 요리가 0개로 시작한다
    - 임박(dday ≤ 3) 칩은 **선택 여부와 무관하게** D-3 배지를 단다 → §8-④
    - 접힘: 5줄(194px) 초과 시 overflow-hidden + 「+ N개 더 보기」(h-11)
    - 정렬: dday 오름차순 → 이름(ko). 기한 없음은 뒤로
  row   「12개 선택 · 임박 3개 포함」          [임박한 것만 링크]
  Btn primary h-[54px] 「AI로 레시피 찾기」   (선택 0 이면 disabled)
```

**UI — `busy`** S9 와 같은 `GeneratingBlock`. 문구만: `재고만으로 가능한 요리를 찾는 중이에요 · N초`.
데모의 3단계 스테퍼(738~742행)는 **가짜 진행**(700ms 타이머)이다 — 실제는 동기 1회 호출이므로
단계를 지어내지 말고 경과 초 + 취소만 보여준다 → §8-⑤.

**UI — `result`** (데모 751~757행)

```
row   「고른 재료 12개 · 가능한 요리 8개」 (+ dropped>0 이면 「 · 3개는 재고 밖 재료를 써서 제외」)
                                                                   [재료 변경 링크]
결과 카드 N개  (RecommendCard — 아래)
Btn ghost block 「다시 찾기」
xs faint 「카드를 누르면 상세를, 레시피로 등록을 누르면 레시피 목록에 저장됩니다.」
```

**결과 카드(`RecommendCard`) 구조** — 데모 `.rec-card`(349~356행)

```
Card p-0 overflow-hidden
  MediaSurface ratio showLabel={false} radius="rounded-none"      ← 4:5
    └ children: Badge absolute left-2.5 top-2.5
                 soon.length ? bad 「{soon[0]} 소진」 : good 「재고만으로 가능」
  body p-3.5
    row between  h4 {name}                       [Badge good 「부족 0」]
    small muted  「640 kcal · 25분 · 초간단」
    small faint truncate  {summary}
    칩 줄  쓰는 재료 — 임박 재료는 accent칩 「{name} 임박」. **최대 2줄, 넘치면 「+N」 칩**
    BtnRow  [Btn h-11 primary 「레시피로 등록」] [Btn h-11 ghost 「상세」]
```

> **배지는 반드시 `MediaSurface` 의 children 으로 절대배치한다.** 데모 353행이 정확히 이 사고를
> 적어 뒀다 — `.rec-card .media .tag` 에 위치 지정이 빠져 배지가 흐름에 남아 **제목 위로 겹쳤다.**
> `MediaSurface` 는 이미 `relative` 라 children 에 `absolute left-2.5 top-2.5` 만 주면 된다.

> **카드 버튼은 `Btn size="sm"`(38px)을 쓰지 마라.** 44px 미달이다. `h-11` 을 직접 준다.

**API**

| 언제 | 엔드포인트 | 파라미터 | 쓰는 필드 | 실패 처리 |
|------|-----------|---------|----------|----------|
| 마운트 | `GET /api/inventory` (`fetchInventory`) | `location=ALL&sort=expiry` | `items[].{id,name,quantity,unit,dday}` | `ErrorBlock` + 다시 시도 |
| `AI로 레시피 찾기` / `다시 찾기` | `POST /api/recommend/fridge` | `{ itemIds }` | `cards` `dropped` `short` | S9 와 같은 표 |
| 카드 `상세` | — | — | — | S9-1 시트 재사용 |
| 카드 `레시피로 등록` | `POST /api/recipes/from-card` | 카드 DTO | `recipe.id` | S9-2 시트 재사용 |

**빈 상태 문구**

| 상황 | 문구 |
|------|------|
| 재고 0개 | `EmptyBlock` 「냉장고가 비어 있어 털 것이 없습니다.<br>냉장고에서 재료를 담고 다시 와 주세요.」 + `Btn ghost 「냉장고로」` |
| 결과 0 · `dropped===0` | 「고른 재료만으로 만들 수 있는 요리를 찾지 못했어요.<br>재료를 더 고르거나 장보기로 채워보세요.」 (데모 3062행 문구 그대로) |
| 결과 0 · `dropped>0` | 위 문구 + 「{dropped}개는 재고 밖 재료를 써서 제외했어요.」 |

> `dropped` 를 **반드시 화면에 말한다.** 이 숫자가 "서버가 LLM 의 말을 한 번 더 걸렀다"는 사실이고,
> 그것이 이 기능과 '오늘 뭐먹지?'의 유일한 차이이자 Phase 5 완료 기준이다(task-010 §API `/fridge`).

**상태** `phase` / `items` / `selected: Set<string>` / `expanded: boolean` / `cards` / `dropped` / `elapsed` / `error` / `sheet`.

---

### 3-6. S9b 식단 계획표 `/recommend/plan`

**목적** 기간·끼니 → 초안 표 → 셀 손질 → 저장. **진입** 허브 / 달력 앱바 `계획표` 칩. **복귀** `goBackOr(router,'/recommend')`.

`phase: 'setup' | 'busy' | 'draft'`.

**UI — `setup`** (데모 827~841행)

```
header  ← | 식단 계획표
content px-4
  Card
    row between  b「기간」                                  xs faint「최대 14일」
    ChipRow [이번 주][다음 주][오늘부터 7일][오늘부터 14일]
    row gap-2   Field「시작」 <input type=date>   Field「종료」 <input type=date>
    Field「끼니 (복수 선택)」  토글칩 [아침(on)][점심(on)][저녁(on)][간식]
    row between small muted  「하루 목표」   「1,900 kcal · 프로필 연동」(읽기 전용)
  Btn primary h-[54px] 「계획표 만들기」      (끼니 0개면 disabled)
  xs faint 「기간과 끼니를 정하면 AI가 그 칸을 한 번에 채웁니다. 만든 뒤에도 칸마다 바꿀 수 있어요.」
```

- **날짜 클램프는 화면에서도 한다**(서버도 한다 — 둘 다 필요하다). 데모 2153행과 같은 규칙:
  `to < from` → `to = from`; `days > 14` → `to = from + 13` + toast `계획표는 최대 14일까지 만듭니다`.
- 프리셋 계산은 데모 `applyPlanControls()`(2131행) 그대로: `이번 주`=그 주 **월요일**~+6, `다음 주`=+7일 한 주,
  `7`/`14`=오늘부터 N일.
- `targetCalories` 가 `null` 이면 목표 줄을 「프로필에 키·체중을 넣으면 하루 목표에 맞춰 짭니다」 +
  `/profile` 링크로 바꾼다. 숫자를 지어내지 않는다.
- **날짜 `<input type="date">` 두 칸은 `min-w-0` 필수.** `<select>`·`<input>` 은 flex 기본
  `min-width:auto` 라 축소를 거부하고, 그게 페이지 전체를 잘라먹은 그 사고다([[mobile-viewport-checklist]]).

**UI — `draft`**

```
row between  「9/7 – 9/20 · 14일 · 아침·점심·저녁」 (ellipsis)        [조건 변경 링크]
Card flat    row between  「하루 평균」 1,880 kcal    「목표」 1,900 kcal
표 (아래 §5-2)
small faint  「셀을 누르면 레시피 교체 · 비우기. 비운 칸은 달력에서도 지워집니다.」
BtnRow  [Btn primary 「달력에 저장」] [Btn ghost 「다시 생성」]
```

- **조건 카드는 초안이 나오면 한 줄로 접는다.** 안 접으면 표 머리가 접히는 선(780) 근처에서 시작해
  초안이 3행도 안 보인다. 접는 것은 S9(form↔deck)·S8b(pick↔result)와 **같은 관용구**다.

**셀 편집 시트(`PlanCellSheet`)**

```
Sheet title="9/10 (목) 저녁"
  ChipRow 탭  [내 레시피에서][직접 입력]
  ── 내 레시피에서: 검색칸 + 목록(RecipePickRow 재사용) → 고르면 name/calories/recipeId 채움
  ── 직접 입력   : Field「이름」 + UnitInput unit="kcal"
  BtnRow [Btn primary「이 칸에 넣기」] [Btn danger「이 칸 비우기」]
```

**API**

| 언제 | 엔드포인트 | 파라미터 | 쓰는 필드 | 실패 처리 |
|------|-----------|---------|----------|----------|
| 마운트 | `GET /api/profile/target?date=<오늘>` | — | `target` → 하루 목표 | 목표 줄만 숨긴다(화면은 계속 쓸 수 있다) |
| `계획표 만들기` / `다시 생성` | `POST /api/recommend/plan` | `{startDate,endDate,slots}` | `days[].cells[]` `targetCalories` | S9 와 같은 표 |
| 셀 교체(레시피 탭) | `GET /api/recipes?q=` | `limit=30` | `items[].{id,title,calories}` | 목록 자리에 `ErrorBlock` |
| `달력에 저장` | **`POST /api/meals/plans/bulk`(신설)** | §8-⑥ 의 요청 모양 | — | `ErrorBlock` + **초안은 화면에 그대로 남긴다**(유실 금지) |

- **셀마다 왕복하지 마라.** 14일×4끼니=56 요청이고 중간 실패 시 반만 저장된 계획표가 남는다(task-010).
- **비운 칸은 payload 에서 빠진다.** 삭제는 서버의 "그 기간·그 끼니 기존 MealPlan 전량 삭제 후 삽입"이 한다.
  전부 비우고 저장하면 그 구간이 비는 게 맞고, 그 사실을 안내문이 미리 말한다.
- 저장 성공 → toast `계획표 {k}칸을 달력에 저장했어요` → `router.push('/calendar')`.

**상태** `phase` / `from` `to` (YYYY-MM-DD 문자열) / `slots: Set<MealSlot>` / `target: number|null` /
`days: RecommendPlanDay[]`(**화면이 편집하는 초안** — 서버 응답을 그대로 들고 고친다) /
`editing: {date, slot} | null` / `saving` / `elapsed` / `error`.

---

### 3-7. 진입점과 부수 화면

| # | 어디 | 무엇 | 파일 |
|---|------|------|------|
| ① | 홈 `PhasePlaceholder` 자리 | **유통기한 임박 칩 줄**(냉장고 링크) + `Btn primary h-[56px]` 「오늘 뭐먹지? — 카드 N장 추천받기」 | `components/home/HomeScreen.tsx` |
| ② | 홈 AppBar `right` | ✨ 아이콘 버튼 `aria-label="추천"` → `/recommend` (데모 452행) | 〃 |
| ③ | 냉장고 재고 목록 아래 | `Btn soft block` 「냉장고 털기 — 남은 재료만으로 찾기」 + **임박 배지**(가장 급한 것 `{이름} D-{n}`, 없으면 `임박 없음`) (데모 606·2738행) | `components/fridge/FridgeScreen.tsx` |
| ④ | 레시피 AppBar `right` | `추천` 칩(accent, h-11) → `/recommend` (데모 490행) | `components/recipes/RecipesScreen.tsx` ⚠️ |
| ⑤ | 레시피 검색 0건 | 「'{검색어}' 영상으로 찾아보기」 → `VideoSearchSheet` | 〃 ⚠️ |
| ⑥ | 레시피 상세 `PhasePlaceholder` 자리 | 「달력에 추가」 → 날짜·끼니 고르는 시트 → `POST /api/meals/plans` (기존 `createPlan`) | `components/recipes/RecipeDetailScreen.tsx` ⚠️ |

⚠️ = **파일 소유자가 task-010 분담표에 없다** → §9 미결.

**영상 찾기(`VideoSearchSheet`)**

```
Sheet title="영상에서 찾기" subtitle="'{검색어}' 로 유튜브를 뒤져 옵니다"
  busy: role=status 「영상을 찾는 중이에요 · N초」 + 취소
  결과 5개: 행(h-[72px]) [썸네일 64×80(4:5)] [제목 2줄 clamp / 업로더 · 12:34] [Btn h-11 「가져오기」]
  0건: EmptyBlock 「'{검색어}' 로 찾은 영상이 없어요. 다른 낱말로 해보세요.」
```

- 선택 → **기존 URL 인제스트**(`POST /api/recipes/ingest`)로 넘긴다. 새 파이프라인·새 진행 UI 를
  만들지 마라 — `useIngestJob` + `IngestBanner` 가 이미 5단계 진행과 실패 안내를 다 갖고 있다.
- `thumbUrl` 은 **외부 URL** 이다. `<img>` 로만 쓰고 저장하지 않는다(`IngestProgress` 의 규칙 ②와 같다).

---

## 4. 스와이프 덱 이식 — `SwipeCardDeck.jsx` → `SwipeDeck.tsx`

원본: `/home/brownjeon/NFS/homes/brownjeon/project/bjj-trainning/web/src/components/SwipeCardDeck.jsx` (243줄).
**읽고 옮길 것은 '규칙'이고, 구현은 대부분 바꾼다.**

### 4-1. 그대로 가져오는 것 (임계값 — 설계안 §7-4-5 확정)

| 제스처 | 판정 | 동작 |
|--------|------|------|
| 탭 | `Math.abs(dx) + Math.abs(dy) < 10` | S9-1 상세 시트 |
| 좌 | `dx < -60` (`Math.abs(dx) > 60 && dx < 0`) | 다음 카드. 마지막이면 제자리 + toast `마지막 카드예요` |
| 우 | `dx > +60` | 이전 카드. 첫 장이면 제자리 + toast `첫 카드예요` |
| 위 | `dy < -80` | 카드가 위로 빠지고 **S9-2 확인 시트** |

- **탭 판정은 맨해튼 거리다**(`|dx|+|dy|`), 유클리드가 아니다. 원본 87행·데모 1657행 모두 그렇다.
  바꾸지 마라 — 합의된 값이다.
- 판정 순서도 원본과 같다: **탭 → 위 → 좌우 → (아무것도 아니면) 제자리**. 위를 좌우보다 먼저
  보는 이유: 대각선으로 밀었을 때 "선택"이 이기는 게 맞다(되돌릴 수 있는 확인 시트가 뒤에 있다).
- 스택 3장: `[index, index+1, index+2]`, 뒤 카드는 `scale(1 - i*0.04) translateY(i*8px)`,
  `zIndex = 3-i`, **맨 앞 외에는 `pointer-events:none`** (원본 179·199행, 데모 1635행).

### 4-2. 바꾸는 것

| 원본 | 바꿀 것 | 왜 |
|------|---------|-----|
| `onMouseDown/Move/Up/Leave` + `onTouchStart/Move/End` 6벌 | **Pointer Events 4벌** + `setPointerCapture` | 데모가 이미 그렇게 했다(1646행). 캡처를 걸면 원본의 `handleMouseLeave` 우회(118행)가 통째로 필요 없다 |
| `setDrag({x,y})` — **pointermove 마다 리렌더** | **ref 에 담고 `el.style.transform` 직접 쓰기** | 445px 카드 + 그라데이션 + shadow 를 60fps 로 리렌더할 이유가 없다. 데모 1650행 방식 |
| `activeRef` 로 stale closure 우회 | `dragRef = {id:number|null, sx, sy}` 하나 | 캡처 + ref 면 상태를 읽을 일이 없다 |
| 위 스와이프 → `setTimeout(300)` 후 **즉시 `onPick`** (95행) | 날아간 뒤 **확인 시트**를 연다. `index` 는 **건드리지 않는다** | §7-4-5 ③ — 등록은 목록에 영구히 남아 되돌리는 비용이 크다 |
| 좌우 경계에서 `Math.min/Math.max` 로 **조용히** 클램프 (104~107행) | 경계면 **제자리 + toast** | "밀었는데 아무 일도 안 난다"가 되면 고장으로 읽힌다 |
| 힌트 `← 이전 … 다음 →` (237~239행) | **`← 다음 … 이전 →`** | 원본은 문구가 동작과 반대다. 데모 802행이 맞다 |
| `height: 380` 고정 px | `aspect-[236/445]` + `max-w-[236px] w-[84%]` | 미디어 비율 토큰을 따라가야 한다 |
| `<TechCard>` | `<DeckCard card={...}>` (§5-1 구조) | — |
| 인라인 style 팔레트 | 토큰 클래스(`bg-surface` `border-line` `text-ink3` …) | 다크모드 |
| 접근성 없음 | §4-6 | — |

### 4-3. 포인터 처리 — 원본에 없어서 직접 넣어야 하는 방어

```
pointerdown
  if (e.button !== 0) return                    // 마우스 우/가운데 버튼 무시
  if (dragRef.current.id !== null) return       // 이미 드래그 중 → 두 번째 손가락 무시
                                                //   (안 막으면 sx/sy 가 덮여 카드가 튄다)
  el.setPointerCapture(e.pointerId)
  dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY }
  el.classList.add('dragging')                  // transition:none

pointermove
  if (e.pointerId !== dragRef.current.id) return
  el.style.transform = `translate(${dx}px,${dy}px) rotate(${dx * 0.05}deg)`
  el.style.opacity   = dy < -40 ? String(Math.max(.5, 1 + dy/400)) : '1'   // 데모 1652행

pointerup / pointercancel / lostpointercapture
  → 모두 같은 finish() 로 보낸다
  pointercancel(전화·알림·시스템 제스처) 는 **판정 없이 제자리 복귀**
```

- 덱 컨테이너에 **`touch-action: none`**. 없으면 브라우저가 세로 드래그를 페이지 스크롤로 먹어
  위 스와이프가 영영 안 걸린다.
- 덱 컨테이너에 `select-none` (+ `-webkit-user-select:none`). 원본 133행과 같은 이유.
- **카드 안 `<img>` 에 `pointer-events:none`.** `MediaSurface` 가 썸네일이 있으면 `<img>` 를 그리는데,
  데스크톱 Chrome 은 이미지에서 **네이티브 드래그**를 시작해 포인터 스트림을 끊는다.
  `MediaSurface` 는 `className` 을 받으므로 카드 쪽에서 `[&_img]:pointer-events-none` 로 덮는다
  — `RecipeMedia.tsx` 를 고치지 마라(전 화면 공용이다).
- `@media (prefers-reduced-motion: reduce)` → `motion-reduce:transition-none` (데모 348행).

### 4-4. ⚠️ 가장 물리기 쉬운 함정 — 취소했는데 카드가 안 돌아온다

데모는 위 스와이프 취소를 `closeSheets(); renderDeck();` 으로 처리한다(1702행). `renderDeck()` 이
`wrap.innerHTML=''` 로 **DOM 을 다시 만들기 때문에** 인라인 `transform:translateY(-130%)` 가 같이 지워진다.

**React 에서는 이게 저절로 되지 않는다.** `index` 가 안 바뀌었으니 리렌더도 없고, 리렌더가 돼도
`el.style.transform` 에 직접 쓴 값은 React 가 모른다. **카드가 화면 밖에 투명하게 남는다.**

처방 — 둘 중 하나를 **반드시** 한다:

```
(a) resetTopCard()  : 확인 시트를 닫는 모든 경로(아니요 / ✕ / 배경탭 / Esc / 등록 실패)에서
                      topRef.current.style.transform = '' ; .opacity = '' ; .classList.remove('dragging')
(b) key 로 강제 재생성 : <DeckCard key={`${card.id}-${resetSeq}`}> 로 두고 취소 시 resetSeq++
```

(a) 를 권한다 — 재생성은 이미지가 다시 깜빡인다.
**등록 성공 경로에서도** `index++` 로 카드가 바뀌면서 같은 DOM 노드가 재사용되므로, `index` 가 바뀔 때
`useLayoutEffect` 로 인라인 스타일을 비우는 처리를 한 곳에 둔다.

### 4-5. 순수 함수로 빼서 테스트한다

제스처 판정은 DOM 없이 테스트할 수 있다 — task-010 완료 기준 3번이 이걸 요구한다.

```ts
// src/components/recommend/deckGesture.ts
export type DeckGesture = 'tap' | 'pick' | 'next' | 'prev' | 'none'
export function classifyGesture(dx: number, dy: number): DeckGesture
```

테스트 표: `(0,0)→tap` · `(5,4)→tap`(합 9) · `(6,5)→none`(합 11, 어느 임계값도 못 넘음) ·
`(0,-81)→pick` · `(0,-80)→none`(경계는 **미만**) · `(-61,0)→next` · `(61,0)→prev` ·
`(-61,-81)→pick`(위가 좌우를 이긴다) · `(-60,0)→none`.

### 4-6. 접근성 — 원본에 통째로 없다

**원칙: 네 제스처 각각에 제스처가 아닌 경로가 하나씩 있어야 한다.**

| 제스처 | 대체 경로 |
|--------|----------|
| 탭 → 상세 | 덱에 포커스 후 `Enter` / `Space` |
| 좌 → 다음 | `ArrowRight` |
| 우 → 이전 | `ArrowLeft` |
| 위 → 등록 | `ArrowUp`, 또는 **상세 시트의 「레시피로 등록」** |

- **화살표 방향은 스와이프 방향의 반대다.** 스와이프는 "카드를 왼쪽으로 민다 = 다음"이지만,
  키보드의 `→` 는 "앞으로 간다 = 다음"이 자연스럽다. 캐러셀의 보편 규약을 따르고, 이 반전을
  코드 주석에 적는다.
- 덱 컨테이너: `tabIndex={0}` · `role="group"` · `aria-roledescription="추천 카드 덱"` ·
  `aria-label="{이름}. {n}번째 카드, 전체 {N}장. 좌우 화살표로 넘기고, 위 화살표로 등록합니다."`
  (`index` 가 바뀔 때마다 갱신) · `aria-live` 는 진행 표시 쪽(`n / N`)에만.
- 힌트 줄(`← 다음 ↑ 선택 이전 →`)은 `aria-hidden="true"` — 화살표 기호를 읽어 봐야 소용없고,
  같은 내용이 위 `aria-label` 에 문장으로 들어 있다.
- 포커스 링: 덱에 `focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent`.
- 스크린리더 사용자는 실질적으로 **상세 시트 경로**로 등록한다 — 그래서 S9-1 의 「레시피로 등록」이
  S9-2 를 거치지 않는 것이 중요하다(§3-3).

---

## 5. 판단이 필요했던 지점 — 답

### 5-1. 덱 카드 높이 = **445px 유지**. 다만 여유가 0px 이라는 것을 알고 써라.

데모의 `aspect-ratio: 236/445`(337행)가 **정확하다.** 산술로 확인했다 — 폭 236px 기준:

| 요소 | px | 근거 |
|------|-----|------|
| 미디어 (4:5) | **295** | 236 × 5/4 |
| body padding-top | 12 | `.dcard .body{padding:12px 14px}` (341행) |
| 제목 2줄 | 40 | 16px × leading-tight(1.25) × 2줄 (`h4`, 343행) |
| gap | 6 | `.body{gap:6px}` |
| 메타 1줄 (`640 kcal · 25분 · 일반 · 한식`) | 19 | 12.5px × 1.5 |
| gap | 6 | |
| 한 줄 소개 1줄 | 19 | 12.5px × 1.5 |
| 칩 줄 위 여백 | 8 | `.ing-tags{margin-top:8px}` (355행) |
| 재료 칩 1줄 | 26 | `.chip.sm{height:26px}` (112행) |
| body padding-bottom | 14 | |
| **합계** | **445** | = 295 + 150 |

**본문 예산 = 카드높이 − 카드폭 × 5/4 = 445 − 295 = 150px. 딱 맞고, 남는 게 없다.**
`.body` 는 `overflow:hidden` 이라 1px 만 넘쳐도 **말없이 잘린다**. 그래서 네 개를 전부 못박는다:

1. 제목 — `line-clamp-2` (2줄 초과 금지)
2. 메타 줄 — `truncate whitespace-nowrap` (**절대 줄바꿈 금지**. 한 줄만 늘어도 20px 이 날아간다)
3. 한 줄 소개 — `truncate`
4. 재료 칩 줄 — `h-[26px] overflow-hidden`, 넘치면 마지막에 `+N` 칩. **2줄 금지**(32px 초과)

그리고 칩 줄을 `mt-auto` 로 바닥에 붙인다 — 제목이 1줄인 카드와 2줄인 카드의 칩 높이가 같아져
스택이 흔들리지 않는다.

> **미디어 비율이나 글자 크기를 바꿀 일이 생기면 위 표로 다시 계산하고 `aspect-ratio` 를 같이 고친다.**
> §11 의 "미디어만 키우면 본문이 잘린다(덱 425→445px)"가 정확히 이 계산을 한 번 했던 흔적이다.
> **QA 항목**: 덱이 떠 있을 때 `bodyEl.scrollHeight <= bodyEl.clientHeight` 가 참인가(체크리스트 §3).

**폭은 세 폭 모두에서 236px 고정이다.** `84%` 는 콘텐츠 폭 기준이고 360px 에서도 콘텐츠가 328px →
84% = 275px > 236 이라 `max-width` 가 이긴다. 즉 **카드 크기는 360/390/412 에서 동일**하다.
좌우로 남는 공간은 의도한 것이다(원본 147행 주석: "중앙 80%만 터치 영역으로 제한해 좌우에
페이지 스크롤 공간 확보") — `touch-action:none` 이 덱 안에만 걸리므로, 그 바깥을 잡으면
세로 스크롤이 여전히 된다. **덱을 `w-full` 로 넓히지 마라.** 넓히면 화면에 세로 스크롤을 걸 자리가 없어진다.

### 5-2. 계획표 표 — **날짜 열 sticky + 4열일 때만 가로 스크롤**

**결론부터**: 아침·점심·저녁(3열)까지는 **360px 에서도 가로 스크롤이 없다.** 간식까지 4열이면
**세 폭 모두에서 가로 스크롤**이 생긴다. 이 사실을 숨기지 말고 스크롤 여백(fade)으로 드러낸다.

**산술**

| 폭 | 콘텐츠 폭 | 3열 필요 | 4열 필요 |
|----|----------|---------|---------|
| 360 | 328 | 40 + 3×90 + 4×4 = **326** ✓ | 40 + 4×90 + 5×4 = **420** ✗ |
| 390 | 358 | 326 ✓ | 420 ✗ |
| 412 | 380 | 326 ✓ | 420 ✗ |

→ **끼니 열 최소 폭 90px**, 날짜 열 40px, 간격 4px. 3열까지 정확히 들어온다.

**마크업**

```
<div class="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">   ← 여기만 가로로 움직인다
  <table class="w-full border-separate border-spacing-1 text-[12px]"
         style="min-width: calc(40px + N*90px + (N+1)*4px)">
    <thead><tr>
      <th class="sticky left-0 z-10 w-10 bg-surface"></th>
      <th scope="col">아침</th> … 
    </tr></thead>
    <tbody>
      <tr>
        <th scope="row" class="sticky left-0 z-10 w-10 bg-surface font-display">목<br><span class="text-[11px] text-ink3">10</span></th>
        <td class="p-0">
          <button class="min-h-[52px] w-full rounded-lg bg-surface2 px-1.5 py-1.5 text-left …">
            <span class="line-clamp-2">닭가슴살 샐러드</span>
            <span class="block font-display text-[11px] text-ink3 tabular-nums">520</span>
          </button>
        </td>
      …
```

- **`<table>` 을 쓴다.** 데모는 CSS 그리드(`.week`, 358행)지만 `border-spacing:4px` + 둥근 셀로
  **보이는 결과는 같고**, `<th scope>` 가 스크린리더에 "저녁, 9/10" 을 공짜로 준다. 평평한 그리드로는
  `role="row"` 를 붙일 자리가 없어 ARIA 로 복구할 수 없다 → §8-⑦(모양 변화 없음, 합의 불필요).
- **날짜 열 `position:sticky; left:0` + 불투명 배경.** 가로로 밀어도 며칠인지 안 사라진다.
  배경을 투명하게 두면 밑의 셀이 비쳐 글자가 겹친다.
- **페이지 본문은 절대 가로로 움직이지 않는다.** `overflow-x:auto` 는 이 `<div>` 하나뿐이고,
  바깥으로는 `-mx-4` **블리드를 주지 않는다** — 블리드를 주면 sticky 날짜 열이 좌우 패딩 위로
  올라타 화면 가장자리에 붙는다(칩 줄은 블리드가 맞지만 sticky 가 있는 표는 아니다).
- 넘칠 때만 오른쪽 페이드: `.chips.ovf-r`(데모 106행)과 같은 mask 기법. **안 넘치면 페이드도 없다**
  (체크리스트 §2 — 넘치지 않는 줄의 페이드는 그것대로 "잘린 것"으로 보인다).
- 셀 안쪽 폭 = 90 − 12 = 78px, 12px 글자로 한 줄 약 6.5자 → `닭가슴살 샐러드`(8자)가 2줄.
  `line-clamp-2` + `title` 속성. 행 높이 ≈ 61px.
- **누르는 것은 `<button>` 이고 그 자체가 52px 이다.** 셀(`<td>`)이 52px 인 게 아니다
  (체크리스트 "44px 은 행 높이가 아니라 눌리는 요소의 높이") — `<td>` 에 `p-0`, 버튼에 `w-full min-h-[52px]`.
- 오늘 행은 `bg-accent-soft` + 날짜 글자 accent(데모 2163행).
- 14일×61px + 머리 ≈ **890px**. 세로 스크롤은 `<main>` 하나뿐이므로 문제없다.
- 끼니 0개: 표 자리에 `EmptyBlock` 「끼니를 한 개 이상 선택해 주세요」 (데모 2159행 문구).

### 5-3. 냉장고 털기 재료 칩이 수십 개일 때 — **5줄에서 접는다**

데모는 재고 전량을 칩으로 펼친다(3078행). 재고가 12개일 땐 3줄이지만 **60개면 13줄(≈520px)** 이라
`AI로 레시피 찾기` 버튼이 접히는 선 한참 밖(≈836px)으로 밀린다. 화면에 들어오자마자 무엇을 눌러야
할지 안 보이는 상태가 된다.

| 항목 | 값 |
|------|-----|
| 칩 | `h-[34px]`, gap 6px → 한 줄 40px |
| 접힘 한계 | **5줄 = 34×5 + 6×4 = 194px** (`max-h-[194px] overflow-hidden`) |
| 펼치기 | 「+ {hidden}개 더 보기」 / 「접기」 — `h-11`, `aria-expanded` |
| 정렬 | `dday` 오름차순 → 기한없음 → 이름(ko). **임박한 것이 항상 접힘 위쪽에 온다** |
| 카운트 줄 | 항상 **전체 기준** — 「12개 선택 · 임박 3개 포함」 |

- 기본이 **전체 선택**(§7-4-2 ①)이라 접어 두어도 선택 상태를 잘못 읽을 위험이 없다.
  선택을 손댄 뒤에는 **선택 해제된 칩이 접힌 영역에 있으면 자동으로 펼친다** — "12개 중 9개 선택"인데
  꺼진 3개가 안 보이면 이유를 알 수 없다.
- 40개를 넘겨 고르면 카운트 줄 아래에 xs 안내: 「재료가 많을수록 탐색이 오래 걸려요 — 40개 이하를 권합니다」.
  **하드 상한은 화면이 정하지 않는다** → §9 미결(프롬프트에 싣는 재료 수 상한은 서버/프롬프트 결정).
- 임박 칩의 D-day 배지는 **선택 여부와 무관하게 항상** 붙인다 → §8-④.

---

## 6. 하지 말 것 — 이미 한 번씩 사고가 났던 것들

1. **`100vh` 금지, `100dvh`.** 주소창이 접힌 높이라 페이지가 이중 스크롤되고 **하단 탭이 화면 밖으로
   밀린다**(데모 v1 실측). 앱 셸이 이미 `h-[100dvh]` 다 — 추천 화면에서 높이를 다시 잡지 마라.
2. **`1fr` 금지, `minmax(0,1fr)`.** `1fr` = `minmax(auto,1fr)` 이라 열이 min-content 아래로 안 줄고,
   그 값이 페이지 최소 폭이 되어 **전 화면이 같은 양만큼 잘린다**(390px WebView 에서 재현).
   계획표 표·영양 4칸·날짜 2칸 전부 해당.
3. **`place-items-center` 자식은 min-content 로 부푼다.** 부모의 `min-w-0 overflow-hidden` 만으로는
   안 눌린다 — **자식에게** `max-w-full` + `[overflow-wrap:anywhere]` + 줄수 제한 **셋 다**.
   띄어쓰기 없는 200자 제목이 360px 프레임 밖 1,101px 까지 늘어난 적이 있다(Phase 2).
   추천 카드의 요리 이름·재료 이름은 **LLM 이 만든 문자열**이다 — 사용자 입력과 같게 취급하라.
4. **44px 은 행 높이가 아니라 눌리는 요소의 높이다.** 재고 행이 56px 인데 버튼이 37px 이라 여백을
   눌러도 아무 일이 없었다(Phase 4 실측). 계획표 셀 버튼·카드 버튼·칩 펼치기·허브 항목 전부 실측한다.
   `Btn size="sm"`(38px)은 카드의 주요 동작에 쓰지 마라.
5. **입력칸 폭을 더하기로 잡지 마라 — 재서 잡아라.** 고정 `padding-right` 로는 `750` 과 `kcal 이하` 가
   겹친다(실기기 확인). `UnitInput` 이 `ResizeObserver` 로 실측한다 — 그 컴포넌트를 쓰고, 패딩을 손으로
   계산하지 마라. 조건 입력의 세 직접입력 칸(분·kcal·장)이 전부 해당.
6. **한 줄에 두 동작이면 작은 쪽을 먼저 가로챈다.** 이벤트를 줄 단위로만 받으면 체크하려다 수정 시트가
   열린다(데모 v18). S8b 칩(토글)·계획표 셀(교체 시트)처럼 한 요소 한 동작이면 문제없지만, 결과 카드는
   **카드 전체 = 상세 / 안의 버튼 = 등록** 이라 버튼에서 `stopPropagation` 이 필요하다.
7. **보유/부족을 화면에서 계산하지 마라.** `RecommendIngredientDto.owned` 는 서버가 `lib/recipes/match.ts`
   로 낸 값이다(task-010 판단 ②). 화면이 이름을 비교하면 카드·상세·장보기의 배지가 서로 달라진다.
8. **카드에서 달력으로 직행하는 버튼을 만들지 마라.** 카드 → 레시피 등록 → 상세의 `달력에 추가` 다
   (§7-4-5 ⑤). 기록이 레시피를 참조해야 나중에 영양·재료·조리법을 다시 볼 수 있다.
9. **`hidden` 속성만으로 감추지 마라** — UA 스타일이라 `display:flex` 같은 작성자 규칙에 밀린다.
   React 에서는 조건부 렌더(`{phase==='deck' && …}`)를 쓴다.
10. **`←` 를 `router.push` 로 만들지 마라.** 히스토리가 쌓여 두 화면을 도는 상태가 된다(사용자 보고).
    `goBackOr(router, fallback)` 하나만 쓴다.
11. **상태를 증분으로 갱신하지 마라.** 계획표 초안의 셀을 고칠 때 "바뀐 칸만" 들고 있지 말고 `days`
    전체를 갈아 끼운다. 되돌리는 경로가 빠지는 게 이 코드베이스의 반복 결함이다
    ([[derived-state-not-incremental]]).
12. **긴 작업에 취소가 없으면 안 된다.** 추천 3종은 전부 10~40초 동기 호출이다. 취소 버튼과
    60초 abort 가 없으면 사용자는 화면을 떠나는 수밖에 없다.

---

## 7. 파일 목록 · 구현 순서

### 만들 파일 (developer(화면) 소유)

```
src/app/(app)/recommend/page.tsx                 S8  → RecommendHubScreen
src/app/(app)/recommend/today/page.tsx           S9  → TodayScreen
src/app/(app)/recommend/fridge/page.tsx          S8b → FridgeRaidScreen
src/app/(app)/recommend/plan/page.tsx            S9b → PlanScreen

src/components/recommend/RecommendHubScreen.tsx
src/components/recommend/TodayScreen.tsx         phase 오케스트레이션
src/components/recommend/TodayFilterForm.tsx     조건 6그룹
src/components/recommend/SwipeDeck.tsx           §4
src/components/recommend/DeckCard.tsx            §5-1
src/components/recommend/CardDetailSheet.tsx     S9-1 (두 화면 공용)
src/components/recommend/RegisterConfirmSheet.tsx S9-2 (두 화면 공용)
src/components/recommend/FridgeRaidScreen.tsx
src/components/recommend/RaidPickList.tsx        칩 접기 §5-3
src/components/recommend/RecommendCard.tsx       .rec-card
src/components/recommend/PlanScreen.tsx
src/components/recommend/PlanRangeCard.tsx
src/components/recommend/PlanTable.tsx           §5-2
src/components/recommend/PlanCellSheet.tsx
src/components/recommend/GeneratingBlock.tsx     경과초 + 취소 (3화면 공용)
src/components/recommend/recommendActions.ts     API 호출만
src/components/recommend/recommendView.ts        순수함수(조건 라벨·프리셋·14일 클램프·칩 접기 계산)
src/components/recommend/deckGesture.ts          §4-5
src/components/recommend/__tests__/recommendView.test.ts
src/components/recommend/__tests__/deckGesture.test.ts
```

### 고칠 파일

```
src/components/home/HomeScreen.tsx        PhasePlaceholder → 임박 칩 + 오늘뭐먹지 CTA, AppBar right ✨
src/components/fridge/FridgeScreen.tsx    목록 아래 「냉장고 털기」 + 임박 배지
── 아래는 소유자 미정 (§9) ──
src/components/recipes/RecipesScreen.tsx      AppBar right 「추천」칩 · 검색 0건 → 영상 찾기
src/components/recipes/VideoSearchSheet.tsx   (신규)
src/components/recipes/RecipeDetailScreen.tsx PhasePlaceholder → 「달력에 추가」
src/components/common/api.ts                  AbortSignal 전달 경로 (§9-②)
```

### 구현 순서

1. `deckGesture.ts` + `recommendView.ts` + 테스트 — **DOM 없이 먼저 고정한다**(완료 기준 3·4).
2. `recommendActions.ts` + `GeneratingBlock` — 세 화면이 공유하는 로딩·취소·60초 abort.
3. **S8 허브** — 가장 단순하고, 나머지 세 화면의 라우트가 여기서 갈린다.
4. **S8b 냉장고 털기** — 카드/시트(`RecommendCard`·`CardDetailSheet`·`RegisterConfirmSheet`)가 여기서 다 나온다.
   덱보다 먼저 만들어야 덱이 그것을 재사용한다.
5. **S9 오늘 뭐먹지** — 조건 폼 → 덱. 덱은 §4 를 그대로.
6. **S9b 계획표** — 표가 독립적이라 마지막.
7. 진입점 2곳(홈·냉장고).
8. 소유권이 정리되면 ④⑤⑥(레시피 화면 3건).

---

## 8. 데모 ↔ 설계안이 어긋난 곳 (Leader 보고)

> 제약대로 **전부 데모를 따랐다.** 설계안·task-010 쪽을 고칠지는 Leader 판단.

| # | 어긋남 | 데모 | 설계안 / task-010 | 이 가이드 |
|---|--------|------|------------------|----------|
| ① | S8 허브 항목 순서 | 오늘뭐먹지 → **즐겨찾기** → 식단계획표 (764~766행) | 오늘뭐먹지 → 식단계획표 → 즐겨찾기 (§11, task-010 범위표) | **데모** |
| ② | bjj 원본의 힌트 문구 | `← 다음 … 이전 →` (802행, 동작과 일치) | 원본 `SwipeCardDeck.jsx` 237~239행은 `← 이전 … 다음 →` — **자기 동작과 반대** | **데모**. 원본의 오류를 옮기지 않는다 |
| ③ | S9-1 시트 하단 `닫기` | `닫기` 버튼 있음 (813행) | `Sheet.tsx` 주석: "하단에 취소를 같이 두면 버튼이 셋이 되어 각각이 좁아진다" | **`Sheet` 계약**(닫기 제거). S9-2 의 `아니요` 는 고유 의미가 있어 유지 |
| ④ | 임박 칩 배지 조건 | `soon && !on` 일 때만 D-day 배지 (3081행) | — | **항상 표시**. 기본이 전체 선택이라 데모대로면 **첫 진입에서 임박 배지가 하나도 안 보인다**(데모 결함) |
| ⑤ | S8b 3단계 스테퍼 | 700ms 타이머로 단계가 흐름 (738~742·3106행) | 추천은 **동기 1회 호출**(판단 ①) | **경과 초 + 취소**. 없는 단계를 지어내지 않는다 |
| ⑥ | 계획표 저장 | 버튼이 달력으로 **이동만** (840행) | `POST /api/meals/plans/bulk` **신설**(task-010) | 저장 후 이동. **요청 모양이 계약에 아직 없다** → 아래 |
| ⑦ | 계획표 표 마크업 | CSS 그리드 `.week` (358행) | — | **`<table>`**. 보이는 결과는 같고 `<th scope>` 로 접근성을 얻는다 (모양 무변화 — 합의 불필요) |

**⑥ 화면이 필요로 하는 `POST /api/meals/plans/bulk` 요청 모양** (사양 결정은 Leader·developer(서버)):

```ts
interface MealPlanBulkInput {
  startDate: string            // YYYY-MM-DD — 삭제 범위의 시작
  endDate: string              // 〃 끝 (포함)
  slots: MealSlot[]            // 삭제 범위의 끼니. 여기 없는 끼니의 기존 계획은 건드리지 않는다
  cells: {                     // 비운 칸은 여기 없다 → 삭제 범위가 지운다
    date: string
    slot: MealSlot
    recipeId: string | null
    customName: string | null
    calories: number | null
  }[]
}
```
응답은 `{ saved: number }` 정도면 화면이 토스트를 쓸 수 있다. **삭제 범위를 요청이 명시해야** 하는
이유: `cells` 만 보내면 "비운 칸"과 "원래 없던 칸"을 서버가 구분할 수 없어 멱등이 깨진다.

---

## 9. 미결 — Leader 판단이 필요하다

| # | 항목 | 내용 |
|---|------|------|
| ① | **파일 소유권 공백** | task-010 분담표에 `src/components/recipes/**` 가 없다. 그런데 Phase 5 범위인 **영상 찾기**(검색 0건 → `RecipesScreen`·`VideoSearchSheet`), **레시피 탭 상단 `추천` 칩**, **레시피 상세의 「달력에 추가」**(`RecipeDetailScreen` 의 `PhasePlaceholder` 가 "Phase 5"라고 적혀 있다)가 전부 그 폴더다. 누가 쓸지 정해 주지 않으면 두 세션이 같은 파일을 조용히 덮어쓴다 |
| ② | **`api.ts` 에 `AbortSignal` 경로가 없다** | `apiPost(path, body)` 가 `signal` 을 못 받는다. 판단 ①의 "60초 abort" 를 지키려면 `apiPost(path, body, { signal })` 한 인자가 필요하다. `components/common/api.ts` 는 공용이라 소유자 지정 필요 |
| ③ | **홈 「유통기한 임박」 섹션** | Phase 4 범위였는데 `HomeScreen` 의 `PhasePlaceholder` 에 남아 있다(`유통기한 임박은 Phase 4(냉장고)…`). Phase 5 가 같은 자리에 CTA 를 넣으므로 이번에 함께 처리하는 것이 자연스러운데, **Phase 5 범위인지 확인** 필요 |
| ④ | **냉장고 털기 프롬프트 재료 수 상한** | 재고 60개를 그대로 프롬프트에 실으면 토큰·지연이 커진다. 상한을 둘지, 둔다면 몇 개를 어떤 순서로(임박 우선?) 남길지는 **서버·프롬프트 결정**이다. 화면은 40개 초과 시 안내만 띄우도록 해 뒀다 |
| ⑤ | **덱의 보이는 이전/다음 버튼** | 접근성은 키보드로 충족했지만(§4-6), 손가락 사용자에게도 명시적 버튼이 있는 편이 낫다는 판단이 가능하다. **데모에 없는 요소**라 넣으려면 사용자 합의가 필요하다. 이번 가이드에서는 넣지 않았다 |
| ⑥ | **`ChipRow`·`Segmented` 30~40px 미달** | 전 화면 공통 기존 미달(체크리스트 "알려진 미달"). 추천 화면이 칩을 가장 많이 쓰므로 여기서 드러난다. 한 곳만 고치면 되지만 시각 리듬이 바뀐다 — 설계 세션 판단 대기 중인 항목([[OPS-QUEUE]]) |
