---
task_id: task-011
title: "Phase 6 화면 구현 가이드 — 분석(S12) · 지출 상세(S12b) · 사진 탭(S11)"
role: designer
status: handoff
created: 2026-09-13
updated: 2026-09-13
tags:
  - type/guide
  - domain/analysis
  - domain/ui
aliases:
  - Phase6 화면 가이드
  - 분석 화면 가이드
---

# Phase 6 화면 구현 가이드

> **작업지시서**: [[task-011-phase6-analysis]] (범위·API 계약·Leader 판단 4건)
> **화면 합의 기준**: `docs/demo/themeal-demo.html` — S11 사진 탭 861~876행 / S12 분석 950~1006행 /
> S12b 지출 상세 901~911행 / 분석 JS 1182~1411행 / 사진 추정 JS 1890~2016행
> **설계안**: §7-5(기록 추가·단위 규칙) · §7-6(분석) · §7-6-1(리포트) · §7-6-2(지출) · §8-1(영양 웹검색)
> **재발 방지**: [[mobile-viewport-checklist]] · [[derived-state-not-incremental]]

이 문서는 **developer 가 추가 질문 없이 구현할 수 있는 수준**을 목표로 쓴다. 숫자는 전부 근거와 함께
적었고, 데모 JS 를 실제로 읽고 옮겼다. **구현이 데모와 다르게 동작하면 데모가 맞다.**

---

## 0. 먼저 — 이 가이드를 읽는 법

### 0-1. 파일 경계 (Leader 확정, 어기면 조용히 덮어쓴다)

| 담당 | 쓰는 파일 | 이 가이드의 해당 절 |
|------|----------|------------------|
| developer(서버) | `src/types/api.ts` · `src/lib/analysis/**` · `src/app/api/**` | §9 (계약 확인만) · §15(계약 보강 요청 3건) |
| **developer(분석 화면)** | `src/app/(app)/analysis/**` · `src/components/analysis/**` · `src/components/charts/**` | §1~§7 · §9~§14 |
| **developer(사진 탭)** | `src/components/calendar/**` | §8 · §9~§14 |
| designer | 이 문서만 | — |

두 화면 담당은 **서로의 폴더를 건드리지 않는다.** 단, 분석 화면이 `components/calendar/**` 로
링크(`/calendar?date=`)를 걸어야 하는데 **그 수신 쪽 코드가 아직 없다** → §3-7 · §15-④.

### 0-2. 새로 만들지 말 것 — 이미 있는 조각

| 필요한 것 | 쓸 것 | 비고 |
|---|---|---|
| 하단 시트 | `common/Sheet.tsx` | `max-h-[88dvh]` · 시트가 열리면 뒤 스크롤 잠김 · ✕ 44px |
| 탭(분절 선택) | `common/Segmented.tsx` | 3칸까지 360px 에서 안전 |
| 단위 붙은 숫자 입력 | `common/UnitInput.tsx` | **패딩을 더하기로 잡지 않는다** — 이미 실측해서 채운다 |
| 카드·섹션·배지·버튼·빈상태·오류 | `common/ui.tsx` (`Card`·`Section`·`SectionHeader`·`Badge`·`Btn`·`BtnRow`·`Field`·`EmptyBlock`·`ErrorBlock`·`LoadingBlock`) | |
| 가로 단일선택 칩 | `recipes/ChipRow.tsx` | 기간 칩 4개가 이것 |
| 기간 지정 날짜 2칸 | `recommend/PlanRangeCard.tsx` **의 방식**(코드가 아니라 마크업 관용구) | §2-2 |
| 긴 AI 작업 대기 UI | `recommend/GeneratingBlock.tsx` | **읽기만 하고 수정하지 않는다** — label·hint·onCancel 을 넘겨 재사용 |
| 토스트 | `common/Toast.tsx` + `useToast()` | |
| API 봉투·취소 | `common/api.ts` (`apiGet`·`apiPost`·`apiUpload`·`isAbort`·`errorMessage`) | |
| 숫자·날짜 | `common/format.ts` (`fmtNum`·`fmtMonthDay`·`todayIso`·`addDays`·`parseIso`·`DOW`) | **KST 기준**이다. 새로 만들지 마라 |
| 단위 목록 | `@/lib/recipes/taxonomy` 의 `UNITS` | 클라이언트 import 가 허용된 모듈이다(파일 머리말에 명시) · 데모 `UNITS` 와 **완전히 동일** |
| 폐기 사유 라벨 | `@/types/api` 의 `DISCARD_REASON_LABEL` | 화면이 따로 나열하지 않는다 |
| 장보기 목록 조회 | `shopping/shoppingActions.ts` 의 `fetchShoppingList(id)` | S12b 상세가 이걸 쓴다(§7-4) |

### 0-3. 이 Phase 의 한 줄 원칙

> **화면의 모든 숫자는 `GET /api/analysis` 응답 하나에서 파생된다.** 화면이 다시 더하지 않고,
> 기간이 바뀌면 **전부 다시 받아 통째로 다시 그린다**(Leader 판단 ①②). 유일한 예외가 리포트고,
> 그건 사용자가 눌러야 도는 것이라 따로 부른다.

---

## 1. S12 분석 — 화면 개요

| | |
|---|---|
| **목적** | 쌓인 기록을 돌아본다 — 칼로리 통계·탄단지 비율·부족 영양소 자문·식재료 현황·장보기 지출 |
| **경로** | `/analysis` (하단 탭 5번째) |
| **진입** | 하단 탭 · 홈의 요약에서(없음) · 딥링크 없음 |
| **나가는 길** | 막대 탭 → `/calendar?date=` · 식재료 `자세히` → `/fridge/history`(S6c) · 지출 줄 → S12b 시트 → `냉장고에서 보기` |
| **분기** | 앱/웹 분기 **없음**. 네이티브 API 를 쓰는 자리가 하나도 없다 |
| **서버/클라이언트** | 화면 전체가 `'use client'`. `page.tsx` 는 `AppBar` + `<AnalysisScreen />` 만 렌더한다(다른 탭과 동일) |

### 1-1. 세로 배치와 접히는 선(412px 기준)

접히는 선은 **780px**(주소창 표시 상태). 아래는 프리셋 `최근 14일`·기간 지정 접힘 상태의 누적 높이다.

| # | 블록 | 높이 | 누적(하단 y) |
|---|------|------|------|
| 1 | `AppBar` (sticky, h-[52px]) | 52 | 52 |
| 2 | 기간 칩 줄 `ChipRow`(h-34 + py-0.5) | 36 | 88 |
| 3 | 기간 라벨 한 줄 (`mt-2`, 13px) | 8+20 | 116 |
| 4 | 통계 타일 4개 (2×2, `mt-3`, 타일 89px, gap 8) | 12+186 | 314 |
| 5 | 막대 섹션 머리말 (`Section mt-[18px]` + `SectionHeader mb-2`) | 18+30 | 362 |
| 6 | **막대 차트 카드** (pt-2.5 + H190 + pb-1 + border) | 206 | **568** |
| 7 | (넘칠 때만) 가로 스크롤 힌트 | 22 | 590 |
| 8 | 도넛 섹션 머리말 | 48 | 638 |
| 9 | 도넛 카드(p-3.5 + 도넛 120) | 148 | 786 |

**요구**: ⑥ **막대 차트 하단이 780 안**(목표 568, 여유 212). ⑧ 도넛 섹션 제목이 보여야 사용자가
아래에 더 있음을 안다(638 < 780 ✓). 타일 높이·차트 높이(H)를 바꾸면 **이 표를 다시 재라.**

`기간 지정` 을 펼치면 날짜 2칸(69px + mt-2.5)이 ③ 자리에 들어가 아래가 **79px 내려간다** →
막대 차트 하단 647. 여전히 780 안이다 ✓.

---

## 2. S12 UI 구조 (의사코드)

데모 950~1006행 순서를 그대로 따른다. **섹션 순서를 바꾸지 마라** — 사용자가 승인한 순서다.

```
<AnalysisScreen>                              # 'use client'
  <AppBar title="분석" />                      # 기존 컴포넌트, 우측 아바타 포함
  <div className="px-4 pb-6">                  # 세로 스크롤은 앱 셸 <main> 한 곳뿐
    <PeriodBar                                 # 데모 955~959
      preset from to onPreset onFrom onTo />
      ├ ChipRow[이번 주 · 최근 14일 · 이번 달 · 기간 지정]   (data-single = 라디오)
      ├ preset==='custom' && <div flex gap-2>  # PlanRangeCard 와 같은 모양
      │    Field(시작) <input type="date" max={today} className={DATE_INPUT}>
      │    Field(종료) <input type="date" max={today} className={DATE_INPUT}>
      └ <p mt-2 text-[13px] text-ink2>  9/1 – 9/13 · <b>13일</b> · 기록 24건 </p>

    if (loading && !data) → <LoadingBlock label="분석을 계산하는 중…" />
    if (error && !data)   → <ErrorBlock message onRetry />

    <StatTiles calorie={data.calorie} />       # 데모 960 · §6-1
    <Section>                                   # 일별 섭취 칼로리 — §3
      <SectionHeader title="일별 섭취 칼로리"
                     right={target ? `점선 = 권장 1,900` : '권장 미설정'} />
      <div className="…rounded-[14px] border border-line bg-surface px-1.5 pt-2.5 pb-1">
        <DailyCalorieChart daily target onPickDate />
      </div>
      {overflow && <p mt-1.5 text-[11px] text-ink3>← 옆으로 밀어서 지난 날짜를 볼 수 있습니다</p>}
      {minIsToday && <p …>오늘은 아직 끼니가 남아 있어 최저로 잡힐 수 있습니다.</p>}
    </Section>

    <MacroSection macros={data.macros} days recordedDays />   # §4
      <SectionHeader title="영양소 비율" right="13일 합계 기준" />
      <Card><div flex gap-[18px] items-center>
        <MacroDonut …/>                        # 120×120, flex-none, aria-hidden
        <ul className="flex-1 min-w-0 …">      # 범례 3줄 — 색 + 이름 + % + 판정(글자·기호)
      </div></Card>

    <NutrientReportSection from to logCount />  # §5
    <InventorySection inv={data.inventory} />   # §6-2
    <SpendingSection spending={data.spending} from to />   # §7
  </div>
  <Toast message={message} />
  <SpendingDetailSheet listId … onClose />      # S12b — §7-4
```

### 2-1. 기간 칩 → 범위 (데모 1186~1194행과 동일)

```ts
// analysisView.ts  (순수 함수 — 테스트 대상)
export type Preset = 'week' | '14' | 'month' | 'custom'
rangeOf(preset, today, custom) → { from, to }
  week  : from = 그 주 월요일(= today - ((getDay()+6)%7)),  to = today
  '14'  : from = addDays(today, -13),                       to = today   ← 기본값
  month : from = `${YYYY}-${MM}-01`,                        to = today   ← 월말이 아니라 오늘
  custom: 입력 두 칸. from > to 면 **서로 바꾼다**(min/max 정규화)
```

- **미래는 그리지 않는다.** 두 입력 모두 `max={todayIso()}`, 그리고 조회 직전에 `to = min(to, today)`.
  데모에는 `max` 가 없지만, 미래 날짜를 넣으면 0짜리 막대가 줄줄이 붙어 "먹은 게 없다"로 읽힌다.
- **상한 180일.** `to - from > 179일` 이면 `to = from + 179` 로 자르고 토스트
  `기간은 최대 180일까지 볼 수 있어요`. 근거: 데모 1198행이 `Math.min(n,180)` 으로 같은 상한을 둔다.
  하루 폭 최소 20px 이므로 180일이면 SVG 폭 3,638px 이 된다(§3-3) — 그 이상은 스크롤이 의미를 잃는다.
  → **서버도 같은 상한을 걸어야 한다**(§15-①).
- `PlanRangeCard` 는 `to < from` 을 **클램프**(to = from)하는데 여기서는 **스왑**한다. 계획표는
  값을 **쓰는** 화면이라 사용자가 의도하지 않은 범위를 만들면 안 되고, 분석은 **읽기 전용**이라
  두 날짜를 살려 주는 쪽이 덜 놀랍다. 마크업(`Field` + `DATE_INPUT` 클래스)은 같게 둔다.

### 2-2. 날짜 입력 두 칸 — `min-w-0` 은 선택이 아니다

`PlanRangeCard` 의 상수를 그대로 쓴다(복사해도 되고 import 해도 된다 — 복사할 때 주석도 함께).

```
const DATE_INPUT =
  'h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-[13.5px] outline-none focus:border-accent'
```

`<input type="date">` 는 flex 기본 `min-width:auto` 라 **축소를 거부한다.** 이게 페이지 전체를
뷰포트보다 넓게 만들어 오른쪽을 잘라먹은 그 사고다([[mobile-viewport-checklist]]).

---

## 3. 일별 칼로리 막대 — 확정 수치 (가장 어려운 것)

설계안 §7-6 이 못 박은 규칙을 전부 숫자로 옮긴다. 데모 1214~1245행이 원본이다.

### 3-1. 좌표계 상수

```ts
// components/charts/barLayout.ts  (순수 — 테스트 대상)
const L = 30   // 왼쪽 y축 라벨 여백
const R = 8    // 오른쪽 여백
const T = 14   // 위 여백(최고 막대 위 값 라벨 자리)
const B = 26   // 아래 x축 라벨 자리
const H = 190  // SVG 높이(고정)
// 플롯 높이 = H - T - B = 150,  기준선 y(0) = 164
const MIN_PER = 20, MAX_PER = 46        // 설계안이 정한 하루 폭
```

데모는 `L=34` 였다. y축 라벨은 `0 / 1k / 2k / 3k` 뿐이고 11px 기준 최대 폭이 13px 이라
`L=30`(라벨 오른쪽 끝 x=24) 으로 4px 을 벌었다 — 그 4px 이 14일 차트가 360px 에서 넘치느냐를
가른다(§3-3). 라벨 서식을 바꾸면(예: `1.5k`) L 을 다시 재라.

### 3-2. 하루 폭·전체 폭 공식

```ts
per = clamp(MIN_PER, MAX_PER, Math.floor((cw - L - R) / n))   // cw = 스크롤 컨테이너 실측 폭
W   = Math.max(cw, L + R + per * n)
bar : x = L + i*per + per*0.18,  width = per*0.64   // per=20 → 12.8px, per=46 → 29.4px
hit : x = L + i*per,  width = per,  y = T,  height = 150   (투명 rect, 열 전체가 타겟)
```

`cw` 는 **실측값**이다(§3-6). 412 / 390 / 360 뷰포트에서:
`cw = 뷰포트 − 32(content px-4) − 12(차트 카드 px-1.5)` = **368 / 346 / 316**.

### 3-3. 기간별 전체 폭 — 계산 결과

| 기간 | n | per (412/390/360) | 전체 폭 W (412/390/360) | 412 넘침 | 가로 스크롤 |
|---|---|---|---|---|---|
| 이번 주 | 7 | **46**/44/39 | 360 / 346 / 311 | 0 | 없음 |
| 최근 14일(기본) | 14 | 23/22/**20** | 360 / 346 / 318 | 0 | 없음(360 에서 2px — 힌트 안 띄움) |
| 30일 | 30 | 20/20/20 | 638 / 638 / 638 | **270** | 있음 |
| 이번 달(31일) | 31 | 20/20/20 | 658 / 658 / 658 | **290** | 있음 |
| 90일 | 90 | 20/20/20 | **1,838** | 1,470 | 있음 |
| 180일(상한) | 180 | 20/20/20 | **3,638** | 3,270 | 있음 |

검산: `7일·412` → `floor((368−38)/7)=47` → `MAX_PER` 로 **46** 으로 깎임 → `W=38+322=360 ≤ 368` ✓
(46 상한이 없으면 주간 막대가 47px 로 뚱뚱해진다 — 상한이 실제로 일하는 유일한 구간이다).
`14일·360` → `floor(278/14)=19` → `MIN_PER` 로 **20** → `W=318 > 316`, **2px 넘침**.

**힌트 문구는 `W > cw + 12` 일 때만** 띄운다. 2px 때문에 "← 옆으로 밀어서…"가 뜨면
사용자는 없는 데이터를 찾아 민다.

### 3-4. 오른쪽 끝에서 열린다

```ts
useLayoutEffect(() => { el.scrollLeft = el.scrollWidth }, [from, to, cw])
```

- `useEffect` 가 아니라 **`useLayoutEffect`** — 페인트 전에 옮기지 않으면 왼쪽 끝이 한 프레임 보인다.
- 의존성은 **기간과 폭뿐**이다. 매 렌더마다 돌리면 사용자가 민 위치가 리포트 갱신·토스트 때마다
  오른쪽으로 튕겨 돌아간다.

### 3-5. x축 라벨 — 겹침 방지 규칙 (데모 1240행)

```ts
every = n <= 10 ? 1 : n <= 20 ? 3 : Math.ceil(n / 9)
그린다 ⟺  i === n-1  ||  (i % every === 0 && (n-1-i) >= 2)
```

**마지막 날은 무조건** 찍고, 마지막에서 **두 칸 안쪽**(`n-1-i < 2`)인 정기 라벨은 **버린다.**
안 버리면 `9/9` 와 `9/10` 이 한 칸(20px) 간격으로 붙어 `9/99/10` 으로 읽힌다.

검산(라벨 간 최소 간격 = `2 × per` ≥ **40px**, `9/13` 라벨 폭 ≈ 24px @11px):

| n | every | 찍히는 i | 최소 간격(412) |
|---|---|---|---|
| 7 | 1 | 0…6 | 46px |
| 14 | 3 | 0,3,6,9 **,13** (12 버림) | 69px |
| 30 | 4 | 0,4,…,24 **,29** (28 버림) | 80px |
| 31 | 4 | 0,4,…,28 **,30** (28은 `n-1-i=2` 라 살아남음) | **40px** ← 최악의 경우, 여전히 24px 라벨보다 넓다 |
| 90 | 10 | 0,10,…,80 **,89** | 180px |

최악(360px·n=31)에서도 `2 × 20 = 40px` 이라 겹치지 않는다. **라벨 폰트를 키우면 이 여유가
사라진다** — 11px 고정.

### 3-6. 컨테이너 폭 실측 + 가로로 페이지를 밀지 않는다는 보장

```
<div ref={wrapRef}
     className="max-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none]
                [&::-webkit-scrollbar]:hidden">
  <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}
       className="block h-auto w-auto max-w-none" role="img" aria-label={요약문}>
```

넓은 SVG 가 페이지를 밀지 못하는 이유를 **세 겹으로** 보장한다:

1. **스크롤 컨테이너가 블록 요소다.** 차트 카드는 `px-4` 콘텐츠 칼럼의 **일반 블록 자식**이지
   flex/grid item 이 아니다. 블록 박스의 폭은 부모가 정하고 내용이 넓어도 늘어나지 않는다 —
   넘치는 것은 `overflow-x:auto` 가 받는다. **차트를 flex/grid 안에 넣지 마라.** 넣어야 하면
   그 자리에 `min-w-0` 을 반드시 건다.
2. **`max-w-full`** 을 스크롤 컨테이너 자신에게 건다. 부모의 `min-w-0`·`overflow-hidden` 만으로는
   자식이 안 눌린다 — Phase 2 에서 제목 `<span>` 이 1,101px 로 부푼 그 사고다.
3. **SVG 에 `max-w-none w-auto`** 를 명시한다. 전역에 `img,svg{max-width:100%}` 가 걸리면
   SVG 가 컨테이너에 맞춰 **찌그러져** 하루 폭 20px 규칙이 무의미해진다(데모 CSS 303행이
   `.chart-scroll .chart{width:auto;max-width:none}` 로 같은 일을 한다).

**검증**: [[mobile-viewport-checklist]] 의 전수 스캔 스크립트는 `overflowX:auto` 조상을 가진
요소를 **건너뛴다** — 이 차트는 의도된 레일이라 그 예외에 해당한다. 페이지 차원 판정은
`document.documentElement.scrollWidth === clientWidth` 하나로 본다. 360/390/412 세 폭에서
`이번 주 · 최근 14일 · 이번 달` 세 프리셋을 전부 확인한다.

### 3-7. 막대를 누르면 그날 달력으로

```ts
onPickDate(date) → router.push(`/calendar?date=${date}`)   // 토스트: `9/12 기록으로 이동`
```

⚠️ **지금 `/calendar` 는 `?date=` 를 읽지 않는다.** `CalendarScreen` 은 마운트 시
`todayIso()` 로 `selected` 를 세운다(`CalendarScreen.tsx:51~57`). Phase 5 에서 허브의
`/recipes?filter=fav` 링크가 **같은 이유로 죽어 있었다**(Leader 확인 항목 ③). 반복하지 않는다:

> **사진 탭 담당(=`components/calendar/**` 소유자)이 `CalendarScreen` 에 `initialDate` 수신을
> 함께 넣는다**(§8-8). 링크만 걸고 수신 쪽을 비워 두지 마라.

- 열 전체(`per` 폭 × 150px)가 타겟이다. 하루 폭이 20px 까지 줄 수 있으므로 **폭 44px 을 만들 방법이
  없다**(설계안이 하루 폭을 20~46px 로 고정했다). 대신 높이 150px 을 다 써서 **면적은 44×44 의
  1.5배 이상**을 확보하고, 잘못 눌러도 뒤로가기 한 번으로 돌아온다. → **알려진 예외**로 남긴다(§16).
- 접근성: rect 들은 `aria-hidden`, 차트 전체가 `role="img"` + 요약 `aria-label`
  (`"9/1부터 9/13까지 일별 섭취 칼로리. 평균 1,720kcal, 권장 1,900kcal"`).
  막대 30개를 탭 순서에 넣으면 키보드 사용자가 차트를 **빠져나오지 못한다** — 같은 날짜는
  달력 탭에서 그대로 도달할 수 있으므로 지름길만 포인터 전용으로 둔다(Reviewer 확인용 기록).

### 3-8. 눈금·권장선·오늘

```ts
max = Math.max(target ? target * 1.35 : 0, ...daily.map(d => d.calories), 1)
grid = [0, 1000, 2000, 3000].filter(v => v < max)      // 라벨 '0' '1k' '2k' '3k'
y(v) = T + 150 * (1 - v / max)
```

- **권장선**: `target !== null` 일 때만 `stroke-dasharray:4 4` 로 한 줄(§7-6 "단일 축, 권장선 1개").
  `target === null`(프로필 미입력)이면 선도 없고 머리말 우측도 `권장 미설정` 으로 바꾼다.
  **숫자를 지어내지 않는다.**
- **기록 없는 날**: `calories === 0` → 막대 높이 0(그려도 보이지 않음). 눈금과 날짜는 그대로 —
  빈 자리가 "그날은 기록이 없다"를 말한다.
- **오늘**(`daily[i].today === true`): 막대를 `fill:var(--ink3); opacity:.35` 로 흐리게(데모 1236행),
  툴팁·aria 문구에 `· 진행 중` 을 덧붙인다.
- **최고·최저 날**: 막대 위에 값 라벨(`fill:var(--ink2); font-weight:600`, y = top − 5).
- 색: 막대 `var(--accent)` `opacity:.85`, 눈금 `var(--line)`, 글자 `var(--ink3)`, 권장선 `var(--ink2)`.
  **전부 토큰이다 — 하드코딩하면 다크모드가 깨진다.**

---

## 4. 탄단지 도넛 — 색만으로 말하지 않는다

판정(`macros.verdict.{carb,protein,fat}` = `LOW|OK|HIGH`)은 **서버가 KDRI 로 결정**해서 준다
(Leader 판단 ③). 화면은 다시 계산하지 않는다.

### 4-1. 세 겹 인코딩 (색 · 기호 · 글자)

색각 이상에서 빨강/초록이 사라져도 읽히도록 **한 줄에 세 가지 단서**를 넣는다.

| verdict | 기호 | 글자 | 색 | 권장 범위 표기 |
|---|---|---|---|---|
| `LOW` | `▼` | **낮음** | `var(--protein)`(파랑) | `권장 55–65%` |
| `OK` | `●` | **적정** | `var(--ink2)`(본문색) | `권장 55–65%` |
| `HIGH` | `▲` | **높음** | `var(--warn)`(호박) | `권장 55–65%` |

- 기호는 `aria-hidden`, 줄 전체에 문장형 `aria-label` 을 건다:
  `"탄수화물 68퍼센트, 권장 55에서 65퍼센트, 높음"`.
- 색은 데모(1263행 `judge()`)가 쓰던 값을 그대로 둔다 — **기호를 더하는 것이지 색을 바꾸는 게 아니다.**
- 범위 숫자(55–65 · 7–20 · 15–30)는 **화면 상수가 아니라** 판정과 같은 출처여야 한다.
  `@/types/api` 에 `KDRI_RANGE` 가 없으면 서버 담당에게 요청한다(§15-③).

### 4-2. 도넛 (데모 1254~1261행)

```
viewBox 0 0 120 120,  r=46,  stroke-width=16,  transform="rotate(-90 60 60)"
세그먼트 길이 = C*p/100 − 3      # 3px 틈 — 색이 안 보여도 경계가 보인다
가운데: `13일` (display 폰트 18px) / 아래 `24끼` (10px, ink3)
```

- `<svg aria-hidden="true">`, 옆 범례가 유일한 텍스트 소스다.
- `flex-none`(120×120) + 범례 `flex-1 min-w-0`. 360px 에서 범례 폭 = 316 − 28(카드 패딩) − 120 − 18 = **150px** —
  `탄수화물 · 68% · ▲ 높음` 을 두 줄로 쌓는다(데모도 두 줄이다: 값 줄 + `권장 a–b% · 판정` 줄).
- 반올림 잔차: `pf = 100 − pc − pp` 로 마지막 항목이 나머지를 흡수한다(합이 101% 로 보이지 않게).
- 기록 0건이면 도넛 대신 `EmptyBlock`: `영양소 비율은 기록이 있어야 나옵니다`.

---

## 5. 부족 영양소 리포트 머리말 (§7-6-1)

### 5-1. 한 줄 배치 (데모 963~966행)

```
<div className="mb-2 flex items-center justify-between gap-2">
  <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
     부족 영양소 리포트 <HelpToggle …/>
  </h3>
  <span className="flex flex-none items-center gap-1.5">
     <Badge tone={…}>{상태}</Badge>
     <Btn size="sm" className="h-11 px-3.5" …>{분석 | 다시 분석}</Btn>
  </span>
</div>
{helpOpen && <div id="rep-help" className="… border-l-[3px] border-line bg-surface2 …">설명 3단락</div>}
<Card flat className="mt-2 leading-relaxed"> 본문 </Card>
```

설명을 본문 크기 버튼으로 깔지 않는 이유는 설계안이 적어 뒀다 — **볼 때마다 읽을 내용이 아니다.**

### 5-2. `?` 도움말 — 보이는 18px, 눌리는 44px

```
<button type="button" aria-expanded={open} aria-controls="rep-help"
  aria-label="무엇을 보고 쓰나요?"
  className="relative ml-1 inline-grid h-[18px] w-[18px] place-items-center rounded-full
             border-[1.3px] border-line align-middle text-[11px] leading-none text-ink3
             before:absolute before:-inset-[13px] before:content-['']
             aria-expanded:border-ink aria-expanded:bg-ink aria-expanded:text-surface">?</button>
```

- `18 + 13*2 = 44` ✓ (데모 CSS 87행과 같은 수법). **레이아웃을 건드리지 않고 히트영역만** 넓힌다.
- `aria-expanded` 는 여닫을 때마다 **반드시 동기화**한다. 열림 상태에서 색이 반전되는 것도 데모와 같다.
- ⚠️ **한 줄에 두 동작이면 작은 쪽을 먼저 가로챈다**: `?` 의 44px 오버레이가 오른쪽으로 13px
  뻗는다. 제목과 `분석` 버튼 사이에는 `Badge`(비대화형)가 있어 충돌하지 않지만, **`?` 원과 다른
  누를 수 있는 요소 사이 간격은 14px 이상**을 유지한다. 배지를 빼는 변경이 생기면 다시 잰다.

### 5-3. 상태 · 버튼 · 본문 4가지 상태 (데모 1295~1310행)

| 상태 | 조건 | 배지 | 버튼 | 본문 |
|---|---|---|---|---|
| 기록 없음 | `analysis.logCount === 0` | `neutral 분석 전` | **disabled** | `이 기간에는 식사 기록이 없어 리포트를 쓸 수 없습니다. 달력에서 기록을 추가해 보세요.` |
| 분석 전 | 캐시 없음(404) | `neutral 분석 전` | `분석` | `이 기간은 아직 분석하지 않았습니다. 분석을 누르면 기록 24건을 읽고 리포트를 씁니다.` |
| 최신 | `stale === false` | `neutral AI 자문` | `다시 분석` | 본문 + 꼬리말(§5-4) |
| 기록이 바뀜 | `stale === true` | `warn 기록이 바뀜` | `다시 분석` | 저장된 본문 + `warn` 한 줄: `이 리포트를 쓴 뒤 기록이 N건 바뀌었습니다 — 다시 분석하면 최신 기록으로 씁니다.` (N = `|analysis.logCount − report.logCount|`) |
| 분석 중 | 호출 진행 | `neutral 분석 중…` | disabled | `GeneratingBlock` 재사용 (§5-5) |

데모는 기록 0건에서 버튼을 누르면 토스트를 띄웠다. **여기서는 버튼을 비활성으로 두고 이유를
본문에 적는다** — 눌러도 아무 일이 없는 버튼보다 낫고, 같은 정보를 더 일찍 준다. (작은 의도적
차이 · §15-⑥)

### 5-4. 본문 구성 (`NutrientReportDto`)

```
summary          → 문단 하나 (13.5px, leading-relaxed)
findings[]       → 불릿 목록 ‘•’
advice[]         → 불릿 목록, 앞에 작은 제목 `이렇게 해보세요`
basis[]          → **접어 둔다**:
   <button aria-expanded className="flex h-11 w-full items-center …">근거 보기 ▾</button>
   열면 flat 카드에 불릿. 기본은 닫힘.
꼬리말(11px ink3):
   `9/13 14:02 작성 · 이 리포트는 참고용 자문입니다 — 식품 성분 DB 가 아니라 기록된 음식
    이름을 보고 쓴 추정이라, 진단이나 처방으로 쓸 수 없습니다.`
```

근거를 아예 감추면 사용자가 그 말을 믿을지 판단할 수 없고, 늘 펼쳐 두면 본문을 밀어낸다(§7-6-1).
작성 시각 표기는 **KST 로 포맷**한다(`Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul' })`) —
`format.ts` 의 원칙과 같다. 필요하면 `analysisView.ts` 에 `fmtStamp(iso)` 를 만든다.

### 5-5. 기다리는 동안

```tsx
<GeneratingBlock
  label="기록 24건을 읽는 중…"
  hint="보통 20~60초 걸립니다. 모델을 처음 깨우는 경우 2분을 넘길 수 있어요."
  onCancel={cancel} />
```

- Phase 5 실측: **콜드 스타트 147.7초**(생성이 아니라 14B 모델 적재). `keep_alive=8h` 로 완화됐지만
  **서버 재부팅 직후에는 다시 걸린다** — 문구가 그 경우를 미리 말해 준다.
- **`/api/recommend/warmup` 을 부르지 않는다.** 추천은 조건을 고르는 대기 구간에 예열할 수 있었지만
  분석에는 그런 구간이 없고, 리포트를 안 쓸 사용자까지 모델을 올리게 된다.
- 클라이언트 타임아웃은 **서버 예산 + 15초**로 잡는다. 서버 상수를 확인해 맞추고, 확인 전 기본값은
  `recommendActions.ts` 와 같은 `195_000`. 서버보다 먼저 끊으면 **서버가 준비한 안내 대신 밋밋한
  실패**를 보여 주게 된다(Phase 5 에서 실제로 겪음).
- 취소는 `AbortController` → `isAbort(e)` 면 **오류 문구를 띄우지 않는다**.

---

## 6. 통계 타일 · 식재료 현황

### 6-1. 칼로리 타일 4개 (데모 1216~1222행)

2열 그리드(`grid grid-cols-2 gap-2`, **`repeat(2,minmax(0,1fr))` 를 의미한다 — `grid-cols-2` 는
Tailwind 가 이미 `minmax(0,1fr)` 로 낸다**). 타일 = `bg-surface2 rounded-xl px-3.5 py-3`.

| 타일 | 값 | 부제(`.d`) |
|---|---|---|
| 일 평균 섭취 | `calorie.avg` kcal | `권장 1,900의 91%` (`achievePct`) / target 없으면 `권장 미설정` |
| 권장 달성일 | `okDays / 기록일` | `초과 3 · 부족 4` |
| 최고 | `calorie.max` kcal | `9/8 화` |
| 최저 | `calorie.min` kcal | `9/13 일 · 진행 중` ← 그날이 오늘이면 |

- `avg/max/min` 은 **기록이 있는 날만**의 값이다(0인 날을 섞으면 평균이 거짓말을 한다).
  `daily[]` 는 0인 날까지 채워 오지만(막대가 비뚤어지지 않게), **타일은 서버가 준 avg/max/min 을
  그대로 쓴다** — 화면이 다시 더하지 않는다.
- `권장 달성일`·`최고/최저 날짜`가 계약에 없다 → §15-②. 없으면 `daily[]` 에서 파생해도 되지만
  **판정 기준(0.8~1.1배)이 화면에 박히므로** 서버가 주는 편이 낫다.
- 기록 0건: 값은 `—`, 부제는 `기록 없음`. **0 으로 쓰지 마라** — "0kcal 먹었다"로 읽힌다.

### 6-2. 식재료 현황 (데모 974~982행)

같은 2열 타일 4개: `추가 N건` · `사용 N건` · `폐기 N건`(부제 `폐기율 12%`, `var(--bad)`) ·
`유통기한 임박 N개`(부제 `D-3 이내`). 머리말 오른쪽에 `자세히` 링크 → `/fridge/history`(S6c).

- **`discardRate === null` 이면 `—`**. 소비도 폐기도 0인 기간에 `0%` 를 쓰면 "안 버렸다"와
  구별되지 않는다.
- 아래 한 줄에 **폐기 사유 분포**: `유통기한 경과 3 · 상함·곰팡이 1 · 먹다 남김 1`
  (`DISCARD_REASON_LABEL` 순서 = `DISCARD_REASONS` 순서). 0건이면 `폐기 없음`.
- `자세히` 는 **글자 링크**다 → 44px 미달. `::before` 히트영역으로 넓힌다:
  `relative before:absolute before:-inset-[14px] before:content-['']`.

---

## 7. 장보기 지출 (§7-6-2) + S12b 상세

### 7-1. 배치 (데모 983~992행)

```
<SectionHeader title="장보기 지출" right={`완료 ${spending.count}건`} />
<Card>
  <div flex justify-between>  <span text-ink2>9/1 – 9/13 합계</span>
                              <b className="text-2xl tabular-nums">57,300<small> 원</small></b> </div>
  <div className="mt-1.5">  …줄 5개…  </div>
  {pages > 1 && <nav 페이지 조작/>}
</Card>
<p className="mt-2 text-[11px] text-ink3">
  장보기를 완료하면 그 목록이 구매 내역으로 저장되고 여기에 쌓입니다. 줄을 누르면 산 품목과 금액을 볼 수 있습니다.</p>
```

한 줄: `<button className="flex min-h-[56px] w-full items-center gap-2 …">`
→ `9/6 주간 장보기 · 5개` (`flex-1 min-w-0 truncate`) + 금액(`tabular-nums flex-none`) + `›`.
**줄 자체가 버튼이다** — 안에 또 버튼을 넣지 않는다(중첩 인터랙티브 금지, 허브 카드와 같은 이유).

### 7-2. 페이지네이션 규칙 (데모 1341~1371행)

```ts
const PAGE_SIZE = 5
rows   = spending.lists                      // 서버가 날짜 내림차순으로 준다
pages  = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
page   = Math.min(Math.max(0, pageState), pages - 1)   // ★ 렌더할 때마다 클램프한 파생값
start  = page * PAGE_SIZE
view   = rows.slice(start, start + PAGE_SIZE)
```

| 규칙 | 구현 |
|---|---|
| 5건 이하면 조작을 **아예 감춘다** | `rows.length <= 5` → `<nav>` 자체를 렌더하지 않는다(`hidden` 속성이 아니라 조건부 렌더) |
| 넘으면 `‹ 이전 · 9건 중 1–5 · 다음 ›` | 가운데 글자 `tabular-nums`, `${rows.length}건 중 ${start+1}–${start+view.length}` |
| 양 끝에서 비활성 | `disabled={page<=0}` / `disabled={page>=pages-1}` + `opacity-40`. **`pointer-events:none` 을 쓰지 마라** — 진짜 `disabled` 면 충분하고, 포인터를 죽이면 포커스·스크린리더 동작이 함께 죽는다 |
| 기간을 바꾸면 첫 쪽 | `useEffect(() => setPage(0), [from, to])` |
| 기간이 좁아져 쪽수가 줄면 마지막 쪽으로 당긴다 | **위의 클램프가 이미 한다.** 별도 effect 로 `setPage` 하면 빈 화면이 한 프레임 보인다 — 상태를 고치지 말고 **파생값을 클램프**하라([[derived-state-not-incremental]]) |
| 합계·건수는 **기간 전체** | `spending.total` / `spending.count` 를 그대로. **보이는 줄을 더하지 마라** — 쪽을 넘길 때마다 지출이 달라 보인다 |

버튼 높이는 **44px**(`h-11 px-3.5 rounded-full border border-line`). 데모의 `chip`(34px)을 그대로
쓰면 미달이다 — 새로 만드는 요소는 44px 이 기준이다.
쪽을 넘긴 뒤 목록 상단으로 `scrollIntoView({ block:'nearest' })`(데모 1398행) — 스크롤을 새로
만들지 않고 현재 스크롤 위치만 살짝 맞춘다.

빈 상태: `EmptyBlock` `이 기간에는 장보기 내역이 없습니다`. 합계 `0 원` 은 **그대로 표시**한다
(0원은 사실이다).

### 7-3. S12b 상세 시트 (데모 901~911행)

```
<Sheet title={`9/6 주간 장보기`} subtitle={`5개 품목 · 재고에 반영됨`}>
  <Card className="px-3.5 py-0.5">   … 품목 줄 …   </Card>
  <Card flat className="mt-2.5">
     <div flex between> 총액  <b className="num">57,300</b> 원 </div>
     <p className="mt-2 text-[11px] text-ink3">{품목별 단가 나열}</p>
  </Card>
  <p className="mt-2.5 text-[11px] text-ink3">
     이 금액이 각 재료의 단가로 들어가 레시피 재료 총액과 추천의 예산 조건에 쓰입니다.</p>
  <BtnRow><Btn onClick={→/fridge}>냉장고에서 보기</Btn><Btn variant="ghost" onClick={close}>닫기</Btn></BtnRow>
</Sheet>
```

품목 줄: `이름(flex-1 truncate)` + `수량단위(text-ink2 tabular-nums)` + `금액원(tabular-nums flex-none)`.
단가 줄: `계란 490원/개 · 우유 3,200원/L · …` — `quantity` 가 `null|0` 인 품목은 **건너뛴다**
(0으로 나누면 `Infinity원/개` 가 찍힌다).

### 7-4. 상세 데이터는 어디서 오나 — 새 API 를 만들지 않는다

`fetchShoppingList(listId)`(`shopping/shoppingActions.ts:46`)가 `ShoppingListDto{ items[], checkedTotal }`
를 준다. 시트를 열 때 부르고, 그동안 `LoadingBlock`.

⚠️ **체크된 품목만 보여 준다.** 완료 시 재고에 반영된 것은 `checked === true` 뿐이고, 목록에는
안 산 항목이 `checked:false` 로 남아 있다. 그걸 같이 더하면 **시트 총액이 목록 줄의 금액과
어긋난다.** 시트 총액은 `checkedTotal` 을 쓴다.
→ `spending.lists[].total`·`itemCount` 도 **체크된 것 기준**이어야 한다(§15-⑤).

---

## 8. S11 사진 탭 (`MealLogSheet` 맨 앞 · 기본 탭)

> **Claude CLI 인증 만료로 실호출 검증은 보류다**([[task-011-phase6-analysis]] 상단). 화면은 끝까지
> 만들되, **추정이 실패했을 때의 길**(§8-7)을 반드시 살려 둔다 — 지금은 그 길이 유일하게 도는 길이다.

### 8-1. 탭 구성 변경 (`MealLogSheet.tsx`)

```diff
-type Tab = 'manual' | 'recipe'
-[{ manual:'직접 입력' }, { recipe:'레시피 선택' }]
+type Tab = 'photo' | 'recipe' | 'manual'
+[{ photo:'사진 촬영' }, { recipe:'레시피 선택' }, { manual:'직접 입력' }]
 useEffect(...) { ... setTab('manual') → setTab('photo') }     // create 모드 기본 탭
```

- 순서·라벨은 데모 864행 그대로: `사진 촬영 · 레시피 선택 · 직접 입력`.
- `create` 모드에만 탭이 있다(지금 구조 그대로). `edit`·`fromPlan` 은 건드리지 않는다.
- `MealLogSheet.tsx` 머리말 주석의 *"데모의 첫 탭인 사진 촬영은 Phase 6 이라 아직 없다"* 문단을
  실제 동작에 맞게 고쳐 쓴다.
- 360px 기준 3칸 `Segmented`: 칸당 (328−32−6)/3 ≈ **96px**, `사진 촬영` 5글자 ≈ 60px ✓.

### 8-2. 화면 흐름 4단계

```
idle ──(촬영/선택)──▶ estimating ──(200)──▶ ready ──(저장)──▶ 닫힘 + 달력 갱신
                          └──(실패/취소)──▶ error ──(다시 시도 | 직접 입력으로)
```

**idle** (데모에는 없는 상태다 — 데모는 이미 찍은 것으로 시작한다)
```
<div className="mt-3 grid gap-2">
  <Btn onClick={cameraRef.click}>사진 촬영</Btn>                 # h-12
  <Btn variant="ghost" onClick={albumRef.click}>앨범에서 선택</Btn>
</div>
<p className="mt-2.5 text-[11px] text-ink3">
  사진을 올리면 AI 가 음식과 양을 추정합니다. 보통 10~30초 걸리고, 추정값은 저장 전에 모두 고칠 수 있어요.</p>
<input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange=…>
<input ref={albumRef}  type="file" accept="image/*"                        className="hidden" onChange=…>
```

**estimating** — 미리보기(`URL.createObjectURL`) + `GeneratingBlock`
(`label="사진에서 음식을 읽는 중…"`, `hint="보통 10~30초 걸립니다. 추정값은 저장 전에 고칠 수 있어요."`).

**ready** — 미리보기 + `다시 찍기`(우하단 오버레이 버튼, **h-11 px-3**, `bg-black/45 text-white`)
+ 상태 줄 + 항목 카드들 + `+ 항목 추가` + 합계 카드 + `기록 저장 / 취소`.

**끼니 선택**은 `RecipePickPane` 과 같은 방식으로 pane 안에 둔다(`slot`/`onSlot` props +
`Field label="끼니"` + `Segmented`).

### 8-3. 미리보기와 시트 높이 (412px 실측 계산)

시트 패널은 `max-h-[88dvh]`(892px 기준 **785px**) 안에서 자체 스크롤한다. 패널 상단부터:

| 블록 | 높이 | 누적 |
|---|---|---|
| grip + 제목 + 부제 | 56 | 56 |
| `Segmented` 3칸 (`mt-3`) | 12+36 | 104 |
| 미리보기 `aspect-[4/3]`(폭 380) | 12+285 | 401 |
| 상태 줄 + 안내 2줄 | 10+58 | 469 |
| 첫 항목 카드(이름줄 46 + 양/단위/칼로리 69 + 탄단지 69 + 패딩) | 12+210 | **691** |
| 둘째 항목 카드 | 8+210 | 909 (패널 스크롤) |

→ **첫 항목 카드까지 시트 첫 화면에 들어온다**(691 < 785) ✓. 미리보기를 4:3 그대로 두어도 된다.
미리보기 비율을 키우면 이 표를 다시 재라 — 첫 카드가 밀리면 "AI 가 뭘 읽었는지" 가 안 보인다.

`<img className="block w-full rounded-[14px] object-cover aspect-[4/3]" alt="" />` — `alt=""`.
사진 내용은 아래 항목 목록이 글자로 말한다.

### 8-4. 항목 편집 — 값 규칙 (§7-5 · 데모 1890~2008행) ★ 그대로 옮긴다

각 항목은 **1단위당 값(`perUnit`)** 을 들고 있고 **표시값 = round(perUnit × amount)** 다.

| 조작 | 규칙 |
|---|---|
| **양 변경** | 칼로리·탄·단·지 네 칸을 **함께** 다시 계산한다 |
| **칼로리/탄/단/지 직접 수정** | `perUnit[key] = amount > 0 ? v / amount : v` — 사용자가 고친 값을 새 기준으로 삼는다. 그 뒤에 양을 바꿔도 **AI 원값으로 되돌아가지 않는다** |
| **단위 변경** | 아래 3규칙. **총 영양값은 어느 경우에도 변하지 않는다** |
| **이름 변경 + 돋보기** | `POST /api/nutrition/lookup` → 응답의 `amount/unit` 으로 갈아끼우고 `perUnit = 값/amount` 로 환산 |
| **항목 삭제/추가** | `✕`(44px) / `+ 항목 추가` → 빈 항목 `{name:'', unit:'인분', amount:1, perUnit:0}` 추가 후 이름 칸 포커스 |
| **이름이 빈 항목** | 합계에는 들어가지만 **저장에서 제외**. 전부 비면 저장 불가(`음식 이름을 입력해 주세요`) |

단위 변경 3규칙(`changeUnit`, 데모 1917~1934행):

```
① 질량·부피(g·kg·ml·L) ↔ 개수 계열을 **넘나들면**:
     총량 유지 + 기준 양 재설정 → g·ml = 100, kg·L = 1, 나머지 = 1
     토스트: `총량은 유지하고 100g 기준으로 다시 잡았어요 — 실제 양이 다르면 양을 고치거나 돋보기로 다시 검색하세요`
② g↔kg, ml↔L : 배수 관계가 분명하므로 **실제로 환산**(180g → 0.18kg)
③ 그 밖의 같은 계열(인분↔조각 등) : 단위 이름만 바꾼다(총량·양 그대로)
```

이 규칙이 없으면 `400g`(0.495kcal/g)을 `인분` 으로 바꾼 순간 **"400인분 = 198kcal"** 이 된다
(2026-09-10 사용자 발견). **`photoItems.ts` 에 순수 함수로 두고 단위 테스트를 붙인다** —
눈으로는 안 잡히는 종류다.

### 8-5. 영양정보 재검색 (`POST /api/nutrition/lookup`, §8-1)

- 버튼은 이름 입력 **오른쪽**, `h-11 w-11`(데모의 `.nsearch` 는 40px 이라 미달 — 44px 로 올린다),
  `aria-label="영양정보 검색"`, 검색 중 `disabled` + 회전(`motion-reduce:animate-none`).
- **`source` 를 반드시 보여 준다**(계약이 못 박았다). 항목 카드 이름 줄 아래 11px:
  - `cached === false` → `웹검색 · 필라이즈`
  - `cached === true` → `저장된 값 · 필라이즈` ← "방금 찾은 값"과 "저장된 값"을 구분한다
- **404 = 실패가 아니라 '못 찾음'**: 토스트
  `'된장찌개' 영양정보를 찾지 못했어요 — 기존 값을 그대로 둡니다`.
  **절대 빈 값·추측값으로 덮어쓰지 않는다.**
- 수 초 걸리는 호출이다 — 그 버튼만 비활성이고 **시트 전체를 잠그지 않는다**(다른 항목은 계속 고칠 수 있다).

### 8-6. 저장

```
POST /api/meals   { date, slot, name, source:'PHOTO', photoPath, items[], calories, carbG, proteinG, fatG }
```

- **한 사진 = `MealLog` 한 건**, 항목 내역은 `MealLog.items`(Prisma 387행, `Json?`)에 넣는다.
  스키마 주석이 *"사진 추정·직접 입력의 항목별 내역(이름·양·단위·단위당 영양값). 양 변경 시 재계산 기준"*
  이라고 이미 못 박고 있다.
- 표시 이름: `items[0].name + (n > 1 ? ` 외 ${n-1}` : '')` → `김치찌개 외 2`.
- 합계는 **화면이 이미 계산한 값**을 그대로 보낸다(사용자가 고친 값이 기준이다).
- ⚠️ **`MealLogInput` 에 `photoPath`·`items` 가 없다** → §15-⑦ (서버 계약 보강 필요).
- 저장 후: 토스트 `3개 항목 · 1,240 kcal로 기록했습니다` + 시트 닫힘 + 호출부가 하루치 재조회
  (`onSaved` 기존 경로 그대로). 사진 경로는 **평가·차감 제안을 띄우지 않는다**(레시피가 없다).

### 8-7. 실패했을 때 (지금은 이 길이 항상 열려 있어야 한다)

| 상황 | 문구 | 다음 행동 |
|---|---|---|
| 업로드 크기 초과 | `사진은 10MB 이하여야 합니다` | 다시 고르기 (서버 상한과 같은 값을 클라이언트에서 먼저 거른다 — `ProfileAvatar` 와 같은 관용구) |
| 비전 호출 실패 | `사진에서 음식을 읽지 못했어요. 다시 시도하거나 직접 입력으로 기록할 수 있어요.` | `다시 시도` · `직접 입력으로` (탭 전환) |
| 타임아웃 | `시간이 너무 걸려 멈췄어요. 사진을 다시 찍거나 직접 입력으로 기록해 주세요.` | 같음 |
| 사용자 취소 | 문구 없음(`isAbort`) | idle 로 복귀 |

`ErrorBlock` + `BtnRow` 를 쓰고, **직접 입력으로 넘어갈 때 사진은 버린다**(저장 전이라 `MealLog` 가
아니다 — Leader 판단 ④). 서버에 남은 파일 정리는 서버 몫이다.

### 8-8. 앱/웹 분기 — **분기하지 않는다**

CLAUDE.md 가 분기를 허용한 세 곳(로그인·카메라·공유) 중 카메라가 여기지만, **이 코드베이스는
이미 두 번 "분기 없음"을 택했고 그게 맞다**:

- `ProfileAvatar.tsx:16~20` — *"`<input type="file" accept="image/*">` 는 안드로이드 WebView 에서도
  카메라·갤러리 선택지를 그대로 띄운다"*
- `BarcodeScanner.tsx:9~12` — *"앱 WebView 도 같은 Chromium 이라 웹 API 가 그대로 동작한다"*

따라서:
- **기본 경로 = 웹 파일 입력 두 개.** `capture="environment"` 를 붙인 것(촬영)과 안 붙인 것(앨범).
  `capture` 를 붙이면 안드로이드에서 **갤러리 선택지가 사라지므로** 입구를 둘로 나눈다.
- 네이티브 `@capacitor/camera` 는 **Phase 7 에서, `window.Capacitor` feature-detect 로만** 얹는다
  (`GoogleLoginButton.tsx:16~27` 의 `getBridge()` 관용구). **`@capacitor/*` 를 import 하지 마라** —
  Phase 7 전까지 의존성이 없고 웹 빌드에 네이티브 모듈을 끌어들이면 빌드가 깨진다.
- 같은 파일을 다시 고를 수 있도록 `change` 처리 끝에 `input.value = ''` 로 비운다
  (안 비우면 두 번째 선택에서 `change` 가 안 뜬다 — `ProfileAvatar` 가 겪은 것).

### 8-9. 덤으로 — `/calendar?date=` 수신 (§3-7 의 짝)

`components/calendar/**` 소유자가 함께 넣는다. `CalendarScreen` 마운트 effect에서
`useSearchParams()` 의 `date` 가 유효한 `YYYY-MM-DD` 면 `selected`·`cursor` 의 초기값으로 쓰고,
없거나 형식이 틀리면 지금처럼 `todayIso()`. **링크만 걸고 수신을 비워 두면 Phase 5 즐겨찾기
링크와 같은 결함이 된다.**

---

## 9. API 호출 계획

| 엔드포인트 | 메서드 | 언제 | 파라미터 | 화면이 쓰는 필드 | 실패 처리 |
|---|---|---|---|---|---|
| `/api/analysis` | GET | 화면 진입 · **기간이 바뀔 때마다** | `from`,`to` | `calorie.*` · `macros.*` · `inventory.*` · `spending.*` · `logCount` | 첫 로딩 실패 → `ErrorBlock`+다시 시도 / 재조회 실패 → 이전 데이터 유지 + 토스트 |
| `/api/analysis/nutrient-report` | POST | **사용자가 `분석`/`다시 분석` 을 누를 때만** | `{from,to,force?}` | 전 필드 | 404=캐시 없음(정상, `분석 전`) · 타임아웃 → 취소 가능 · `isAbort` 면 조용히 |
| `/api/shopping/:id` | GET | S12b 시트 열 때 | — | `items[]`(checked만) · `checkedTotal` | 시트 안 `ErrorBlock` |
| `/api/meals/photo` | POST(multipart) | 사진 선택 직후 | `file` | `photoPath` · `items[]` · `totals` | §8-7 |
| `/api/nutrition/lookup` | POST | 항목 돋보기 | `{name}` | `amount`·`unit`·영양 4종·**`source`**·`cached` | 404 → 기존 값 유지 + 토스트 |
| `/api/meals` | POST | 사진 탭 저장 | §8-6 | `MealMutationDto.day` | `ErrorBlock` |

**리포트 조회는 어떻게 하나** — 계약에 `GET` 이 없다. 기간을 열 때 캐시를 보여 주려면
① `POST …/nutrient-report` 에 `{force:false}` 를 **자동으로 한 번** 보내 캐시만 받거나
② `GET /api/analysis/nutrient-report?from&to` 를 따로 둬야 한다.
**②를 권한다** — ①은 "자동으로 돌지 않는다"는 원칙과 겉보기가 같아져, 캐시 미스일 때 서버가
LLM 을 도는지 아닌지 화면이 알 수 없다. → §15-③.

---

## 10. 상태 관리

```ts
// AnalysisScreen
const [preset, setPreset]   = useState<Preset>('14')
const [custom, setCustom]   = useState<{from:string; to:string}>(…)   // 칩이 custom 일 때만 쓴다
const { from, to }          = useMemo(() => rangeOf(preset, today, custom), [...])   // ★ 파생
const [data, setData]       = useState<AnalysisDto | null>(null)
const [loading, setLoading] = useState(true)
const [error,   setError]   = useState<string | null>(null)
const [page,    setPage]    = useState(0)        // 지출 쪽 번호(클램프는 렌더에서)
const [report,  setReport]  = useState<NutrientReportDto | null>(null)
const [reportBusy, setReportBusy] = useState(false)
const [helpOpen, setHelpOpen]     = useState(false)
const [basisOpen, setBasisOpen]   = useState(false)
const [sheetListId, setSheetListId] = useState<string | null>(null)
const { message, show } = useToast()
```

원칙 셋:

1. **기간은 하나의 출처에서 파생한다.** `from`/`to` 를 따로 state 로 들면 칩과 날짜 칸이 어긋난다.
2. **집계를 화면이 들지 않는다.** 평균·폐기율·합계는 전부 `data` 안의 값이다.
3. **`page` 는 상태로 두되 표시 직전에 클램프**한다(§7-2). effect 로 `setPage` 하면 빈 화면이
   한 프레임 보인다.

경쟁 요청: 칩을 빠르게 여러 번 누르면 이전 요청이 나중에 도착해 **엉뚱한 기간의 숫자**가 남는다.
`AbortController` 를 기간별로 두고, 새 조회 시작 시 이전 것을 `abort()` 한다. 응답을 반영하기 전에
`from`/`to` 가 여전히 같은지도 확인한다.

기간이 바뀌면 **함께 초기화**: `page=0`, `report=null`(새 기간의 캐시를 다시 물어본다),
`basisOpen=false`. `helpOpen` 은 유지해도 된다(설명은 기간과 무관하다).

---

## 11. 생성/수정 파일 목록

### 분석 화면 담당

| 파일 | 내용 |
|---|---|
| `src/app/(app)/analysis/page.tsx` | **수정** — 점선 상자 → `<AnalysisScreen />` |
| `src/components/analysis/AnalysisScreen.tsx` | 신규 — 기간 상태·조회·섹션 조립·토스트·시트 |
| `src/components/analysis/PeriodBar.tsx` | 신규 — 칩 4 + 날짜 2칸 + 기간 라벨 |
| `src/components/analysis/StatTiles.tsx` | 신규 — 칼로리 타일 4 |
| `src/components/analysis/MacroSection.tsx` | 신규 — 도넛 + 판정 범례 |
| `src/components/analysis/NutrientReportSection.tsx` | 신규 — 머리말·도움말·본문·근거 접기 |
| `src/components/analysis/HelpToggle.tsx` | 신규 — 18px/44px `?`(다른 섹션에서도 쓸 수 있게 분리) |
| `src/components/analysis/InventorySection.tsx` | 신규 — 식재료 타일 4 + 사유 분포 |
| `src/components/analysis/SpendingSection.tsx` | 신규 — 합계·목록·페이저 |
| `src/components/analysis/SpendingDetailSheet.tsx` | 신규 — S12b |
| `src/components/analysis/analysisView.ts` | 신규 **순수** — `rangeOf`·기간 라벨·180일 클램프·페이지 계산·`fmtStamp`·판정 라벨 |
| `src/components/analysis/analysisActions.ts` | 신규 — `fetchAnalysis`·`fetchReport`·`runReport`(취소·마감시한) |
| `src/components/charts/DailyCalorieChart.tsx` | 신규 — 막대 SVG + 스크롤 컨테이너 + 실측 |
| `src/components/charts/barLayout.ts` | 신규 **순수** — `per`·`W`·`y()`·라벨 인덱스·눈금 |
| `src/components/charts/MacroDonut.tsx` | 신규 — 도넛 SVG(표시 전용) |
| `src/components/analysis/__tests__/analysisView.test.ts` | 신규 |
| `src/components/charts/__tests__/barLayout.test.ts` | 신규 — §3-3·§3-5 표를 **그대로 테스트로** 옮긴다 |

### 사진 탭 담당

| 파일 | 내용 |
|---|---|
| `src/components/calendar/MealLogSheet.tsx` | **수정** — 탭 3개·기본 `photo`·머리말 주석 |
| `src/components/calendar/PhotoPane.tsx` | 신규 — 4단계 흐름·끼니·합계·저장 |
| `src/components/calendar/PhotoItemCard.tsx` | 신규 — 항목 한 장 |
| `src/components/calendar/NutritionSearchButton.tsx` | 신규 — 44px 돋보기(직접 입력·수정 시트에서도 재사용 가능) |
| `src/components/calendar/photoItems.ts` | 신규 **순수** — `perUnit` 계산·양/값 역산·`changeUnit` 3규칙·합계·저장 변환 |
| `src/components/calendar/photoActions.ts` | 신규 — `estimatePhoto`(apiUpload)·`lookupNutrition` |
| `src/components/calendar/CalendarScreen.tsx` | **수정** — `?date=` 수신(§8-9) |
| `src/components/calendar/__tests__/photoItems.test.ts` | 신규 — 단위 3규칙·역산 왕복 |

**만들지 않는 것**: 새 시트 컴포넌트, 새 칩/버튼/입력 컴포넌트, 새 색 토큰, 차트 라이브러리.
(막대·도넛 모두 **손으로 그리는 SVG** 다. Phase 5 까지 라이브러리가 0개인 상태를 유지한다.)

---

## 12. 구현 순서

분석 화면:

1. `barLayout.ts` + 테스트 — **§3-3·§3-5 표의 숫자가 그대로 나오는지부터** 확인한다. 화면보다 먼저.
2. `analysisView.ts` + 테스트(기간 4종·스왑·180일 클램프·미래 클램프·페이지 클램프).
3. `analysisActions.ts` → `AnalysisScreen` 뼈대(기간 칩 + 조회 + 로딩/오류) → `page.tsx` 교체.
   여기서 **기간을 바꾸면 응답이 통째로 갈리는지**를 먼저 눈으로 확인한다.
4. `StatTiles` → `DailyCalorieChart`(3폭 실측) → `MacroSection`.
5. `NutrientReportSection`(4상태 전부) → `InventorySection`.
6. `SpendingSection` → `SpendingDetailSheet`.
7. 360/390/412 전수 스캔 + 44px 실측 + 접히는 선 측정(§1-1 표와 대조).

사진 탭:

1. `photoItems.ts` + 테스트(**단위 3규칙이 총량을 보존하는지**·역산 왕복).
2. `MealLogSheet` 탭 구성 변경 → `PhotoPane` idle/estimating/error (실호출 없이 여기까지 확인 가능).
3. `PhotoItemCard` + `NutritionSearchButton` → 편집 규칙 결선.
4. 저장 경로(계약 보강 후) → `CalendarScreen` `?date=` 수신.
5. 360/390/412 + 시트 높이 측정(§8-3 표와 대조).

---

## 13. 문구 모음 (빈 상태 · 로딩 · 오류)

| 자리 | 문구 |
|---|---|
| 화면 첫 로딩 | `분석을 계산하는 중…` |
| 화면 오류 | (서버 문구) + `다시 시도` |
| 기간에 기록 0건 — 타일 | 값 `—` · 부제 `기록 없음` |
| 기간에 기록 0건 — 막대 | 차트는 **그대로 그린다**(눈금·권장선·빈 막대). 아래 한 줄: `이 기간에는 식사 기록이 없습니다` |
| 기간에 기록 0건 — 도넛 | `영양소 비율은 기록이 있어야 나옵니다` |
| 오늘이 최저일 때 | `오늘은 아직 끼니가 남아 있어 최저로 잡힐 수 있습니다.` |
| 가로 스크롤 힌트 | `← 옆으로 밀어서 지난 날짜를 볼 수 있습니다` |
| 리포트 — 분석 전 | `이 기간은 아직 분석하지 않았습니다. 분석을 누르면 기록 N건을 읽고 리포트를 씁니다.` |
| 리포트 — 기록 0건 | `이 기간에는 식사 기록이 없어 리포트를 쓸 수 없습니다. 달력에서 기록을 추가해 보세요.` |
| 리포트 — 진행 | `기록 N건을 읽는 중…` / `보통 20~60초 걸립니다. 모델을 처음 깨우는 경우 2분을 넘길 수 있어요.` |
| 리포트 — stale | `이 리포트를 쓴 뒤 기록이 N건 바뀌었습니다 — 다시 분석하면 최신 기록으로 씁니다.` |
| 리포트 — 꼬리말 | `9/13 14:02 작성 · 이 리포트는 참고용 자문입니다 — 식품 성분 DB 가 아니라 기록된 음식 이름을 보고 쓴 추정이라, 진단이나 처방으로 쓸 수 없습니다.` |
| 리포트 — 완료 토스트 | `리포트를 새로 썼습니다` |
| 식재료 — 폐기 0 | `폐기 없음` |
| 지출 — 0건 | `이 기간에는 장보기 내역이 없습니다` |
| 지출 안내 | `장보기를 완료하면 그 목록이 구매 내역으로 저장되고 여기에 쌓입니다. 줄을 누르면 산 품목과 금액을 볼 수 있습니다.` |
| S12b 안내 | `이 금액이 각 재료의 단가로 들어가 레시피 재료 총액과 추천의 예산 조건에 쓰입니다.` |
| 사진 — idle 안내 | `사진을 올리면 AI 가 음식과 양을 추정합니다. 보통 10~30초 걸리고, 추정값은 저장 전에 모두 고칠 수 있어요.` |
| 사진 — 추정 결과 안내 | `이름·양·영양소를 직접 고칠 수 있어요. 이름을 고치고 돋보기를 누르면 웹에서 영양정보를 다시 찾아옵니다. 양을 바꾸면 칼로리·영양소가 함께 바뀝니다.` |
| 사진 — 단위 교차 | `총량은 유지하고 100g 기준으로 다시 잡았어요 — 실제 양이 다르면 양을 고치거나 돋보기로 다시 검색하세요` |
| 사진 — 검색 실패 | `'된장찌개' 영양정보를 찾지 못했어요 — 기존 값을 그대로 둡니다` |
| 사진 — 저장 | `3개 항목 · 1,240 kcal로 기록했습니다` |
| 기간 상한 | `기간은 최대 180일까지 볼 수 있어요` |

---

## 14. 하지 말 것 (전부 이 프로젝트에서 실제로 물린 것들)

1. **`100vh` 금지 — `100dvh`.** 앱 셸이 이미 `100dvh` 다(`globals.css:102`). 차트·시트에 `h-screen`
   (= `100vh`)을 쓰면 페이지가 이중 스크롤되고 **하단 탭이 화면 밖으로 밀린다**(데모 v1 실측).
2. **44px 은 행 높이가 아니라 "눌리는 요소"의 높이다.** 지출 줄이 56px 이어도 그 안의 버튼이
   37px 이면 37px 이다. 지출 줄은 **줄 자체가 `<button>`**, 페이저는 `h-11`, `?` 는 `::before`,
   글자 링크(`자세히`)는 `before:-inset-[14px]`. 실측 스크립트는 `::before` 확장을 계산에 넣는다.
3. **입력칸 폭은 더하기로 잡지 말고 재서 잡는다.** 단위가 붙은 숫자 칸은 **반드시 `UnitInput`**.
   `padding-right: 40px` 같은 고정값을 직접 쓰면 `750` 위로 `kcal` 이 올라탄다(2026-09-11 실기기).
   항목 카드는 **목록 재렌더마다** 단위 폭을 다시 재야 하는데 `UnitInput` 이 이미 그렇게 만들어져 있다.
4. **한 줄에 두 동작이면 작은 쪽을 먼저 가로챈다.** `?`(18px)의 44px 오버레이가 옆 버튼을 덮으면
   큰 버튼이 안 눌린다. `?` 원과 다른 인터랙티브 요소 사이 **14px 이상**(§5-2).
   지출 줄 안에 `›` 를 버튼으로 만들지 마라 — 줄 전체가 버튼이다.
5. **`place-items-center` 그리드의 자식은 min-content 로 부푼다.** 부모의 `min-w-0 overflow-hidden`
   만으로는 안 눌린다 — **자식 자신에게 `max-w-full`** + `[overflow-wrap:anywhere]` + 줄 수 제한.
   여기서 위험한 곳: 지출 줄의 장보기 제목, S12b 의 품목 이름, 사진 항목의 음식 이름(전부 **사용자 입력**이다).
6. **차트에서 `hidden` 토글은 `[hidden]{display:none!important}` 가 있어야 먹는다.**
   확인했다 — Tailwind v4 preflight 396행에 있다(`~/.node-local/themeal/node_modules/tailwindcss/preflight.css`).
   그래도 **React 에서는 조건부 렌더를 쓴다**(`{overflow && <p …/>}`). `hidden` 속성과 `flex`
   유틸리티를 한 요소에 같이 걸면 다음 사람이 왜 안 보이는지 추적하게 된다.
7. **집계를 저장하지 마라.** 평균·폐기율·지출 합계를 화면 state 에 캐시해 두면 기간을 바꿨을 때
   일부만 갱신된 화면이 생긴다(Phase 4 에서 겪은 "요약 카운트만 바뀌고 배지는 그대로").
   **유일한 예외가 `NutrientReport` 이고 그래서 `stale` 배지가 있다.**
8. **페이지 번호를 effect 로 고치지 마라.** 표시 직전에 클램프한다(§7-2).
9. **스크롤을 새로 만들지 마라.** 세로 스크롤은 화면당 한 곳(앱 셸 `<main>`), 시트 안은 시트 패널
   하나. 막대 차트만 **가로** 스크롤을 갖는다.
10. **숫자를 지어내지 마라.** `target === null`(프로필 미입력) → 권장선·달성률 모두 `—`.
    `discardRate === null` → `—`. 추정 4칸이 비면 `0` 이 아니라 빈 칸.
11. **`@capacitor/*` 를 import 하지 마라**(§8-8). `window.Capacitor` feature-detect 만.
12. **막대 차트를 flex/grid item 으로 넣지 마라**(§3-6). 넣어야 하면 `min-w-0` 필수.

---

## 15. Leader 판단이 필요한 미결 항목

| # | 항목 | 내용 | 영향 | 제안 |
|---|---|---|---|---|
| ① | **기간 상한** | 화면은 180일로 자르기로 했다(데모 1198행 근거). 서버 `GET /api/analysis` 도 같은 상한을 걸어야 한다 | 안 걸면 1년 요청 시 `daily[]` 365개 → SVG 폭 7,338px | 서버·화면 모두 180일, 초과 시 서버는 잘라서 주고 `message` 로 알린다 |
| ② | **타일 2·3·4 의 값 출처** | 계약에 `avg/max/min/achievePct` 는 있는데 **권장 달성일 수·최고/최저 날짜**가 없다 | 화면이 `daily[]` 로 파생하면 판정 기준(0.8~1.1배)이 화면에 박힌다 | `calorie` 에 `okDays`·`overDays`·`lowDays`·`maxDate`·`minDate` 추가 |
| ③ | **리포트 캐시 조회 경로** | `POST …/nutrient-report` 만 있다. 기간을 열 때 저장본을 보여 줄 `GET` 이 없다 | ①자동 POST 는 "자동으로 돌지 않는다" 원칙과 겉보기가 같아진다 | `GET /api/analysis/nutrient-report?from&to` 신설(없으면 404). + `KDRI_RANGE` 상수를 `types/api.ts` 에 노출 |
| ④ | **`/calendar?date=` 수신** | 막대 탭의 목적지인데 `CalendarScreen` 이 쿼리를 안 읽는다. Phase 5 즐겨찾기 링크와 같은 형태의 결함 | 막대 탭이 **오늘 달력**으로 간다 = 기능이 없는 것과 같다 | 사진 탭 담당이 §8-9 를 같은 PR 에 포함 |
| ⑤ | **지출 합계의 기준** | `spending.lists[].total`·`itemCount` 가 **체크된 품목 기준**인지 확정 필요 | 아니면 목록 줄 금액과 S12b 시트 총액(`checkedTotal`)이 어긋난다 | 체크된 것만. 확정되면 계약 주석에 적는다 |
| ⑥ | **기록 0건일 때 `분석` 버튼** | 데모는 눌러서 토스트, 가이드는 disabled + 본문 설명 | 작은 의도적 차이 | 가이드안 승인 요청 |
| ⑦ | **사진 저장 계약** | `MealLogInput` 에 `photoPath`·`items` 가 없다. Prisma 에는 둘 다 있다 | **사진 탭이 저장을 못 한다** | `MealLogInput` 에 `photoPath?: string \| null`, `items?: PhotoItemDto[]` 추가. 한 사진 = 한 `MealLog`(§8-6) |
| ⑧ | **`confidence` 사라짐** | 데모는 `신뢰도 보통` 배지를 보여 주고 설계안 §7-5 도 응답에 `confidence` 를 적었는데 `PhotoEstimateDto` 에는 없다 | 데모와 다른 화면이 된다 | 계약에 `confidence: 'low'\|'mid'\|'high'` 를 넣고 배지를 살리거나, 데모/설계안 문구를 내리거나 — **둘 중 하나는 정리해야 한다** |
| ⑨ | **돋보기의 다른 두 자리** | 데모는 `직접 입력`(883행)과 `기록 수정`(921행)에도 돋보기가 있다. Leader 범위표에는 사진 탭만 | 같은 `NutritionSearchButton` 을 쓰면 각 3줄 | Phase 6 안에서 함께 넣기를 권함(엔드포인트가 이미 생긴다) |

### 데모·설계안이 어긋난 지점 (데모가 맞다고 보고 적어 둠)

- **설계안 §7-5 는 `POST /api/meals/photo-estimate`**, Leader 계약은 `POST /api/meals/photo`.
  → 계약(Leader)을 따르고, 설계안 문구 정정이 필요하다.
- **설계안 §8 의 "사진 칼로리 ≈ 10~30초"** 는 Claude CLI 기준 추정이고 실측이 없다.
  Phase 5 에서 "추천 10~40초" 추정이 틀렸던 전례가 있으므로, 재인증 후 **반드시 실측**해서
  §8-2 의 안내 문구(`보통 10~30초`)를 고친다.

---

## 16. 완료 확인 체크리스트 (QA 인계)

**기간 연동**
- [ ] 칩 4종 전환 시 **타일·막대·도넛·식재료·지출이 전부** 바뀐다(하나라도 안 바뀌면 실패)
- [ ] `기간 지정` 에서 시작>종료 → 스왑되어 조회된다 · 미래 날짜 입력 불가(`max`) · 181일 → 잘림+토스트
- [ ] 칩을 빠르게 연타해도 **마지막에 고른 기간의 숫자**가 남는다(경쟁 요청)

**막대**
- [ ] 14일·412 에서 가로 스크롤 **없음**, 30일에서 **있음**(§3-3 표와 실측 대조)
- [ ] 열리자마자 **오른쪽 끝**(최신 날짜가 보인다)
- [ ] 마지막 날 라벨이 **항상** 있고 그 왼쪽 라벨과 겹치지 않는다(14/30/31/90일 전부)
- [ ] 오늘 막대가 흐리고 `진행 중` 이 붙는다
- [ ] 막대를 누르면 **그날** 달력이 열린다(오늘이 아니라)
- [ ] 차트 때문에 **페이지가 가로로 밀리지 않는다**(`scrollWidth === clientWidth`, 360/390/412)

**도넛·리포트**
- [ ] 판정이 **글자와 기호로** 읽힌다(흑백 스크린샷으로 확인)
- [ ] `?` 가 실제로 44px 로 눌린다 · `aria-expanded` 가 따라 바뀐다
- [ ] 같은 기간을 다시 열면 **LLM 을 다시 부르지 않는다**(서버 로그로 확인)
- [ ] 기록을 하나 추가하면 `기록이 바뀜` 배지가 뜨고, `다시 분석` 을 눌러야 본문이 바뀐다
- [ ] 근거는 기본 접힘

**지출**
- [ ] 5건 이하 → 페이지 조작 **없음** / 6건 → 나타남
- [ ] 합계·건수가 **쪽을 넘겨도 그대로**
- [ ] 기간을 좁혀 쪽수가 줄면 빈 화면 없이 마지막 쪽으로 당겨진다
- [ ] 시트 총액 = 목록 줄 금액 (체크된 품목 기준)

**사진 탭**
- [ ] `기록 추가` 를 열면 **사진 탭이 먼저** 보인다
- [ ] 양을 바꾸면 4수치가 함께 바뀐다 · 칼로리를 직접 고친 뒤 양을 바꿔도 **고친 기준이 유지**된다
- [ ] `g` → `인분` 으로 바꿔도 **총 칼로리가 그대로**다(400인분 사고 재현 금지)
- [ ] `source` 가 화면에 보인다 · 검색 실패 시 기존 값이 그대로 남는다
- [ ] 카메라/앨범 두 입구가 모두 동작한다(안드로이드 WebView 포함)

**공통**
- [ ] 360/390/412 세 폭에서 이탈 요소 0 · 44px 미달 신규 요소 0
- [ ] 다크모드에서 차트·도넛·배지 색이 전부 토큰을 따라간다
- [ ] `npm run build` (출력을 `| head` 로 **자르지 말 것** — SIGPIPE 로 빌드가 죽는다)

**알려진 예외(신규 결함 아님)**: 막대 열 폭은 20~46px 이라 44px 을 만들 수 없다(§3-7).
앱바 아바타 32px · 공용 `ChipRow` 34px 은 Phase 0/2 부터의 전 화면 공통 항목이다.
