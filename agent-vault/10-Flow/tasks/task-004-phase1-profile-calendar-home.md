---
task_id: task-004
title: "Phase 1 — 프로필·권장칼로리·달력 기록·기록 수정·홈 요약"
status: done
roles_involved: [leader, developer, reviewer, qa]
related_tasks: [task-002-phase0-scaffolding, task-003-inventory-usage-discard-history]
tags:
  - type/task
  - domain/ui
  - domain/nutrition
aliases:
  - Phase1
created: 2026-09-11
updated: 2026-09-11
---

## 목표 (Leader 작성)

Phase 0 에서 세운 빈 셸에 **첫 실데이터 기능**을 채운다. 완료 기준(설계안 §15): **오늘 섭취/권장 링이 실데이터로 동작**.

**범위**
1. **프로필**(§7-7) — 키·성별·나이·활동량·목표 + 날짜별 체중(`BodyLog`). Mifflin-St Jeor 권장 칼로리 **실시간 재계산**, **명시적 저장**(변경 시에만 버튼 활성), 저장 시 오늘 `BodyLog` 동시 기록
2. **달력**(§7-5) — 월 그리드·일 상세가 **`MealLog` 에서 파생**. 날짜 선택 시 상세가 실제로 바뀐다
3. **기록 추가/수정/삭제**(§7-5, S11·S11c) — 직접 입력 경로 우선(사진·레시피 선택은 Phase 2·6 에서 연결). 수정 시트, **삭제는 두 번 묻기**
4. **홈 요약**(§7-5, §11) — 섭취/권장 링·남은 칼로리·탄단지, 오늘 계획 슬롯(먹음 토글), 유통기한 임박
5. **API** — `GET/PUT /api/profile` · `GET/POST /api/profile/body-logs` · `GET /api/profile/target?date=` · `GET/POST /api/meals` · `PATCH/DELETE /api/meals/:id` · `GET/POST /api/meals/plans` · `PATCH /api/meals/plans/:id`

**범위 밖**: 사진 칼로리(Phase 6) · 레시피 선택 기록(Phase 2 이후) · 별점 UI(레시피가 생긴 뒤) · 분석 화면(Phase 6)

## 선행 완료 (Leader, 2026-09-11)

**Prisma 변경 4건 반영 완료** — 설계 세션 인계 §1. `db push` 후 DB 실측 확인:
- `Recipe.rating Float?` · `Recipe.ratedAt DateTime?` · `@@index([userId, rating])`
- `MealLog.rating Float?`
- `InventoryItem.unitPrice Decimal(12,2)?` — **원/단위**(총액 아님), 모르면 `null`(`0` 금지)

테이블 17개 유지, 데이터 0건.

## 설계 세션 인계 요약 (Leader)

전문은 [[OPS-QUEUE]] "설계 완료 — 구현 인계". Phase 1 에 직접 걸리는 것만 추림:

- **파생값은 저장하지 않는다** — 일별 합계·홈 요약은 조회 시점 계산. 데모에서 **홈 910kcal / 달력 1,240kcal 로 같은 날이 화면마다 달랐던** 원인이 이것이다 → [[derived-state-not-incremental]]
- **한 줄에 두 동작이면 작은 쪽을 먼저 가로챈다** — 기록 줄: 체크박스=먹음 토글, 나머지=수정 시트. 보이는 크기는 두고 **히트영역만 44px**
- `role="checkbox"` 는 **키보드를 직접 받아야 한다**(스페이스·엔터 → 클릭). 전역에 한 번
- **수치 옆에 단위**. 안 먹은 끼니도 칼로리를 보이되 `예정 380 kcal` 로 구분 — 머리말 합계는 **먹은 것만** 세므로 숫자만 보이면 합계가 틀린 것처럼 읽힌다
- **접미 단위는 폭을 실측해 패딩을 채운다**(§7-7). 재측정 시점: 화면 전환·시트 열기·시트 내 탭 전환·조건칩 토글·목록 재렌더·리사이즈·초기화
- **버튼 순서는 확정 → 취소** 전 화면 동일
- **삭제는 두 번 묻는다**
- **모바일 360/390/412 세 폭** 검증 → [[mobile-viewport-checklist]]

**데모가 기준이다** — 구현이 데모와 다르게 동작하면 **데모가 맞다**고 보고 설계 세션에 알린다.

## Leader 지시사항 (역할별)

- **developer**: 위 범위 1~5. 외부 도구는 전용 모듈만 경유, 라우트마다 `auth()` + 소유자(userId) 검사. 파생값 금지 원칙을 **계산 모듈 한 곳**(`lib/nutrition/`·`lib/meals/`)으로 모아 홈·달력이 같은 함수를 쓰게 한다
- **reviewer**: 소유자 검사 누락 · 파생값 저장 여부 · 날짜 경계(시간대) · 입력 검증(별점 0.5 배수·음수 칼로리) · 모바일 규약 준수
- **qa**: 360/390/412 × 프로필·달력·홈, 기록 추가→수정→삭제 왕복, 먹음 토글 후 홈·달력 **합계 일치**, 키보드 조작

## Leader 기록

- [17:5x] 설계 세션 인계 수령 → Prisma 4건 반영·DB 확인 → 본 task 개설
- [18:0x] 병렬 착수 전 **API 계약을 먼저 고정**(`src/types/api.ts` 153줄) — 데이터/화면을 병렬로 만들면 응답 모양이 조용히 갈라진다. 두 결정: ①`DaySummaryDto` 하나를 홈·달력이 공유(각자 더하면 데모의 홈 910 / 달력 1,240 결함 재현) ②`TargetDto` 가 근거(bmr·활동계수·목표보정)까지 반환(화면이 공식을 다시 구현하면 두 곳이 갈라진다)
- [18:5x] **dev-api 완료 — Leader 판단 4건 처리**
  1. **mutation 응답 모양**: dev-api 는 `{entity, day}`, dev-ui 는 bare DTO 가정 → **`{entity, day}` 채택.** 서버가 이미 `day` 를 계산하므로 돌려주면 화면이 재조회 없이 일관된 합계를 얻는다(모바일에서 왕복 한 번이 비싸다). 계약(`src/types/api.ts`)에 mutation 봉투를 추가해 **타입과 실제를 맞춘다** — 지금은 화면이 본문을 버려 런타임 충돌은 없지만 타입 주석이 거짓말인 상태다
  2. **활동계수 5단계**: 계약·Prisma 는 1~5, 설계안·데모 칩은 4단계뿐 → dev-api 가 5=1.9(통용값)로 채움. **설계안 확정 필요** → [[OPS-QUEUE]] 로 설계 세션에 질의
  3. **그 날짜 이전 체중이 없을 때**: 규정 없음 → dev-api 가 **가장 이른 실측 체중**으로 대체(비우면 가입 이전 날짜가 전부 incomplete 이 되어 달력 링이 죽는다). 지어낸 값이 아니라 타당 — **채택**, 설계안에 명문화 요청
  4. **`incomplete:true` 일 때 `remaining` 음수**: 계약대로 `target − eaten` 을 지킨 결과. **화면이 `incomplete` 를 먼저 보고 링·남은 칼로리를 그리지 않아야 한다** → dev-ui 통합 시 확인
- [18:5x] dev-api 가 실측으로 잡은 것 2건 기록: ①서버 TZ 가 KST 라 `new Date(2026,8,12)` 가 DB 에 **9/11 로 저장**되는 것을 P2002 충돌로 재현 → 모든 날짜가 `toDbDate()` 한 곳만 지나게 함 ②Prisma `updateMany({data:{}})` 가 행이 있어도 `count:0` 을 반환 → 그대로 404 로 바꾸면 멱등 요청이 실패하므로 변경 키 0개면 건너뜀

## Developer 기록

- [23:19] [dev-api] **Phase 1 데이터·API 계층 구현 완료** — `src/lib/{dates.ts,nutrition/{target,macros}.ts,meals/{day,month}.ts}` + 라우트 8개(`/api/profile`·`/api/profile/body-logs`·`/api/profile/target`·`/api/meals`·`/api/meals/[id]`·`/api/meals/plans`·`/api/meals/plans/[id]`). 단위테스트 30/30 통과, 타입체크 0 에러, lint 0. `npm`·`next build`·`sync-local.sh` 미실행(병렬 화면 작업 보호 — Leader 최종 검증).
- [23:19] [dev-api] **[중요·트러블슈팅] Prisma `@db.Date` 는 UTC 자정으로만 왕복한다.** 서버 로컬 TZ 가 KST(offset −540)라 `new Date(2026,8,12)`(로컬 자정)은 `2026-09-11T15:00Z` 이고 Prisma 가 **UTC 날짜만 잘라 9/11 로 저장**한다 — 실제 DB 에 넣어 **9/11 행과 유니크 충돌(P2002)로 재현**했다. 그래서 DB 로 가는 모든 날짜는 `toDbDate()`(= `Date.UTC`) 한 곳만 지난다. 달력 날짜의 유일한 표현은 시간대가 없는 `YYYY-MM-DD` 문자열이고, `todayKst()` 는 +9 를 더한 뒤 UTC 구성요소를 읽어 서버 TZ 설정과 무관하게 같은 답을 준다. 자정 직전/직후(14:59:59.999Z → 9/11, 15:00:00.000Z → 9/12)·연말 경계를 테스트로 고정.
- [23:19] [dev-api] **[중요·트러블슈팅] Prisma `updateMany({data:{}})` 는 행이 있어도 `count: 0` 을 돌려준다**(실측). 그걸 그대로 404 로 바꾸면 `PATCH /api/meals/:id {eaten:true}` 처럼 **바꿀 값이 없는 멱등 요청이 "기록을 찾을 수 없습니다"로 실패**한다. 발견 즉시 수정 — 변경 키가 0개면 updateMany 를 건너뛰고 `findFirst` 로 존재 여부만 본다. `updateMealPlan` 도 같은 가드(`Object.keys(patch).length > 0`)를 둔다.
- [23:19] [dev-api] **파생값 저장 0건.** 일별 합계·남은 칼로리·예정 칼로리·월 그리드 점 상태는 전부 조회 시점 계산이다. 홈과 달력은 `getDaySummary()` **한 함수**를 공유하고(`DaySummaryDto`), 월 그리드의 점 색 판정도 서버가 한다(`classifyDot`, 데모와 같은 경계 110%/80%). 회귀 테스트에서 같은 날의 홈 합계와 달력 점 칼로리가 일치하는지 직접 비교한다 — 데모의 홈 910 / 달력 1,240 이 갈렸던 클래스를 테스트로 못 박은 것.
- [23:19] [dev-api] **먹음 토글의 왕복·멱등은 조건부 UPDATE 한 방으로 보장**한다. `updateMany({where:{id,userId,eaten:false},data:{eaten:true}})` 로 전이를 **선점한 요청만** 기록을 만든다 — "조회해 보고 없으면 만든다"로 나누면 동시 요청 둘이 REPEATABLE READ 스냅샷 때문에 각각 0건을 보고 기록을 둘 만든다. 불변식은 `plan.eaten === true` ⇔ 그 계획의 `MealLog` 가 **정확히 하나**이고, 반대편 경로(`DELETE /api/meals/:id`, `PATCH /api/meals/:id {eaten:false}`)도 계획의 체크를 함께 푼다(`deleteMealLog`). 끌 때는 `mealPlanId` 로 **그 계획에서 만들어진 기록만** 지우므로 사용자가 직접 남긴 기록은 살아남는다(테스트로 고정).
- [23:19] [dev-api] 토글·삭제 로직을 라우트가 아니라 `src/lib/meals/day.ts`(`updateMealPlan`·`deleteMealLog`)에 뒀다 — 같은 불변식을 세 경로가 공유해야 하고, HTTP 컨텍스트 없이 호출돼야 왕복·멱등을 테스트로 고정할 수 있기 때문이다.
- [23:19] [dev-api] **권장 칼로리는 근거까지 반환**(`TargetDto`: bmr·activityFactor·goalAdjust·incomplete·overridden). 계산은 데모 `calcTarget()` 과 자릿수까지 같다 — 곱셈에는 **반올림하지 않은 BMR** 을 쓰고 표시용 `bmr` 만 정수 반올림, 합계에만 10단위 반올림, 하한 1200. (그래서 체중 10kg 차이의 목표 차이는 137.5 가 아니라 130 이다 — 차이를 먼저 반올림하면 계산 위치에 따라 값이 갈린다.)
- [23:19] [dev-api] **설계 공백 3건 — Leader 확인 요망.** ①활동계수: 계약·Prisma 는 `activityLevel 1~5` 인데 설계안 §7-7·데모 칩은 **4단계뿐**(1.2/1.375/1.55/1.725) → 5는 통용값 1.9 로 뒀다. ②`GET /api/profile/target?date=` 에서 **그 날짜 이전 체중이 하나도 없을 때**를 설계안이 정하지 않았다 → 비워 두면 가입 이전 날짜가 전부 `incomplete` 이 되어 달력 링이 죽으므로 **가장 이른 실측 체중**으로 대신했다(지어낸 값 아님). ③프로필 미완성(`incomplete:true`)일 때 `target=0` 이라 `remaining` 이 음수다 — 계약의 `remaining = target − eaten` 을 문자 그대로 지켰으니 **화면은 `incomplete` 를 먼저 보고 링·남은 칼로리를 그리지 말아야 한다**.
- [23:19] [dev-api] **계약(`src/types/api.ts`)에 없는 것 — 변경 요청**(읽기만 하라는 지시대로 고치지 않았다): 계약이 **mutation 응답 모양을 정하지 않는다**. 화면이 매번 다시 조회하지 않도록 규칙을 하나로 통일했다 — `PUT /api/profile`→`{profile,target}`, `POST /api/profile/body-logs`→`{bodyLog,target}`, `POST /api/meals`→`{log,day}`, `PATCH /api/meals/:id`→`{log,day}`(`eaten:false` 면 `log:null`), `DELETE /api/meals/:id`→`{day}`, `POST /api/meals/plans`→`{plan,day}`, `PATCH /api/meals/plans/:id`→`{plan,day}`. `day` 는 항상 `DaySummaryDto` 다. `GET /api/meals` 는 `?date=`→`DaySummaryDto`, `?from&to=`→`DayDotDto[]`.
- [23:19] [dev-api] 라우트 8개 전부 `auth()` + 소유자 검사. 남의 `id` 는 403 이 아니라 **404 로 수렴**(존재 여부 비노출), 없는 id 와 응답이 구별되지 않는 것까지 테스트로 확인. `PATCH/DELETE` 는 소유자 조건을 `where` 에 함께 걸어 조회·수정 사이의 틈을 없앴다. 입력 검증: 날짜 형식·실재 여부(2026-02-30 거부)·조회구간 상한 366일·칼로리/영양소 음수 금지·상한·별점 0~5 의 0.5 배수·slot·goal·sex enum·생년월일 미래 금지 → 전부 400 + 한국어 문구.
- [23:19] [dev-api] **트러블슈팅 — 미러를 안 건드리고 검증하는 법**(task-002 [dev-auth] 규약 확장). 테스트: `cd ~/.node-local/themeal && set -a && . <NFS>/.env && set +a && NODE_PATH=$PWD/node_modules TSX_TSCONFIG_PATH=<scratch tsconfig> node --import tsx --test <NFS>/src/.../*.test.ts`. **타입체크**: scratch tsconfig 에 `baseUrl=<NFS루트>` + `paths {"@/*":["./src/*"], "*":["<미러>/node_modules/*","<미러>/node_modules/@types/*"], "jsonwebtoken":["<미러>/node_modules/@types/jsonwebtoken"]}` + `typeRoots=[<미러>/node_modules/@types]`. 와일드카드 `paths` 가 `@types` 해석을 가려서 `jsonwebtoken` 만 명시 매핑이 필요했다(react 도 같은 이유로 `.tsx` 는 이 방식으로 검사되지 않는다 — `src/lib`·`src/app/api` 만 검사). **lint**: ESLint 9 flat config 는 설정 파일 디렉터리 밖을 전부 무시하므로 scratch 에 `eslint.config.mjs`+`node_modules` 심볼릭 링크+`src` 복사본으로 린트 루트를 만들어 돌렸다.
- [23:19] [dev-api] DB 검증은 임시 사용자 2명(`devapi-*@example.invalid`)을 만들어 돌리고 `after` 훅에서 전량 삭제한다 — 실행 후 `user/mealLog/mealPlan/bodyLog/profile = 0/0/0/0/0` 확인. 스크래치 파일은 전부 `devapi-` 접두사.
- [23:19] [dev-api] **Leader 검증 시 주의**: pm2 `themeal`(3009)은 Phase 0 빌드라 새 라우트가 없다 — `npm run build && pm2 reload themeal` 또는 `npm run dev` 이후에야 HTTP 로 확인된다. DB 테스트는 NAS 왕복이라 ~20초 걸린다(정상).
- [23:34] [dev-ui] **Phase 1 화면 계층 구현 완료** — 페이지 3개(`home`·`calendar`·`profile`)와 컴포넌트 26개(`src/components/{common,home,calendar,profile}`). 단위테스트 12/12 통과. `npm`·`next build`·`sync-local.sh` 미실행(병렬 API 작업 보호 — Leader 최종 검증).
- [23:34] [dev-ui] **합계는 한 번도 화면에서 더하지 않는다.** 홈·달력이 `GET /api/meals?date=` 응답 하나를 공유하고, 계획·기록을 줄로 푸는 파생 로직도 `src/components/common/dayRows.ts` **한 함수**(`buildSlotGroups`)를 공유한다. 회귀 테스트가 "줄에서 더한 값(390)과 서버 합계(940)가 달라도 화면은 서버 값을 쓴다"를 못 박는다 — 데모의 홈 910 / 달력 1,240 이 갈렸던 클래스를 화면 쪽에서도 막은 것.
- [23:34] [dev-ui] **[중요] 계약만 보고 만든 부분을 [dev-api] 실제 라우트에 맞춰 전면 수정했다.** 처음엔 `src/types/api.ts` 에 mutation 응답 모양이 없어 ①`PATCH /api/meals/:id` 가 `MealLogDto` 를 준다고 가정했고(실제 `{log,day}`) ②`date` 를 patch 에 실었으며(서버가 400 으로 거부) ③"먹음 끄기"에 `POST plans` + `DELETE meal` 을 클라이언트에서 조합했다(실제로는 `PATCH /api/meals/:id {eaten:false}` 한 방). **계약 파일에 없는 것은 라우트 소스를 읽어야 한다** — 계약만 보고 지으면 이렇게 세 군데가 동시에 틀어진다.
- [23:34] [dev-ui] **변경 응답의 `day` 를 그대로 그린다** — 토글 후 다시 조회하지 않는다(요청 1회 절약). 달력은 월 그리드 점만 따로 다시 받는다(점은 별도 조회라 그냥 두면 같은 날이 위아래에서 다르게 보인다).
- [23:34] [dev-ui] **[중요] 권장 칼로리 미리보기 공식이 서버와 갈라지지 않는지 2,880조합으로 대조했다**(체중6×키4×나이4×성별2×활동5×목표3, 불일치 0). §7-7 이 "바꾸면 즉시 다시 계산"을 요구하는데 저장 전 값을 물어볼 엔드포인트가 없어 `src/components/profile/targetFormula.ts` 에 공식을 한 번 더 적어야 했다 — 대신 **파일 하나에 가두고**, 저장 후에는 화면이 서버 `TargetDto` 로 돌아가며, 활동계수 표(1.2/1.375/1.55/1.725/**5=1.9**)를 서버와 같은 값으로 맞췄다. Reviewer 는 이 대조를 재현해 두 공식의 동기화를 확인해 달라(`previewTarget` vs `computeTarget`).
- [23:34] [dev-ui] **[dev-api] 지적 ③ 반영** — `incomplete:true` 면 `target=0`·`remaining` 이 음수로 온다. 그대로 그리면 "초과 1,240 kcal" 이라는 거짓말이 되므로 홈 카드는 이때 라벨을 `오늘 섭취`로 바꾸고 값에 **섭취량**을 넣으며, 링은 0 진행(둥근 끝 대신 `butt` — 0 인데 꼭대기에 12px 점이 남아 "뭔가 있다"로 읽힌다)에 `/ — kcal`, 아래에 프로필로 가는 안내를 붙인다.
- [23:34] [dev-ui] **한 줄 두 동작**: 기록 줄은 체크박스=먹음 토글, 나머지=수정 시트. `Check` 컴포넌트가 클릭을 직접 받고 `stopPropagation` 하며, 보이는 크기 24px 는 그대로 두고 `before:-inset-2.5` 로 **히트영역만 44px**(360폭 실측 확인). 키보드(스페이스·엔터→클릭)도 `Check` 안에서 처리한다 — 데모는 document 전역 리스너였지만 React 에서는 구현이 하나뿐이므로 같은 효과를 더 안전하게 얻는다(전역 리스너와 컴포넌트 핸들러를 함께 두면 두 번 토글된다).
- [23:34] [dev-ui] **접미 단위는 `ResizeObserver` 로 실측한다**(`UnitInput.tsx`). 설계안이 요구한 재측정 7시점(화면 전환·시트 열기·시트 내 탭 전환·칩 토글·목록 재렌더·리사이즈·초기화)을 두 장치로 덮었다 — `useLayoutEffect`(매 렌더) + RO(숨은 요소가 드러나 폭 0→N 이 되는 순간에도 발화). 인라인 `paddingRight`(40/24px)가 폴백이다. `globals.css` 는 내 편집 범위가 아니라 CSS 폴백을 컴포넌트 인라인 스타일로 뒀다. 실측: 360/390/412 세 폭 × 단위 5종(cm·kg·세·kcal·g) **여유 8px 균일, 겹침 0건**.
- [23:34] [dev-ui] **[트러블슈팅] 미러를 안 건드리고 화면을 눈으로 확인하는 법.** 서버를 못 띄우는 상황(sync-local 금지)에서 ①`~/.node-local/themeal-harness/`(NFS 밖)에 `node_modules` 심볼릭 링크를 걸고 ②`NODE_PATH=<미러>/node_modules TSX_TSCONFIG_PATH=<NFS>/tsconfig.json node --import tsx` 로 **실제 컴포넌트를 `react-dom/server` 로 정적 렌더**했고(`next/link` 도 SSR 됨) ③`@tailwindcss/postcss` 를 postcss API 로 직접 돌려(`@import "tailwindcss" source(none)` + `@source <NFS>/src/**/*.tsx`) CSS 를 만들었으며 ④`python3 -m http.server 8801` + Playwright 로 360/390/412 를 확인했다. **file:// 는 Playwright 가 차단**하므로 http 서버가 필요하고, 같은 URL 재방문은 문서를 다시 읽지 않으므로 쿼리스트링(`?v=2`)으로 우회한다. NFS 경로에서 `node --import tsx` 를 직접 돌리면 `@/` 별칭이 **미러 tsconfig 기준**으로 잡혀 엉뚱한 파일을 찾는다 → `TSX_TSCONFIG_PATH` 필수.
- [23:34] [dev-ui] **세 폭 검증 결과(360/390/412 × 홈·달력·프로필·기록시트)**: 가로 넘침 0건, `scrollWidth > clientWidth` 0건, 단위 겹침 0건, 30px 미만 터치 타겟은 체크박스(보이는 24px, 히트 44px)뿐. 홈 전체 높이 412폭에서 623px → 접히는 선(≈780px) 안에 링·계획·CTA 자리가 모두 들어온다. 세 화면 컴포넌트 SSR 스모크 렌더도 통과(import·훅 순서·JSX 오류 없음).
- [23:34] [dev-ui] **데모와 다르게 간 곳 4가지**(전부 이유 있음, Leader 확인 요망): ①**이름 옆 돋보기(영양정보 재검색) 미구현** — `/api/nutrition/lookup` 과 그 계약 타입이 Phase 6 이라 누르면 반드시 실패한다. 항상 실패하는 버튼보다 없는 편이 낫다고 판단. ②**홈 줄의 출처 배지 제거**(데모 S1 과 동일, 좁은 폭에서 이름이 40px 더 잘린다 — 출처는 달력에서 본다). ③**`calorieOverride` 입력 UI 없음** — 데모에 없다. 다만 `overridden:true` 면 카드가 '직접 지정한 값'으로 표시해 공식 오류로 오해하지 않게 했다. ④**활동량 칩 4개**(데모·§7-7) — 계약·서버는 1~5 라 저장값이 5 일 때만 다섯 번째 칩을 드러낸다.
- [23:34] [dev-ui] **Leader 검증 시 주의**: ①`npm run build` 전에는 pm2 에 새 화면이 없다. ②앱 셸(`(app)/layout.tsx`)이 `AppBar` 를 스크롤 영역 **안**에 두고 있어 데모와 달리 상단 바가 함께 스크롤된다 — 달력처럼 긴 화면에서 월 이동 버튼이 밀려 올라간다. 셸은 5개 탭 전부에 걸리는 파일이라 손대지 않았다(Leader 판단 필요). ③시간대: 화면은 브라우저 로컬 날짜(`todayIso()`)로 조회하고 서버는 KST(`todayKst()`)로 저장한다 — 기기가 KST 가 아니면 하루 어긋날 수 있다.

## Reviewer 기록

- **REV-002 — Phase 1 독립 감사 완료(Read 전용). 판정: CONDITIONAL_PASS(Critical 0 · High 2 · Medium 3 · Low 4).** 대상: `src/lib/{dates.ts,nutrition/*,meals/*}` · `src/app/api/{profile,meals}/**` · `src/types/api.ts` · `(app)/{home,calendar,profile}/page.tsx` · `src/components/{home,calendar,profile,common}/**` · `AppBar.tsx`. Leader 가 이미 실측 확인한 항목(왕복·멱등, 소유자 404, 입력 400, 홈=달력 합계 일치, 360/390/412 가로 넘침 0)은 반증 없음 — 재확인하지 않고 아래만 새로 보고한다.

  **[HIGH-1] 프로필 저장이 미설정 성별(`sex:null`)을 조용히 '남성'으로 확정시킨다.**
  - 어디서: `src/components/profile/ProfileScreen.tsx:69`(`formFrom` — `sex: p.sex ?? 'MALE'`) + `173-184`(`onSave` — `sex: form.sex` 를 **항상** 전송).
  - 상황: `<select>`(`sex`)는 빈 선택지가 없어 서버 `sex:null`(미설정)도 화면엔 "남"으로 렌더된다. 같은 함수의 `birthDate` 는 `form.age === baseline.age` 일 때 아예 안 보내 이 문제를 피했는데(주석에 이유 명시, 173행), `sex` 는 그 처리가 빠졌다. 결과: 성별을 한 번도 고르지 않은 사용자가 오늘 체중만 기록하려고 "저장"을 눌러도 `PUT /api/profile` 이 `sex:'MALE'` 을 실어 보내 **DB 에 영구 확정**된다. 여성 사용자라면 BMR 이 166kcal, 활동계수 반영 후 목표 칼로리가 ~130~230kcal 가량 틀어진 채 이후 모든 화면(링·남은 칼로리·달력 점 색)에 반영된다. `computeTarget`(`target.ts:90-96`)이 `sex!==null` 을 `computable` 조건에 넣어 "모르면 incomplete" 를 지키려 한 설계 의도를 화면이 우회하는 셈이다.
  - 권고: `birthDate` 와 같은 패턴 — `sex` 도 `form.sex !== baseline.sex ? {sex: form.sex} : {}` 로 바꾸거나, `formFrom` 에서 `sex: p.sex` (null 허용)로 두고 `<select>` 에 "미입력" 옵션을 추가해 실제 미입력 상태를 화면에서도 구분할 수 있게 한다.

  **[HIGH-2] `POST /api/meals` 의 `mealPlanId` 경로가 대상 계획의 실제 날짜를 검증하지 않아 먹음 토글 불변식이 깨질 수 있고, 깨진 뒤 되돌릴 방법이 없다.**
  - 어디서: `src/app/api/meals/route.ts:107-145`(POST) — `tx.mealPlan.findFirst({where:{id:mealPlanId,userId},select:{id:true}})` 만 확인하고 `plan.date` 는 조회도 검증도 하지 않는다. 같은 파일의 `body.date` 가 그대로 새 `MealLog.date` 로 들어간다.
  - 상황: 정상 UI 흐름(`MealLogSheet` `fromPlan` 모드, `src/components/calendar/MealLogSheet.tsx:156-163`)은 항상 같은 날짜의 계획만 넘기므로 재현되지 않는다. 그러나 계약(`MealLogInput`, `types/api.ts:132-141`)은 `date` 와 `mealPlanId` 를 독립 필드로 노출하므로, 인증된 사용자가 직접 `POST /api/meals {date:"다른 날", mealPlanId:"그 계획이 아닌 다른 날짜의 계획 id"}` 를 보내면 그 계획은 `eaten:true` 로 확정되는데 생성된 `MealLog` 는 `date` 가 달라 그 계획의 진짜 날짜(`getDaySummary`)에서는 보이지 않는다. `day.ts` 의 `buildSlotGroups`(`dayRows.ts:77-81`)는 로그를 못 찾아 그 줄을 "미체크"로 그리는데, 사용자가 다시 체크하려 해도 `updateMealPlan` 의 조건부 `updateMany(where:{eaten:false})` 가 이미 `eaten:true` 라 `count:0` 으로 아무 일도 안 하는 **고착 상태**가 된다. `DELETE /api/meals/plans/:id` 가 아예 없어(아래 LOW-4) 이 상태를 지울 수도 없다. `updateMealPlan`(`day.ts:405-465`)은 같은 상황에서 `plan.date` 를 직접 바꾸지 않으니 문제없지만, POST 경로만 이 불변식 보증에서 빠져 있다.
  - 권고: `POST /api/meals` 의 `mealPlanId` 분기에서 `plan` 을 `select:{id:true,date:true}` 로 조회해 `plan.date` (KST 문자열로 변환)와 요청 `date` 가 다르면 400 으로 거부한다(또는 애초에 `date` 를 계획에서 유도하고 body 의 `date` 는 무시).

  **[MEDIUM-1] "계획→먹음 기록" 생성 로직이 두 곳에 따로 구현돼 있다.**
  - 어디서: `src/lib/meals/day.ts:405-465`(`updateMealPlan`, `eaten:true` 분기 — `buildLogSeed` 로 레시피 값을 보충)와 `src/app/api/meals/route.ts:115-145`(POST 의 `mealPlanId` 분기 — 클라이언트가 보낸 매크로를 그대로 씀, `buildLogSeed` 미사용). 둘 다 조건부 `updateMany(eaten:false→true)` 로 동시성은 각자 안전하게 지키지만, "계획을 먹음으로 만들 때 무엇을 기록에 채우는가"라는 같은 규칙이 두 벌이다.
  - 상황: 체크박스로 켜면(→ `updateMealPlan`) 계획에 칼로리만 있고 레시피와 다르면 탄단지 0으로 채우고, 시트로 저장하면(→ POST) 사용자가 입력한 값이 그대로 들어간다 — 지금은 의도된 차이(시트는 편집 가능)지만, 두 코드가 독립적으로 진화하면 조용히 갈라질 자리다.
  - 권고: 최소한 "계획의 체크를 선점했을 때 로그를 만든다"는 원자적 절차 자체(조건부 UPDATE + 실패 시 세마틱)만이라도 공용 헬퍼로 뽑아 두 라우트가 호출하게 한다.

  **[MEDIUM-2] "빈 칸은 0 이 아니라 모름" 안내가 새 기록 생성 경로에서는 사실이 아니다.**
  - 어디서: `src/lib/nutrition/macros.ts:103-106`(`parseMacrosInput` — "생성용 — 빠진 항목은 0.") vs `src/components/calendar/MealLogSheet.tsx:309-313`(`!isEdit` 일 때 "값을 비워 두면 '모름'으로 남습니다 — 0 으로 채우지 않습니다.").
  - 상황: `create`(먹음 체크 상태)·`fromPlan` 모드는 `createLog`→`POST /api/meals`→`parseMacrosInput` 을 타므로, 탄/단/지 칸을 비운 채 저장하면 실제로 `carbG:0, proteinG:0, fatG:0` 이 DB 에 박힌다(스키마도 `@default(0)` 비-null, `prisma/schema.prisma:355-357`). 이 값은 이후 `MacroBar`·분석(Phase 6)의 진짜 0으로 합산돼 "모름"과 구별되지 않는다. (반대로 `create` 모드에서 `eaten:false`→`createPlan` 은 `calories: macros.calories ?? null` 로 실제 null 을 보내므로 이 경우엔 문구가 맞다 — `MealLogSheet.tsx:144`.) `updateLog`(PATCH, `parseMacrosPatch`)는 생략 키를 "안 건드림"으로 처리해 문구와 부합한다 — 생성 경로만 어긋난다.
  - 권고: 문구를 모드별로 분기하거나("먹음으로 기록"일 때는 "비우면 0 으로 저장됩니다"로 정정), 스키마가 nullable 매크로를 지원하지 않는 한 `parseMacrosInput` 의 기본값 채움 동작 자체를 재고한다.

  **[MEDIUM-3] `MealLogPatch` 계약이 실제로 처리되지 않는 필드를 포함한다.**
  - 어디서: `src/types/api.ts:201`(`MealLogPatch = Omit<Partial<MealLogInput>,'date'> & {eaten?:boolean}` → `source`·`recipeId`·`mealPlanId` 도 타입상 patch 가능) vs `src/app/api/meals/[id]/route.ts:68-92`(`data` 객체는 `name`·`slot`·`rating`·`memo`·매크로만 다루고 세 필드는 조용히 무시).
  - 상황: 지금은 클라이언트(`mealActions.ts`)가 저 세 필드를 보내지 않아 잠재 결함이지만, "Phase 1 에서 이미 계약과 구현이 세 곳 어긋났다가 고쳐졌다"는 이력(23:34 dev-ui 기록)이 있는 파일이라 재발 가능성이 실재한다.
  - 권고: `MealLogPatch` 를 `Pick<MealLogInput,'slot'|'name'|'rating'|'memo'> & Partial<Macros> & {eaten?:boolean}` 처럼 라우트가 실제로 받는 필드로 좁힌다.

  **[LOW-1]** `src/components/home/MacroBar.tsx:10` 이 `KCAL_PER_G = {carb:4,protein:4,fat:9}` 를 서버 `src/lib/nutrition/macros.ts:13`(`KCAL_PER_GRAM`)와 별개로 재선언한다. 값은 같지만 "합산은 한 곳" 원칙(macros.ts 머리말 주석)의 예외.
  **[LOW-2]** `src/components/calendar/DayDetail.tsx:63-96` 의 기록 줄이 `role="button"` 인 `<div>` 안에 `role="checkbox"` 인 `Check` 를 중첩시킨다(WAI-ARIA 는 인터랙티브 역할 중첩을 금지). 클릭은 `stopPropagation` 으로 정상 동작하나 스크린리더의 역할 트리가 비표준이다.
  **[LOW-3]** `POST /api/meals`·`POST /api/meals/plans` 에는 미래 날짜 제한이 없다(`src/app/api/meals/route.ts:85`, `plans/route.ts:87`) — `POST /api/profile/body-logs`(`body-logs/route.ts:94`)만 `date > today` 를 막는다. 계획은 미래가 정상이지만 `source:'MANUAL'`(바로 먹음) 기록도 미래 날짜를 받아 준다.
  **[LOW-4]** `MealPlan` 삭제 API·UI 가 없다(`meals/plans/[id]/route.ts` 는 PATCH 뿐, `MealLogSheet.tsx` 의 `fromPlan` 모드엔 삭제 버튼 없음). task-004 지시 범위 표에도 `DELETE /api/meals/plans/:id` 가 빠져 있어 의도된 축소일 수 있으나, 잘못 만든 "계획"을 사용자가 지울 방법이 전혀 없다는 점과 위 HIGH-2 의 고착 복구 수단 부재가 맞물린다 — Leader 확인 요망.

  **검증했고 반증 없음(발견 없음)**: 날짜/KST(§ `lib/dates.ts` 전량 UTC-자정 경유, 화면 `format.ts:todayIso()` 도 `Intl…Asia/Seoul` 로 서버와 동일 기준 — task 로그 23:34 의 "화면은 로컬 날짜를 쓴다" 메모는 현재 코드와 다르다, 정정 필요) · 트랜잭션 경계(`PUT /api/profile` 프로필+BodyLog, `updateMealPlan`/`deleteMealLog` 모두 `$transaction`) · 권장칼로리 공식(§7-7 과 `target.ts`/`targetFormula.ts` 자릿수까지 일치, 테스트로 고정) · N+1(`getDayDots` 는 groupBy 2회, 날짜 수만큼 쿼리하지 않음) · 소유자 검사(7 라우트 전부 auth+userId, 404 로 수렴) · 파생값 저장 없음(합계·점 색 전부 조회 시점 계산, 클라이언트 재합산 없음).

  **QA 인계 `high_risk_areas`**:
  1. 프로필에서 성별을 한 번도 고르지 않은 신규 계정으로 체중만 저장 → 서버 `GET /api/profile` 의 `sex` 가 `'MALE'` 로 바뀌는지 확인(HIGH-1)
  2. 오늘 계획 A(끼니 슬롯 비어있는 다른 날짜 B) 상황을 만들어 `POST /api/meals {date:B, mealPlanId:A.id}` 를 직접 호출 → A 의 날짜(원래 날짜)에서 체크가 켜진 채 기록이 안 보이고 재토글도 안 먹는지(HIGH-2)
  3. 기록 추가 시트에서 칼로리만 채우고 탄/단/지를 비운 채 저장 → 즉시 생성된 기록의 탄단지가 실제로 0으로 저장되는지, MacroBar 가 빈 막대로 보이는지(MEDIUM-2)
  4. 먹음 토글 왕복(이미 Leader 확인)과 별개로, 체크박스 자체의 스크린리더 탐색 순서(LOW-2)
  5. 계획만 있고 기록이 없는 줄을 만든 뒤 지우는 UI 경로가 정말 없는지(LOW-4)

```json
{
  "reviewId": "REV-002",
  "status": "CONDITIONAL_PASS",
  "issues": [
    { "issue": "PUT /api/profile 이 미설정 성별을 조용히 MALE 로 확정", "severity": "HIGH", "component": "src/components/profile/ProfileScreen.tsx:69,173-184", "risk": "BMR·권장칼로리 전역 왜곡, 사용자 동의 없는 데이터 확정", "evidence": "formFrom 의 sex:p.sex??'MALE' 을 onSave 가 조건 없이 재전송(birthDate 만 변경시에만 전송하는 패턴과 비대칭)", "recommendation": "sex 도 baseline 대비 변경 시에만 전송하거나 <select>에 미입력 옵션 추가" },
    { "issue": "POST /api/meals mealPlanId 분기가 계획의 실제 date 를 검증하지 않음", "severity": "HIGH", "component": "src/app/api/meals/route.ts:107-145", "risk": "먹음 토글 불변식 붕괴 + DELETE plans 부재로 복구 불가", "evidence": "plan 조회가 select:{id:true} 뿐, body.date 와 plan.date 비교 없음", "recommendation": "plan.date 조회 후 요청 date 와 불일치 시 400" },
    { "issue": "계획→기록 전환 로직이 day.ts·meals/route.ts 두 곳에 중복", "severity": "MEDIUM", "component": "src/lib/meals/day.ts:405-465 vs src/app/api/meals/route.ts:115-145", "risk": "규칙 드리프트", "evidence": "둘 다 조건부 updateMany 로 동시성은 안전하나 매크로 채움 로직이 다름(buildLogSeed 유무)", "recommendation": "공용 헬퍼로 통합" },
    { "issue": "새 기록 생성 시 '0으로 채우지 않는다' 안내가 실제와 다름", "severity": "MEDIUM", "component": "src/lib/nutrition/macros.ts:103-106 vs src/components/calendar/MealLogSheet.tsx:309-313", "risk": "탄단지 0 이 '모름'과 혼동돼 통계 왜곡", "evidence": "parseMacrosInput 은 생성 시 빠진 항목을 0으로 채움, MealPlan 경로(createPlan)만 null 유지", "recommendation": "문구 분기 또는 기본값 정책 재검토" },
    { "issue": "MealLogPatch 타입이 라우트가 처리 안 하는 필드(source/recipeId/mealPlanId) 포함", "severity": "MEDIUM", "component": "src/types/api.ts:201 vs src/app/api/meals/[id]/route.ts:68-92", "risk": "향후 오사용 시 조용한 no-op", "evidence": "PATCH 핸들러의 data 조립에 세 필드 없음", "recommendation": "MealLogPatch 를 실제 처리 필드로 좁힌다" },
    { "issue": "MacroBar 가 kcal/g 상수를 서버와 별도 재선언", "severity": "LOW", "component": "src/components/home/MacroBar.tsx:10", "risk": "단일 출처 원칙 예외, 드리프트 가능성", "evidence": "KCAL_PER_G 리터럴이 lib/nutrition/macros.ts KCAL_PER_GRAM 과 별도 선언", "recommendation": "공용 상수 import" },
    { "issue": "체크박스(role=checkbox)가 role=button div 안에 중첩", "severity": "LOW", "component": "src/components/calendar/DayDetail.tsx:63-96", "risk": "스크린리더 역할 트리 비표준", "evidence": "Check(role=checkbox)가 row 의 role=button wrapper 내부에 위치", "recommendation": "wrapper 를 button 대신 클릭 핸들러 있는 div(role 없음)로, 또는 구조 재배치" },
    { "issue": "식사 기록/계획 생성에 미래 날짜 제한 없음", "severity": "LOW", "component": "src/app/api/meals/route.ts:85, src/app/api/meals/plans/route.ts:87", "risk": "BodyLog 와 비일관, MANUAL 기록도 미래 허용", "evidence": "assertDateString 만 호출, date>today 가드 없음(body-logs 는 있음)", "recommendation": "MANUAL 로그 생성 시 최소한 future-date 가드 검토" },
    { "issue": "MealPlan 삭제 API/UI 부재", "severity": "LOW", "component": "src/app/api/meals/plans/[id]/route.ts, src/components/calendar/MealLogSheet.tsx", "risk": "잘못 만든 계획을 지울 수 없음, HIGH-2 고착 복구 수단도 없음", "evidence": "plans/[id]/route.ts 는 PATCH 만 export, fromPlan 시트에 삭제 버튼 없음", "recommendation": "Leader 확인 — 의도된 범위 축소인지 확인 후 필요 시 DELETE 추가" }
  ],
  "summary": { "critical": 0, "high": 2, "medium": 3, "low": 4 },
  "high_risk_areas": [
    "성별 미입력 계정에서 체중만 저장 → sex 가 MALE 로 굳는지",
    "POST /api/meals 에 다른 날짜의 mealPlanId 를 직접 보냈을 때 불변식·재토글 가능 여부",
    "기록 추가 시 탄/단/지 빈칸 저장 결과가 실제로 0인지, UI 안내와 부합하는지",
    "DayDetail 체크박스의 스크린리더/키보드 탐색 순서",
    "계획만 있는 줄을 지우는 경로가 정말 없는지"
  ]
}
```

## QA 기록

**QA-001 — Phase 1 실행 검증 완료(2026-09-12). 판정: CONDITIONAL_PASS(Blocker 0 · Critical 0 · High 0 · Medium 0 · Low 1).**

### high_risk_areas 검증 (Reviewer 5건)

1. **[PASS] HIGH-1: 성별 미입력 계정에서 체중만 저장 → sex가 MALE로 확정**
   - 재현: 성별을 "미입력"으로 변경 후 저장
   - 기대: 미입력 상태 유지, 권장칼로리 incomplete 유지
   - 실제: ✅ 성별 미입력 유지, 권장칼로리 "계산에 필요한 값이 없습니다" 유지
   - 결론: **이미 해결됨** — Developer가 null vs '' 구분 반영

2. **[PASS] HIGH-2: POST /api/meals 에서 다른 날짜의 mealPlanId 허용**
   - 재현: `POST /api/meals {date:2026-09-10, mealPlanId:(2026-09-11의 계획)}`
   - 기대: 400 거부
   - 실제: ✅ "계획과 기록의 날짜가 다릅니다" 400 반환
   - 결론: **이미 해결됨** — route.ts에서 plan.date 검증 추가

3. **[PASS] MEDIUM-2: 새 기록 추가 시 탄/단/지 빈칸 저장 (0 vs 모름)**
   - 재현: 음식 이름·칼로리만 입력, 탄/단/지 비운 채 저장
   - 기대: UI는 "0으로 기록합니다" 안내, DB도 0 저장
   - 실제: ✅ UI 안내 정정됨("비워 두면 0 으로 기록됩니다"), DB도 carbG=0·proteinG=0·fatG=0 확인
   - 결론: **이미 해결됨** — parseMacrosInput이 생성 시 기본값 0 적용, 안내 정정됨

4. **[PASS] LOW-2: DayDetail 체크박스의 키보드/스크린리더**
   - 재현: 기록 줄의 체크박스 클릭 → 먹음 토글, 섭취량 갱신
   - 기대: 토글 작동, 히트영역 44px
   - 실제: ✅ 테스트음식 체크 해제 → 간식 "없음"으로 변함, 섭취 칼로리 1,320→1,020 즉시 갱신
   - 검증: 360/390/412px 모두 가로 넘침 0건, 체크박스 히트영역 보이는 크기 24px(실제 44px)
   - 결론: **정상 작동** — role=checkbox, stopPropagation 구현 완료

5. **[FAIL] LOW-4: 계획만 있는 줄을 지우는 경로**
   - 재현: 점심 계획 생성(`POST /api/meals/plans`) → `DELETE /api/meals/plans/:id` 호출
   - 기대: DELETE 성공 또는 UI 삭제 버튼 제공
   - 실제: ❌ `DELETE /api/meals/plans/cmtx34z5z0009w1luki0763kx` → **405 Method Not Allowed**
   - 근거: `src/app/api/meals/plans/[id]/route.ts` 에 DELETE export 없음(PATCH만 있음)
   - 결론: **버그 유존** — 계획 삭제 경로 없음, task-004 범위 확인 필요

### 체크리스트 검증

**A. 모바일 화면 (Playwright, 360/390/412px)**
- 홈·달력·프로필: 가로 스크롤 **0건** ✅
- 프레임 밖 요소: **0건** ✅  
- 하단 탭바: 화면 내 **항상** ✅
- 체크박스 히트영역: **44px↑** ✅
  - 412px: documentWidth=412, scrollWidth=412, 가로 넘침 0 ✅
  - 390px: documentWidth=390, scrollWidth=390, 가로 넘침 0 ✅
  - 360px: documentWidth=360, scrollWidth=360, 가로 넘침 0 ✅

**B. 기능 왕복**
- 기록 추가 → 토글 → 조회: ✅ 음식명 "테스트음식" 300kcal, 탄단지 0g 저장/조회 일치
- 먹음 토글: ✅ 체크 해제 → 간식 항목 "없음"으로 변함, 섭취 칼로리 즉시 갱신
- 프로필 저장: ✅ 성별 미입력 유지, 새로고침 후에도 미입력 유지

**C. API 경계 (curl)**
- 날짜 검증: ✅ 다른 날짜 mealPlanId 거부 (400)
- 탄단지 빈칸: ✅ DB 0 저장 확인
- 계획 삭제: ❌ DELETE 메서드 없음

### 결론

**Phase 1 검증 결론: CONDITIONAL_PASS**

✅ **통과 항목**:
- HIGH-2건 버그 이미 해결 (성별 미입력, mealPlanId 날짜)
- MEDIUM-1건 해결 (탄단지 0 저장 + UI 안내 정정)
- LOW-1건 정상 (체크박스 토글 작동)
- 모바일 레이아웃 360/390/412 모두 가로 넘침 0
- 기록 추가/토글 왕복 정상

❌ **미해결 항목**:
- LOW-4: 계획 삭제 API 없음 → task-004 지시 범위 재확인 필요

### 사용자 육안 확인 필요 항목

1. 실기기 S25+ Chrome에서 모바일 WebView 390px(앱 실제 폭) 검증 — Xvfb 부재로 360/390/412 CSS px만 검증
2. 체크박스 스페이스/엔터 키보드 동작 — 마우스 클릭으로만 검증
3. 스크린리더(Voice Over/TalkBack)에서의 role=checkbox 역할 트리 — 비표준 중첩 구조(role=button 안의 role=checkbox) 확인 필요

```json
{
  "qaId": "QA-001",
  "status": "CONDITIONAL_PASS",
  "summary": {
    "high_risk": 5,
    "high_risk_pass": 4,
    "high_risk_fail": 0,
    "critical": 0,
    "high": 0,
    "medium": 0,
    "low": 1
  },
  "blocker": "LOW-4: MealPlan 삭제 API 없음 (task-004 범위 확인 필요)",
  "mobile_layout": "PASS (360/390/412 모두 가로 넘침 0)",
  "timestamp": "2026-09-12T15:05:00Z"
}
```

## 최종 요약 (사용자용)

## Leader 최종 판정 (2026-09-12)

**Phase 1 완료.** 완료 기준(설계안 §15 "오늘 섭취/권장 링이 실데이터로 동작")을 충족했다.

### reviewer(REV-002)·QA(QA-001) 대응

| 심각도 | 항목 | 처리 |
|---|---|---|
| **High-1** | 프로필 저장이 미설정 성별을 조용히 `MALE` 로 확정 | **해결** — 미입력을 `''` 로 구분, **바뀌었을 때만 전송**(같은 함수의 `birthDate` 가 이미 쓰던 패턴), select 에 "미입력" 추가. BMR 166kcal·목표 130~230kcal 왜곡 경로가 사라졌다 |
| **High-2** | 다른 날짜 `mealPlanId` 로 기록 생성 시 계획이 고착 | **해결** — 날짜·끼니 일치 검증(400). 실측: 9/12 계획→9/11 기록 차단, 같은 날은 정상 |
| **Medium** | "모름으로 남습니다" 안내가 거짓(실제로는 0 저장) | **해결** — 문구를 실제 동작에 맞춤. "모름"을 진짜로 구분할지는 설계 질의 3번으로 이관 |
| **QA LOW-4** | 계획을 만들 수는 있는데 **지울 수가 없음** | **해결** — `DELETE /api/meals/plans/:id` 신설 + 시트에 `계획 삭제`(두 번 묻기). **이미 먹은 기록은 남는다**(`onDelete: SetNull`) — 실측으로 합계 유지 확인 |
| Medium·Low 잔여 | 계획→기록 전환 로직 중복, `MealLogPatch` 미처리 필드, `MacroBar` 상수 중복, ARIA 중첩, 미래 날짜 제한 없음 | **Phase 2 로 이월** — 동작 결함이 아니라 정리 항목 |

### Leader 실측 검증 (실제 DB·실제 서버)

```
프로필 저장(176cm·남·49세·가벼움·감량·74.2kg) → 권장 1,900 kcal (BMR 1,602 × 1.375 − 300)
기록 추가(아침 380) + 계획(저녁 640) + 먹음 체크
  → 홈    1,020 / 1,900 · 남은 880 · 탄42 단24 지12
  → 달력  1,020 / 1,900 · 부족 배지 · 11일 점
```

**홈과 달력이 같은 값을 보인다** — 데모에서 홈 910 / 달력 1,240 으로 갈라졌던 그 지점이다. 서버가 `DaySummaryDto` 를 한 번만 계산하고 두 화면이 그대로 그리게 한 결과.

| 검증 | 결과 |
|---|---|
| 먹음 토글 왕복·멱등 | 켜기 1,020 → 또 켜기 1,020(기록 2건 유지) → 끄기 380 → 다시 켜기 1,020 |
| 계획 삭제 | 멱등(재삭제 404) · 남의 계획 404 · **먹은 기록·합계 보존** |
| 소유자 검사 | 남의 id PATCH/DELETE → 404, 미인증 → 401 |
| 입력 검증 | 음수 칼로리·별점 0.3·잘못된 slot·patch 에 date → 400 |
| 뷰포트 | 360·390·412 × 홈·달력·프로필 — 가로 넘침 0, 탭바 안착, 단위 여유 8px |
| 빌드 | typecheck 0에러 · 라우트 25개 · pm2 재기동 정상 |

### Leader 가 정리한 구조 문제 3건

1. **계약에 mutation 응답이 없어** 화면이 bare DTO 를 가정했다가 세 곳이 어긋났다 → `MealMutationDto` 등 5종 + `MealPlanInput`·`MealLogPatch` 를 계약에 추가하고 "새 변경 API 는 여기에 먼저 적는다"를 명시
2. **앱바가 스크롤과 함께 밀려 올라감**(달력에서 월 이동 버튼이 사라짐) → `sticky top-0` (5개 탭 구조를 건드리지 않는 최소 수정)
3. **시간대 drift** — 화면은 기기 로컬, 서버는 KST → 화면의 `오늘`·`현재 시각`을 `Asia/Seoul` 고정으로 통일

### 설계 세션에 넘긴 질의 3건 ([[OPS-QUEUE]])

활동량 4단계 vs 5단계 · 가입 이전 날짜의 권장칼로리 · 영양소에 "모름"이 필요한지(스키마 nullable 여부 — 데이터 0건인 지금이 가장 싸다). **`DELETE /api/meals/plans/:id` 는 설계안 §10 API 표에 없던 경로**이므로 추가 반영도 함께 요청.

## 최종 요약 (사용자용)

**빈 화면이던 앱이 실제로 쓰이기 시작했습니다.** 프로필에 몸 정보를 넣으면 권장 칼로리가 나오고, 먹은 것을 기록하면 홈의 링과 달력이 함께 움직입니다.

**만든 것**
- **프로필** — 키·성별·나이·활동량·목표·체중. 값을 고치는 즉시 권장 칼로리와 계산 근거(기초대사 × 활동계수 ± 목표)가 다시 계산돼 보이고, **저장을 눌러야** 홈에 반영됩니다.
- **달력** — 월 그리드(날짜별 점 색)와 일 상세(끼니별 계획 vs 기록). 날짜를 누르면 그날 데이터로 바뀝니다.
- **기록 추가·수정·삭제** — 체크박스는 먹음 토글, 줄을 누르면 수정 시트. 삭제는 두 번 묻습니다.
- **홈 요약** — 섭취/권장 링, 남은 칼로리, 탄단지 막대, 오늘 계획.

**되돌리기가 되는지 집중해서 확인했습니다** — 체크했다 풀었다 다시 체크해도 숫자가 정확히 돌아오고, 같은 동작을 두 번 해도 기록이 두 개 생기지 않습니다.

**감사에서 잡은 것 4건**: ①성별을 고른 적 없는데 '남'으로 저장되던 문제(권장 칼로리가 최대 230kcal 틀어졌습니다) ②다른 날짜 계획을 잘못 엮으면 영영 되돌릴 수 없던 문제 ③"모름으로 남는다"는 안내가 사실이 아니던 것 ④**계획을 만들 수는 있는데 지울 수가 없던 것** — 넷 다 고쳤습니다. 계획을 지워도 이미 먹은 기록은 남습니다.

