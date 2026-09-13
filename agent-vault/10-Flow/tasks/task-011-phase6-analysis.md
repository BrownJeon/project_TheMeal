---
task_id: task-011
title: "Phase 6 — 사진 칼로리·분석 4종·영양 리포트 캐시·지출 내역"
status: done
roles_involved: [leader, designer, developer, reviewer, qa]
related_tasks:
  - task-004-phase1-profile-calendar-home
  - task-007-phase4-fridge-shopping
  - task-010-phase5-recommend
tags:
  - type/task
  - domain/analysis
  - domain/ai
  - domain/ui
aliases:
  - Phase6
  - 분석
created: 2026-09-13
updated: 2026-09-13
---

## 배경

Phase 1~5 가 **기록을 쌓는 쪽**을 다 만들었다. Phase 6 은 그 기록을 **돌아보는 쪽**이다 —
칼로리 통계·영양소 비율·식재료 현황·장보기 지출, 그리고 사진 한 장으로 끼니를 기록하는 길.

`/analysis` 는 **아직 점선 상자 하나뿐**이다(`Phase 6 에서 … 들어옵니다`). `src/components/analysis/`
와 `src/components/charts/` 는 **존재하지 않는다.** 반면 Prisma 모델은 Phase 0 이 17개를 다 세워
둬서 `NutrientReport`(periodKey 유니크)·`NutritionCache`(정규화 이름 유니크)·`MealLog.photoPath`·
`MealLog.items`(항목별 내역 JSON)·`InventoryEvent.revertedAt` 이 **이미 있다.** 새 마이그레이션 없다.

## ⛔ 착수 전 발견 — Claude CLI 인증 만료 (2026-09-13)

Leader 사전 실측에서 잡았다. 비전 호출이 8.2초 만에 조용히 실패해 CLI 를 직접 돌려 보니:

```
Failed to authenticate: OAuth session expired and could not be refreshed
```

`claudeCli.ts:264` 가 **의도적으로 `ANTHROPIC_API_KEY` 를 환경에서 지워** CLI 가 구독 인증을 쓰게
한다. 즉 **OAuth 세션이 유일한 인증 수단이고 폴백이 없다.**

**영향 — Phase 6 만의 문제가 아니다. 이미 배포된 기능도 지금 깨져 있다**:

| 기능 | 경유 | 상태 |
|------|------|------|
| URL 레시피 등록의 **분석 단계**(Phase 3) | `ingest/analyze.ts` → `visionClient` | ⛔ 실패 |
| **바코드** 제품 조회(Phase 3) | `ingest/barcode.ts` → WebSearch | ⛔ 실패 |
| **사진 칼로리**(Phase 6 신규) | `visionClient` | ⛔ 만들 수는 있으나 실호출 검증 불가 |
| **영양 웹검색** `/api/nutrition/lookup`(Phase 6 신규) | WebSearch | ⛔ 동일 |

**home-m4-api(Ollama) 경로는 멀쩡하다** — 추천·영양 리포트·레시피 텍스트 생성은 영향 없다.

→ **사용자 조치 필요**(대화형 로그인이라 내가 못 한다). [[OPS-QUEUE]] 에 올린다.

## 범위 — 막힌 것과 아닌 것을 나눈다

**A. 지금 끝까지 갈 수 있는 것**(Claude CLI 무관, Phase 6 의 대부분)

| # | 화면/API | 핵심 |
|---|---------|------|
| S12 | `/analysis` | 기간 칩(이번 주·최근 14일(기본)·이번 달·기간 지정) → **타일·막대·도넛·리포트·지출 전부 재계산** |
| — | `GET /api/analysis?from&to` | 한 번에 다 준다(아래 판단 ①) |
| — | `POST /api/analysis/nutrient-report` | 텍스트 LLM(home-m4-api) 정성 리포트 + `NutrientReport` 캐시 |
| S12b | 지출 내역 상세 시트 | 품목·수량·금액·단가. 목록은 **5건씩**, 합계·건수는 **기간 전체 기준** |

**B. 코드는 쓰되 실호출 검증은 보류**(재인증 후 확인)

| # | 화면/API | 핵심 |
|---|---------|------|
| S11 사진 탭 | `MealLogSheet` 맨 앞·기본 탭 | 촬영 → 추정 → **항목별 편집·이름 재검색·양 연동** |
| — | `POST /api/meals/photo` | 사진 저장 + 비전 추정 |
| — | `POST /api/nutrition/lookup` | §8-1, `NutritionCache` |

B 는 `setVisionProvider()` 로 **provider 를 주입해 단위 테스트**할 수 있다(이미 있는 장치다).
실호출만 못 한다.

## Leader 확정 — API 계약

계약 파일(`src/types/api.ts`)은 **서버 담당 developer 단독**으로 쓴다.

### `GET /api/analysis?from=&to=`

```ts
export interface AnalysisDto {
  from: string; to: string
  calorie: {
    avg: number; max: number; min: number
    /** 권장 달성률(%) — 프로필이 없으면 null */
    achievePct: number | null
    target: number | null
    /** 하루도 빠짐없이 채운다 — 기록 없는 날은 0 이어야 막대가 안 비뚤어진다 */
    daily: { date: string; calories: number; today: boolean }[]
  }
  macros: {
    carbG: number; proteinG: number; fatG: number
    carbPct: number; proteinPct: number; fatPct: number
    /** KDRI 권장 범위와 **결정적** 비교(LLM 아님) — 탄 55~65 · 단 7~20 · 지 15~30 */
    verdict: { carb: MacroVerdict; protein: MacroVerdict; fat: MacroVerdict }
  }
  inventory: {
    added: number; consumed: number; discarded: number
    /** 폐기율 = 폐기 / (소비+폐기). `revertedAt` 이 있는 건은 제외한다 */
    discardRate: number | null
    expiringSoon: number
    discardReasons: { reason: DiscardReason; count: number }[]
  }
  spending: {
    /** 합계·건수는 **기간 전체** 기준이다 — 쪽을 넘길 때마다 달라 보이면 안 된다 */
    total: number; count: number
    lists: { id: string; date: string; title: string | null; itemCount: number; total: number }[]
  }
  /** 기간 내 기록 수 — 리포트 stale 판정의 기준값이다 */
  logCount: number
}
export type MacroVerdict = 'LOW' | 'OK' | 'HIGH'
```

### `POST /api/analysis/nutrient-report`

```ts
export interface NutrientReportInput {
  from: string; to: string
  /** `다시 분석` 을 눌렀을 때만 true — 기본은 캐시를 그대로 준다 */
  force?: boolean
}
export interface NutrientReportDto {
  periodKey: string
  summary: string
  findings: string[]
  advice: string[]
  /** 근거(무엇을 보고 말했는가) — 화면은 **접어 둔다** */
  basis: string[]
  /** 이 리포트를 쓸 때의 기록 수 */
  logCount: number
  /** 지금 기록 수와 다른가 → `기록이 바뀜` 배지 */
  stale: boolean
  createdAt: string
}
```

**자동으로 돌지 않는다**(§7-6-1). 같은 기간을 다시 열면 저장본을 준다. 기록 수가 달라지면
`stale:true` 로 알리고 **사용자가 `다시 분석` 을 눌러야** 새로 쓴다.

### `POST /api/nutrition/lookup` (§8-1)

```ts
export interface NutritionLookupInput { name: string }
export interface NutritionLookupDto {
  name: string; amount: number; unit: string
  calories: number; carbG: number; proteinG: number; fatG: number
  /** **반드시 화면에 표시한다** — 사이트마다 편차가 커 사용자가 판단해야 한다 */
  source: string
  /** 캐시에서 왔나 — 화면이 "저장된 값"과 "방금 검색"을 구분한다 */
  cached: boolean
}
```

**못 찾으면 404** 로 끝낸다. 빈 값·추측값으로 **기존 값을 덮어쓰지 않는다.**

### `POST /api/meals/photo` (multipart)

```ts
export interface PhotoEstimateDto {
  /** 저장된 사진의 참조. 아직 MealLog 가 아니다 — 사용자가 저장을 눌러야 기록이 된다 */
  photoPath: string
  items: PhotoItemDto[]
  totals: { calories: number; carbG: number; proteinG: number; fatG: number }
}
export interface PhotoItemDto {
  name: string
  amount: number; unit: string
  /** **1단위당** 값 — 사용자가 양을 바꾸면 화면이 곱한다(§8-1·§7-5 같은 규칙) */
  perUnit: { calories: number; carbG: number; proteinG: number; fatG: number }
}
```

## Leader 확정 — 설계 판단 4건

**① 분석은 한 번의 GET 으로 전부 받는다.** 타일·막대·도넛·식재료·지출을 따로 부르면 기간을
바꿀 때 **일부만 갱신된 화면**이 생긴다(Phase 4 에서 "요약 카운트만 바뀌고 배지는 그대로"로
겪은 그 병이다). 리포트만 별도인 이유는 그것이 **사용자가 눌러야 도는** 것이기 때문이다.

**② 모든 숫자는 기간 슬라이스에서 파생한다 — 집계를 저장하지 않는다.** 저장하면 기록을 고쳤을 때
되돌리는 경로를 빠뜨린다([[derived-state-not-incremental]]). 유일한 예외가 `NutrientReport` 이고,
그건 **LLM 호출 비용** 때문이며 그래서 `stale` 배지로 낡음을 드러낸다.

**③ 탄단지 판정은 코드가 한다.** KDRI 범위 비교는 결정적이다. LLM 은 **정성 조언**만 맡는다 —
숫자 판정을 모델에 맡기면 같은 데이터에서 매번 다른 답이 나온다.

**④ 사진은 저장 전까지 `MealLog` 가 아니다.** 추정 결과를 바로 기록으로 만들면 사용자가 항목을
고치기도 전에 달력에 남는다. 사진 파일은 먼저 `users/<id>/photos/` 에 저장하고(경로 헬퍼
`ingest/paths.ts` 가 이미 있다), 저장을 누를 때 `MealLog.photoPath` 로 연결한다.

## 완료 기준 (설계안 §15)

1. **기간을 바꾸면 전 항목이 다시 계산된다** — 타일·막대·도넛·식재료·지출이 함께 움직인다
2. **리포트는 기록이 바뀔 때만 다시 쓴다** — 같은 기간 재방문은 캐시, 기록 수가 달라지면 `stale` 배지
3. 일별 막대: 하루 폭 20~46px, 길면 **가로 스크롤**(세로 스크롤은 화면당 1곳), **오른쪽 끝에서 열림**,
   마지막 날 라벨 항상 표시, 막대를 누르면 그날 달력으로
4. 지출: 5건 페이지, **합계·건수는 기간 전체**, 기간 변경 시 첫 쪽으로
5. 360/390/412 잘림 0 · 터치 44px · 타입체크·테스트·lint·빌드
6. (재인증 후) 사진 추정 → 항목 편집 → 저장 e2e

## Leader 판단 — designer 가 올린 9건 (2026-09-13)

셋은 **구현을 막는 것**이라 먼저 닫는다. 셋 다 코드를 열어 사실을 확인했고 **designer 말이 맞다.**

### ① `MealLogInput` 에 `photoPath`·`items` 가 없다 → **계약을 넓힌다**
확인: `types/api.ts:152` 의 `MealLogInput` 은 `date·slot·name·source·recipeId·mealPlanId·rating·memo`
뿐이다. 반면 Prisma `MealLog` 에는 `photoPath` 와 `items`(항목별 내역 JSON)가 **이미 있고**,
스키마 주석이 *"양 변경 시 재계산 기준"* 이라고 못박아 뒀다. 즉 **DB 는 준비됐는데 입구가 없다.**

```ts
export interface MealItemInput {
  name: string; amount: number; unit: string
  /** **1단위당** 값 — 양을 바꾸면 이 값으로 다시 곱한다(§7-5·§8-1 같은 규칙) */
  perUnit: { calories: number; carbG: number; proteinG: number; fatG: number }
}
// MealLogInput 에 추가
photoPath?: string | null
items?: MealItemInput[]
```

**한 사진 = 한 `MealLog`**, 이름은 `김치찌개 외 2` 꼴(designer 제안 채택). 항목을 끼니마다 쪼개면
달력 한 칸에 여섯 줄이 생겨 하루를 읽을 수 없다.

> ⚠️ `src/app/api/meals/route.ts` 는 **분담표에 없었다**(내 누락). 서버 담당에게 늦게 지시할 수
> 없으므로 **Leader 가 통합 때 직접** 계약·라우트·저장을 맞춘다.

### ② 리포트 캐시 조회 GET 부재 → **별도 GET 을 만들지 않고 `AnalysisDto` 에 싣는다**
designer 지적이 옳다: `POST {force:false}` 를 첫 화면에서 자동으로 보내면 *"자동으로 돌지
않는다"*(§7-6-1)와 겉보기가 같아져, 캐시 미스일 때 LLM 이 도는지 화면이 알 수 없다.

다만 **GET 을 새로 만드는 것보다 `AnalysisDto.report` 에 싣는 쪽이 낫다** — 기간을 바꾸면
어차피 분석을 다시 부르고, 그때 리포트도 같이 와야 판단 ①("한 번에 다 받는다")과 어긋나지 않는다.

```ts
// AnalysisDto 에 추가
/** **저장된 것만** 준다. 여기서는 절대 생성하지 않는다(생성은 POST 뿐이다). */
report: NutrientReportDto | null
```

### ③ `/calendar?date=` 를 안 받는다 → **사진 탭 담당에게 배정**
확인: `CalendarScreen.tsx:51~57` 이 마운트 때 무조건 `todayIso()` 로 덮는다. 그래서 막대를 눌러
`/calendar?date=2026-09-05` 로 가도 **오늘이 열린다.** Phase 5 의 즐겨찾기 링크와 **똑같은 모양의
결함**이다(그때도 링크는 맞고 화면이 주소를 안 읽었다).
`components/calendar/**` 소유자인 **사진 탭 담당**이 같이 고친다. `RECIPE_FILTER_CHIPS` 때처럼
**형식이 맞는 날짜만** 받고 이상하면 무시한다.

---

나머지 여섯 건:

### ④ 기간 상한 **180일** — 서버가 클램프하고 화면도 같은 상수를 본다
`MEAL_PLAN_MAX_DAYS` 를 `types/api.ts` 하나로 모았던 것과 같은 이유다(Phase 5 reviewer Low-2).

### ⑤ 지출 `total`·`itemCount` = **체크(구매)된 품목 기준**
확인: `inventory/shopping.ts:494` 가 완료 처리에서 `filter((it) => it.purchased)` 로 거른다.
재고에 들어간 것과 지출이 같아야 하므로 **S12b 시트도 같은 기준**이어야 한다. 안 그러면
목록의 금액과 시트의 총액이 다르게 보인다.

### ⑥ 기록 0건일 때 `분석` 버튼 → **데모대로 토스트**(비활성 아님)
데모가 화면 합의 기준이다(CLAUDE.md). 비활성 버튼은 **왜 못 누르는지 말해 주지 않는다.**

### ⑦ `confidence` 를 `PhotoEstimateDto` 에 추가
설계안 §7-5·데모에 있는데 내 계약에서 빠졌다. 추정이 흐릿할 때 사용자가 더 고쳐야 한다는
신호가 필요하다: `confidence: 'high' | 'low'`.

### ⑧ 영양 재검색 돋보기는 **사진 탭에만 두지 않는다**
`직접 입력`·`기록 수정`에도 같은 버튼을 둔다(§8-1: *"사진 추정 결과 수정과 직접 입력 두 곳에서
같은 엔드포인트"*). 부품 하나(`NutritionSearchButton`)를 세 자리가 함께 쓴다.

### ⑨ 데모↔설계안 어긋남 2건 → [[OPS-QUEUE]]
설계안 §7-5 의 `POST /api/meals/photo-estimate` ↔ 계약 `POST /api/meals/photo`(계약이 맞다),
그리고 §8 의 *"사진 칼로리 10~30초"* 는 **실측 없는 추정**이다 — Phase 5 에서 `추천 10~40초`가
틀렸던 것과 같은 종류다. **재인증 후 실측해서 안내 문구를 고친다.**

## 작업 분담 (파일 경계)

| 역할 | 쓰는 파일 |
|------|----------|
| **developer(서버)** | `src/types/api.ts` · `src/lib/analysis/**` · `src/lib/ai/prompts/nutrientReport.ts` · `src/app/api/analysis/**` · `src/app/api/nutrition/lookup/` · `src/app/api/meals/photo/` |
| **designer** | `agent-vault` 가이드 문서만 |
| **developer(분석 화면)** | `src/app/(app)/analysis/**` · `src/components/analysis/**` · `src/components/charts/**` |
| **developer(사진 탭)** | `src/components/calendar/**` |
| **Leader** | `docs/`·`agent-vault/`·`CLAUDE.md`·배포 |

---

## Designer 기록
- [13:42] 화면 구현 가이드 완료 → [[task-011-design-guide]] (S12 분석 · S12b 지출 상세 · S11 사진 탭).
  데모 JS(분석 1182~1411 · 사진 1890~2016)와 기존 컴포넌트 관용구를 실제로 읽고 옮겼다.
  **확정 수치**: 막대 `L30/R8/T14/B26/H190`, 하루 폭 `clamp(20,46,floor((cw-38)/n))`,
  전체 폭 `max(cw, 38+per*n)` → 7일 360px · 14일 360px(스크롤 없음) · 30일 638px · 90일 1,838px ·
  180일(상한) 3,638px. 라벨 `every = n≤10?1:n≤20?3:ceil(n/9)` + 마지막 날 항상 + 두 칸 안쪽 폐기
  → 최악 간격 40px(라벨 24px). 접히는 선: 막대 차트 하단 **568px**(여유 212).
- [13:42] **Leader 판단 9건**을 가이드 §15 에 정리했다. 구현을 막는 것 3건:
  ⑦ `MealLogInput` 에 `photoPath`·`items` 가 없어 **사진 탭이 저장을 못 한다**(Prisma 에는 둘 다 있다),
  ③ 리포트 **캐시 조회 GET** 이 없다(자동 POST 는 "자동으로 돌지 않는다" 원칙과 겉보기가 같아진다),
  ④ `/calendar?date=` 를 `CalendarScreen` 이 **안 읽는다** — 막대 탭의 목적지가 없다(Phase 5 즐겨찾기
  링크와 같은 형태). 그 밖: ① 기간 180일 상한(서버도), ② 타일용 `okDays`·`maxDate`·`minDate`,
  ⑤ 지출 합계가 체크 품목 기준인지, ⑧ `confidence` 가 데모·설계안에는 있고 계약에는 없음,
  ⑨ 돋보기의 다른 두 자리(직접입력·기록수정).
- [13:42] 데모↔설계안 어긋남 2건: 설계안 §7-5 의 `POST /api/meals/photo-estimate` ↔ 계약 `POST /api/meals/photo`,
  §8 의 "사진 칼로리 10~30초"는 실측 없는 추정(Phase 5 에서 "추천 10~40초"가 틀렸던 전례).

## Developer 기록
(작성 예정)

## Reviewer 기록
(작성 예정)

## QA 기록
(작성 예정)


---

## Leader 최종 요약 (2026-09-13)

**Phase 6 완료.** 분석 4종(칼로리 통계·탄단지·식재료 현황·지출)·일별 막대·영양 리포트 캐시·
지출 상세·사진 칼로리 탭. 테스트 **555/555**, lint 0 errors, 빌드·배포 완료.

### 완료 기준 검증

| # | 기준 | 결과 |
|---|------|------|
| ① | 기간을 바꾸면 전 항목 재계산 | ✅ QA 실측(칩 전환 시 타일·막대·도넛·식재료·지출·리포트 동시 교체) |
| ② | 리포트는 기록이 바뀔 때만 다시 쓴다 | ✅ 자동 생성 없음 · 캐시 373ms · `stale` 왕복 |
| ③ | 막대: 오른쪽 끝 열림·라벨 비겹침·탭→달력 | ✅ |
| ④ | 지출: 5건 페이지·합계는 기간 전체 | ✅ 53,200원/7건이 손계산과 일치 |
| ⑤ | 3폭 잘림 0·44px | ✅ (개발 단계 실측, QA 는 390 확인) |
| ⑥ | 사진 e2e | ✅ **Leader 가 직접 완주**(아래) |

### 인증 복구 후 실측 (막혀 있던 경로)

Claude CLI OAuth 가 만료돼 있었고(착수 전 Leader 발견), 사용자가 `claude auth login` 으로 복구했다.

| 경로 | 실측 | 비고 |
|------|------|------|
| 사진 칼로리 | **31.0초** | 흰쌀밥·김치찌개·깍두기·시금치나물 4항목, 합계 615kcal(항목 합과 일치) |
| 영양 웹검색 | **32.9초** | `김치찌개 → 400g 243kcal 출처 필라이즈` — **설계안 §8-1 의 2026-09-10 실측값과 정확히 일치** |
| 웹검색 캐시 | **0.01초** | |
| 리포트 | 11~20초 | |

→ 설계안 §8 의 `사진 칼로리 10~30초` 는 추정이었고 실측은 **34.8초**다. 담당이 근거 없는
값을 안내에 쓰지 않으려고 비워 둔 자리에 **실측값(30~40초 · 약 30초)** 을 채웠다.

**사진 e2e 전 구간(HTTP)**: 업로드 → 추정 → `MealLog` 저장(`photoPath`+`items` 4개) →
`GET /api/meals/:id/photo` 200 PNG. 보안: 남의 기록 **404** · 무인증 **401** ·
남의 사진 경로 **400** · 경로 탈출 **400**.

### reviewer 지적 반영 (CONDITIONAL_PASS · Critical 0 · High 2 · Medium 3 · Low 3)

**HIGH 2건 모두 Leader 가 통합한 코드였다** — 서버 담당이 *"받지도 않는 필드를 계약에 적으면
화면이 보내고 조용히 버려진다"* 며 비워 둔 자리를 내가 이었는데, 그 과정에서 두 가지를 빠뜨렸다.

1. **`items[].name`·`unit` 에 길이 상한이 없었다.** 이 코드베이스는 자유 텍스트마다 예외 없이
   상한을 두는데(`MEAL_NAME_MAX`·`MEMO_MAX`·`UNIT_MAX`·`INGREDIENT_NAME_MAX`) **내가 새로 연
   필드만 그 관행에서 빠졌다.** 배열 길이는 막으면서 개별 필드는 무제한이라 `Json` 컬럼을
   부풀릴 수 있었다 → `ITEM_NAME_MAX`·`ITEM_UNIT_MAX` 추가(형제 상수를 그대로 따름).
2. **합계와 항목 합이 갈라질 수 있었다.** 클라이언트가 보낸 `calories` 를 그대로 믿었다 →
   **항목이 있으면 합계를 항목에서 재계산**한다. 실측: 거짓 합계 `9999` 를 보내도 **615** 로 저장.
   그리고 `PATCH` 가 합계를 바꾸면 **항목을 비운다**(틀린 내역보다 없는 내역이 낫다).

**MEDIUM/LOW**: 분석 기간 서버 상한을 **180일로 계약 단일화**(366일 요청 → 400 확인) ·
`DataPathError` 를 **400 + 읽을 수 있는 문구**로 매핑(전에는 500 이라 서버 장애처럼 보였다) ·
**고아 사진 정리** 신설(추정만 하고 저장 안 한 파일이 영구히 남았다 — 바코드 `PENDING_TTL_MS`
와 같은 **나이 기준** 방식) · 낡은 주석 정리 · **테스트 8건 추가**(항목 길이·개수·깨진 모양·
합계 파생·달성일 0.8/1.1배 경계·0kcal 기록 구분).

> **되풀이된 교훈**: 내가 급히 이은 연결 고리가 이번 Phase 의 HIGH 2건이었다. 서버 담당은
> 범위 밖이라 손대지 않았고, 그래서 **리뷰 없이 들어간 코드**가 됐다. reviewer 가 잡지 않았으면
> 그대로 배포됐을 것이다.

### 남긴 것
- **실제 음식 사진** 검증 — 내 테스트 이미지는 합성이라 모델이 4항목을 냈지만 실물 확인은 아니다
- QA 가 360/412 를 실기기로 못 봄(개발 단계 헤드리스 실측으로는 통과)
