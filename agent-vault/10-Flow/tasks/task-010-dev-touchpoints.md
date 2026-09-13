---
task_id: task-010
title: "Phase 5 연결부 구현 기록 — 홈 임박·CTA · 냉장고 털기 진입 · 레시피 추천/영상 찾기 · 상세 달력 추가"
status: done
role: developer(touchpoints)
related_tasks:
  - task-010-phase5-recommend
  - task-010-dev-server
  - task-010-design-guide
tags:
  - type/note
  - domain/recommend
aliases:
  - Phase5 연결부
created: 2026-09-12
updated: 2026-09-12
---

# Phase 5 연결부 구현 기록

작업지시서: [[task-010-phase5-recommend]] · 서버측: [[task-010-dev-server]] · 화면 가이드: [[task-010-design-guide]]

**추천 화면 자체(`/recommend/**`·`components/recommend/**`)는 손대지 않았다** — 다른 developer 담당.
여기는 **기존 화면에서 추천으로 들어가는 길**과, 기존 화면에 남아 있던 Phase 5 자리를 채운 기록이다.

## 만든 것 · 고친 것

| # | 무엇 | 파일 |
|---|------|------|
| ① | 홈 `PhasePlaceholder` → **유통기한 임박 칩 줄** + **「오늘 뭐먹지?」 CTA(56px)** + AppBar ✨ | `components/home/HomeScreen.tsx` · **신규** `components/home/ExpiringSoon.tsx` |
| ② | 냉장고 목록 아래 **「냉장고 털기 — 남은 재료만으로 찾기」** + 임박 배지 → `/recommend/fridge` | `components/fridge/FridgeScreen.tsx` |
| ③ | 레시피 AppBar **「추천」 칩** → `/recommend` · 검색 0건/부족 → **영상 찾기** | `components/recipes/RecipesScreen.tsx` · **신규** `components/recipes/VideoSearchSheet.tsx` |
| ④ | 레시피 상세 `PhasePlaceholder` → **「달력에 추가」**(`POST /api/meals/plans`) | `components/recipes/RecipeDetailScreen.tsx` · **신규** `components/recipes/AddToCalendarSheet.tsx` |
| 공용 | 임박 판정·배지(`EXPIRING_MAX_DDAY`·`expiringItems`·`expiringBadge`) | `components/fridge/fridgeView.ts` (+테스트 2개) |
| 공용 | 영상 검색 호출(`searchRecipeVideos`) — 인제스트 호출 모음에 붙였다 | `components/recipes/ingestActions.ts` |
| 공용 | `slotByHour()` 를 `CalendarScreen` 에서 **꺼내 공유**(달력 FAB·달력에 추가가 같은 값) | `components/calendar/mealFlow.ts`·`CalendarScreen.tsx` (+테스트 1개) |

새 API·새 라우트·새 파이프라인은 **하나도 만들지 않았다**. 임박은 Phase 4 의 `GET /api/inventory`,
영상 찾기는 Phase 5 서버의 `POST /api/recipes/video-search` → **Phase 3 의 `POST /api/recipes/ingest`**,
달력 추가는 Phase 1 의 `POST /api/meals/plans`(기존 `createPlan`) 를 그대로 탄다.

## 판단한 것 — 데모·지시와 갈린 지점 (Leader 확인 필요)

### ① 임박 = **D-3 이내(지난 것 포함)**. 데모는 D-6 이다
데모 `renderHomeExp`(2733행)는 `dday<=6` 을 임박으로 친다. 세 가지가 어긋나서 **D-3 으로 맞췄다**:
- 서버 계약이 `RecommendCardDto.expiringUsed` 를 **"임박(D-3 이내)"** 으로 정의한다(Phase 5).
- `ddayTone` 의 경고 구간이 ≤3 이라, D-6 까지 넣으면 **회색 칩이 '임박' 줄에 섞인다**.
- 지시서(①)도 "D-3 이내 + 이미 지난 것"이라고 적었다.
→ 데모가 맞다고 보면 `EXPIRING_MAX_DDAY` 한 줄만 6 으로 바꾸면 된다(규칙이 한 곳이다).

### ② 냉장고 털기 배지 = **가장 급한 재료 `{이름} D-n`**. 지시문은 "임박 개수 배지"였다
데모 606·2738행과 designer 가이드(§3-7 ③)가 둘 다 **이름+D-day** 이고, 지시서 본문이 "데모 606행이
기준"이라고 먼저 말하므로 데모를 따랐다. 개수를 원하면 `expiringBadge` 한 곳만 고치면 된다.
**이름과 D-day 를 따로 돌려준다** — 한 문자열이면 줄일 곳이 한 덩어리뿐이라 긴 이름 하나가
버튼 부제(`— 남은 재료만으로 찾기`)를 **폭 0 으로 밀어낸다**(360px 실측, 아래 트러블슈팅 ②).

### ③ 홈에도 **자동 폐기 알림**을 띄운다 (이 작업이 처음 만든 규칙)
유통기한 sweep 은 `GET /api/inventory` **조회할 때** 도는 지연 평가다. 홈이 재고를 조회하게 되면서
**자동 폐기가 홈에서 일어나고**, 알림이 냉장고에만 있으면 냉장고는 `autoDiscarded:0` 을 받아
**배너가 영영 안 뜬다** — 재고가 왜 줄었는지 아무도 못 본다. 그래서 조회한 화면이 말하게 했다.
(냉장고 배너와 문구·링크는 같고, 홈 쪽은 닫기 버튼 없이 그 방문 동안만 뜬다.)

### ④ 영상 찾기의 "부족" = **검색 결과 3건 미만**
설계안 §7-2 는 "없거나 **부족하면**"인데 데모·가이드는 0건만 그린다. 0건에서만 열면 **한두 개 나온
검색에서 그게 마음에 안 들 때 갈 곳이 없다**. 0건은 큰 버튼(primary), 1~2건은 목록 아래 ghost 버튼.
기준값은 `FEW_RESULTS = 3` 한 곳이다.

### ⑤ 「달력에 추가」는 **계획(MealPlan)만** 만든다
§7-4-5 ⑤는 `MealPlan`/`MealLog` 라고 적었지만, 지시서가 `POST /api/meals/plans` 를 지정했고
'먹은 기록'은 홈·달력의 체크가 만드는 것이 Phase 1 이 세운 규칙(§7-5)이라 **계획만** 만든다.
`recipeId` + **`customName: recipe.title`** + 1인분 칼로리를 함께 보낸다 — 제목을 빼면
`dayRows.planName()` 이 `'레시피'` 라고만 써서 달력에 `레시피·레시피·레시피` 세 줄이 선다.

## 측정 (추론 아님 — 헤드리스 크롬으로 실측, 360/390/412)

`scrollWidth - clientWidth` · 화면 밖으로 나간 요소 수 · 눌리는 요소 44px 미만 개수.

| 화면 | docOverflow | 넘친 요소 | 44px 미만 | 비고 |
|------|------------|----------|-----------|------|
| 홈(보통: 끼니 3줄·칩 4개) | **0** | 0 | 0 | CTA `top=652 · bottom=708` — 접히는 선(≈780) **안** |
| 홈(최악: 자동폐기 배너 + 끼니 4줄) | **0** | 0 | 0 | CTA `top=771 · bottom=827` — **선 아래로 밀린다** |
| 냉장고(재료명 37자) | **0** | 0 | 0 | 털기 버튼 `top=346` |
| 레시피(검색 0건) | **0** | 0 | 3 | 3건은 **기존** 목록 스타일 토글(40px, Phase 2) |
| 영상 찾기 시트 | **0** | 0 | 0 | 띄어쓰기 없는 제목·긴 채널명 포함 |
| 달력 추가 시트 | **0** | 0 | 0 | 끼니 `Segmented` 는 36px — **기존 공용 부품**(Leader: Phase 5 범위 밖) |

세 폭 모두 같은 값이었다(가로는 전부 `min-w-0`·`truncate` 로 눌린다).

**접히는 선 아래로 밀린 것**: 보통 조건에서는 **`최근 레시피` 레일의 타일**(헤더 726 · 타일 752~920).
최악 조건(배너+4끼니)에서는 **CTA 자체가 771 부터** 시작해 반쯤 걸친다. 임박 칩을 4개→3개로
줄이면 44+6=50px 을 되찾는다(데모는 4개라 임의로 줄이지 않았다) → 화면 합의 필요.

스크린샷도 눈으로 확인했다(수치만 믿지 않는다): 홈 칩 3줄·CTA 한 줄, 냉장고 배지 말줄임,
레시피 앱바 4요소(제목·추천·토글3·아바타)가 360 에서 안 잘림, 두 시트 정상.

## 트러블슈팅 (재발 방지)

### ① 헤드리스 크롬 `--window-size` 는 **레이아웃 뷰포트를 바꾸지 않는다**(147.0.7727)
`--headless=new --window-size=360,892 --screenshot` 은 **500px 로 레이아웃한 화면을 360px 로 잘라**
저장한다 — 스크린샷만 보면 "오른쪽이 잘렸다"고 오독하게 된다(실제로 한 번 그렇게 읽었다).
`--dump-dom` 으로 재도 `clientWidth` 가 500 이었다.
**해법**: `python3 -m http.server` 로 띄우고 **`<iframe width=W>` 안에 페이지를 넣어** 잰다 —
iframe 은 자기 폭이 곧 뷰포트라 `viewport=360x892` 가 실제로 찍힌다. 스크린샷도 그 래퍼를 찍는다.

### ② `flex-none` 배지 하나가 옆 칸을 **폭 0 으로 밀어낸다**
`냉장고 털기` 버튼에서 배지(줄지 않음)가 길어지자 부제가 **사라졌다**(잘린 게 아니라 0px).
넘침은 0 이라 수치로는 정상이고 **눈으로만 보인다** — 이래서 스크린샷을 같이 본다.
→ 배지 **안에서** 이름만 `max-w-[88px] truncate`, D-day 는 `flex-none`.

### ③ 하네스 CSS 는 **소스를 고칠 때마다 다시 생성**해야 한다
Tailwind v4 는 소스를 훑어 쓰인 클래스만 내보낸다. `max-w-[88px]` 를 새로 쓴 뒤 CSS 를 다시
만들지 않아 **말줄임이 안 걸린 화면을 보고 "안 먹힌다"고 판단**할 뻔했다.
생성: 미러(`~/.node-local/themeal`)에서 `postcss + @tailwindcss/postcss` 로 `globals.css` 를 처리
(`@source "<미러>/src"` 한 줄 추가). 스크립트를 **미러 안에** 둬야 한다 — ESM 은 cwd 가 아니라
**스크립트 위치**로 패키지를 찾아서, `/tmp` 에 두면 `ERR_MODULE_NOT_FOUND` 가 난다.

### ④ `react-hooks/set-state-in-effect` 새 경고를 만들지 않는 법
영상 찾기 시트를 "열림 prop + 효과에서 초기화"로 짜면 경고가 하나 는다. 대신
**`key={keyword}` 로 마운트**(한 번의 검색 = 한 번의 마운트)하고, '다시 찾기'는 `attempt` 번호만
올린다 — 효과 안에는 `await` 뒤 setState 만 남는다. 새 경고 0건(기존 경고 27건은 Phase 0~4 것).

### ⑤ pm2 `themeal` 은 미러에서 돌고 있다 — `sync-local.sh` 는 안전, `next dev/build` 는 위험
`sync-local.sh` 는 `src/public/prisma/설정`만 rsync 하고 **`.next` 는 건드리지 않아** 운영에 영향이
없다(타입체크·테스트용으로 여러 번 돌렸다). 반면 `npm run dev` 는 같은 미러에서 `.next` 를 쓰므로
**운영 빌드 산출물을 덮어쓴다** — 지시대로 `build`·`pm2` 와 함께 돌리지 않았다.

## 확인한 것 / 확인하지 못한 것

**확인함**
- 미러 `tsc --noEmit` **0 오류**, `eslint src/components` **0 error**(warning 28 = 기존 27 + 기존
  `media-has-caption` 미사용 disable 1, 내가 만든 새 warning 0)
- 전체 테스트 **444 pass / 0 fail**(신규 3개: 임박 판정·임박 배지·시각→끼니. 총계에는
  다른 세션이 같은 시각에 넣은 추천 서버 테스트가 함께 들어 있다)
- 360/390/412 레이아웃·터치타겟 실측 + 스크린샷 육안 확인(위 표)

**확인 못 함 — QA 가 실기기·실데이터로 봐야 한다**
- **실제 API 왕복**: `POST /api/recipes/video-search` → 후보 → `POST /api/recipes/ingest` 로 이어지는
  경로를 **화면에서** 눌러 보지 못했다(DB 사용자 0명, 로그인 세션 없음). 서버측은 yt-dlp 실측이
  끝나 있다([[task-010-dev-server]]).
- `POST /api/meals/plans` 저장 결과가 **홈·달력 줄에 어떤 이름으로 서는지**(위 ⑤ 판단의 근거는
  `dayRows.planName()` 코드다 — 실행으로 본 것이 아니다).
- 홈의 임박 칩이 **실제 재고 D-day** 로 어떻게 채워지는지(재고 0건 상태만 코드로 확인).
- **취소**: `apiPost` 에 `signal` 이 아직 없다(다른 세션 담당). 영상 찾기의 `그만두기` 는 **요청을
  끊지 않고 시트만 닫는다**(늦게 온 응답은 버린다). 인자가 생기면 `VideoSearchSheet` 의 효과
  한 곳만 고치면 된다.
