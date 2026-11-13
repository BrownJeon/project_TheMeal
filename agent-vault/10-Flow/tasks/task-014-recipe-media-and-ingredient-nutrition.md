---
task_id: task-014
title: "레시피 사진·영상 업로드 + 식재료별 영양 검색·합산"
status: done
waiting: user_verification   # 결정 0건 (2건 모두 종결) · 남은 것은 사용자 실기기 확인 항목뿐
roles_involved: [leader, designer, developer, reviewer, qa]
related_tasks:
  - task-005-phase2-recipes
  - task-006-phase3-url-ingest
  - task-011-phase6-analysis
  - task-013-delivery-order
tags:
  - type/task
  - domain/recipes
  - domain/ai
aliases:
  - 재료영양
created: 2026-09-14
updated: 2026-10-31
demo_gate:
  required: true
  level: "full"
  status: "waived"
  version: 0
  repo_path: ""
  artifact_url: ""
  content_sha256: ""
  decided_by: "judge"
  rule_id: "DM-kw-full"
  approved_by: ""
  approved_at: ""
  approval_quote: ""
  waived_by: "user"
  waived_at: "2026-10-31T08:05:34+09:00"
  waiver_quote: "데모 생략"
  active: false
---

## 사용자 요청 (원문)

> *"레시피 직접등록시 **사진 / 영상 업로드** 및 각 **식재료에 대한 검색을 통한 칼로리와
> 영양소정보 검색기능** 추가해줘. **여러개의 식재료를 검색할 경우 검색정보를 합산하여
> 계산**해줄수있도록 해. 이건 **바코드검색으로 등록시에도** 적용해주고 **추가화면 외에
> 수정화면도** 함께 적용해줘"*

## 이 요청이 메우는 빈칸 — 우리가 이미 알고 있던 것

`src/components/recipes/nutritionScale.ts` 머리말이 지금 상태를 정확히 적어 뒀다:

> **재료를 바꿨을 때 칼로리를 다시 계산하지 않는 이유**
> **재료별 열량 DB 가 없다.** `Recipe` 에도 `InventoryItem` 에도 100g당 열량 같은 칸이
> 없고, 영양 조회는 **요리 이름**을 찾는 경로뿐이다. 그러므로 *"계란 1개를 뺐으니 -70kcal"*
> 을 계산할 근거가 이 앱에는 없다. **지어내면 그 값이 그대로 저장돼 분석·리포트까지 오염된다.**
> 대신 **바뀌었다는 사실만** 알린다 — 판단은 사람이 한다.

이번 요청은 **그 근거를 만들어 주는 일**이다. 재료마다 영양을 찾아 두면 합산이 성립하고,
"바뀌었다는 사실만 알린다"는 임시 방편을 걷어낼 수 있다.

⚠️ **다만 걷어내는 것은 재료 영양이 있는 레시피뿐이다.** URL 인제스트로 들어온 기존 레시피와
예전 직접입력은 재료 영양이 비어 있다 — 그것들은 지금 동작(알리기만)을 그대로 유지한다.

## 현황 실측 (Leader, 2026-09-14)

| 무엇 | 상태 |
|---|---|
| `Recipe.calories/carbG/proteinG/fatG` | 있다. **1인분 기준**(상세 제목이 `영양 (1인분)`) |
| `Recipe.servings` | 있다(기본 1) · `nutritionScale.macroTotals` 가 1인분↔총량 변환을 이미 한다 |
| `Recipe.videoPath / thumbPath` | 칸은 있는데 **URL 인제스트만 채운다** — 직접 업로드 경로가 없다 |
| `RecipeIngredient` | `name·normalizedName·amount·unit·note·optional` — **영양 칸이 없다** |
| `POST /api/nutrition/lookup` | 있다(웹검색·**출처 필수**·`NutritionCache`·못 찾으면 404) |
| `NutritionLookupMiss` | 있다(task-013, TTL 7일) — 못 찾은 이름은 다시 90초 태우지 않는다 |
| `NutritionSearchButton` | 있다 — 돋보기 부품, 세 자리가 이미 공유한다 |
| `POST /api/recipes` 업로드 | **없다**(JSON 전용). 미디어 경로는 새로 만들어야 한다 |
| `RecipeFormSheet` | **직접등록·수정·바코드 세 경로를 한 컴포넌트가 처리한다**(521줄) |

→ 요청의 "추가·수정·바코드 셋 다"는 **한 곳을 고치면 셋이 함께 된다.**

## Leader 확정 — 설계 판단

**① 합산은 총량, 저장은 1인분. 섞으면 값이 조용히 배수로 틀어진다.**
재료를 더한 값은 **레시피 전체**다. 그런데 `Recipe.calories` 는 **1인분**이다.
`1인분 = 재료합계 ÷ servings`. `nutritionScale.ts` 가 세워 둔 경계를 그대로 따른다 —
거기 머리말이 *"그 둘을 섞으면 최악이다"* 라고 적어 둔 이유가 이것이다.
화면은 **둘을 나란히** 보여 주고 어느 쪽이 무엇인지 적는다.

**② 재료마다 `perUnit`(1단위당 값)을 저장한다. 총량만 저장하지 않는다.**
총량만 들고 있으면 **양을 바꿀 때 되돌릴 근거가 사라진다** — `400g·198kcal` 을 `300g` 으로
고칠 때 무엇을 곱해야 하는지 알 수 없다. 사진 항목(`MealItemInput.perUnit`)이 **같은 이유로
같은 선택**을 했고 그 규칙(`photoItems.ts`)은 이미 테스트로 고정돼 있다. 그대로 따른다.

**③ 일부만 찾은 합계를 "레시피 칼로리"로 조용히 저장하지 않는다.**
재료 10개 중 6개만 찾았으면 그 합은 **부분합**이다. 그걸 그대로 저장하면 실제보다 낮은 값이
목록·추천·분석·리포트까지 흘러간다. **몇 개 중 몇 개를 찾았는지 화면에 적고**, 합계를
영양칸에 넣는 것은 **사용자가 누를 때**만 한다(자동 덮어쓰기 금지).

**④ 출처는 반드시 표시한다.** §8-1 계약이고 `NutritionSearchButton` 이 이미 지킨다.
못 찾으면(404) **기존 값을 덮어쓰지 않는다.**

**⑤ 검색은 순차다. 병렬로 쏘지 마라.**
`src/lib/ai/claudeCli.ts:393` 이 **동시성 1의 직렬 큐**다. 재료 10개를 동시에 쏘면 뒤 항목은
큐에서 기다리다 **자기 차례도 오기 전에 타임아웃 문구**를 띄운다(task-013 실측: 3건 순차
193.4초, 동시였으면 3초 차이로 상한에 걸렸다). **한 번에 하나씩 + 진행 표시 + 나머지 취소.**
재료가 많으면 총 시간이 길다 — **전체 자동 검색은 사용자가 시작시키는 동작**이어야 하고,
개별 돋보기는 언제나 따로 눌러 쓸 수 있어야 한다.

**⑥ `nutritionEstimated` 배지는 유지한다.** 웹검색 결과도 **추정값**이다. 출처가 붙는다고
정확해지는 것이 아니다 — 사이트마다 편차가 커서 §8-1 이 출처 표시를 요구하는 것이다.

**⑦ 미디어 업로드는 기존 저장 경로를 재사용한다.**
`lib/analysis/photo.ts` 의 `savePhoto` 가 크기 상한·매직바이트 판정·`DATA_ROOT` 경계·소유자
디렉터리를 이미 다 한다. **새로 짜지 마라.** 영상은 `MAX_VIDEO_*` 와 기존 `videoPath` 규약을
따르고, 삭제 시 파일 정리는 `deleteRecipe` 가 이미 한다(영상·썸네일·공유 산출물).

**⑧ 바코드는 "재료 한 줄"로 들어온다.** 바코드 조회 결과(`BarcodeProductDto`)에는 이미 영양이
있다 — **그 값을 재료의 `perUnit` 으로 옮기면** 웹검색 없이 바로 합산에 참여한다. 같은 상품을
또 찍어도 `ProductBarcode` 캐시가 받는다.

## 범위

| # | 무엇 | 어디 |
|---|------|------|
| 1 | `RecipeIngredient` 에 1단위당 영양 + 출처 | `prisma/schema.prisma` |
| 2 | 저장 시 **재료합계 ÷ servings → `Recipe` 영양** (서버가 권위) | `src/lib/recipes/**` |
| 3 | 레시피 **사진·영상 업로드** 라우트 | `src/app/api/recipes/**` |
| 4 | 재료 행에 **돋보기**(개별) + **전체 검색**(순차·진행·취소) | `src/components/recipes/**` |
| 5 | **합계 카드**: 총량 / 1인분 · 찾은 개수 · `영양칸에 넣기` 버튼 | 〃 |
| 6 | 바코드 결과 → 재료 `perUnit` 으로 이어붙이기 | 〃 |
| 7 | `nutritionScale.ts` 의 "다시 계산하지 않는다"를 **재료 영양이 있을 때만** 해제 | 〃 |

## 완료 기준

1. 직접등록에서 사진·영상을 올리면 상세에 그대로 보인다(수정에서 교체·삭제도 된다)
2. 재료 행의 돋보기로 **출처와 함께** 영양이 채워진다 · 못 찾으면 값이 유지된다
3. 재료 여러 개를 찾으면 **총량과 1인분이 나란히** 보이고, 누르면 영양칸에 들어간다
4. **몇 개 중 몇 개를 찾았는지** 화면에 있다 — 부분합이 조용히 저장되지 않는다
5. 바코드로 등록한 상품이 재료로 들어가 합산에 참여한다
6. **수정 화면에서도 1~5가 같다**
7. 360/390/412 잘림 0 · 44px · 타입체크·테스트·lint·빌드

## 작업 분담 (파일 경계 — NFS 에 잠금이 없다)

| 역할 | 파일 |
|------|------|
| **designer** | 가이드 문서만(`agent-vault/10-Flow/tasks/task-014-design-guide.md`) |
| **developer(서버)** | `prisma/schema.prisma` · `src/lib/recipes/**` · `src/app/api/recipes/**` · `src/types/api.ts` |
| **developer(화면)** | `src/components/recipes/**` |
| **Leader** | 문서 · 통합 · 배포 |

---

## Leader 판단 — designer 미결 처리 (2026-09-14)

**미결 ④ nginx `client_max_body_size` → 확인했고 문제없다.**
추측하지 않고 실제 설정을 읽었다:
`/etc/nginx/sites-available/meal.xn--lh0b87pnudm10a4vd.com.conf:17` → **`client_max_body_size 32m`**.
설계안 §13 이 적어 둔 값 그대로 적용돼 있다. 영상이 32MB 를 넘으면 그때는 nginx 가 HTML 413 을
돌려주므로 **화면이 그 경우를 구분해 안내**해야 한다(우리 JSON 봉투가 아니다) — 화면 담당에게 넘긴다.

**미결 ①② 공용 부품 위치 → 옮겼다(Leader 가 직접 처리).**
`useNutritionFill`·`NutritionSearchButton`·`OrderFillBar` 가 `components/calendar/` 에 있어
레시피가 쓰려면 **`recipes/` 가 `calendar/` 를 import** 해야 했다. 그건 "달력을 고치면 레시피가
깨질 수 있다"는 뜻이고, 두 화면은 서로 모르는 사이여야 한다.

- 세 파일을 `components/common/` 으로 이동
- 흩어져 있던 기본요소(`startDeadline`·`lookupNutrition`·`isNotFound`·`isToolUnavailable`·
  `LOOKUP_TIMEOUT_MS`·진행상태·`FillCounts`·진행/요약 문구)를 **`common/nutritionActions.ts`** 로 모음
- `calendar/photoActions.ts`·`orderItems.ts` 는 **기존 이름 그대로 재수출** — 진실은 한 곳이고
  기존 import 경로(`PhotoPane`·`PhotoItemCard`·`MealLogSheet`·`orderItems.test`)는 그대로 산다

검증: `tsc` 0 · **663/663** · eslint 0 error · `npm run build` 성공.
→ **화면 담당은 `@/components/common/**` 에서 가져다 쓴다. 중복 구현 금지.**

**데모 어긋남 ②④ → 둘 다 designer 안을 채택한다.**
- ②`재료로 AI 추정` 링크 제거: 링크 하나로는 **부분합·출처·찾은 개수**를 말할 자리가 없다.
  판단 ③(부분합을 조용히 저장하지 않는다)을 지키려면 카드가 필요하다.
- ④비율 → 고정폭: 360px 에서 `<select>` 가 min-content 로 버텨 **줄이 프레임을 넘는다**.
  줄어드는 칸을 이름 하나로 몰아 두는 편이 예측 가능하다.
→ **데모가 기준이라는 원칙의 예외**이므로 설계 세션에 알린다(OPS-QUEUE).

**히트영역 → designer 수치를 그대로 따른다.** 행 46 · 버튼 44 · 행 간격 8 → 이웃과 10px.
**이 화면에서 `::before` 세로 확장은 금지다** — 관용값 `-inset-2.5`(사방 10px)를 쓰면 정확히
겹쳐서, 달력에서 났던 *"위 줄을 노렸는데 아래 줄이 지워지는"* 결함이 재현된다.

## Leader 처리 — 서버 담당이 올린 3건 (2026-09-14)

### 🔴 ① 아바타가 24시간 뒤 지워지는 상태였다 — 확인하고 고쳤다

서버 담당이 *"`saveAvatar` 도 `photos/` 에 쓰는데 sweep 의 참조 목록에 없다"* 고 보고했다.
**그대로 믿지 않고 코드로 대조했고, 사실이었다:**

- `sweepOrphanPhotos`(`lib/analysis/photo.ts:175`)의 참조 목록은 **`MealLog.photoPath` 하나뿐**
- `saveAvatar`(`lib/storage/avatar.ts:125`)는 **같은 `userPhotosDir(userId)`** 에 쓴다
- 아바타의 참조는 **`UserSetting`**(`profile.avatar`)에 있다 → 목록에 없다

→ 아바타는 언제나 "고아"로 보였고, **하루가 지난 뒤 끼니 사진을 한 장 올리는 순간 사라진다**
(`savePhoto` 가 업로드마다 sweep 을 부른다). 눈으로는 절대 안 잡힌다 — 올린 날엔 멀쩡하고
**다음 날 다른 동작을 해야** 터지기 때문이다.

**아직 아무도 안 물렸다.** 아바타 설정 행이 **0개**였다(DB 로 확인) — 사용자가 아직 아바타를
올리지 않았다. 물리기 전에 막았다.

수정: 참조 목록에 `readAvatarPath(userId)` 를 더한다. **테스트로 고정**했고
(`lib/analysis/__tests__/sweepOrphanPhotos.test.ts`, 4건), **수정을 끄면 실제로 실패하는 것까지
확인**했다(끈 상태 1 fail → 켠 상태 4 pass). 통과만 하는 회귀 테스트는 없느니만 못하다.

> 이 폴더에 **다른 종류의 파일을 또 두려거든 참조도 함께 추가하라.** 그게 싫으면 폴더를
> 나눠라 — 레시피 사진이 `thumbs/` 로 간 것이 그 판단이다.

### ② `MAX_VIDEO_MB=300` vs nginx `32m` → **"한쪽을 고르는" 문제가 아니었다**

두 값이 **다른 경로**에 걸린다:
- `MAX_VIDEO_MB`(300MB) = **yt-dlp 가 서버에서 직접 내려받을 때**. nginx 를 지나지 않는다 → 유효
- **사용자 업로드** = nginx 를 통과한다 → 진짜 천장은 **32MB**

서버 담당이 업로드에도 `MAX_VIDEO_MB` 를 그대로 쓴 것이 문제였다. 300MB 를 받겠다고 해도
32MB 에서 nginx 가 먼저 끊고, 그때 오는 것은 우리 JSON 봉투가 아니라 **HTML 413** 이라
화면이 엉뚱한 말을 한다.

→ 업로드 전용 상한 **30MB** 를 둔다(`lib/recipes/media.ts`). 32 가 아니라 30 인 이유:
`client_max_body_size` 는 파일이 아니라 **요청 본문 전체**에 걸리므로 멀티파트 경계·다른
필드가 함께 실린다. 더 큰 영상을 받으려면 **nginx 와 이 값을 함께** 올려야 한다(sudo).

### ③ `.mov` 거절 → **백로그로 둔다**

`serveStoredFile` 의 MIME 표에 `.mov` 가 없다. 다만 사용자 기기가 **갤럭시 S25+** 이고
안드로이드는 `.mp4` 로 녹화한다 — 지금 막히는 경로가 아니다. 지원하려면 MIME 표뿐 아니라
`sniffVideoExt` 의 매직바이트 판정(QuickTime `ftyp`)도 함께 손봐야 해서 한 줄이 아니다.
**실사용에서 걸리면 그때 한다.**

**검증**: `tsc` 0(경고는 화면 담당이 편집 중인 `components/recipes/**` 뿐) ·
서버 테스트 **411/411** · eslint 0 error.

## Designer 기록

- [13:01] S3 등록·수정 시트 화면 가이드 완료 → [[task-014-design-guide]] (15절). **서버 계약이 이미
  들어와 있어**(`types/api.ts` `applyIngredientNutrition`·`RecipeNutritionSummaryDto`·미디어 4라우트,
  `lib/recipes/nutrition.ts`, `schema.prisma` perUnit 4칸) 계약을 다시 정하지 않고 **그 계약대로
  화면만** 정했다. 가장 큰 영향: `영양칸에 넣기` 는 네 칸에 숫자를 쓰는 동작이 아니라 **플래그를
  켜는 동작**이라, 켜진 동안 네 칸이 파생값으로 따라오고 **손으로 고치면 반드시 꺼야 한다**(안 끄면
  서버가 사용자의 수정을 버린다) — 상태기계를 §6-4 에 그렸다.
- [13:01] **재료 행 폭을 비율 → 고정폭으로 바꿨다**(수량 56·단위 74·돋보기 44·삭제 36·gap 6×4).
  돋보기를 넣으면 360px 에서 `<select>` 가 min-content 로 버텨 줄 전체가 프레임을 넘는다.
  줄어드는 칸을 **이름 하나**로 몰아 예측 가능하게 했다(360에서 94px).
- [13:01] **히트영역 수치를 못 박았다**(지시사항의 달력 결함 대응): 행 46 · 버튼 44 · 행 간격 8 →
  이웃과 실제 거리 **10px**. 규칙은 `위 확장 + 아래 확장 ≤ 행 간격` 이고, 여기서는 **`::before`
  세로 확장 금지**(관용값 `-inset-2.5` 를 쓰면 10px 겹쳐 위 줄을 노려도 아래 줄이 지워진다).
- [13:01] **`6/10 찾음` 만으로는 부족하다**가 합계 카드의 결론이다 — 못 센 **재료 이름**(3개+외 N)과
  `영양 못 찾음`/`수량 비었음` **두 갈래**를 나눠 적는다(사용자가 할 일이 다르다). 부분합·기존값
  충돌은 2단계 확인(`ConfirmButton`) + 누르기 **전** 차이 표시 + 누른 뒤 `되돌리기`.
- [13:01] 전체 검색은 **자동 시작 금지**, 버튼에 `(N개 · 약 M분)` 을 적고 `useNutritionFill`·
  `OrderFillBar` 를 그대로 쓴다(동시성 1). 시트 닫기는 검색 중일 때만 **두 번 묻는다**.
- [13:01] 데모 어긋남 **8건**(특히 ②데모의 `재료로 AI 추정` 링크 제거 · ④비율→고정폭)과
  **미결 8건**을 §10·§11 에 목록으로 남겼다. 미결 1·2(`useNutritionFill`·`NutritionSearchButton`
  이 `components/calendar/` 소유 — 옮길지)와 4(nginx `client_max_body_size` 413)는 **Leader·인프라
  판단**이 필요하다. 개발자가 임의로 메우지 말 것.

## Developer 기록

### 서버

- [14:12] **① 스키마**: `RecipeIngredient` 에 `perUnitCalories/CarbG/ProteinG/FatG`(Float?) +
  `nutritionSource`(VarChar(120)?) 5칸 추가. 전부 nullable — URL 인제스트·예전 직접입력이 비어
  있는 것이 **정상 상태**다. 컬럼(120)을 앱 검증(80)보다 넓게 잡은 것은 `Recipe.title` 과 같은
  이유(좁으면 검증 통과분이 400 이 아니라 **500** 이 된다). `db push` 는 미러에서 돌렸고 성공.
- [14:12] **② 합산**: 산술을 `src/lib/recipes/nutrition.ts` **한 곳**에 뒀다(prisma·node 미import
  순수 모듈 — 화면이 저장 전 미리보기를 같은 함수로 그려야 두 합계가 안 갈라진다).
  `perServing = total ÷ servings`, **반올림은 마지막 한 번만**(재료마다 접으면 오차가 쌓이고
  `total` 과 `perServing` 이 서로 안 맞는다).
- [14:12] **서버가 권위인 방식 — 플래그 하나로 갈랐다**: 화면은 `applyIngredientNutrition: true`
  로 *"넣어 달라"* 고만 말하고, **합계는 서버가 그 요청의 재료에서 다시 계산한다.** 화면이 보낸
  `calories` 는 무시된다(Phase 6 클라이언트 합계 저장이 reviewer HIGH 로 잡힌 그 교훈).
  동시에 판단 ③(자동 덮어쓰기 금지)도 지켜진다 — 안 누르면 서버는 영양칸을 건드리지 않는다.
  `PATCH` 에서 `ingredients` 를 생략하면 **저장된 재료**를, `servings` 를 생략하면 **저장된
  분량**을 트랜잭션 안에서 읽어 쓴다.
- [14:12] **③ 미디어**: `POST|DELETE /api/recipes/:id/{photo,video}` 4개. 소유자 조건은
  **읽기·쓰기 쿼리 양쪽에** 넣었고(`where: {id, userId}`) 남의 것은 404. 교체는 덮어쓰기가 아니라
  **새 파일 + 옛 파일 삭제**(난수 파일명 — 같은 이름이면 `max-age=3600` 캐시가 한 시간 동안 옛
  사진을 준다). 정리는 트랜잭션 **밖**, `removeStoredFiles` 로 `deleteRecipe` 와 같은 규약.
- [14:12] **④ 계약**: `types/api.ts` 에 `perUnit`(= **1단위당**, 총량 아님)·`nutritionSource`·
  `RecipeNutritionSummaryDto`(total/perServing 나란히 + 몇 개 중 몇 개)·`applyIngredientNutrition`·
  `RecipeDetailDto.updatedAt` 추가. **"총량인가 1인분인가"를 필드마다 못 박았다.**

**⚠️ 지시에서 한 곳 벗어났다 — `savePhoto` 를 그대로 부르지 않았다**

지시는 `lib/analysis/photo.ts` 의 `savePhoto` 재사용(판단 ⑦)이었고 **그 함수의 안전 검사는 전부
가져왔다**(12MB 상한·앞머리 바이트 판정·`resolveInsideDataRoot` 경계·서버가 만드는 난수 파일명).
**저장 디렉터리만** `users/<id>/photos/` → `users/<id>/thumbs/` 로 바꿨다. 이유:

> `savePhoto` 는 저장할 때마다 `sweepOrphanPhotos` 를 띄우고, 그 청소는 **`MealLog.photoPath` 가
> 참조하지 않는 24시간 지난 파일을 전부 지운다**(`lib/analysis/photo.ts:168`). 레시피 사진은
> `Recipe.thumbPath` 가 참조하므로 그 목록에 없다 — **올린 다음 날 식사 사진을 한 장 올리면
> 레시피 사진이 조용히 사라진다.**

`thumbs/` 는 URL 인제스트가 이미 쓰는 자리이고, 청소 대상이 아니며, `deleteRecipe` 가 이미
`thumbPath` 를 지운다. 근거는 `lib/recipes/media.ts` 머리말에 적어 뒀다.

**Leader 확인 필요 (3건)**

1. **프로필 사진이 같은 구멍에 이미 들어가 있다.** `saveAvatar` 는 `users/<id>/photos/avatar-*`
   에 쓰는데 참조는 `UserSetting` 이라 `sweepOrphanPhotos` 의 참조 목록에 없다 → **24시간 뒤
   식사 사진을 올리면 지워진다.** `lib/analysis/**`·`lib/storage/**` 가 담당 범위 밖이라 손대지
   않았다. 코드로는 확인했고 **실측은 안 했다**(24시간 대기가 필요).
2. **영상 업로드의 메모리**: Next 의 `request.formData()` 가 멀티파트를 **먼저 버퍼링**한다.
   `Content-Length` 로 미리 잘라(413) 상한 밖은 막았지만, 상한 안(기본 `MAX_VIDEO_MB=300`)이면
   그만큼이 한 번에 메모리에 오른다. 디스크 쓰기는 `file.stream()` 으로 흘려보내 이중 버퍼링만
   피했다. **직접 업로드용 상한을 따로 둘지는 사양 변경이라 Leader 판단 영역**이다.

   ↳ **[14:30 추가] Leader 가 위에 적어 둔 nginx 실측이 이 걱정을 거의 덮는다.**
   `client_max_body_size 32m` 이므로 **운영에서 실제 상한은 32MB 지 300MB 가 아니다**(앱 WebView
   도 같은 nginx 를 탄다). 즉 메모리 위험은 사실상 32MB 로 묶여 있다. 다만 그래서 **내 413 문구는
   운영에서 거의 안 보인다** — 32MB 를 넘으면 nginx 가 먼저 **HTML 413**(우리 JSON 봉투가 아님)을
   돌려준다. 화면은 이 경우를 따로 구분해야 하고(Leader 가 이미 화면 담당에게 넘겼다), 서버 쪽
   상한을 실제로 맞추려면 `MAX_VIDEO_MB` 를 32 근처로 낮추거나 nginx 값을 올리는 **둘 중 하나를
   Leader 가 정해야 한다.** 지금은 두 숫자가 10배 가까이 벌어져 있다.
3. **QuickTime(.mov)은 거절한다.** `serveStoredFile` 의 MIME 표에 `.mov` 가 없어 `video/mp4` 로
   내보내면 안 열릴 수 있다. 갤럭시 기준 앱이라 mp4·webm 만 받고 안내 문구로 끊었다.

**확인한 것 (실측)**

- `prisma db push` 성공 · `generate` 성공 · **tsc 0** · **테스트 663/663**(신규 39) ·
  **eslint 0 error**(경고 34는 전부 기존 파일, 내 파일은 `--max-warnings=0` 통과)
- **DB 왕복**: perUnit·출처 저장→조회 · `nutritionSummary` 총량/1인분 · PATCH 가 저장된 재료로
  재계산(960÷4=240) · 영양 없으면 영양칸 불변 · **남의 레시피는 `null`**(수정도 못 함)
- **파일 왕복**(실제 `DATA_ROOT`): 상대경로 저장 · 교체 시 옛 파일 소멸 · 삭제 멱등 ·
  남의 레시피엔 디스크도 안 건드림 · `image/png` 라고 말하는 HTML 거절

**확인 못 한 것**

- **HTTP 실호출 0건.** pm2 `themeal` 은 `next start`(운영 빌드)라 새 라우트가 없고, `next dev` 를
  띄우면 `.next` 를 갈아엎어 **운영이 재시작 루프에 빠진다**(CLAUDE.md 경고). 그래서 라우트
  래퍼(auth→formData→서비스→오류매핑, `api/profile/avatar` 와 같은 모양) 대신 **서비스를 직접**
  검증했다. 401/404/400/413 실측은 Leader 통합 빌드 후 QA 몫.
- 영상 업로드 **실파일**(ffprobe 길이 검사·300MB 경계) · 바코드→재료 이어붙이기(화면 담당) ·
  `npm run build`(지시대로 안 돌림) · 실기기

**⚠️ 트러블슈팅 — `sync-local.sh` 직후 tsc 가 유령 오류를 낸다**

`sync-local.sh` 직후 tsc 를 돌리면 `.next/types/validator.ts` 에서
`Type '"/api/recipes/[id]/photo"' does not satisfy 'AppRouteHandlerRoutes'` 류가 4건 난다.
**내 코드 문제가 아니다** — `.next/types` 가 재생성되는 중에 `validator.ts` 와 `routes.d.ts` 를
반쯤 갈린 상태로 읽은 것이다(`routes.d.ts` 를 직접 열어 보니 두 라우트가 양쪽 union 에 모두
들어 있었다). **그대로 다시 돌리면 0 이다.** pm2 는 멀쩡했다(online·43m·unstable restarts 0).

**뒷정리**: 임시 스크립트 없음(전부 영구 테스트 파일). 미디어 테스트가 `DATA_ROOT` 에 남긴
테스트 사용자 디렉터리 2개를 발견해 **`purge()` 에 `removeDirIfInside` 정리를 넣었고**(재발 방지)
이미 남아 있던 파일 4개·디렉터리 4개는 열거해서 지웠다. 실사용자 트리는 손대지 않았다.

**self_check**: `unit_test: true`(663/663) · `lint: true`(0 error) · `type_check: true`(tsc 0)

### 화면

- [16:05] **한 컴포넌트가 세 경로를 다 처리한다는 전제 그대로** — `RecipeFormSheet` 하나를 고쳐
  직접등록·수정·바코드가 함께 됐다. 바코드는 `fillFromBarcode` 로 직접 입력 탭에 넘어오므로
  재료 줄이 이미 `perUnit` 을 들고 온다(따로 배선한 것이 아니라 구조가 그렇다).
- [16:05] **파일을 나눴다**(가이드 §12): `ingredientNutrition.ts`(값 규칙 순수 함수) ·
  `RecipeMediaField.tsx` · `IngredientSumCard.tsx` · `RecipeNutritionField.tsx`(영양 네 칸 —
  가이드에 없던 추가 분리) + `IngredientRows.tsx` 재작성. 시트는 521→887줄로 늘었지만
  **새로 든 세 덩어리는 전부 시트 밖**이다.

**🔴 가이드에서 한 곳 벗어났다 — `key` remount 를 쓰지 않았다**

가이드 §6-4 는 `applied` 인 동안 영양 네 칸을 `key={applied ? sum-<지문> : 'manual'}` 로
remount 하라고 했다(`PhotoItemCard` 가 쓴 방법). **그대로 하면 첫 타자에 포커스가 날아간다**:
한 글자 치는 순간 `applied` 가 꺼지고 → key 가 `manual` 로 바뀌고 → 입력칸이 remount 돼
**그 뒤 타자가 아무 데도 안 들어간다.**

`PhotoItemCard` 가 remount 를 쓴 이유는 그 입력칸이 **타이핑 중 문자열을 로컬 state 로** 들기
때문이다. 여기 네 칸은 시트가 통째로 controlled 라 파생값을 `value` 로 그냥 내려주면 된다 —
실측으로 확인했다: 플래그가 꺼진 뒤에도 **입력 DOM 노드가 동일**(`sameNode: true`)했다.
근거는 `RecipeNutritionField.tsx` 머리말에 적어 뒀다.

**손으로 고치면 나머지 세 칸도 그 순간 파생값으로 고정한다.** 안 그러면 칼로리만 고쳤을 때
탄단지가 *적용 전 옛 값*으로 조용히 되돌아간다(적용 전이 비어 있었으면 빈 칸으로). 실측:
`{kcal 759, carb 6, pro 53, fat 60.5}` 에서 칼로리만 111 로 고치면 `{111, 6, 53, 60.5}`.

**공용 부품 재사용 — 중복 구현 0**

`NutritionSearchButton`·`useNutritionFill`·`OrderFillBar`·`nutritionActions` 를 전부
`@/components/common/**` 에서 가져왔다. 다만 **읽기 전용이라 못 고친 두 곳**을 화면에서 감쌌다:

1. **`onFound` 직후의 "채웠습니다" 토스트가 거짓말이 되는 경우.** 단위가 안 맞아
   (`100g` 기준 → `개` 수량) **아무것도 안 채웠는데** 부품은 무조건 채웠다고 말한다.
   두 호출이 같은 클릭 안에서 연달아 오므로 `suppressToast` ref 로 갈랐다(`IngredientRows`).
   → 부품에 `subject`/결과 반환 프롭이 있으면 더 깔끔하다(designer 미결 2, **Leader 판단**).
2. **`onStatus(id,'found')` 가 `unitMismatch` 를 덮어쓴다.** 훅이 `onFound` 바로 뒤에
   `found` 를 보내기 때문이다. `mismatchIds` ref 로 그 한 박자를 가로챘다.

**총량 ↔ 1인분**

화면이 더하지 않는다 — `lib/recipes/nutrition.summarizeIngredientNutrition`(**서버가 저장할 때
부르는 그 함수**)을 매 렌더 부른다. 실측 대조: 수정 시트를 열었을 때 화면이 계산한 카드가
서버가 준 `nutritionSummary` 와 **숫자까지 일치**했다(5개 중 2개 · 총량 792 · 1인분 396).
분량을 2→4 로 바꾸면 총량은 726 그대로고 1인분만 363→182.

⚠️ **카드의 그램은 `fmtNum` 이 아니라 소수 1자리로 찍는다.** 정수로 접으면 카드는 `단 28`,
250px 아래 입력칸은 `27.5` 라 **같은 값이 두 숫자로** 읽힌다(첫 구현에서 실제로 그랬다).

**부분합·못 센 재료**

카드가 넷을 다 말한다: 분모(`재료 5개 중 2개`) · `부분합` 배지 · **못 센 재료 이름**(3개+외 N) ·
두 갈래(`영양이 없어 못 센` / `수량이 비어 못 센`) + 이름이 바뀐 줄 수.
⚠️ 첫 문구가 `영양을 못 찾은 재료` 였는데 **아직 찾아 보지도 않은 줄이 대부분**이라
"검색해도 없는 재료"로 읽힌다 — `영양이 없어 못 센 재료` 로 바꿨다.

**히트영역 — `::before` 를 쓰지 않고 44px 을 요소 높이로 만들었다**

`elementFromPoint` 로 **실제로 눌러** 확인했다(마크업만 보면 멀쩡한 종류다). 재료 5행에서
돋보기 5 · ✕ 5 · `+ 재료 추가` · `영양 전체 검색` **12개 전부**, 각각 `상단+2px`·`중앙`·
`하단−2px` 세 점이 **자기 자신**을 돌려줬다(360·390·412 전부). 이웃 행 침범 0.
`+ 재료 추가` 는 `py-1.5`(31.5px) → `h-11`.

**전체 검색이 도는 동안 개별 돋보기** — `disabled` 만 걸면 눌러도 아무 일이 없어 고장으로
읽힌다. 같은 44×44 자리에 **덮개 버튼**을 얹어 토스트만 띄운다(자리·크기가 같아 히트영역
불변, 실측 확인).

**확인한 것 (전부 실측 — 실제 컴포넌트를 번들해 헤드리스에서 구동)**

- **가로 넘침 0** — 360/390/412 × {빈 폼, 재료 5행, 검색 후, 미디어 2개, 56자 무공백 이름} 15조합.
  `<select>` 를 고정폭(74px)으로 바꿔 min-content 이탈 없음. 이름 칸은 360에서 79px
  (스크롤바 15px 있는 헤드리스 기준 — 실기기 오버레이 스크롤바면 94px)
- **첫 화면 예산**(패널 상단 기준, 접히는 선 686): 이름 204 · 사진/영상 285 · 재료 1행 368 ·
  `+ 재료 추가`/`전체 검색` 420 · 조리 단계 451 → 재료 3행이어도 528/559 로 **안에 들어온다.**
  미디어 2개를 붙이면 +104px(가이드 예상 +156보다 적다)
- **돋보기**: 찾음 → `웹검색 · 식품안전나라` · **404 → 값 유지**(78kcal 그대로) + `기존 값을
  그대로 둡니다` · **단위 불일치 → 값 안 들어감**(카드가 아예 안 그려진다) + 거짓 토스트 없음
- **단위 변경**: `g`→`kg` 환산(78 → 78,000, ×1000) · `g`→`개` **비움 + 토스트**
- **이름 변경**: 값 유지 + `옛 이름 기준` 줄 + 카드에 `이름이 바뀐 재료 1개`, **합계에는 계속 들어간다**
- **전체 검색**: 버튼 `(N개 · 약 M분)` · 순차 · `나머지 취소` 후 **찾은 값 유지** + 나머지에
  `아직 찾지 않았어요` + 요약 토스트 `5개 중 1개를 채웠어요 · 건너뜀 4개`
- **503**: 호출이 **딱 1번**(나머지는 안 쏜다) + 서버 문구 그대로
- **닫기 가드**: 검색 중 1번째 = 경고 토스트만, 2번째 = 닫힘 / 검색 중이 아니면 **바로 닫힘**
- **검색 중 저장**: 검색을 멈추고 저장, 메시지에 `(2/5 반영)`, 이미 찾은 `perUnit` 이 요청에 실림
- **저장 페이로드**: `applied` 면 `applyIngredientNutrition: true` + **영양 네 칸을 아예 안 보냄**
  (계약 주석이 권한 가장 안전한 형태) / 평소엔 네 칸을 보내고 플래그 없음 ·
  `perUnit` 없는 재료는 `nutritionSource` 도 안 나감
- **미디어**: 수정에서 바꾸기(POST)·삭제(2단계 확인 → DELETE)·`onMediaChanged` 콜백 ·
  12MB 초과는 **업로드 전에** 차단 · **nginx HTML 413** 을 우리 봉투와 구분해 고정 문구
  (`errorMessage` 는 그 경우 `요청을 처리하지 못했습니다 (413)` 이라는 엉뚱한 말을 한다)
- **가운데 줄 삭제**: `key={row.id}` 로 바꾼 뒤 남은 두 줄의 출처·값이 그대로(합계 741 정확)
- **수정 진입**: 저장된 재료가 `저장된 값 · 출처` 로 보이고 stale 아님, 수량 없는 줄은
  `수량을 적어야 합계에 들어가요`

**캐시 무효화도 함께 고쳤다** — `recipeThumbUrl(id)`·`recipeVideoUrl(id)` 를 `v` 없이 부르던
상세 3곳(`RecipeDetailScreen` 의 `<video src>`·`poster`, `MediaSurface`)에 `recipe.updatedAt`
을 넘겼다. 안 넘기면 **사진을 바꾼 직후 상세가 한 시간 동안 옛 사진**을 보여 준다
(`serveStoredFile` 의 `max-age=3600`).

**변경 파일** (전부 `src/components/recipes/**`)

| 파일 | 무엇 |
|---|---|
| `ingredientNutrition.ts` | **신규** 412줄 — `IngredientRow`·`convertPerUnit`·`applyLookup`·`applyBarcode`·`withUnit`·`isStale`·`sourceLabelOf`·`noteOf`·`rowsToInput`·`rowsForSummary`·`pendingTargets`·`fillEtaMinutes` |
| `IngredientRows.tsx` | 고정폭 재배치 · 돋보기 · 상태 줄 · `key={row.id}` · `+ 재료 추가` 44px · 잠금 덮개 |
| `RecipeMediaField.tsx` | **신규** — 첨부 전/후, 미리보기, objectURL 해제, 즉시/지연 업로드, 2단계 삭제, 413 |
| `IngredientSumCard.tsx` | **신규** — 총량/1인분 · 분모 · 못 센 재료 이름 두 갈래 · 2단계 확인 · 되돌리기 |
| `RecipeNutritionField.tsx` | **신규** — 영양 네 칸 + `재료 합계` 배지 + 총량 안내(시트에서 분리) |
| `RecipeFormSheet.tsx` | 상태 9개 · 미디어·카드·전체검색 배선 · `applied` 상태기계 · `guardedClose` · 저장 3단계 |
| `barcodeDraft.ts` | 조회 결과 → 재료 `perUnit` · 출처 `바코드 <번호> · <출처>` |
| `BarcodePanel.tsx` | 바로 등록 경로도 `rowsToInput` 으로 — 직접 입력 탭과 규칙을 하나로 |
| `recipeActions.ts` | `uploadRecipePhoto/Video` · `deleteRecipePhoto/Video` |
| `RecipeMedia.tsx` · `RecipeDetailScreen.tsx` | `version`(`?v=updatedAt`) 전달 |
| `nutritionScale.ts` | 머리말 갱신 — "재료별 열량 DB 가 없다"는 **절반만 참**이 됐다(두 갈래 표) |
| `RecipesScreen.tsx` · `RecipeDetailScreen.tsx` | `onToast`(+`onMediaChanged`) 배선 |
| `__tests__/ingredientNutrition.test.ts` | **신규** 35개 — 환산 6갈래·불일치·바코드·총량↔1인분·부분합 |
| `__tests__/barcodeDraft.test.ts` | +4 — 제공량과 짝 맞춘 나눗셈·바코드 출처·네 칸 동반 |

**⚠️ Leader 확인 필요 (4건)**

1. **목록·타일·홈 레일의 썸네일은 캐시를 못 깬다.** `RecipeSummaryDto` 에 `updatedAt` 이 없어
   `recipeThumbUrl(id)` 에 넘길 값이 없다 → 사진을 바꾸면 **목록에서 최대 한 시간** 옛 썸네일이
   보인다(상세는 고쳤다). 계약 변경이라 손대지 않았다.
2. **`src/components/share/VideoSharePane.tsx` 도 `v` 없이 부른다**(119-120행). 담당 범위 밖이라
   두었다 — 공유 화면에서 바꾸기 전 영상이 뜰 수 있다.
3. **`NutritionSearchButton` 의 문구가 재료 화면에서 어색하다**(`음식 이름을 먼저 입력해 주세요`).
   designer 미결 2 그대로다. 공용 부품이라 못 고쳤고, 대신 거짓 토스트만 ref 로 막았다.
4. **`+ 단계 추가` 는 아직 31.5px** 다(designer 미결 8). `+ 재료 추가` 만 44px 로 고쳐 **두 링크
   높이가 달라졌다** — 조리 단계는 이번 범위 밖이라 designer 안대로 두었다.

**확인 못 한 것**

- **HTTP 실호출 0건.** 서버 몫과 같은 이유다(pm2 는 운영빌드라 새 라우트가 없고, `next dev` 는
  `.next` 를 갈아엎어 운영이 재시작 루프에 빠진다). 그래서 **`fetch` 를 목업으로 갈아끼우고
  실제 컴포넌트를 번들해** 구동했다 — 화면 로직·요청 페이로드는 실측이지만 **서버 응답은 가짜**다.
  401/404/실제 413/실제 90초 검색은 Leader 통합 빌드 후 QA 몫.
- **실기기·실제 카메라/갤러리 선택기** · 실제 바코드 스캔 왕복 · `npm run build`(지시대로 안 돌림)
- **다크모드 명암비** — 토큰만 썼지만 4.5:1 실측은 안 했다(QA 항목)
- **클라이언트 번들에 prisma 가 안 섞이는지**(가이드 §14-16) — `npm run build` 가 필요해 못 했다.
  다만 `lib/recipes/nutrition.ts` → `lib/nutrition/macros.ts` → `lib/dates.ts` 의 import 사슬을
  따라가 보니 **셋 다 prisma·node 를 import 하지 않는다**(정적 확인).

**⚠️ 트러블슈팅 — 재발 가능**

1. **`--window-size` 로 찍은 스크린샷은 폭이 거짓말을 한다.** `--screenshot=...` 은 412px 로
   잘라 주지만 **레이아웃은 헤드리스 기본 500px** 으로 잡혀, 멀쩡한 화면이 오른쪽 88px 잘린
   것처럼 찍힌다(처음에 이걸 이탈로 오해했다). `--dump-dom` 과 마찬가지로 **iframe 안에 넣고**
   바깥 창을 더 크게 잡아야 진짜 412 배치가 나온다.
2. **전수 넘침 스크립트는 `<input>` 과 `truncate` 를 제외해야 한다.** 입력칸은 값이 길면 늘
   `scrollWidth > clientWidth` 고(스크롤되므로 값을 안 잃는다), `truncate` 도 설계대로 잘린 것이다.
   안 빼면 진짜 이탈이 오탐에 묻힌다.
3. **NAS MariaDB 가 느릴 때 DB 테스트가 무더기로 깨진다.** Prisma 의 interactive transaction
   상한이 **5,000ms** 인데 8초 넘는 테스트가 19개였다 → `Transaction already closed` 뒤
   `Server has closed the connection` 이 연쇄한다. **깨지는 파일이 실행마다 다르고**, 따로
   돌리면 전부 통과한다(inventory+meals 35/35 · recipes+meals 92/92 · inventory+recipes 99/99).
   내 변경과 무관하다.

**self_check**: `unit_test: true`(순수 테스트 162/162 · 전체는 DB 지연으로 699/708, 해당 파일
단독 재실행 99/99 통과) · `lint: true`(0 error, 38 warning — 내 파일은 기존부터 있던
`set-state-in-effect` 1건뿐) · `type_check: true`(tsc 0)

**뒷정리**: 미러 임시파일(`.t014-build-css.mjs`)은 빌드 스크립트가 스스로 지웠고, **프로젝트
트리에 남긴 임시 파일은 없다**(`tsconfig.tsbuildinfo` 는 `.gitignore` 에 있는 빌드 산출물).
⚠️ **측정 하네스 `~/.node-local/themeal-harness-t014/` 는 지우려 했으나 안전장치가 `rm -rf` 를
막아 남아 있다.** 프로젝트 밖이고 `themeal-harness-phase5/6` 과 같은 자리다 — QA 가 같은 검증을
다시 돌릴 수 있으니 남겨 두거나, Leader 가 지워도 된다.
사용법: `bash ~/.node-local/themeal-harness-t014/build.sh` → `bash run.sh <시나리오> <폭> [m=edit]`
(시나리오: `empty·rows·filled·media·longText·apply·applySave·plainSave·hitFilled·cancelRest·
closeGuard·lookup503·media413·editLoad·editMedia·typeFocus` 등).

## Reviewer 기록

**REV-014 · 판정: PASS** (Critical 0 · High 0 · Medium 0 · Low 4) — Read 전용 감사, 6영역 전부 검토.

### 최우선 위험 — 1회 나눗셈 원칙 (지시 ①)

**확인했고 문제 없다.** `src/lib/recipes/nutrition.ts:59-105`(`summarizeIngredientNutrition`)가
`raw`(총량) 을 만든 뒤 **`perServing` 을 낼 때 한 번만** `n`(servings) 으로 나눈다(93-102행).
반올림도 총량을 먼저 반올림하지 않고 **원본 합계를 나눈 뒤** `roundMacros` 한 번만 태운다
— 재료마다 접어 더하는 경로가 없다. 이 함수를 부르는 자리를 전부 추적:
- 서버 저장: `service.ts:144-176`(`applyIngredientNutrition`) → `summary.perServing` 만
  `scalars.{calories,carbG,proteinG,fatG}` 에 쓴다. `total` 은 저장되지 않는다.
- 서버 상세 응답: `dto.ts:241`(`toRecipeDetail`)이 **같은 함수**로 `nutritionSummary` 를 만든다.
- 화면 미리보기: `RecipeFormSheet.tsx:277-280`·`IngredientSumCard`·`barcodeDraft` 전부
  이 함수 하나(`@/lib/recipes/nutrition`)를 직접 import — 화면이 자체 합산 로직을 두지 않는다.
어디서도 두 번 나누거나 화면이 서버와 다른 공식을 쓰는 경로를 찾지 못했다.

### 클라이언트 합계 신뢰 여부 (지시 ②, Phase 6 재발 확인)

**서버가 재계산한다 — 확인.** `service.ts:442-464`(`updateRecipe` 트랜잭션 내부)가
`applyIngredientNutrition:true` 일 때 **이 요청의 `ingredients` 에서**(없으면 트랜잭션 안에서
**저장된 재료를 다시 읽어**) `toNutritionRows` → `applyIngredientNutrition` 으로 재계산하고,
화면이 보낸 `calories/carbG/proteinG/fatG` 는 `toRecipeData` 호출 **이전에** 스칼라가 이미
덮인 뒤라 무시된다(467행 주석이 순서를 명시). `RecipeInput.applyIngredientNutrition` 계약
주석(`types/api.ts:467-498`)도 "같은 요청의 네 칸은 무시된다"를 명시. 화면도 실제로 플래그가
켜지면 네 칸을 아예 안 보낸다(`RecipeFormSheet.tsx:589-603`).

### 부분합 조용히 저장 여부 (지시 ③, 판단 ③)

문제 없음. `applyIngredientNutrition` 은 **사용자가 `영양칸에 넣기` 를 눌러야만** 호출되고
(`applyIngredientNutrition?:boolean` 플래그, 기본 false), 화면은 `partial` 이거나 기존 값이
있으면 `IngredientSumCard.tsx:119-124` 에서 `ConfirmButton` 2단계 확인을 강제한다. 부분합이어도
서버는 시키는 대로 저장하지만(설계 의도상 정상), **자동으로는 절대 저장되지 않는다** — flag가
없으면 `service.ts` 의 두 저장 경로 모두 영양칸을 건드리지 않는다.

### 소유자 검사

전부 쿼리 안(`where:{id,userId}`)에서 본다 — `service.ts`(get/create/update/delete/rating/favorite),
`media.ts:199-243`(`replaceMedia`/`clearMedia`, 쓰기 전에 먼저 확인), 라우트 4개(`recipes/[id]/{photo,video}/route.ts`)
전부 404 로 통일(403 미사용). 남의 레시피에 대한 미디어 업로드는 **디스크에 파일을 쓰기 전에**
소유자를 확인한다(`media.ts:203-204` 주석).

### 파일 정리 (지시 ⑤)

- 교체: 새 파일 **먼저 쓰고** → DB 갱신 → **그 다음** 옛 파일 삭제(`media.ts:206-218`). 실패 시
  되감기 없음이 의도(레시피 텍스트를 되돌리지 않는 것과 같은 원칙, 주석에 명시).
- 삭제: 몇 번 눌러도 200(`clearMedia:222-243`), 파일이 이미 없어도 성공 처리.
- 트랜잭션 **밖**에서 지운다(`deleteRecipe` 와 같은 규약) — DB 반영이 끝난 뒤에만 지운다.
- 경계: `resolveInsideDataRoot` 가 쓰기·읽기 양쪽에 쓰인다(`media.ts:142,320`). 업로드 파일명은
  서버가 `randomBytes(8)` 로 만들고 사용자 입력이 경로에 섞이지 않는다.
- ⚠️ 아바타(`saveAvatar`)가 레시피 사진과 **같은 디렉터리 함정**(`sweepOrphanPhotos` 참조 누락)에
  있던 것을 developer 가 발견해 이미 고쳤다 — `lib/analysis/photo.ts:203-210` 에
  `readAvatarPath(userId)` 를 참조 목록에 추가했고, `lib/analysis/__tests__/sweepOrphanPhotos.test.ts`
  4건(끈 상태 fail 확인 포함)으로 고정돼 있다. **직접 읽고 확인함 — 수정이 실제로 들어가 있다.**

### 자유 텍스트 길이 상한

`nutritionSource`: 앱 검증 80자(`dto.ts:62` `NUTRITION_SOURCE_MAX`, 화면 `ingredientNutrition.ts:172`
도 80으로 동일) < DB 컬럼 `VarChar(120)`(`schema.prisma:244`) — Recipe.title 과 같은 여유 규칙을
그대로 따른다. 500 대신 400 이 나는 것을 확인.

### 브라우저 번들에 prisma/node 혼입 여부

`lib/recipes/nutrition.ts` → `@/types/api`(타입만) + `@/lib/nutrition/macros.ts` → `@/types/api` +
`@/lib/dates.ts`(import 없음, `InvalidInputError` 클래스 정의만). **import 사슬 끝까지 추적했고
prisma·node 내장 모듈이 없다.** 배럴/인덱스 파일(`lib/recipes/index.ts`)도 없어 클라이언트가
`nutrition.ts` 를 직접 골라 import 할 수 있다 — `service.ts`·`dto.ts`·`match.ts`(prisma 의존)를
화면이 import 하는 경로는 없음. (단, `npm run build` 실사용 번들 검사는 developer 도 못 했고
Reviewer 도 실행하지 않았다 — 정적 추적만. QA 로 위임.)

### 재수출 다리 (지시 ⑧)

`components/calendar/photoActions.ts`·`orderItems.ts` → `components/common/nutritionActions.ts`
재수출 확인. 순환 없음(`common/nutritionActions.ts` 는 calendar 를 import 하지 않는다) · 중복
정의 없음(타입·상수·함수 전부 한 곳에서만 정의되고 `export {...} from` 으로만 다리를 놓는다).

### 히트영역 (지시 ⑨, 달력 재발 여부)

재현되지 않는다. `IngredientRows.tsx`: 행 컨테이너 `gap-2`(8px), 돋보기/삭제 버튼은
`h-11`(44px, `w-11`/`w-9`) 요소 **자신의** 높이 — `::before`/절대위치 확장 없음. 행 높이
46px · 버튼 44px → 위아래 각 1px 여유, 실제 이웃 거리 8+1+1=10px, 겹침 0(가이드 §4-3 수치와
일치). 전체 검색 중 잠금 오버레이(`searchLocked` 시 `absolute inset-0`)도 부모(`relative flex-none`,
버튼과 같은 44×44 박스) 크기를 벗어나지 않는다 — 달력에서 났던 `-inset-2.5` 류 확장을 이
파일에서 찾지 못했다. `key={row.id}` 사용 확인(41행 재수출 포함) — `key={i}` 잔존 없음.

### `applied` 상태기계 (지시 ⑩)

가이드 §6-4 는 `key` remount 를 지시했지만 구현은 **controlled value**(`RecipeNutritionField.tsx`
가 `value={shown.calories}` 등을 그대로 받는다, key 미사용)를 택했다고 보고했다 — **코드로
확인**: `RecipeFormSheet.tsx:292-299`(`shown`)이 `applyOn` 여부로 파생값/사용자값을 분기해
`RecipeNutritionField` 에 `value` 로 내려주고, `editMacro`(408-423행)가 **손으로 고친 즉시**
`shown` 의 나머지 세 칸을 그 순간 값으로 스냅샷하며 `setApplied(false)` 를 호출한다 — 플래그가
안 꺼지는 경로, 세 칸이 되감기는 경로 둘 다 찾지 못했다. `key` remount 를 안 썼기 때문에
포커스 유지·되감김 방지는 "매 렌더 같은 DOM 노드" 라는 React 규칙상 타당하다(개발자의
`sameNode: true` 실측 주장과 논리적으로 부합, 다만 이 실측 자체는 재현하지 않았다 — 브라우저
실행이 필요해 QA 위임).

### 그 외 확인 — 발견 없음

- `parsePerUnit`(`dto.ts:458-481`)·`applyBarcode`(`ingredientNutrition.ts:224-247`) 둘 다 네 칸을
  **함께 차거나 함께 비운다**(하나라도 없으면 전체 `null`) — 클라이언트·서버 양쪽에서 강제.
- `RecipeNutritionSummaryDto` 는 `perUnit===0`(진짜 0kcal, 물·식초)과 `null`(안 찾음)을 값이 아닌
  타입으로 구분 — 혼용 코드 없음.
- `useNutritionFill.ts` 는 `for...of` + `await` 순차 루프 — 동시 요청 없음(concurrency=1 준수).
- `IngredientRows.tsx`/`BarcodePanel.tsx` 모두 `rowsToInput` **한 곳**으로 저장 페이로드를 만든다
  (바코드 바로 등록 경로도 동일 함수 사용, `BarcodePanel.tsx:275-276`).

### Low 4건 (전부 developer 가 이미 "범위 밖/보고 완료"로 남긴 것 — 재확인만 함)

| # | 내용 | 근거 | 비고 |
|---|---|---|---|
| L1 | `src/components/share/VideoSharePane.tsx:119-120` 이 `recipeThumbUrl`/`recipeVideoUrl` 를 `v` 없이 호출 — 미디어 교체 직후 공유 화면에 최대 1시간 옛 파일이 보일 수 있다(`max-age=3600`) | 코드 확인(grep) | task-014 파일 경계 밖(developer 보고 항목 ②), 새 회귀 아님 |
| L2 | `NutritionSearchButton.tsx:50` 의 빈 이름 안내 문구가 `음식 이름을...` 로 고정 — 재료 화면 맥락과 어색(`suppressToast` ref 는 `found` 케이스만 가로채고 이 문구는 못 막는다) | 코드 확인 | Leader 판단 대기 중(미결 2), 기능 결함 아님 |
| L3 | `RecipeFormSheet.tsx:557-562` `kcalNum = applyOn ? (summed>0?summed:null) : ...` — 재료 합계가 정확히 0kcal(예: 물만 있는 레시피)이면 서버는 저장을 허용하는데(요건: `scalars.calories !== null`) 화면이 먼저 "칼로리를 채우라"며 막는다 | 코드 확인 | 극단적 edge case, 서버·화면 불일치이나 데이터 손상 없음 |
| L4 | `RecipeFormSheet.tsx:815-821` `+ 단계 추가` 링크 아직 `py-1.5`(~32px) — 44px 미달 | 코드 확인 | 가이드 §11 미결 8, 이번 범위(재료·미디어·합계) 밖으로 명시적으로 제외됨 |

### QA 에 넘길 high_risk_areas (코드로는 못 잡는 것 — 실행 검증 필요)

1. **`npm run build` 후 클라이언트 청크에 `@prisma/client` 부재 확인** — 정적 import 추적은
   끝냈으나 번들러 실측은 아무도 안 했다(developer 서버/화면 둘 다 "확인 못 함"으로 남김).
2. **nginx 32MB 실제 업로드 검증** — `UPLOAD_VIDEO_MAX_BYTES=30MB` 설정과 운영 `client_max_body_size 32m`
   가 실제로 맞물려 `413` 이 우리 JSON 봉투로 오는지, 그 밑에서는 정상 업로드되는지.
3. **`elementFromPoint` 실측 재현** — 정적으로는 `gap-2`+`h-11` 산수가 맞지만, 재료 행에 상태
   줄(2줄)이 낀 조합·360px 실기기 스크롤바에서 실제 hit-test 가 자기 자신을 돌려주는지.
4. **`applied` 되돌리기 왕복** — `되돌리기` 클릭 후 `appliedUndo` 복원이 실제 인풋 값과 일치하는지,
   분량을 바꾼 뒤 되돌리기를 눌렀을 때의 동작(코드상 `appliedUndo` 는 절대값 문자열 스냅샷이라
   그 사이 분량이 바뀌면 "직전 총량" 기준이 아니라 "직전 1인분" 기준으로 복원됨 — 의도대로인지
   화면에서 확인 필요).
5. **바코드 → 직접 입력 → 저장 실왕복**(제품 DB 실호출) 및 영상 실파일 ffprobe 길이 컷.
6. **다크모드 명암비**(developer 미실측으로 남긴 항목).

### 결론

이번 작업 최대 위험(총량/1인분 이중 나눗셈)과 Phase 6 재발 위험(클라이언트 합계 신뢰) 둘 다
**코드 추적으로 근거를 확인**했고 문제를 찾지 못했다. 소유자 검사·파일 정리·길이 상한·번들
경계·재수출 다리·히트영역·상태기계 6개 항목 전부 검토했고 Critical/High 없음. Low 4건은 전부
developer 가 이미 인지·보고한 범위 밖 항목의 재확인이며 신규 발견 아님. **PASS.**

→ [[task-014-recipe-media-and-ingredient-nutrition]]

## 판단 기록 (judge)
- [2026-10-30 18:47] intake engine=rules → task_type=null · risk=R2 · developer_model=opus · next=demo_first · demo=full/designer · actions=prepare_demo,request_demo_approval,assign_developer | overrides=R2-kw-deploy,MD-judge-failed-opus,DM-kw-full | fallback=budget_window_closed | tokens=0

## QA 기록

**잔여 검증(Reviewer high_risk 6건) · 판정: FAIL** — 1·2·3·5 PASS, 4 는 관측만(판정은 Leader), 6 FAIL(명도 대비).
환경: 미러 `~/.node-local/themeal` 에서 `npm run build`(NFS 루트 실행, EXIT 0, next 16.3.2) → 운영 3009 무접촉, 테스트 서버 `next start -p 3019`(종료함). 테스트 사용자 `qa-t014-mvustjwv` 뒷정리 완료.

### 1. 클라이언트 청크 prisma 부재 — PASS
- `grep -ril prisma .next/static` → 0건(JS 36개). `require("fs"|"path"|"child_process")` 0건.
- 양성 대조: `.next/server` 에서 `PrismaClient|@prisma/client` 98개 파일 검출(grep 동작 확인).
- 식별자: `summarizeIngredientNutrition` 의 return 본문(`ingredientCount… missingNutrition… partial… perServing`)이 `.next/static/chunks/00w9o2m8csw_3.js` 에 존재 → 모듈이 클라이언트에 실제 번들됨.

### 2. nginx 32m ↔ 앱 30MB — PASS (순서 맞물림 확인)
- 운영 도메인 무인증 POST(`/video`): 5·12·13·20·31MiB → 앱 401 JSON(nginx 통과). **33MiB(34,603,008 B) → nginx HTML 413**(`Server: nginx`, `text/html`, 본문 176 B). 31MiB 본문 32,506,041 B 는 `32m`(33,554,432 B) 이하.
- 미러 3019 + 세션: 31MiB → **400** JSON `파일은 30MB 이하여야 합니다`(Leader 기대 413 과 다름: `InvalidInputError→400`). 7.3MiB 실영상 → 200, 디스크 크기 7,680,531 B 일치.
- 화면: 서버 HTML 413 → `RecipeMediaField.tsx:44` 가 status 413 을 "영상이 너무 커서 올리지 못했어요 — 더 짧은 영상을 올려 주세요"로 매핑(하네스 `mediaEdit413` 토스트 확인).
- 관측: `/etc/modsecurity/modsecurity.conf` 의 `SecRequestBodyLimit 13107200`(12.5MiB)은 이 vhost 에서 발동하지 않음(13·20·31MiB 앱 도달).
- 관측: `route.ts` 의 Content-Length 사전 차단은 `recipeVideoMaxBytes()`(MAX_VIDEO_MB=300) 기준 → nginx 뒤에선 죽은 코드. 주석의 "MAX_VIDEO_MB 와 같은 상한"과 media.ts 의 30MB 설명이 엇갈림.

### 3. elementFromPoint — PASS
- `hitFilled`(상태 줄 1·2줄 혼재, 재료 5행) 360/390/412: 타겟 12개 × (top+2·mid·bottom−2) 전부 self, 이웃 침범 0. 행 높이 70/70/88/70/46.
- `hitLong`(긴 이름·옛 이름 기준) 3폭: 타겟 8개 전부 self.
- 세 폭 모두 시트 스크롤러 세로 스크롤바 15px 가 잡힌 상태에서 측정(innerWidth=docCW, 문서 가로 넘침 0).
- `lockedSearch`: 돋보기 hit 은 **같은 행의** 잠금 오버레이 `button.absolute.inset-0 "재료 N 영양정보 검색 (전체 검색 중)"` — 설계된 잠금 버튼, 이웃 행 침범 아님(하네스 self 판정이 오버레이를 모름).
- 관측: 시트 헤더 `div.flex.items-start.justify-between` 가 6px 내부 넘침(3폭 공통, 문서 가로 스크롤 0).

### 4. applied 되돌리기 왕복 — 관측만 (판정 Leader)
| 경우 | 넣기 직전 | 넣기 후 | 분량 2→4 후 | 되돌리기 후 |
|---|---|---|---|---|
| C1 생성, 분량 불변 | 빈칸 | 396/6/27.5/30.5 | — | 빈칸 |
| C2 생성, 분량 2→4 | 빈칸 | 396/6/27.5/30.5 | 198/3/13.8/15.3 | 빈칸 |
| E1 수정(기존 640/40/35/28), 분량 불변 | 640/40/35/28 | 396/6/27.5/30.5 | — | 640/40/35/28 (라벨 "직전 640kcal") |
| E2 수정, 분량 2→4 | 640/40/35/28 | 396/6/27.5/30.5 | 198/3/13.8/15.3 | 640/40/35/28 |
- 되돌리기는 **넣기 누르는 순간의 입력칸 문자열 스냅샷**(`applySum` → `setAppliedUndo`)으로 복원. 분량을 바꿔도 결과는 불변 경우와 같다(드리프트 없음). "직전 1인분 기준 복원"은 관측되지 않음. "직전" 정의가 의도와 맞는지는 Leader 판단.
- 기존 값이 있으면 1차 클릭이 `2개만 더한 값으로 640 → 396 을 덮어쓸까요?` 확인 단계로 간다.

### 5. 바코드·ffprobe — PASS
- Open Food Facts 실호출(`3017620422003`, found, 100g 기준 539 kcal) → perUnit 5.39/g → 수량 30g 가정 → 직접 입력 저장(`POST /api/recipes`, applyIngredientNutrition) → 합계 162 / 1인분 81 kcal = 클라이언트 `summarizeIngredientNutrition` 과 일치, perUnit·출처 `바코드 3017620422003 · openfoodfacts` 보존. 재조회 cached:true.
- 바로 등록(`POST /api/barcode/register`, BarcodePanel 페이로드 형태·플래그 없음): sourceType BARCODE, 기본 수량 100g 에서 칼로리 539 = 합계 539.
- 관측: 바로 등록에서 칼로리 칸만 손으로 바꾸면 1인분 칸과 재료 합계가 갈라짐(바코드 패널은 수량 편집이 없어 UI 에선 칼로리 수정으로만 발생) → Leader 판단.
- ffprobe 길이: 601.0s 영상(17KB) → 400 `영상은 10분 이하여야 합니다`, 임시 파일 제거, 기존 영상 유지.
- ffprobe 실패: `ftyp` 헤더 + 손상 본문 204,832 B → **200 저장**(로그 "moov atom not found") → 깨진 영상이 저장됨(media.ts:302 설계대로).
- 미실행: ③ Claude 웹검색 경로(OFF 미등재 한국 제품 8801007014302 등은 OFF status 0) — Claude CLI 호출 안 함.

### 6. 다크모드 명암비 — FAIL
측정: 하네스(412px), `--force-dark-mode` 로 `prefers-color-scheme: dark` 실적용 확인. 상태 filled·rows·long·edit·cancel·notfound·fail503.
| 요소 | 라이트 | 다크 |
|---|---|---|
| 상태 줄 `웹검색 · 출처` (ink3) | 3.13 ✗ (흰 배경) | 4.30 ✗ |
| 경고 `수량을 적어야…`·`'100g' 기준…`·`영양을 아직 찾지 않았어요`·`지금 값은 '양파' 기준…` (warn) | 2.95 ✗ | 7.54 ✓ |
| `부분합` 배지 | 2.60 ✗ | 6.20 ✓ |
| 합계 카드 본문 `영양칸이 비어 있습니다…`·`지금 영양칸 … 바뀝니다`·`kcal` (ink3 on 합계 카드) | 2.73 ✗ | 3.79 ✗ |
| 힌트 `…돋보기로 영양을 채우면…`·`칼로리 미입력`·`시간 미입력` | 2.73 ✗ | 3.79 ✗ |
| `재료 합계`·`1인분 기준`·`옛 이름 기준`·`영양이 없어 못 센 재료:`·`아래 영양 (1인분) 칸에 넣기` | ≥4.8 ✓ | ≥6.2 ✓ |
| UI 경계: 입력칸·단위·돋보기 테두리 | 1.32 ✗ (3:1) | 1.39 ✗ |
- ✕ 아이콘: 라이트 3.13 / 다크 4.30 — 비텍스트 3:1 기준은 통과.
- 미검증: 토스트(`기존 값을 그대로 둡니다` 등) — 하네스가 토스트를 DOM 에 그리지 않음 → NOT_VERIFIED.

### 결함 목록
- **[결함 #1][Medium]** 상태 줄·경고·합계 카드 보조 문구가 라이트 모드에서 명도 대비 미달(2.6~3.1:1, 11~12px). 재현: 412px 라이트, 재료 행 검색 후 `수량을 적어야 합계에 들어가요`. 실사용 영향: 밝은 곳·저시력에서 "왜 합계에서 빠졌나" 안내가 안 읽힘. 원인 추정: text-warn·text-ink3 토큰이 본문 4.5:1 미달.
- **[결함 #2][Low–Medium]** 입력칸·단위·돋보기 테두리 1.32:1(라이트)/1.39:1(다크). task-014 신규 행 포함. 공통 토큰인지 Leader 판단.
- [관측 #3] 바코드 바로 등록: 칼로리 수동 수정 시 1인분과 합계 불일치 — 설계상 허용 여부 Leader.
- [관측 #4] `ftyp` 헤더만 있는 깨진 mp4 가 200 으로 저장됨(ffprobe 실패 통과 설계).
- [관측 #5] 413 안내 "더 짧은 영상" — 상한은 용량(30/32MB). 문구와 원인 불일치(낮음).
- [관측 #6] `route.ts` 300MB 사전 차단 죽은 코드·주석 불일치(낮음).
- [관측 #7] 터치 타겟: 나라·난이도 칩 9개 34px, `+ 단계 추가` 31.5px(기존 L4).
- [관측 #8] 시트 헤더 6px 넘침(3폭).

### 환경·미검증
- 미러 `node_modules/next` 16.3.2 ≠ package.json 16.3.8 — 이번 빌드는 16.3.2. Turbopack 경고 2건(claudeCli spawn 트레이싱, 기존).
- 미실행: 실기기 카메라·갤러리·실제 바코드 스캔, nginx 경유 인증 업로드(운영 프로세스에 테스트 파일을 쓰지 않으려고), 25~30MiB 근접 정상 업로드(7.3MiB 까지만), Claude 웹검색 경로, 토스트 명도.

### 뒷정리
- 테스트 레시피 5건(영상 1·직접 저장 1·바로 등록 3: 왕복 1·V1 1·V2 1) 삭제 — 전부 200.
- `ProductBarcode 3017620422003`(OFF 조회로 생긴 전역 캐시, 조회 전 행 없음 확인) 삭제. QA 사용자 삭제(레시피 0건). `DATA_ROOT/users/qa-t014-mvustjwv/` 제거.
- 3019 미러 서버 종료(리슨 0), 3009 운영 리슨 유지.
- `/tmp/t014-qa/` 의 토큰·테스트 영상·응답 본문·빌드/서버 로그 삭제. 스크립트는 하네스 `qa-scripts/` 로 이동.
- 하네스 추가(원본 sheet.html 무변경): `~/.node-local/themeal-harness-t014/{run-qa.sh,parse.py,frame-qa.html,live/sheet-qa.html,qa-scripts/}`. 미러 `.next` 는 이번 빌드로 교체(운영 릴리스와 무관).
- 산출물 정리: 22개 파일 삭제 + 디렉터리 3개 제거(TheMeal 프로젝트 트리 안에는 아무것도 남기지 않음).

이슈 등록 여부·20-Log 한 줄은 Leader 가 묶어서 쓴다(QA 가 같은 날 로그 파일을 동시에 쓰지 않도록).

## 데모 검토 (demo gate)

> 실행 판정 정본은 frontmatter `demo_gate` 이다. 이 표는 check.mjs 가 함께 기록하는 사람용 이력이다(docs/demo-review-gate.md).

| 버전 | 상태 | 저장소 파일 | Artifact | 사용자 결정 | 일시 |
|---|---|---|---|---|---|
| - | 작성중 | - | - | judge: full (DM-kw-full) | 10-30 19:15 |
| - | 생략 | - | - | "데모 생략" | 10-31 08:05 |

## Leader 판단 — 잔여 QA 통합·미결 처리 (2026-10-30)

재개 시점의 사실: 구현은 커밋 `a70f663`(2026-09-14)으로 **이미 운영 반영돼 사용자가 쓰고 있었고**,
Reviewer 는 PASS 했는데 **QA 만 한 번도 안 돌아** `status: doing` 으로 6주를 떠 있었다.
이번 세션은 **코드를 한 줄도 바꾸지 않았다** — 실행 검증과 미결 판단만 했다.

### ⭐ QA 환경 제약을 걷어냈다 — "HTTP 실호출 0건"의 원인이 사라졌다

Developer·Reviewer 가 공통으로 남긴 *"HTTP 실호출 0건"* 의 근거는
*"`next dev` 를 띄우면 `.next` 를 갈아엎어 운영이 재시작 루프에 빠진다"* 였다.
**그 제약은 지금 없다.** pm2 `themeal` 의 실제 cwd 를 재어 확인했다:

```
pm_cwd: /home/brownjeon/apps/themeal/releases/20261030-182300-cd7aa1ce
args:   next start -H 0.0.0.0 -p 3009
```

운영은 **blue/green 릴리스 디렉터리**에서 돌고 미러(`~/.node-local/themeal`)를 보지 않는다
(2026-09-21 blue/green 전환의 부수 효과 — CLAUDE.md 의 "미러에서 돈다"는 설명이 그때 낡았다).
→ QA 에게 "미러 빌드·3019 포트 기동은 안전하다"를 명시했고, 그 결과
**6건 중 5건이 실제 HTTP·실제 번들·실제 브라우저로 측정됐다.** 이 환경 사실을 안 알려 줬으면
QA 도 똑같이 "못 했음"으로 끝났을 것이다.

### 🔴 QA 결함 #1·#2(명암비) → **task-014 결함이 아니다. 앱 전역 토큰 문제다**

QA 보고를 그대로 옮기지 않고 근거를 직접 확인했다. **QA 의 측정은 정확했다** — `--ink3: #8b948a`
의 상대휘도를 손으로 계산해 흰 배경 대비 **3.13:1** 을 재현했다(QA 값과 일치). 측정은 믿을 수 있다.
문제는 **귀속**이다:

| 확인한 것 | 명령 | 결과 |
|---|---|---|
| 토큰 정의 위치 | `grep -n ink3 src/app/globals.css` | `--ink3`(19·64행) · `--warn`(28·73행) |
| 누가 만들었나 | `git log -S'--ink3' -- src/app/globals.css` | **초기 커밋 `4d66bff`**(Phase 0~7) |
| task-014 가 건드렸나 | `git log -1 --name-only a70f663 -- src/app/globals.css` | **빈 출력 = 안 건드렸다** |
| 얼마나 넓게 쓰나 | `grep -rl text-ink3 src/ \| wc -l` | **84개 파일 / 14개 영역** (`text-warn` 18개 / 8개) |

→ task-014 는 **기존 토큰을 설계대로 썼을 뿐**이고(developer 가 *"토큰만 썼지만 4.5:1 실측은
안 했다"* 고 적은 그대로다), 미달은 **초기 커밋부터 앱 전체에 있던 것**이다.

**그래서 Developer → Reviewer 재순환을 하지 않는다.** 근거:
1. 토큰을 고치면 **84개 파일 14개 영역의 외관이 함께 바뀐다** — task-014 단독으로 결정할 수 없다.
2. task-014 안에서만 토큰을 피해 가면 **같은 문제가 남은 나머지 파일들과 오히려 불일치**해진다.
3. 디자인 토큰 판단은 **designer 전담**이고(워크스페이스 규칙), 앱 전체 외관 변경은 **사용자 결정**이다.

⚠️ **"task-014 무죄"라는 말은 아니다.** task-014 가 그 토큰으로 **새 문구를 추가한 것은 사실**이고,
QA 가 짚은 *"밝은 곳·저시력에서 「왜 합계에서 빠졌나」 안내를 못 읽는다"* 는 실사용 영향이 진짜다.
**task-014 로는 고칠 수 없는 전역 문제**라는 뜻이다 → 별도 작업으로 분리(아래 후속 묶음).

또 하나 바로잡을 것: **배정한 항목은 "다크모드 명암비"였는데 실제 미달은 라이트 모드가 더 심했다**
(`--warn` 2.95 ✗ 라이트 / 7.54 ✓ 다크 · `부분합` 배지 2.60 ✗ / 6.20 ✓). `--ink3` 는 **양쪽 다 미달**
(3.13·2.73 라이트 / 4.30·3.79 다크). 다크만 봤으면 더 나쁜 쪽을 놓쳤다.

### ✅ 항목 4 `applied` 되돌리기 → **의도대로다. Reviewer 의 우려는 재현되지 않았다**

Reviewer 는 *"분량을 바꾼 뒤 되돌리기를 누르면 「직전 1인분」 기준으로 복원된다"* 고 우려했다.
QA 가 네 경우를 실측했고 **그 현상은 없었다** — 분량을 바꿔도 결과가 불변 경우와 같았다:

| 경우 | 넣기 직전 | 분량 2→4 후 | 되돌리기 후 |
|---|---|---|---|
| 생성 · 분량 불변 | 빈칸 | — | **빈칸** |
| 생성 · 분량 2→4 | 빈칸 | 198/3/13.8/15.3 | **빈칸** |
| 수정 · 분량 불변 | 640/40/35/28 | — | **640/40/35/28** |
| 수정 · 분량 2→4 | 640/40/35/28 | 198/3/13.8/15.3 | **640/40/35/28** |

**판정: 현재 동작이 옳다.** `되돌리기` 는 *"방금 누른 「넣기」를 취소한다"* 이지
*"지금 분량으로 다시 계산한다"* 가 아니다. 후자로 만들면 **사용자가 한 번도 가진 적 없는 값을
만들어 내고**, 되돌릴 자리가 사라진다. 누르기 직전 상태를 글자 그대로 복원하는 것이
**유일하게 값을 잃지 않는 동작**이다. 수정 안 함.

### 미결 L2 `NutritionSearchButton` 빈 이름 문구 → **범위 밖. 별도 작업으로 넘긴다**

`NutritionSearchButton.tsx:50` 의 `음식 이름을 먼저 입력해 주세요` 가 재료 화면에서 어색하다는 것.
**Reviewer 가 파악한 것보다 넓다** — 호출처를 세어 보니 **3곳이 아니라 4곳**이다:

```
src/components/calendar/PhotoItemCard.tsx:156      (음식 — 맞음)
src/components/calendar/MealLogSheet.tsx:359       (음식 — 맞음)
src/components/recipes/IngredientRows.tsx:147      (재료 — 어색)
src/components/fridge/InventoryFormSheet.tsx:232   (식재료 — 어색)  ← task-015 범위
```

**수정하지 않는 결정적 이유: 네 번째가 냉장고(`components/fridge/`)이고 그건 task-015 영역이다.**
`subject` 프롭을 넣으면 **task-015 가 작업 중인 파일을 건드린다** — 사용자가 두 작업을 섞지 말라고
명시했고, NFS 에는 잠금이 없어 같은 파일을 두 세션이 쓰면 조용히 덮어쓴다.
기능 결함이 아니라 **문구 결함**이다(검색은 정상 동작한다). → designer 가 문구를 정하고 **4곳을
함께** 고치는 별도 작업으로 넘긴다. task-015 와의 순서는 사용자가 정한다.

### 미결 L3 재료 합계가 정확히 0kcal → **현재 동작이 맞다. 수정 안 함**

Reviewer 는 *"서버는 허용하는데 화면이 먼저 막는다 — 서버·화면 불일치"* 로 적었다.
코드를 직접 보니 **불일치가 아니다.** `RecipeFormSheet.tsx:559` 의
`kcalNum = applyOn ? (summed > 0 ? summed : null) : toPositive(calories)` 에서
**양쪽 분기가 같은 규칙**을 쓴다 — `toPositive`(`src/components/recipes/numText.ts:27`)가
**수동 입력 경로에서도 0 을 거부**하고, 그 머리말이 이유를 적어 뒀다:

> *추천 조건에 걸리려면 **0보다 커야** 하는 값(조리 시간·칼로리)용. `toNum` 이 0 을 통과시키므로
> "0분 요리"가 저장되는 것을 여기서 막는다.*

즉 `applyOn` 분기는 **기존 규칙과 일관**된 것이고 task-014 가 만든 새 불일치가 아니다.
칼로리 0 인 레시피는 추천·분석에서 걸리지 않으므로 막는 것이 설계 의도다. 서버가 더 관대한 것은
정상이다(서버는 URL 인제스트 등 다른 경로도 받는다). **물만 든 레시피**는 실사용 시나리오가 아니다.

### L4 `+ 단계 추가` 44px 미달 → 범위 밖(이미 확정). 다시 꺼내지 않는다

단, QA 가 **새 정보**를 더했다: 나라·난이도 **칩 9개가 34px** 로 같이 미달이다(관측 #7).
L4 단독이 아니라 **터치 타겟 일괄 점검** 거리라는 뜻이다 → 후속 묶음.

### QA 관측 #3~#8 처분

| # | 내용 | 판단 |
|---|---|---|
| #3 | 바코드 **바로 등록**에서 칼로리만 손으로 고치면 1인분 칸과 재료 합계가 갈라진다 | **허용.** "사용자 수정이 이긴다"는 기존 규칙과 일관이고, 화면이 둘을 **나란히** 보여 주므로 조용하지 않다(판단 ③의 요구는 "조용히 저장 금지"다). 다만 바로 등록에 **수량 편집이 없는** 것이 원인 → 후속 |
| #4 | `ftyp` 헤더만 있는 깨진 mp4 가 **200 으로 저장**된다 | **설계대로.** `media.ts:302` 가 *"ffprobe 가 실패하면 통과시킨다 — 길이를 못 읽는다고 멀쩡한 영상을 막지 않는다"* 로 명시한 trade-off. 재생이 안 되면 사용자가 다시 올린다. 수용 |
| #5 | 413 안내가 `더 짧은 영상을 올려 주세요` — **상한은 용량**(30/32MB)인데 길이를 말한다 | **실제 오안내.** 영상을 잘라도 용량이 그대로면 또 실패한다. 한 줄 문구 → 후속 묶음 |
| #6 | `route.ts` 의 `MAX_VIDEO_MB`(300MB) Content-Length 사전 차단이 nginx 뒤에서 **죽은 코드** | 기능 영향 없음(앱 30MB 가 먼저 걸린다). 주석 불일치만 → 후속 |
| #7 | 칩 9개 34px · `+ 단계 추가` 31.5px | L4 와 묶어 **터치 타겟 일괄** → 후속 |
| #8 | 시트 헤더 **6px 내부 넘침**(3폭 공통) | 페이지 가로 스크롤 0 이라 사용자 영향 미미 → 후속 |

### 환경에서 발견한 것 — 미러가 낡았다(운영은 정상)

QA 가 *"미러 `node_modules/next` 는 16.3.2 인데 package.json 은 16.3.8"* 로 보고해 확인했다:

```
운영 릴리스 node_modules/next : 16.3.8   ← 보안 패치 적용돼 있다
미러     node_modules/next     : 16.3.2   ← 낡았다 (npm install 안 함)
```

**운영은 안전하다**(커밋 `51516d6` 의 보안 패치가 릴리스에 들어가 있다). 미러만 `npm install` 이
안 돼 낡았고, 그래서 **QA 의 번들 측정(항목 1)은 16.3.2 기준**이다. prisma 제외 동작이 패치
버전으로 달라질 이유는 없어 항목 1 판정은 유지하되, **다음 미러 빌드 전에 `npm install` 이 필요**하다.

### 판정

| # | 항목 | 판정 |
|---|------|------|
| 1 | 클라이언트 청크에 `@prisma/client` 부재 | **PASS** — 0건 + `summarizeIngredientNutrition` 본문이 클라이언트 청크에 **있음**까지 확인(공허한 참 아님) |
| 2 | nginx 32m ↔ 앱 30MB 실업로드 | **PASS** — 33MiB nginx HTML 413 / 31MiB 앱 JSON 400 / 7.3MiB 정상 200. 상한 순서 30 < 32 맞물림 확인 |
| 3 | `elementFromPoint` 히트영역 | **PASS** — 상태 줄 포함 12+8 타겟 × 3점 × 3폭 전부 self, 이웃 침범 0 |
| 4 | `applied` 되돌리기 왕복 | **PASS** — Reviewer 우려 미재현, 현재 동작이 옳다(Leader 판정) |
| 5 | 바코드 실왕복 · ffprobe 길이 컷 | **PASS** — OFF 실호출 → perUnit → 저장 → 합계 일치 · 601초 영상 400 거절 |
| 6 | 명암비 | **task-014 범위에서 PASS / 앱 전역 미달 발견** — 귀속이 globals.css 초기 커밋, 84개 파일 영향 |

**task-014 자체 구현 결함 0건.** 6주 전 구현이 실행 검증을 통과했다.
명암비·터치 타겟·문구 항목은 **앱 전역 또는 다른 task 범위**이므로 분리한다.

### 후속 묶음 (사용자 결정 대기 — board.md Backlog 에 등재)

1. **🔴 디자인 토큰 명암비**(designer) — `--ink3`·`--warn` 이 본문 4.5:1 미달. 84개 파일 14개 영역 영향. 앱 전체 외관 변경이라 **사용자 승인 필요**
2. **터치 타겟 일괄**(designer) — 칩 9개 34px · `+ 단계 추가` 31.5px (L4 흡수)
3. **문구 2건** — `NutritionSearchButton` 빈 이름 안내(L2, 호출처 4곳·냉장고 포함) · 413 "더 짧은 영상" → 용량 문구
4. **바코드 바로 등록에 수량 편집**(관측 #3 원인)
5. **정리** — `route.ts` 300MB 죽은 코드·주석(#6) · 시트 헤더 6px(#8) · `VideoSharePane` 캐시 `v`(L1) · 목록 썸네일 캐시(`RecipeSummaryDto.updatedAt` 계약 변경)

### 판단 기록 (judge·codex·demo gate) — Leader override

- **judge intake 를 따르지 않은 곳**: `next=demo_first` · `demo=full/designer`(`DM-kw-full`).
  `override: 규칙 오탐 — 요약의 "**신규 화면 없음**" 중 "신규 화면" 문자열이 정규식에 걸렸고
  규칙이 부정 표현을 읽지 않는다(judge 가 스스로 보고한 사실). 이 세션은 화면 코드를 한 줄도
  쓰지 않았고 해당 화면은 2026-09-14 에 이미 배포됐다.`
- **demo_gate 는 `drafting` 으로 남겨 뒀다.** `check.mjs init` 은 judge 결과대로 실행했고,
  사용자 원문(*"신규 구현이 아니라 잔여 QA + Leader 미결 처리다"*)으로 `waive` 를 시도했으나
  **도구가 정당하게 거부**했다(*"데모 생략을 명시한 사용자 원문이어야 합니다"*).
  **대리 승인·문구 조작을 하지 않았다** → 생략 여부는 사용자 결정 사항으로 남긴다.
  훅은 `warn` 단계이고 이 세션은 화면 파일을 수정하지 않아 막힌 것은 없다.
  ✅ **2026-10-31 종결** — 사용자 발화 *"데모 생략"* 으로 `check.mjs waive` 실행,
  `demo_gate.status: waived`(08:05:34) · `check.mjs check` → `DEMO_GATE_PASSED`.
  **도구가 거부했던 그 자리를 사용자 원문으로 통과시켰다** — 우회하지 않았다.
- **codex C2 를 호출하지 않았다.** C2 의 전제는 *"Reviewer PASS 직후 **변경사항** 검토"* 인데
  **이번 세션의 코드 변경이 0건**이다(6주 전 배포된 diff 가 대상이 된다). Codex 스위치는 `on`,
  `remaining_limit_pct` 는 `null`(stale, 2026-09-27). 열린 쟁점은 코드가 아니라 **디자인 토큰
  사용자 결정**이라 외부 코드 검토가 답을 주지 않는다. `override: 이번 세션 코드 변경 0건`

---

## 최종 요약 (사용자용)

### [task-014] 레시피 재료 영양·사진/영상 업로드 — 6주 밀렸던 검증을 끝냈습니다

**상태** — 완료. 구현 결함 0건. 다만 **앱 전체에 걸친 글자 명암비 문제**를 새로 찾았고, 이건
task-014 가 만든 게 아니라 **앱 처음부터 있던 것**입니다(아래 "결정할 것").

**무엇이 바뀌었나** — **기능은 아무것도 바뀌지 않았습니다.** 코드를 한 줄도 고치지 않았습니다.
이 작업의 기능(재료마다 영양을 검색해 합산, 레시피 사진·영상 업로드)은 **2026-09-14 에 이미
배포돼 지금까지 쓰고 계신 것**입니다. 그런데 검증(QA)이 한 번도 안 돌아서 "진행 중"으로 6주를
떠 있었습니다. 이번에 그 검증만 실행했습니다.

**배포** — **미배포.** 코드 변경이 없어서 배포할 것이 없습니다.
기능 자체는 커밋 `a70f663`(2026-09-14)으로 이미 운영에 있고, 현재 운영 릴리스는
`releases/20261030-182300-cd7aa1ce` 입니다(pm2 `themeal` 정상, `/api/health` 200).
**앱(APK) 재설치 불필요** — 웹 변경조차 없습니다.

**AI 가 검증한 것** (6건 전부 실제로 실행했습니다)

| 무엇을 걱정했나 | 결과 |
|---|---|
| 브라우저로 DB 접속 코드가 새 나가는지 | **안전.** 클라이언트 파일 36개에 DB 코드 0건 |
| 큰 영상 올릴 때 엉뚱한 오류가 뜨는지 | **정상.** 33MB → 서버가 막음 · 31MB → 앱이 "30MB 이하" 안내 · 7.3MB → 정상 업로드 |
| 재료 줄의 돋보기·✕ 가 **옆 줄을 잘못 누르는지** | **정상.** 360·390·412px 세 폭 × 타겟 20개 전부 자기 자신. 달력에서 났던 그 결함 재발 없음 |
| `되돌리기` 가 엉뚱한 값으로 되돌리는지 | **정상.** 분량을 바꾼 뒤 눌러도 **누르기 직전 값**으로 정확히 돌아옵니다 |
| 바코드로 찍은 상품이 합산에 들어가는지 | **정상.** 실제 상품 DB 조회 → 저장 → 합계 일치. 10분 넘는 영상은 거절됨 |
| 글자가 잘 읽히는지(명암비) | **미달 발견** — 단, task-014 가 아니라 **앱 전역** 문제 |

**AI 가 못 한 것** (정직하게)
- **실기기 확인 못 함** — 폰 카메라·갤러리 선택, 실제 바코드 스캔은 사람이 폰으로 해야 합니다
- 25~30MB 근접 영상 정상 업로드(7.3MB 까지만 확인)
- 국내 제품 바코드(해외 DB 에 없는 것)의 AI 웹검색 경로
- 토스트 메시지 명암비(측정 도구가 토스트를 못 그림)

**👉 사용자가 확인할 것**

1. **레시피 사진·영상 업로드** — `meal.미라클펭귄.com` → 레시피 → `+` → 사진/영상 첨부 → 저장
   → 상세에서 바로 보이면 정상. **수정에서 교체·삭제도** 해 보세요. (지금 바로)
2. **재료 영양 검색** — 레시피 등록 화면에서 재료를 적고 **줄 옆 돋보기**를 누르면 출처와 함께
   영양이 채워집니다. 여러 줄 채우면 **총량·1인분이 나란히** 보이고, `영양칸에 넣기` 를 누르면
   들어갑니다. **몇 개 중 몇 개를 찾았는지**가 카드에 적혀야 정상입니다. (지금 바로)
3. **바코드 스캔** — 실제 상품을 폰으로 찍어 재료로 들어가는지. 국내 제품은 해외 DB 에 없어
   AI 검색으로 넘어가는데 **그 경로는 검증을 못 했습니다**. (지금 바로)

---

#### ✅ 사용자 회신 (2026-10-30) — 실기기 화면 확인 완료

> *"실기기에서 화면 확인도 완료했어"*

**사용자가 말한 것은 이 한 가지뿐이다.** 위 "미검증"의 **`실기기 확인 못 함`** 항목이
이로써 해소됐다.

⚠️ **함께 적어 두는 미검증 — 사용자가 말하지 않았다.**
**국내 제품 바코드의 AI 웹검색 경로(확인 항목 3)는 여전히 미검증이다.** 위 회신은 화면
확인이고 바코드 스캔·AI 검색 왕복을 확인했다는 말이 아니다. "실기기 확인 완료"를
"바코드까지 검증됨"으로 번역하면 **검증되지 않은 경로가 검증된 것으로 기록에 남는다.**
25~30MB 근접 영상 업로드와 토스트 명암비도 미검증 그대로다.

#### 🔴 결정 1(글자 명암비) → **결정됐다. task-018 로 분리됐다**

> 사용자: *"명암비 전역 반영 하라고. 디자이너한테"* (2026-10-30)

아래 **(권고) 색만 진하게 조정** 안으로 확정 → **[[task-018-contrast-tokens-app-wide]]**
신규 task 로 분리했다. **task-014 에서는 더 다루지 않는다**(이 task 는 `done`).
현재 상태: designer 데모 v1 완성 → **사용자 승인 대기**(데모 검토 게이트
`status: review_requested`).

**👉 사용자가 결정할 것** *(1번은 위와 같이 결정 완료 — 기록 보존용으로 원문을 남긴다)*

1. ~~**🔴 글자 명암비 — 앱 전체를 고칠까요?**~~ → **결정됨(위 참조), task-018 진행 중**
   흐린 회색 글자(`--ink3`)와 주의 문구(`--warn`)가 읽기 기준(4.5:1)에 미달합니다.
   예: `수량을 적어야 합계에 들어가요`, `부분합` 배지, 합계 카드 설명 — **밝은 곳이나 눈이
   피곤할 때 안 읽힙니다.**
   **중요한 사실: 이건 task-014 가 만든 게 아닙니다.** 앱 초기 커밋부터 있던 색 설정이고
   **84개 파일 14개 화면**(레시피·추천·달력·냉장고·분석·프로필·홈 …)이 같은 색을 씁니다.
   - **(권고) 색만 진하게 조정** — designer 가 기준 통과하는 색을 정해 한 번에 반영. 앱 전체
     인상이 조금 또렷해집니다. 작업 1건으로 끝납니다
   - 그대로 둔다 — 지금 불편하지 않으시면 선택지입니다
   - task-014 화면만 고친다 — **권하지 않습니다.** 나머지 83개 파일과 색이 달라져 더 어색해집니다
2. ~~**데모 검토 절차를 소급할까요?**~~ → **결정됨(2026-10-31): 생략.**
   사용자 *"데모 생략"* → `check.mjs waive` 로 `demo_gate.status: waived` 기록(08:05:34),
   `check.mjs check` 가 `DEMO_GATE_PASSED` 를 낸다. 아래는 기록 보존용 원문이다.
   자동 판정기가 이 작업에 "데모를 먼저 만들라"고 했는데, **판정기 오류**입니다 — 제가 쓴
   "신규 화면 **없음**"에서 "신규 화면"만 읽고 '없음'을 못 읽었습니다(판정기가 스스로 인정).
   해당 화면은 9월에 이미 배포됐습니다. 제가 **대신 생략 처리하지 않았습니다**(도구가
   정당하게 거부했고, 대리 승인은 금지입니다).
   - **(권고) 생략** — "task-014 데모는 생략한다" 고 한마디 주시면 기록을 닫습니다
   - 소급해서 데모를 만든다 — 이미 쓰고 계신 화면이라 실익이 적습니다

**남은 일** (board.md Backlog 에 등재, 착수는 지시 후)
1. 디자인 토큰 명암비(위 결정 1) · 2. 터치 타겟 일괄(칩 9개 34px·`+ 단계 추가` 31.5px) ·
3. 문구 2건(돋보기 빈 이름 안내가 재료 화면에서 `음식 이름을…` / 용량 초과인데 "더 짧은 영상") ·
4. 바코드 바로 등록에 수량 편집 칸 · 5. 정리 5건(죽은 코드·시트 헤더 6px·공유·목록 썸네일 캐시)

**이슈·위험**
- **낮음** — 깨진 영상 파일(헤더만 있는 mp4)은 **그대로 저장됩니다.** 길이를 못 읽는다고
  멀쩡한 영상을 막지 않기 위한 의도된 선택입니다. 재생이 안 되면 다시 올리시면 됩니다
- **낮음** — 레시피 **목록·홈의 썸네일**은 사진을 바꿔도 최대 1시간 옛 사진이 보일 수 있습니다
  (상세 화면은 고쳐져 있습니다). 계약 변경이 필요해 미뤘습니다
- **해소됨** — 개발용 빌드 환경(미러)의 Next 가 16.3.2 로 낡아 있었습니다. **운영은 보안 패치
  16.3.8 이 정상 적용돼 있습니다**(직접 확인). 다음 개발 빌드 전에 미러만 갱신하면 됩니다
- **위험 아님** — 이번 세션에 떠 있던 미커밋 에이전트 설정 20건은 건드리지 않았습니다
