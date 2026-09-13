---
task_id: task-010
title: "Phase 5 화면측 구현 기록 — 추천 허브·오늘 뭐먹지·냉장고 털기·식단 계획표"
status: done
role: developer(screens)
related_tasks:
  - task-010-phase5-recommend
  - task-010-design-guide
  - task-010-dev-server
tags:
  - type/note
  - domain/recommend
aliases:
  - Phase5 화면
created: 2026-09-12
updated: 2026-09-12
---

# Phase 5 화면측 구현 기록

작업지시서 [[task-010-phase5-recommend]] · 화면 설계도 [[task-010-design-guide]] · 서버측 [[task-010-dev-server]].

**서버는 손대지 않았다** — `src/lib/**`·`src/app/api/**`·`src/types/api.ts` 무수정. 진입점
(홈 CTA·냉장고 털기 버튼·레시피 탭 추천 칩)도 다른 담당 몫이라 건드리지 않았다. `/recommend`
로 들어온 뒤만 책임진다.

## 만든 파일과 하는 일

### 라우트
| 파일 | 하는 일 |
|------|---------|
| `src/app/(app)/recommend/page.tsx` | S8 허브 |
| `src/app/(app)/recommend/today/page.tsx` | S9 오늘 뭐먹지 |
| `src/app/(app)/recommend/fridge/page.tsx` | S8b 냉장고 털기 |
| `src/app/(app)/recommend/plan/page.tsx` | S9b 식단 계획표 |

### 순수 함수 (DOM·React·fetch 없음 — 테스트로 고정)
| 파일 | 하는 일 |
|------|---------|
| `components/recommend/deckGesture.ts` | 제스처 판정(`classifyGesture`)·키보드 대체 경로(`classifyKey`) |
| `components/recommend/recommendView.ts` | 조건 필터 상태 → `RecommendTodayInput` · 조건 라벨 · 카드 메타/칩 · 칩 접기(`fitChips`) · 재고 정렬 · 기간 프리셋/14일 클램프 · 초안 셀 편집 · 저장 payload |

### 호출·상태
| 파일 | 하는 일 |
|------|---------|
| `components/recommend/recommendActions.ts` | 추천 3종·`from-card`·`plans/bulk`·`profile/target` 래퍼 + **취소/60초 마감시한**(`startDeadline`) |
| `components/recommend/useCardRegister.ts` | 카드 → 레시피 등록 공통(두 화면이 같은 규칙: 실패 시 시트 유지·인덱스 유지, 성공 시 800ms 뒤 레시피 상세로) |

### 화면
| 파일 | 하는 일 |
|------|---------|
| `RecommendHubScreen.tsx` | S8 — 3항목(오늘뭐먹지·즐겨찾기·계획표) + 안내문 |
| `TodayScreen.tsx` | S9 오케스트레이션(`form`/`busy`/`deck`) |
| `TodayFilterForm.tsx` | 조건 6그룹 |
| `SwipeDeck.tsx` / `DeckCard.tsx` | 스와이프 덱(§4) / 카드 한 장(§5-1 본문 예산) |
| `FridgeRaidScreen.tsx` / `RaidPickList.tsx` / `RecommendCard.tsx` | S8b(`pick`/`busy`/`result`) / 재고 칩 5줄 접기 / 결과 카드 |
| `PlanScreen.tsx` / `PlanRangeCard.tsx` / `PlanTable.tsx` / `PlanCellSheet.tsx` | S9b(`setup`/`busy`/`draft`) / 기간·끼니 / 표(§5-2) / 셀 편집 |
| `CardDetailSheet.tsx` / `RegisterConfirmSheet.tsx` | S9-1 / S9-2 — **두 화면이 같은 시트를 쓴다** |
| `GeneratingBlock.tsx` | 경과 초 + 취소 (3화면 공용) |
| `IngredientChips.tsx` / `ToggleChip.tsx` | 재료 칩·`+N` 접기 / 복수선택 칩 |

### 고친 파일
`src/components/common/api.ts` — 선택 인자 하나(`ApiOptions`) 추가. **기존 호출부 30여 곳 무수정.**

## 가이드에서 벗어난 부분과 이유

### ① `api.ts` 에 `signal` 만이 아니라 `onMessage` 도 넣었다 ← **Leader 확인 필요**
지시는 "`signal` 인자 추가만"이었다. 그런데 서버 인계 메모 4·5 가 **성공(200)인데 오는
`message`** 를 화면이 띄우라고 요구하는데, `send()` 는 `data` 만 돌려주므로 그 문구가 갈 곳이
없었다. 특히 `budgetUnder10k` 로 카드가 전부 걸러진 경우는 **화면이 이유를 재구성할 방법이
없다**(냉장고 단가를 화면이 모른다). 화면이 문구를 따로 적으면 서버와 조용히 갈라지므로
서버 문구를 그대로 받는 쪽을 택했다. 추가한 것은 **선택 인자 한 개**(`{signal?, onMessage?}`)라
기존 호출부 시그니처는 그대로다. 되돌리려면 `onMessage` 만 빼고 화면이 DTO(`short`·`dropped`·
`clamped`)로 문구를 지어내면 된다.

곁들여 `isAbort(e)` 를 export 했다 — **취소는 오류가 아니라서** `catch` 에서 "연결하지
못했습니다"를 띄우면 사용자가 자기가 누른 취소를 실패로 읽는다.

### ② 카드 상세 시트의 영양 4칸에서 탄·단·지는 `—` 다 ← **계약 공백**
가이드 §3-3 은 "영양 4칸(kcal/탄수화물/단백질/지방)"인데 **`RecommendCardDto` 에 탄·단·지가
없다**(`calories` 뿐). 지어내지 않고 `—` 로 두고 「탄·단·지는 레시피로 등록할 때 AI가 함께
계산합니다」를 한 줄 붙였다. 데모의 `.nut` 4칸 모양은 유지했다.

### ③ 결과 카드의 "카드 전체 = 상세"를 `stopPropagation` 이 아니라 **형제 배치**로 풀었다
가이드 §6-6 은 카드 전체에 클릭을 걸고 버튼에서 전파를 막으라고 했는데, 그러면 **버튼 안에
버튼**이 된다(스크린리더가 아예 못 읽는다). 카드 위쪽(미디어+본문)만 하나의 `<button>` 으로
묶고 동작 버튼 둘을 그 바깥 형제로 뒀다 — 눌리는 결과는 같고 전파를 막을 일 자체가 없다.

### ④ 계획표 표의 sticky 날짜 열 배경은 `bg-surface` 가 아니라 `bg-ground`
가이드 마크업은 `bg-surface`(흰색)인데, 표는 페이지 바탕(`--ground`) 위에 놓여 있어 흰 기둥이
생긴다. 데모의 `.dk` 는 배경이 없다(= ground 가 비친다). **불투명해야 한다**는 요구는 지키면서
데모의 보이는 결과와 같아지도록 `bg-ground` 로 했다.

### ⑤ 셀 편집 시트의 레시피 목록은 `RecipePickRow` 를 재사용하지 않았다
그 부품은 `components/calendar/`(다른 담당이 동시에 편집 중)에 있고, `servings`·`onServings`
(−/+ 인분 조절)를 요구해 "고르기"와 맞지 않는다. 시트 안에 썸네일+제목+칼로리만 있는 단순한
행을 따로 그렸다.

### ⑥ 텍스트 링크 4곳과 프로필 링크의 터치 타겟을 손봤다
`전체 해제`·`임박한 것만`·`재료 변경`·`조건 변경` 이 **27.5px** 로 측정됐다(가이드는 "링크"로만
적혀 있다). 보이는 모양은 그대로 두고 `::before` 로 히트영역만 45.5px 로 넓혔다(`Check.tsx` 와
같은 처방). 계획표의 「프로필로」는 **문장 속 인라인 링크라 15px** 였다 — 줄을 나눠 44px 링크로
바꿨다.

### ⑦ 결과 카드 버튼을 `Btn` 기본(48px)이 아니라 **정확히 44px** 로 했다
가이드 §3-5 의 `h-11` 그대로다. 처음에 48px 로 뒀더니 412px 에서 첫 카드 하단이 **788px**(접히는
선 780px 밖)이었다. 44px + 카드 상단 여백 12→8px 로 **780px 정확히**가 됐다(아래 실측표).
높이는 클래스가 아니라 인라인 `style` 로 준다 — `h-12` 와 `h-[54px]`/`h-11` 을 클래스로 겹치면
어느 쪽이 이길지 **CSS 출력 순서**에 달려 있어 화면마다 달라진다.

### ⑧ 허브의 즐겨찾기는 `/recipes?filter=fav` 로 링크했지만 **그 화면이 아직 안 읽는다** ← 인계
가이드대로 링크했는데 `RecipesScreen` 은 `useSearchParams` 를 쓰지 않고 필터를 로컬 state
기본값(`all`)으로 둔다. 지금 누르면 **전체 목록**이 뜬다. `components/recipes/**` 는 내 담당이
아니라 고치지 않았다 — 그쪽 담당이 쿼리를 읽게 해야 한다.

## 3폭 실측표 (360 / 390 / 412)

실측 방법은 아래 "어떻게 쟀나" 참조. **`document.documentElement.scrollWidth - clientWidth` 는
전 화면·전 폭에서 0** 이다.

### 가로 넘침
| 화면 | 360 | 390 | 412 |
|------|-----|-----|-----|
| 허브 / 조건입력 / 조건입력(직접입력 3칸) / 덱 / 재료 고르기 / 결과 / 기간설정 / 초안 / 시트 3종 | doc 0 | doc 0 | doc 0 |

`overflow-x:visible` 인데 자기 상자를 넘는 요소는 셋뿐이고 전부 **의도된 것**이다:
`ChipRow` 의 `-mx-4` 블리드(+16px, 기존 공용 부품) / 내 링크 히트영역 `::before`(+8px, 좌우
패딩 안쪽) / `Sheet` 의 ✕ `-mr-1.5`(+6px, 기존 공용 부품).

### 주요 요소 폭·높이
| 항목 | 360 | 390 | 412 | 비고 |
|------|-----|-----|-----|------|
| 덱 카드 | 236×445 | 236×445 | 236×445 | `max-w-[236px]` 가 이겨 **세 폭 동일** |
| 덱 카드 본문 `scrollHeight/clientHeight` | 151/151 | 151/151 | 151/151 | **넘침 0** (§5-1 예산 통과) |
| 계획표(3열) 표 컨테이너 | client 328 / 내용 328 | 358/358 | 380/380 | **가로 스크롤 없음** |
| 계획표(4열) 표 컨테이너 | client 328 / 내용 **420** | 358/420 | 380/420 | **세 폭 모두 가로 스크롤**(§5-2 산술과 일치) |
| 재고 칩 상자 | 194px | 194px | 194px | 60개 기준 전체 높이 954/834/714px → 접기 필수 |
| 재고 칩 보임/접힘(60개) | 12 / 48 | 14 / 46 | 15 / 45 | `offsetTop+높이 > 194` 실측 |

### 접히는 선(780px)
| 화면 | 기준점 | 360 | 390 | 412 | 가이드 예상 |
|------|--------|-----|-----|-----|------------|
| S9 조건 입력 | `카드 생성` 하단 | 567 | 567 | 567 | ≈590 |
| S9 조건 입력(직접입력 3칸 전부) | 〃 | **770** | 770 | 770 | ≈752 — **여유 10px, 경계** |
| S9 덱 | `다시 추천` 하단 | 617 | 617 | 617 | ≈628 |
| S8b 재료 고르기 | `AI로 레시피 찾기` 하단 | 511 | 511 | 511 | ≈486 |
| S8b 결과 | **첫 카드 하단** | 715 | 753 | **780** | ≈777 — **412 에서 정확히 경계** |
| S9b 기간 설정 | `계획표 만들기` 하단 | 449 | 449 | 449 | ≈400 |
| S9b 초안 | 표 3행 하단 | 358(3열) / 273(4열) | 〃 | 〃 | ≈384 |

> **QA 체크 항목 둘**: 조건입력 3칸 전부 열었을 때(770px)와 S8b 결과 첫 카드(412px 에서 780px).
> 여기에 줄을 하나라도 더 붙이면 바로 접히는 선 밖으로 나간다.

### 터치 타겟
44px 미만으로 측정된 것은 **전부 기존 공용 `ChipRow` 칩(34px)** 뿐이다 — Leader 가 Phase 5
범위 밖으로 뺀 항목([[task-010-phase5-recommend]] "덧"). 내가 새로 만든 것은 전부 통과:
`ToggleChip`·재고 칩 44px(보이는 높이 34px + `::before`), 링크 45.5px, 카드 버튼 44px,
계획표 셀 버튼 52px, 칩 펼치기 44px, 시트 버튼 48px, 뒤로/✕ 44px.

## 스크린샷으로 확인한 것

헤드리스 크롬으로 14개 화면 상태를 찍어 **눈으로 봤다**.

- **덱**: 배지가 미디어 위 좌상단에 절대배치돼 제목과 겹치지 않는다(데모 353행 사고 회피).
  제목 2줄·메타 1줄·소개 1줄·칩 1줄이 본문 안에 정확히 들어간다. 띄어쓰기 없는 40자 요리
  이름도 프레임을 뚫지 않고 3줄 클램프된다.
- **냉장고 털기 재료 고르기**: 임박 칩의 D-day 배지가 **선택된 상태에서도** 보인다(데모는
  `soon && !on` 이라 첫 진입에서 하나도 안 보였다 — §8-④ 처방 반영 확인). 정렬은 D+2 → D+1 →
  D-0 → D-1 … → 기한없음 순.
- **결과 카드**: 4:5 미디어 + 「연어 소진」/「재고만으로 가능」 배지, 「부족 0」, 칩 줄, 44px 버튼 2개.
- **계획표 3열(360px)**: 가로 스크롤 없음, 페이드 없음. **4열(360px)**: 간식 열이 잘리고
  오른쪽 페이드가 걸린다(스크롤 가능하다는 신호). sticky 날짜 열이 배경을 갖고 안 사라진다.
  오늘 행은 accent, 칼로리 모르는 칸은 `—`.
- **기간 설정(360px)**: `시작`·`종료` 날짜 두 칸이 나란히 들어간다(`min-w-0` 효과 확인).
- **조건 입력**: 직접입력 3칸의 숫자와 단위가 **겹치지 않는다** — 아래 트러블슈팅 참조.
- **시트 3종**: 제목·메타·영양 4칸·재료 배지·조리순서, 하단 버튼(확정 → 취소 순서).

## 덱 제스처 — 실제 포인터/키보드로 확인

정적 렌더로는 React 이펙트가 안 돌아 확인이 안 되므로, `SwipeDeck` 을 esbuild 로 번들해
**하이드레이트한 뒤 실제 `PointerEvent`/`KeyboardEvent` 를 발사**해 확인했다.

| 동작 | 기대 | 실측 |
|------|------|------|
| 좌 100px | 다음(0→1) | `index:1` ✓ |
| 우 100px | 이전(1→0) | `index:0` ✓ |
| 우 100px (첫 장) | 제자리 + 토스트 | `edge:첫 카드예요`, index 0 유지 ✓ |
| 탭(dx3,dy3 = 합 6) | 상세 시트 | `tap:c0` ✓ |
| 좌 40px(임계 미만) | 아무 일 없음 | 콜백 없음, transform 비어 있음 ✓ |
| 위 120px | 날아가고 **index 불변**, 260ms 뒤 확인 시트 | `transform:translateY(-130%)`·`opacity:0`, index 0 유지, 260ms 뒤 시트 열림 ✓ |
| **확인 시트 취소** | 카드가 **제자리로** | `transform`·`opacity` 비워지고 덱 원점 대비 오프셋 **(0,0)** ✓ |
| 키 `→` / `←` | 다음 / 이전 | index 1 / 0 ✓ |
| 키 `↑` | 확인 시트(index 불변) | 시트 열림, index 0 ✓ |
| 키 `Enter` | 상세 | `tap` ✓ |
| 키 `→` ×4(마지막 넘어) | 경계 토스트 | `edge:마지막 카드예요` ✓ |

**§4-4 의 함정(취소했는데 카드가 화면 밖에 투명하게 남는 것)을 실제로 통과했다.**

## 어떻게 쟀나 (재현 방법)

운영 서버가 3009 를 쓰고 있어 `npm run dev`·`npm run build` 를 돌릴 수 없으므로, **실제
컴포넌트를 `react-dom/server` 로 정적 렌더하고 실제 Tailwind CSS 를 컴파일해** 헤드리스 크롬에서
쟀다. 하네스는 미러 밖(`~/.node-local/themeal-harness-phase5`)에 두고 스크래치패드에 사본을
남겼다.

1. `postcss([@tailwindcss/postcss]).process(src/app/globals.css)` → 실제 유틸리티 CSS
2. `renderToStaticMarkup(<AppRouterContext.Provider …>)` 으로 화면 14개를 HTML 로
3. 각 HTML 에 측정 스크립트를 심고 `google-chrome --headless --dump-dom` 으로 회수
4. 덱은 esbuild 번들 → `createRoot().render()` → 실제 이벤트 발사

## 트러블슈팅 (재발하는 것들)

1. **`--window-size` 는 `--dump-dom` 에 안 먹는다.** `--headless`/`--headless=new`/`--headless=old`
   모두 `window.innerWidth` 가 **500 으로 고정**이었다(실측). 처음 측정 한 판을 통째로 버렸다 —
   360/390/412 를 잰 줄 알았는데 셋 다 500 이었다. **해법**: 바깥 페이지에 `<iframe width=360>`
   를 두고 그 안의 문서를 재면 `innerWidth` 가 정확히 360 이 된다. `file://` iframe 의
   `contentDocument` 를 읽으려면 `--allow-file-access-from-files` 가 필요하다.
   (`--screenshot` 은 `--window-size` 를 정상적으로 따른다.)
2. **`overflow-x:hidden` 조상이 문서 넘침을 0 으로 만든다.** 앱 셸 최상위가
   `grid … overflow-hidden` 이라 표가 468px 로 부풀어도 `document.scrollWidth` 는 그대로 0 이었다.
   **문서 넘침만 보면 놓친다** — 요소마다 `scrollWidth - clientWidth` 를 따로 재고
   `getComputedStyle(el).overflowX` 로 "의도된 스크롤"과 갈라야 한다.
3. **`function top()` 은 브라우저에서 스크립트 전체를 죽인다.** 전역 `window.top` 이
   읽기전용이라 함수 선언 인스턴스화 단계에서 TypeError 가 나고, **한 줄도 실행되지 않는다**
   (try/catch 로도 못 잡는다 — 평가 전에 죽는다). 원인 찾는 데 시간을 썼다.
4. **SSR 로 찍은 스크린샷에서 `UnitInput` 의 숫자와 단위가 겹쳐 보인다 — 진짜 결함이 아니다.**
   `UnitInput` 은 `useLayoutEffect`+`ResizeObserver` 로 단위 폭을 실측해 `padding-right` 를
   채우는데, 정적 렌더에서는 그게 안 돌아 **폴백 40px** 이 남는다. 같은 공식을 브라우저에서
   재현해 확인했다: `분 이내`→60px, `kcal 이하`→**71px**, `장`→32px, 값이 쓸 수 있는 폭은
   96~105px(네 자리 숫자에 충분). 겹치지 않는다.
5. **린트 `Cannot access refs during render`**: 포인터 핸들러를 `{...(cond ? {onPointerDown, …} : {})}`
   로 **스프레드**했더니 prop 이름이 가려져 린트가 이벤트 핸들러로 못 알아보고 에러 3건을 냈다.
   `onPointerDown={cond ? fn : undefined}` 로 풀어 쓰면 사라진다.
6. **스택 카드의 변형을 React `style` prop 으로 주면 안 된다.** `style` prop 도 결국 같은
   `el.style` 이라, `index` 가 바뀔 때 인라인 스타일을 비우는 처리(§4-4 ⓑ)가 스택 오프셋까지
   같이 지운다. 그래서 스택은 **클래스**(`scale-[0.96] translate-y-2`)로만 준다.
7. **드래그 중 트랜지션 끄기는 `!transition-none` 같은 클래스로 하지 않았다.** Tailwind v4 는
   important 수식어가 접미(`transition-none!`)로 바뀌어 표기가 갈린다. `el.style.transition='none'`
   / `''` 로 직접 쓰면 모호함이 없다.

## 실행해 확인한 것 / 확인하지 못한 것

**확인함**
- `tsc --noEmit` **0 오류** · `eslint .` **0 error**(경고 30건 중 27건은 Phase 0~4 기존,
  3건은 내 화면의 `set-state-in-effect` — 기존 데이터 로딩 관용구와 같은 종류)
- 전체 테스트 **444 pass / 0 fail**(411 → 444, **신규 33개**)
- 360/390/412 세 폭 가로 넘침 0 · 접히는 선 · 터치 타겟 · 덱 본문 예산 (위 실측표)
- 덱 4제스처 + 키보드 4경로 + **취소 시 카드 복귀** (실제 이벤트)
- 재고 칩 5줄 접기 산술(60개 → 12/14/15 보임)
- `UnitInput` 패딩이 실제로 겹치지 않음
- pm2 `themeal` 무사(같은 PID·`http://localhost:3009/login` 200) — `npm run build`·`pm2` 는
  지시대로 돌리지 않았다

**확인 못 함**
- **LLM 실호출 경로 전부** — `/api/recommend/{today,fridge,plan}`·`/api/recipes/from-card` 를
  실제로 부르지 않았다. 로딩/취소/60초 abort/오류 분기는 코드로만 갖췄고, **성공 응답으로
  화면이 무엇을 그리는지는 목 데이터로만** 봤다.
- **DB 를 쓰는 경로** — 사용자 0명이라 재고 조회·계획 저장(`plans/bulk`)·레시피 등록을
  실행하지 못했다. 특히 **저장 멱등**(같은 초안 두 번 저장)은 서버 담당도 못 돌렸다.
- **실기기·실제 터치** — 포인터 이벤트를 프로그램으로 발사했을 뿐 손가락으로 밀어 보지 않았다.
  `touch-action:none` 이 실제 모바일 스크롤을 막는지는 기기 확인이 필요하다.
- **하이드레이션 이후의 접기/측정 이펙트** — `RaidPickList` 의 `+N개 더 보기` 버튼과
  `ChipClamp` 의 `+N` 칩은 이펙트가 도는 실제 앱에서만 나타난다. **산술은 브라우저 기하로
  검증했지만 버튼이 눌리는 것은 못 봤다.**
- **다크모드** — 토큰만 썼으므로 따라올 것으로 보지만 찍어 보지 않았다.
- **`npm run build`** — 라우트 4개가 Next 빌드를 통과하는지는 Leader 통합 빌드에서 처음 확인된다.

## 다음 담당에게

1. **`/recipes?filter=fav` 를 `RecipesScreen` 이 읽게 해야 한다**(위 ⑧). 지금은 허브의
   즐겨찾기를 눌러도 전체 목록이 뜬다.
2. 진입점 3곳(홈 CTA·냉장고 털기 버튼·레시피 탭 추천 칩)과 레시피 상세의 「달력에 추가」,
   영상 찾기 시트는 내 범위 밖이다 — 그쪽이 만들면 `/recommend` 계열은 그대로 받는다.
3. `api.ts` 의 `onMessage` 를 Leader 가 물리면 화면 4곳(`TodayScreen`·`FridgeRaidScreen`·
   `PlanScreen` 의 생성/저장)에서 `box.value` 분기만 걷어내면 된다.
