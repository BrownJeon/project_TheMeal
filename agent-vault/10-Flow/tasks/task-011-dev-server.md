---
task_id: task-011-dev-server
title: "Phase 6 서버측 — 분석 집계·영양 리포트·영양 검색·사진 추정"
status: done
role: developer
parent: task-011-phase6-analysis
tags:
  - type/note
  - domain/analysis
aliases:
  - Phase6 서버
created: 2026-09-13
updated: 2026-09-13
---

# Phase 6 서버측 구현 기록

지시서: [[task-011-phase6-analysis]] — API 계약 전문과 설계 판단 4건은 거기가 출처다.
화면(React)은 다른 developer 들이 맡는다. 여기는 `src/lib/analysis/**` · 프롬프트 2 · 라우트 4 · 계약(`src/types/api.ts`)만 다뤘다.

## 1. 만든 파일과 역할

| 파일 | 역할 |
|------|------|
| `src/types/api.ts` (추가) | Phase 6 계약 — `AnalysisDto`·`NutrientReport*`·`NutritionLookup*`·`Photo*` + `KDRI_MACRO_RANGE`·`MACRO_VERDICT_LABEL`·`ANALYSIS_DEFAULT_DAYS` |
| `src/lib/analysis/period.ts` | 기간 파싱(`?from&to` / body 공용)·**기간 키**·날짜 나열. 순수 |
| `src/lib/analysis/kdri.ts` | 탄단지 **결정적 판정**(판단 ③) + 열량 기여 비율. 순수 |
| `src/lib/analysis/aggregate.ts` | 칼로리·매크로·식재료·지출 집계. **순수**(DB 슬라이스만 받는다) |
| `src/lib/analysis/service.ts` | `getAnalysis()` — Prisma 읽기 + 위 순수 함수 조립. `sweepExpired` 를 먼저 탄다 |
| `src/lib/analysis/http.ts` | 오류→HTTP 매핑. **Claude CLI 인증 만료를 503 + 전용 문구로** 가른다 |
| `src/lib/analysis/report.ts` | `NutrientReport` 캐시 읽기/쓰기 + LLM 호출 |
| `src/lib/analysis/lookup.ts` | 영양 웹검색 + `NutritionCache` |
| `src/lib/analysis/photo.ts` | 사진 저장·비전 추정·1단위당 환산 + `assertOwnedPhotoPath` |
| `src/lib/ai/prompts/nutrientReport.ts` | 리포트 JSON 계약(텍스트 LLM) |
| `src/lib/ai/prompts/photoCalorie.ts` | 사진 추정 + **영양 웹검색** 두 계약 |
| `src/app/api/analysis/route.ts` | `GET` — 분석 전부 |
| `src/app/api/analysis/nutrient-report/route.ts` | `GET`(저장본만) · `POST`(쓰기) |
| `src/app/api/nutrition/lookup/route.ts` | `POST` |
| `src/app/api/meals/photo/route.ts` | `POST`(multipart) |
| `src/lib/analysis/__tests__/analysis.test.ts` | 신규 32 케이스 |
| `src/lib/ai/__tests__/aiContracts.test.ts` (추가) | Phase 6 프롬프트 계약 11 케이스 |

## 2. 계약에서 벗어난 부분과 이유

1. **`GET /api/analysis/nutrient-report` 를 신설했다**(계약에는 `POST` 만 있었다).
   §7-6-1 의 *"자동으로 돌지 않는다"* 를 지키려면 **읽기와 쓰기가 갈라져야** 한다. 하나였다면
   화면이 기간 칩을 누를 때마다 `POST` 를 불러야 하고, 그 순간 "여는 것만으로 LLM 이 도는"
   상태가 된다. 응답은 `NutrientReportReadDto { report: NutrientReportDto | null, logCount }`.
2. **영양 웹검색 프롬프트를 `photoCalorie.ts` 안에 뒀다**(별도 `nutritionLookup.ts` 를 만들지
   않았다). 내 담당 파일 목록 밖에 새 파일을 만들지 않으려던 것이 1차 이유이고, 둘이 **같은
   규칙 하나**(응답은 `amount` 기준이고 화면은 1단위당으로 환산한다)를 공유해 실제로 같은
   시트에서 이어 쓰이는 것이 2차 이유다. `recommendCards.ts` 가 두 프롬프트를 한 파일에 둔
   것과 같은 모양이다.
3. **사진 항목의 `unit` 을 닫힌 enum 으로 잡지 않았다.** `recommendCards` 는 닫았지만 거기서는
   단위가 어긋나면 **재고 대조에서 조용히 빠지는** 대가가 있었다. 사진 항목은 `MealLog.items`
   (자유 JSON)로만 가고 재고 매칭을 타지 않는다. 반대로 닫으면 `공기` 하나 때문에 ajv 가 막고
   재시도도 실패하면 **추정 전체가 0개**가 된다. 목록은 지시문으로 강하게 권한다.
4. **`periodKey` 는 `YYYY-MM-DD_YYYY-MM-DD` 하나만 쓴다.** schema.prisma 주석이 예로 든
   `2026-09`·`2026-W37` 축약은 쓰지 않았다 — `이번 달` 은 1일~**오늘**이라 달이 끝나기 전에는
   같은 키가 매일 다른 구간을 가리키고, 그러면 `stale` 배지가 거짓말을 한다.
5. **뒤집힌 기간(`from > to`)을 400 이 아니라 뒤집어 받는다.** 데모의 기간 지정 입력이 그렇게
   동작한다(`t<f ? {from:t,to:f}`). 두 칸짜리 날짜 입력에서 순서를 바꿔 찍는 것은 오류가 아니다.
6. **평균·최고·최저는 기록이 있는 날만 본다**(데모 `rec=days.filter(x=>x.has)`). `daily` 배열만
   빈 날을 0 으로 채운다. 둘을 같은 모수로 하면 하루라도 건너뛴 순간 최저가 영원히 0 이다.
7. **식재료 타일은 선택 기간 기준**이다. 데모(`renderAnalysisInv`)는 기간 칩과 무관하게 항상
   `이번 달` 을 보는데, 그건 데모의 단순화로 보고 **계약과 완료 기준 ①**("기간을 바꾸면 식재료도
   함께 움직인다")을 따랐다. → Leader 확인 바람.
8. **`유통기한 임박` 만은 기간이 아니라 "지금" 상태**다(§7-6-3 (3) "D-3 이내 품목"). 과거 기간을
   보고 있어도 임박은 오늘 냉장고의 사실이다.

## 3. ⛔ Leader 확인 필요 — 사진을 기록으로 잇는 고리가 없다

`src/types/api.ts` 맨 아래에도 같은 내용을 주석으로 남겼다.

1. **`MealLogInput` 에 `photoPath`·`items` 가 없고 `POST /api/meals` 도 받지 않는다.** 판단 ④ 의
   "저장을 누를 때 `MealLog.photoPath` 로 연결한다"가 성립하려면 `src/app/api/meals/route.ts` 와
   `src/lib/meals/day.ts` 가 두 필드를 받아야 하는데 **둘 다 이번 task 의 서버 담당 범위 밖**이다.
   받지도 않는 필드를 계약에 적으면 화면이 보내고 조용히 버려지므로 **계약에 넣지 않았다.**
   경로 소유자 검사는 만들어 뒀다 — `lib/analysis/photo.ts` 의 `assertOwnedPhotoPath(userId, path)`.
2. **저장된 사진을 다시 보여줄 경로가 없다.** `photoPath` 는 DATA_ROOT 상대 경로라 `<img src>` 에
   그대로 못 쓴다. 추정 시트는 방금 찍은 파일을 `URL.createObjectURL` 로 보여주면 되지만, 지난
   기록의 사진을 보려면 `GET /api/meals/:id/photo` 류가 필요하다(`serveStoredFile` + 소유자 검사,
   `api/profile/avatar` 와 같은 모양).
3. **`_vision-probe.mts` 가 미러 루트(`~/.node-local/themeal/`)에 남아 있다**(Leader 의 CLI 탐침으로
   보인다). NFS 소스에는 없지만 `npm run lint` 가 미러 전체를 훑어 **`no-explicit-any` 2건으로 실패**
   한다. 내 파일이 아니라 손대지 않았다 — `src` 만 훑으면 0 error 다.

## 4. 프롬프트가 요구하는 JSON

### `nutrientReport` (home-m4-api, `qwen2.5:14b-instruct`)
```json
{ "summary": "≤300자 한 줄 요약",
  "findings": ["≤200자", "… 1~5개"],
  "advice":   ["구체적인 음식 이름을 든 제안 1~5개"],
  "basis":    ["그렇게 말한 근거 1~5개"] }
```
- **탄단지 판정은 프롬프트에 넣어 주고 "다시 판정하지 마라"고 못박는다**(판단 ③). 코드 판정과
  모델 문장이 서로를 반박하지 않게 하는 유일한 방법이다.
- `extraCheck` = **문장마다 한글이 있는가**(`hasHangul`). [[koreanName]] 과 같은 이유로, 다만
  대상이 이름이 아니라 문장이라 `checkKoreanNames` 대신 같은 판정 규칙을 직접 걸었다.
- 식사 이름은 `sealUntrusted` 로 봉인. 프롬프트에 싣는 식사는 **최신 120줄**까지(기간이 366일까지
  열려 있어 상한이 없으면 프롬프트가 수만 자가 되고 예산이 프롬프트 길이에 비례한다).

### `photoCalorie` (Claude CLI 비전)
```json
{ "items": [ { "name": "쌀밥", "amount": 210, "unit": "g",
               "calories": 310, "carbG": 74, "proteinG": 5.4, "fatG": 0.6 } ] }
```
값은 **`amount` 기준**이고 서버가 `perUnit = 값 / amount`(소수 4자리)로 환산해 내보낸다.

### `nutritionLookup` (Claude CLI WebSearch)
```json
{ "found": true, "name": "김치찌개", "amount": 400, "unit": "g",
  "calories": 243, "carbG": 11.9, "proteinG": 15.1, "fatG": 11.9, "source": "필라이즈" }
```
`found:false` 는 정상 결과다(라우트가 **404**). `found:true` 인데 `source` 가 없으면 `extraCheck` 가 되받는다.

## 5. 테스트로 고정한 케이스 (신규 43, 전체 492/492)

**`src/lib/analysis/__tests__/analysis.test.ts` (32)** — 전부 DB 없이 돈다.
- **폐기율에서 `revertedAt` 제외**: 되돌린 폐기가 건수·폐기율·**사유 분포 셋 다**에서 빠진다.
  되돌리기 전 `0.5` → 후 `0` 으로 **왕복까지** 고정했다(안 빼면 되돌려도 숫자가 안 내려온다).
  분모 0이면 `null`(0 이 아니다). 사유가 비어 있는 폐기는 `OTHER` 로 세어 **사유 합 = 폐기 건수**.
- **KDRI 경계값**: 54→LOW / **55→OK** / **65→OK** / 66→HIGH, 단백질 7·20, 지방 15·30 모두 포함.
  비율은 **열량 기여**로 내고 합이 정확히 100(지방이 나머지를 받는다). 전부 0이면 셋 다 0 —
  데모의 `sum||1` 을 따르면 아무것도 안 먹은 기간이 "지방 100%"가 된다.
- **빈 날 채우기**: 기간의 모든 날짜가 `daily` 에 있고 오늘만 `today:true`.
- **평균·최고·최저는 기록 있는 날만**: 4일 중 이틀 기록(1000·2000) → avg 1500 · **min 1000**.
  0kcal 로 남긴 기록은 센다(기준은 칼로리가 아니라 기록의 존재).
- **지출**: 7건이면 `count=7`·`total=7000`(5건으로 자르지 않는다) · 안 산 품목과 금액 미입력 제외 ·
  `itemCount` 는 금액과 같은 모수.
- **리포트 `stale`**: 증감이 아니라 **다름**(12→13 도, 12→11 도 stale). 깨진 저장본은 던지지 않고 `null`.
- **사진**: `perUnit` 소수 4자리(0.3524 — 1자리로 접으면 210g 곱할 때 10% 틀어진다) · 합계는
  `perUnit × amount` 로 다시 만든다 · `amount<=0`·빈 이름 항목은 버린다.
- **사진 경로 소유자 검사**: 자기 `photos` 아래만 통과, 남의 사진·같은 트리의 `cookies`·`../`·
  절대경로 전부 거부.
- **비전 provider 주입**(`setVisionProvider`): 저장 경로 모양(`users/<id>/photos/meal-<16hex>.jpg`) ·
  파일명이 업로드 이름이 아니라 **앞머리 바이트 판정**을 따르는가 · 프롬프트 인젝션 가드 ·
  **실패하면 방금 저장한 사진을 지우는가** · HEIC 안내.

**`aiContracts.test.ts` 추가 (11)** — system 선행·JSON-only·스키마 적재, "다시 판정하지 마라",
음식 이름 봉인, 비한국어 되받기, `found:false` 는 통과 / 출처 없는 `found:true` 는 되받기 등.

## 6. 실제로 돌려 확인한 것 / 확인 못 한 것

### ✅ 확인함 — 실 LLM(home-m4-api) + 실 DB
임시 사용자(`probe-phase6-analysis`)를 만들어 전 구간을 돌리고 **전부 지웠다**(`purged`).

| 확인 | 결과 |
|------|------|
| `getAnalysis` 실 DB | 10일 기간에 기록 2일(1200·800) → `daily` 10칸·비어있는 8일 0 · avg 1000 · **min 800** · logCount 3 |
| 폐기율 `revertedAt` 제외 (실 DB) | 폐기 2건 중 1건 되돌림 → `discarded:1` · `discardRate:0.5` · 사유 `EXPIRED 1` 만 |
| 기간 경계 (실 DB) | 기간 밖 폐기(9/11)·기간 밖 완료 장보기(9/20, 5만원)가 **둘 다 안 들어왔다** |
| 지출 (실 DB) | 체크 2건 8,100원 · 체크 안 한 9,999원 제외 · `itemCount:2` |
| 리포트 실호출 | **19.6초 / 15.1초 / 11.3초**(3회, 전부 `attempts=1` — 재시도 없음), 한국어·스키마 정상 |
| 리포트 캐시 | 같은 기간 재호출 **373ms**(LLM 안 탄다) · 내용·`createdAt` 동일 |
| `stale` 왕복 | 기록 1건 추가 → `GET` 이 `stale:true`(저장 3 / 현재 4) · **`force` 없으면 다시 쓰지 않는다** |
| `force:true` | 새로 써서 `logCount:4`·`createdAt` 갱신 · `NutrientReport` 행은 **1개**(멱등 upsert) |
| 프로필 없는 사용자 | `target:null` · `achievePct:null`(0% 로 찍지 않는다) |

### ⛔ 확인 못 함
- **`POST /api/meals/photo` · `POST /api/nutrition/lookup` 실호출** — Claude CLI 구독 OAuth 세션
  만료(`Failed to authenticate: OAuth session expired and could not be refreshed`). `claudeCli.ts`
  가 `ANTHROPIC_API_KEY` 를 지워 폴백이 없다. **provider 주입 단위 테스트로만** 계약을 고정했다.
  재인증 후 확인할 것: ① 모델이 `PHOTO_CALORIE_SCHEMA`·`NUTRITION_LOOKUP_SCHEMA` 를 지키는가
  ② 실제 소요 시간(설계안 §8 의 `10~30초` 추정은 Phase 5 전례상 믿을 수 없다) ③ 사진 속 글자
  인젝션이 실제로 막히는가.
- **HTTP 계층**(401/404/400 응답, 멀티파트 업로드) — `npm run build`·`pm2` 가 금지돼 있어 라우트를
  띄워 보지 못했다. pm2 로 도는 것은 **이 코드가 없는 옛 빌드**다. Leader 통합 빌드 후 QA 몫.
- **화면 연동** — 담당이 다르다.

## 7. 화면 담당들이 알아야 할 것

1. **타임아웃을 서버보다 짧게 잡지 마라.** Phase 5 에서 화면 60초 / 서버 180초 불일치로 서버
   안내가 도달하지 못했다. 서버 상한: 리포트 **180초**(콜드 스타트 147초를 삼키는 값) · 사진
   **120초**(재시도 포함 최악 240초) · 영양 검색 **90초**(최악 180초). 전부 경과 초와 **취소**를 보여 줄 것.
2. **실측 소요**: 리포트 11~20초(예열 상태). 캐시 히트는 0.4초. 사진·영양 검색은 **미측정**.
3. **`GET /api/analysis` 는 LLM 을 안 탄다** — 기간 칩을 눌러 댈 때마다 불러도 된다.
   리포트는 `GET .../nutrient-report` 로 저장본만 읽고, **`POST` 는 사용자가 버튼을 누를 때만.**
4. **오류 문구는 서버가 정한다.** 봉투 `message` 를 그대로 띄워라.
   - `503` = **AI 도구 로그인 만료**. 문구: *"AI 이미지·웹검색 도구의 로그인이 만료돼 지금은 쓸 수
     없습니다. 관리자 재인증이 필요합니다 — 그동안 영양값은 직접 입력해 주세요."*
     → **재시도 버튼을 걸지 마라.** 다시 눌러도 안 되는 일이다.
   - `404`(영양 검색) = **찾지 못함**. 오류로 처리하지 말고 **입력값을 그대로 두고** 안내만 띄운다.
   - `400`(리포트) = 그 기간에 기록이 없음. `504` = 시간 초과(조건을 좁혀 재시도). `502` = AI 게이트웨이.
5. **`discardRate` 는 0~1 비율이다**(퍼센트 아님). `formatDiscardRate()` 를 써라 — 그대로 찍으면
   `32%` 가 `0.32%` 로 나간다.
6. **지출 목록은 전부 온다.** 5건씩 끊는 것·기간 변경 시 첫 쪽으로·쪽수가 줄면 당기는 것은 화면 몫.
   **합계·건수는 절대 다시 계산하지 마라**(서버 값이 기간 전체 기준이다).
7. **지출 상세 시트(S12b)의 품목·단가는 `GET /api/shopping/:id`** 로 따로 연다. `AnalysisDto` 에는
   품목이 없다(목록이 커지는 것을 막으려 계약이 그렇게 잡혀 있다).
8. **`macros` 가 전부 0이면 도넛 대신 `—`.** 그때 `verdict` 는 전부 `LOW` 로 오는데(0%는 실제로
   범위 아래다) 그걸 "부족"으로 표시하면 안 먹은 기간이 식습관 문제처럼 보인다. `logCount === 0`
   과 `carbG+proteinG+fatG === 0` 두 가지로 갈라라.
9. **`avg`·`max`·`min` 은 기록이 있는 날만의 값**이다. `logCount === 0` 이면 셋 다 0 이므로 `—` 를 띄운다.
10. **`KDRI_MACRO_RANGE`·`MACRO_VERDICT_LABEL` 을 계약에서 가져다 써라.** 범례에 `55–65%` 를 손으로
    적으면 서버 판정과 갈라진다.
11. 사진 추정 결과는 **아직 기록이 아니다.** 저장 버튼을 눌러야 `MealLog` 가 된다 — 그런데 그
    저장 경로가 아직 없다(위 §3). 화면 담당은 이 부분을 Leader 결정 전까지 열어 두는 편이 좋다.

## 8. 트러블슈팅 (재발 가능)

- **`withDataRoot` 동기 fixture 로 비동기 테스트를 감싸면 `finally` 가 먼저 돈다.** 임시 디렉터리가
  지워진 뒤에 파일을 확인하게 돼 `ENOENT` 로 실패한다. `withDataRootAsync` 를 따로 뒀다.
- **Prisma `Json` 컬럼에 인터페이스 타입을 그대로 넣으면 `TS2322`** (인덱스 시그니처 없음).
  `as unknown as Prisma.InputJsonValue` — `recipes/service.ts` 와 같은 처리.
- **`VisionProvider.analyzeImages` 는 제네릭**이다. 테스트 가짜 구현도 `<T = unknown>` 서명을
  따라야 `tsc` 가 통과한다(고정 객체를 돌려주면 "T 로 인스턴스화될 수 있다" 오류).
- **미러에서 `.env` 가 필요한 단발 스크립트는 `node --env-file=.env --import tsx <파일>`.**
  `tsx` 만으로는 `DATA_ROOT`·`AI_API_*` 가 비어 엉뚱한 오류가 난다.
- **`npm run lint` 는 미러 루트 전체를 훑는다** — NFS 소스에 없는 잔재 파일(`_vision-probe.mts`)이
  lint 를 실패시킨다. 단발 탐침 스크립트는 쓰고 나면 반드시 지울 것(내가 만든 3개는 지웠다).
- **모델이 `basis` 에 숫자를 지어냈다**(유제품이 없는 기록에 "10일 중 2회 등장"). 프롬프트에
  *"숫자를 지어내지 마라"* 가 이미 있었는데도 어겼다 — **"0회면 0회라고 쓴다 / 그 이름이 실제로
  적힌 줄이 있어야 한다"** 로 구체화하니 3회 연속 `0회` 로 올바르게 답했다. 지시는 추상적일수록
  안 지켜진다([[koreanName]] 과 같은 교훈). 다만 **완전히 막은 것은 아니다** — 리포트는 자문이고
  화면이 추정임을 밝히는 것이 최종 방어선이다.
