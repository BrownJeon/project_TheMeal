# TheMeal(식단관리) 설계안

- 작성일: 2026-09-10 · 상태: **사용자 검토 완료 (피드백 11라운드 반영, 데모 v11 — 냉장고 사용/폐기 이력·자동 폐기·폐기 사유 추가)**
- 이 문서는 **설계의 단일 출처**다. 현재 진행 위치·사용자 대기 항목·다음 작업은 [`../agent-vault/00-Context/ACTIVE.md`](../agent-vault/00-Context/ACTIVE.md)에 있다.
- 데모화면: `docs/demo/themeal-demo.html` · Artifact https://claude.ai/code/artifact/dd59200d-3c37-4b85-9210-94e1e75f1a3d (갤럭시 S25+ 브라우저에서 직접 열어 확인)
- 운영 방식: **모바일 웹(meal.미라클펭귄.com)으로 테스트 → Capacitor 안드로이드 앱(APK 사이드로드)으로 운영**
- 대상 기기: 갤럭시 S25+ — **CSS 뷰포트 412×892**(물리 1080×2340, DPR ≈2.62 = 1080/412, 화면비 19.5:9). 크롬 주소창 표시 시 실제 표시영역 ≈412×780. Android 15+

---

## 0. 사용자 확정 사항 (2026-09-10)

> 아래는 프로젝트 시작 시점의 기술 선택이다. 이후 데모를 보며 확정된 **UX·동작 결정 13건**은 각 기능 절에 반영돼 있고, 한눈에 보는 표는 [ACTIVE.md §2](../agent-vault/00-Context/ACTIVE.md)에 있다.

| 항목 | 결정 | 근거 |
|------|------|------|
| 인증 | **Google OAuth** (`shared/auth-oauth` 재사용, 초대코드 가입 게이트) — 앱에서는 Chrome Custom Tabs + 딥링크 코드 교환 | Android WebView 안에서는 Google 로그인이 차단(`disallowed_useragent`)되므로 §5-2 흐름 필수 |
| AI 모델 | **하이브리드** — 텍스트 추론은 home-m4-api(`qwen2.5:14b-instruct`), 영상·사진 비전은 Claude CLI | M4 Ollama에 비전 모델 없음(2026-09-10 `/v1/models` 실측). Claude CLI 프레임 분석은 bjj-trainning에서 검증됨 |
| 앱 패키징 | **Capacitor** (원격 URL 로딩 WebView + 네이티브 카메라·공유·딥링크) | 워크스페이스 첫 도입 — PWA/TWA보다 네이티브 플러그인 접근이 확실 |
| 이름·도메인·포트 | **TheMeal / meal.미라클펭귄.com / 3009 / pm2 `themeal`** | 3009는 미사용 포트(3000·3002~3004·3006~3008·3100 점유) |
| 기능 설계 원칙 | **다른 프로젝트에서 검증된 모듈을 이식**한다 (§9 재사용 매핑) | 사용자 지시 |

---

## 1. 목적과 범위

혼자(또는 가족 소수)가 쓰는 **개인 식단관리 앱**. SNS에서 본 요리 영상을 링크 하나로 레시피화하고, 냉장고 재고와 장보기를 관리하며, 무엇을 먹을지 추천받아 달력에 기록하고, 섭취 칼로리·영양소를 분석한다.

요구사항 6개 영역(레시피 관리·검색 / 식재료 / 추천 / 달력 / 분석 / 프로필)을 전부 1차 범위로 잡되, **Phase 순서(§14)로 나눠 구현**한다. 범위 밖은 §15.

---

## 2. 기술 스택

| 영역 | 기술 | 비고 |
|------|------|------|
| 프론트+API | Next.js 16 (App Router) + TypeScript + Tailwind v4 | VoiceVault·TheThinker와 동일 골격 |
| DB | MariaDB(NAS 192.168.219.154) + Prisma 6 | `.env`의 `DATABASE_URL`만, 하드코딩 금지 |
| 인증 | Google OAuth(`@workspace/auth-oauth` providers/google + core/exchange) + httpOnly 쿠키 JWT + 초대코드 | VoiceVault `src/lib/auth*` 이식 |
| 텍스트 LLM | home-m4-api `POST /v1/chat` (`qwen2.5:14b-instruct`) | VoiceVault `llmClient.ts`(node:http, 예산 기반 타임아웃) 이식 |
| 비전 LLM | Claude CLI `--print --tools Read --json-schema` (모델 `sonnet` 기본, env로 교체) | bjj `claudeCli.js` + TheThinker `claude-cli.ts` 결합 |
| 영상 수집 | yt-dlp(`~/.local/bin/yt-dlp`, 절대경로 해석) + ffmpeg/ffprobe | bjj `ytdlp.js`·`videoAnalysis.js` 이식 |
| 음성 전사(보조) | `whisper` CLI(tiny/base, 선택적) | bjj `getWhisperTranscript` 패턴 |
| 이미지 처리 | `sharp`(리사이즈·썸네일) | 사진 업로드 ≤1280px 정규화 |
| 앱 셸 | Capacitor 7 (Android) — `@capacitor/{app,browser,camera,share,filesystem,status-bar,splash-screen}` | §12 |
| PWA | `manifest.webmanifest` + 최소 service worker(설치·아이콘·오프라인 안내만) | 모바일 웹 테스트 단계 편의 |
| 운영 | pm2 `themeal`(3009) + nginx vhost + webhook-deploy 자동배포 | §13 |
| 테스트 | jest(단위) + Playwright(모바일 뷰포트 E2E, 412×892 · DPR 2.625) | qa 담당 |

---

## 3. 아키텍처

```
갤럭시 S25+
 ├─ Chrome (모바일 웹 테스트)  ──┐
 └─ TheMeal 앱 (Capacitor WebView, server.url=https://meal.미라클펭귄.com) ──┤ HTTPS
                                                                          ▼
                          nginx (meal.xn--lh0b87pnudm10a4vd.com → 127.0.0.1:3009)
                                                                          ▼
                     Next.js 16 (pm2 themeal, cwd ~/.node-local/themeal)
                      ├─ App Router 페이지 (모바일 우선 UI, 하단 탭 5개)
                      ├─ API Routes /api/*
                      ├─ src/lib/ai/        llmClient(home-m4-api) · claudeCli · visionClient · extractJson · schemaValidate
                      ├─ src/lib/ingest/    ytdlp · frames · transcript · analyzeRecipe · jobRunner (백그라운드 큐)
                      ├─ src/lib/nutrition/ target(권장칼로리) · macroRatio · report
                      ├─ src/lib/inventory/ match(보유/부족 판정) · normalize
                      └─ Prisma → NAS MariaDB
                          │
        ┌─────────────────┼───────────────────────┐
        ▼                 ▼                       ▼
  home-m4-api        Claude CLI(구독)        files/themeal/ (데이터 루트)
  192.168.219.100    프레임·사진 비전         users/<id>/{videos,thumbs,photos,share,cookies}
  /v1/chat (텍스트)                            tmp/ (인제스트 임시)
```

- **외부 호출은 전용 클라이언트 모듈만 경유**(home-m4-api/Claude CLI/yt-dlp/whisper). 라우트에서 직접 spawn/fetch 금지.
- **긴 작업(URL 인제스트, 사진 칼로리, 식단계획 생성)은 백그라운드 잡 + 폴링**. nginx 600초 밖에서 돌고, UI는 단계별 진행률을 보여준다(VoiceVault task-022/035 교훈).
- **NFS noexec**: `node_modules`·빌드·pm2 실행은 `~/.node-local/themeal/`, 소스는 NFS `TheMeal/src`가 유일한 편집 대상(`scripts/sync-local.sh`).

---

## 4. 디렉토리 구조

```
TheMeal/
├── CLAUDE.md · README.md · docs/{design-spec.md, demo/themeal-demo.html, screens.md(2026-09-28 생성 — 화면↔라우트·작업별 구현 가이드)}
├── .claude/{settings.json, agents/{leader,designer,developer,reviewer,qa}.md}
├── agent-vault/{00-Context,10-Flow,20-Log,30-Knowledge}
├── prisma/{schema.prisma, seed.ts}
├── public/{manifest.webmanifest, icons/, app-shell/index.html}   # app-shell은 Capacitor webDir 더미
├── capacitor.config.ts · android/ (Phase 7, gradle 산출물은 gitignore)
├── scripts/sync-local.sh · ecosystem.config.js · .env.example · .npmrc(install-links=true)
└── src/
    ├── middleware.ts                      # 화이트리스트 방식 인증 가드(TheThinker 패턴)
    ├── app/
    │   ├── (auth)/{login,invite}/         # 로그인·초대코드
    │   ├── (app)/layout.tsx               # 하단 탭 셸 + safe-area
    │   ├── (app)/home · recipes · fridge · calendar · analysis · profile · recommend
    │   └── api/
    │       ├── auth/{google, google/callback, app-exchange, complete, logout, me}
    │       ├── recipes/ (CRUD, ingest, ingest/[jobId], [id]/share-card, [id]/find-video, from-card)
    │       ├── inventory/ · shopping/ (lists, items)
    │       ├── recommend/{category, fridge, today, plan}
    │       ├── meals/ (logs, photo-estimate, plans)
    │       ├── analysis/{calories, nutrients, inventory, spending, nutrient-report}
    │       ├── profile/ (me, body-logs, target)
    │       └── settings/instagram-cookie
    ├── components/{shell,recipes,fridge,calendar,analysis,charts,common}/
    └── lib/{ai,ingest,nutrition,inventory,recipes,meals,share,auth,storage,db,jwt,session}.ts|/
```

---

## 5. 인증 설계

### 5-1. 웹(모바일 브라우저)
VoiceVault와 동일: `/api/auth/google` → Google 동의 → `/api/auth/google/callback`에서 (provider, oauthId) → 검증된 이메일 → 초대코드 게이트 순으로 판정, httpOnly 쿠키 JWT(`themeal_session`, 30일) 발급. 신규 계정은 `/invite`에서 `SIGNUP_INVITE_CODE` 통과 시에만 생성. `OWNER_EMAIL`은 seed로 OWNER 시딩.

### 5-2. 앱(Capacitor) — 딥링크 코드 교환
Google은 WebView 내 OAuth를 거부하므로 로그인만 Custom Tabs에서 한다.

```
앱 WebView /login ──(Capacitor 감지)──▶ @capacitor/browser.open("https://meal…/api/auth/google?platform=app")
   Custom Tabs: Google 동의 → /api/auth/google/callback (state에 platform=app)
   서버: 세션 대신 AppAuthCode(32B 랜덤, 60초 TTL, 1회용) 생성 → 302 themeal://auth/callback?code=…
앱: @capacitor/app appUrlOpen 수신 → WebView를 https://meal…/api/auth/app-exchange?code=… 로 이동
   서버: 코드 검증·소각 → Set-Cookie 세션 → 302 /home
```
- 커스텀 스킴 `themeal://`(assetlinks 불필요). 코드는 URL에 실리지만 60초·1회용이라 세션 토큰 노출 문제(VoiceVault callback 주석) 없음.
- 웹과 앱의 세션 쿠키는 같은 도메인·같은 발급 코드 경로를 쓴다.
- **코드 소각은 조건부 UPDATE 한 방**(`updateMany(code, usedAt=null, expiresAt>now)` 후 영향 행 수가 정확히 1일 때만 통과)으로 한다. "조회 후 갱신"으로 나누면 동시 요청 두 개가 같은 코드로 각각 세션을 받는다. 만료·재사용·미존재는 **전부 같은 응답으로 수렴**시켜 코드 존재 여부가 새지 않게 한다.

#### 5-2-1. 앱에서의 **신규 가입** (Phase 0 구현 중 발견된 누락)

위 흐름은 기존 회원만 다룬다. 신규 회원은 Custom Tabs 안에서 `/invite`(초대코드)를 거치는데, **거기서 세션 쿠키를 심어봐야 Chrome 쪽에만 남고 앱 WebView는 여전히 로그아웃 상태다.**

```
앱 → Custom Tabs 로그인 → 콜백에서 신규 판정 → pending 쿠키(platform=app 포함) → /invite
   → POST /api/auth/complete (초대코드 검증)
      · platform=web  → Set-Cookie 세션
      · platform=app  → 쿠키 대신 { data.appRedirect: "themeal://auth/callback?code=..." } 반환
   → 앱이 그 딥링크를 받아 기존 회원과 동일하게 /api/auth/app-exchange 로 교환
실패 → themeal://auth/callback?error=<코드>
```

#### 5-2-2. 이메일 매칭 연결은 **fail-closed**

검증된 이메일이 가리키는 기존 계정에 소셜 신원을 연결할 때, **이미 다른 Google 신원에 묶인 계정이면 연결하지 않고 거부**한다(`account_conflict`).

같은 신원이면 `(provider, oauthId)` 조회에서 이미 걸리므로, 이 단계에 도달했다는 것은 "같은 이메일인데 다른 Google 신원"이라는 뜻이다. 무조건 덮어쓰면 **이메일이 재발급·이관된 계정으로 남의 데이터에 올라탈 수 있다**. (VoiceVault는 덮어쓰기였지만 그쪽은 `oauthId`가 nullable이고 seed가 행을 미리 만들어 두는 전제였다 — TheMeal은 둘 다 다르다: §6에서 non-null이고 `seed.ts`는 행을 만들지 않고 role만 승격한다.)

---

## 6. 데이터 모델 (Prisma)

| 모델 | 핵심 필드 | 설명 |
|------|-----------|------|
| `User` | id, email(uniq), name, provider, oauthId, role(OWNER/MEMBER), createdAt | OAuth 계정 |
| `Profile` | userId(uniq), heightCm, sex, birthDate, activityLevel(1~5), goal(LOSE/KEEP/GAIN), calorieOverride? | 권장칼로리 입력값 |
| `BodyLog` | userId, date, weightKg, bodyFatPct? | 날짜별 체중 → 날짜별 권장칼로리 |
| `Recipe` | userId, title, sourceType(URL/MANUAL/AI), sourceUrl?, platform?, videoPath?, thumbPath?, servings, cookTimeMin, difficulty(EASY 초간단 / NORMAL 일반 / HARD 복잡), cuisine, method, tags(JSON), calories, carbG, proteinG, fatG, nutritionEstimated, summary, steps(JSON), favorite, **rating(Float? 0~5, 0.5 단위)**, **ratedAt?**, createdAt | 1인분 기준 영양. `rating`은 **가장 최근 평가**(§7-1(4)) |
| `RecipeIngredient` | recipeId, order, name, normalizedName, amount?, unit?, note?, optional | 보유/부족 매칭 키 = normalizedName |
| `IngestJob` | userId, url, status(QUEUED/DOWNLOADING/EXTRACTING/ANALYZING/DONE/FAILED), progress, stage, error?, recipeId?, meta(JSON), createdAt, finishedAt | URL 분석 잡 |
| `InventoryItem` | userId, name, normalizedName, quantity, unit, location(FRIDGE/FREEZER/PANTRY), expiresAt?, purchasedAt?, memo?, **unitPrice(Decimal? 원/단위)**, updatedAt | 냉장고·상온 재고. 가격은 **총액이 아니라 단가**로 저장(§7-3 가격) |
| `InventoryEvent` | userId, itemId?, type(ADD/CONSUME/DISCARD/ADJUST), quantity, **name, unit, location**(스냅샷), **reason**(EXPIRED/SPOILED/SMELL_COLOR/LEFTOVER/TOO_OLD/OTHER)?, **reasonNote**?, **auto**(Boolean), **revertedAt**?, at | 사용/폐기 이력의 **단일 원장**. 재고·요약·분석은 전부 여기서 파생(§7-3) |
| `ShoppingList` | userId, title, recipeId?, status(OPEN/DONE), createdAt, doneAt | 레시피 기반 장보기 |
| `ShoppingItem` | listId, name, amount?, unit?, purchased, substituteName?, price?, memo? | 총액 = Σprice |
| `MealPlan` | userId, date, slot(BREAKFAST/LUNCH/DINNER/SNACK), recipeId?, customName?, calories?, eaten, order | 식단 계획표 |
| `MealLog` | userId, date, slot, recipeId?, mealPlanId?, name, photoPath?, calories, carbG, proteinG, fatG, source(MANUAL/PHOTO/RECIPE/PLAN), items(JSON)?, memo?, **rating(Float? 0~5, 0.5 단위)**, loggedAt | 실제 섭취 기록. 끼니별 점수는 여기 남고 `Recipe.rating`은 그 최신값 |
| `NutrientReport` | userId, periodKey(uniq w/ userId), json, createdAt | LLM 리포트 캐시 |
| `SharePost` | userId, recipeId, kind(IMAGE/VIDEO), assetPath, caption, createdAt | SNS 공유용 산출물 |
| `AppAuthCode` | code(uniq), userId, expiresAt, usedAt? | §5-2 |
| `UserSetting` | userId, key, value | Instagram 쿠키 상태 등 |

인덱스: `(userId, rating)` on Recipe(즐겨찾기·별점 정렬), `(userId, date)` on MealLog/MealPlan/BodyLog, `(userId, expiresAt)` on InventoryItem, `(userId, normalizedName)` on InventoryItem/RecipeIngredient, `(userId, status)` on IngestJob, `(userId, at)` on InventoryEvent.

**별점을 평균이 아니라 최신값으로 두는 이유**: 레시피는 만들수록 손에 익어 나아진다. 평균을 쓰면 처음 실패한 점수가 계속 발목을 잡아 "지금 이걸 또 할까"라는 판단에 답을 주지 못한다. 그래서 `Recipe.rating`은 **가장 최근 `MealLog.rating`**(또는 상세화면에서 직접 준 점수)이고, 변화 과정은 `MealLog`에 그대로 남아 나중에 추이를 볼 수 있다.

**`InventoryItem.unitPrice`가 총액이 아닌 이유**: 총액으로 들고 있으면 일부만 쓰거나 다른 묶음과 합칠 때 금액이 따라오지 못한다. 단가로 두면 `수량 × 단가`로 총액이 항상 파생되고, 레시피가 쓰는 양만큼의 금액도 곧바로 구해진다. **"가격 모름"은 `null`이지 `0`이 아니다** — 0원으로 두면 총액 계산에 조용히 섞여 들어간다.

**`InventoryEvent`가 이름·수량·단위·위치를 스냅샷으로 들고 있는 이유**: 재료를 전량 소비하면 `InventoryItem` 행이 사라진다. `itemId`만 참조하면 그 순간 이력에서 이름조차 읽을 수 없어 "무엇을 썼는지 돌아본다"는 목적 자체가 무너진다. 이력 표시는 **항상 스냅샷을 읽고**, `itemId`는 되돌리기·현재 재고 연결에만 쓴다.

---

## 7. 기능 설계 (요구사항 매핑)

### 7-1. 레시피 관리
**(1) SNS URL 등록 — AI 분석 파이프라인** (`src/lib/ingest/`)

| 단계 | 모듈 | 도구 | 예산 | 산출 |
|------|------|------|------|------|
| ① 메타 | `ytdlp.fetchMeta` | `yt-dlp --dump-json`(+Instagram 쿠키) | 15s | 제목·캡션·썸네일·길이·업로더·플랫폼 |
| ② 다운로드 | `ytdlp.downloadVideo` | `yt-dlp -f mp4`(≤10분·≤300MB, 스톨 워치독·디스크 여유 검사) | 180s | `files/themeal/tmp/<job>.mp4` |
| ③ 프레임 | `frames.extract` | ffprobe 길이 → ffmpeg 12~15장(5%~95% 균등) | 30s/장 | jpg 목록 |
| ④ 전사(선택) | `transcript.run` | ffmpeg 오디오 → `whisper --model base`(실패해도 계속) | 90s | 텍스트 ≤3,500자 |
| ⑤ 분석 | `analyzeRecipe` | **Claude CLI** `--print --tools Read --json-schema <RecipeSchema>` — 캡션+전사+프레임 경로 | 240s | RecipeDraft JSON |
| ⑥ 검증·저장 | `schemaValidate` + Prisma | ajv 검증 실패 시 위반 목록을 붙여 1회 재시도(VoiceVault 패턴) | — | Recipe + Ingredients, 영상은 `users/<id>/videos/`로 이동, 썸네일 생성 |

- `RecipeDraft` 스키마: `title, summary, cuisine, method, cookTimeMin, difficulty, servings, ingredients[{name, amount, unit, note}], steps[{order, text, durationMin}], nutritionPerServing{calories, carbG, proteinG, fatG}, nutritionConfidence(low|mid|high), tags[]`.
- **분석 결과(재료·조리순서·영상)는 저장 즉시 상세화면에 그대로 들어온다.** `RecipeIngredient` 행과 `Recipe.steps`(JSON), `videoPath`/`thumbPath` 가 상세의 재료 목록·조리 순서·영상 영역을 채운다. 상세가 레시피마다 다른 내용을 보여주지 못하면 **URL 분석이 제대로 됐는지 확인할 방법이 없다.**
- 조리 단계에 `durationMin` 대신 **영상 구간(mm:ss)** 이 잡히면 그 단계에 재생 위치 링크를 단다. 구간이 없는 레시피(직접 입력·블로그)는 링크도 안내문도 표시하지 않는다.
- 캡션에 레시피가 다 있으면 프레임은 확인용, 캡션이 빈약하면 프레임·전사 주축(bjj 프롬프트의 "시각 우선" 원칙과 반대로 **텍스트 우선·시각 보조**로 설정 — 요리 레시피는 캡션에 정량 정보가 있는 경우가 많다).
- 칼로리·영양소는 LLM 추정값이며 `nutritionEstimated=true`로 표시, 상세화면에서 사용자가 수정 가능. (정확도 향상은 §15 식약처 DB 연동으로 이관.)
- 웹페이지 URL(블로그 등): yt-dlp 실패 시 HTML fetch → 본문 텍스트 추출 → 텍스트 LLM(qwen)으로 같은 스키마 생성. 영상 없음.
- Instagram 비공개/스토리: bjj와 동일하게 사용자 쿠키 파일 업로드(프로필 > Instagram 인증), `sessionid` 유효성 검사·안내문 그대로 이식.
- 잡 실행: 인프로세스 큐, 사용자당 동시 1건, 서버 재시작 시 `QUEUED/…` 잔여 잡은 FAILED로 정리(VoiceVault task-025 orphan cleanup 교훈).

**바코드 등록(밀키트·가공식품)**: 카메라로 제품 바코드(EAN-13)를 읽어 제품명·1회 제공량·영양정보를 채운다.
- 스캔: 웹은 `BarcodeDetector` API(Android Chrome 지원), 미지원 브라우저는 ZXing 계열 라이브러리로 폴백. 앱은 Capacitor 바코드 플러그인도 쓸 수 있으나 웹 API로 충분하다.
- 조회 순서: ① 자체 `ProductBarcode` 캐시 → ② 공개 제품 DB(Open Food Facts 등) → ③ **못 찾으면 제품명으로 §8-1 웹검색** → ④ 그래도 없으면 직접 입력으로 넘긴다.
- **국내 밀키트는 공개 바코드 DB 커버리지가 낮다**는 것을 전제로 설계한다 — ③·④ 폴백이 주 경로가 될 수 있으므로, 결과 카드에 항상 출처를 표시하고 저장 전에 수정할 수 있게 한다.
- 조회 성공 시 결과를 `ProductBarcode`에 캐시해 다음 스캔부터는 즉시 응답한다.

**직접 입력**: 제목·재료·단계·분량·시간·난이도·영양 — 영양은 비워두면 "재료로 추정" 버튼(텍스트 LLM)으로 채움.
- **재료의 단위 선택은 냉장고 재료 추가와 같은 목록을 공유한다**(`개·g·kg·ml·L·모·대·포기·병·팩·큰술·작은술·컵·줌·인분·조각·줄`). 두 화면이 다른 단위를 쓰면 재고 매칭(`inventory/match.ts`)이 어긋나기 때문이다.
- **재료 이름을 입력하는 즉시 냉장고 재고와 대조해 `보유`/`부족`을 표시한다.** 판정은 저장된 값이 아니라 그 시점의 재고를 조회한 파생값이라, 장보기·재료추가로 재고가 바뀌면 자동으로 따라온다.
- **분량·시간은 숫자만 입력받고 단위는 placeholder로 표시한다**(`인분`, `분`) — 값에 단위를 섞으면 숫자 키패드 입력·수정이 망가진다(프로필과 같은 원칙).

**(2) 목록·검색**: 피드형(인스타 홈 — 세로 큰 카드: 썸네일/영상, 제목, 칼로리·시간·난이도 칩, **별점**) ↔ 타일형(3열 그리드) 토글, 선택은 localStorage에 기억.
- **레시피 영상·썸네일이 놓이는 자리는 어디서나 같은 비율(4:5, 인스타그램 세로)** 이다 — 목록 피드·타일·상세 히어로·홈 최근 레시피·추천 카드·냉장고 털기 카드·공유 카드(1080×1350) 전부. 화면마다 비율이 다르면 **같은 요리가 화면마다 다르게 잘려** 같은 것인지 알아보기 어렵다. CSS 토큰 `--media-ar` 한 곳에서 정의하고 모든 미디어 면이 이를 참조한다.
- 타일은 정사각형이 아니라 이 비율을 쓰고, **별점 4.5점 이상인 레시피만 2×2로 키운다**. 큰 타일이 위로 오도록 별점 내림차순으로 배치하고, 빈 칸은 `grid-auto-flow:dense`로 뒤쪽 작은 타일이 메운다.
- 타일·홈 레일 위에는 **칼로리(좌하) · 별점(우하) · 즐겨찾기 ★(우상)** 만 얹는다. 상세 히어로는 재생 버튼과 출처 문구를 **세로로 쌓는다**(가운데 겹치면 둘 다 안 읽힌다).
- **홈 '최근 레시피' 레일도 같은 목록 데이터에서 파생**한다 — 하드코딩하면 썸네일 제목은 제각각인데 눌렀을 때 전부 같은 상세로 가는 상태가 된다(데모 v13 에서 실제로 그랬다). 목록·타일·즐겨찾기는 모두 같은 레시피 배열에서 파생되므로 어디서 별점을 바꿔도 세 곳이 함께 갱신된다. 검색은 제목·재료명·태그 대상(MariaDB `LIKE` + normalizedName). **필터 칩은 한 번에 하나만 선택**(라디오 방식 — 전체/즐겨찾기/**별점 4.5↑**/영상/시간/난이도/저칼로리), 복수 조건은 검색어와 조합한다.

**(4) 분류 — 추천 조건 필터에 쓰이는 값은 어디서 정해지나**

'오늘 뭐먹지?'의 조건은 **나라 · 조리시간 · 난이도 · 칼로리 · 예산**이다. 이 값들이 등록 때 정해지지 않으면 **등록한 레시피가 어떤 조건으로도 걸리지 않는다.** 그래서 세 등록 경로 모두에 **같은 분류 블록**을 둔다.

| 조건 | 어디서 정해지나 | 저장 위치 |
|---|---|---|
| 나라 | **등록 시 선택**(직접 입력) / **AI 초기값 + 수정**(URL·바코드) | `Recipe.cuisine` |
| 난이도 | 위와 같음 | `Recipe.difficulty` |
| 조리시간 | 위와 같음 | `Recipe.cookTimeMin` |
| 칼로리 | 위와 같음(AI 추정 · 수정 가능) | `Recipe.calories` |
| 예산(1만원 이하) | **저장하지 않는다** — 재료 × 재고 단가로 조회 시점에 계산(§7-3) | 파생 |
| 냉장고 재료 우선 | **저장하지 않는다** — 재고 매칭으로 파생 | 파생 |

- **낱말 목록은 단 하나다.** 나라(`한식·일식·양식·중식·동남아·기타`)와 난이도(`초간단·일반·복잡`)는 상수 하나에서 등록 화면과 필터 칩을 **둘 다 생성**한다. 마크업에 각각 적어 두면 조용히 갈라지고(예: 등록은 '이탈리안', 필터는 '양식'), 그러면 등록한 레시피가 영영 안 걸린다.
- **URL·바코드는 AI가 먼저 채우고 사용자가 고친다.** `RecipeDraft`의 `cuisine·difficulty·cookTimeMin·nutritionPerServing.calories`를 초기 선택값으로 넣고 `AI가 채운 값` 배지를 달아 저장 전에 수정하게 한다. 바코드는 제품 조회 결과(칼로리·조리시간)를 같은 블록에 반영한다 — 값을 알면서 비워 두면 추천에서 빠진다.
- **입력한 값이 어떤 조건으로 걸리는지 그 자리에서 보여준다**: `추천 '오늘 뭐먹지?'에서 한식 · 초간단 · 15분 이내 · 600kcal 이하 조건으로 걸립니다`. 숫자(12분)와 필터 구간(15분 이내)의 대응을 사용자가 암산하지 않아도 된다.
- **재료비는 아는 만큼만 말한다.** 가격을 모르는 재료가 하나라도 있으면 `5,100원~`처럼 부분값으로 표시하고 **'1만원 이하' 조건에서는 제외**한다 — 모르면서 싸다고 하지 않는다(§7-3과 같은 판단).

**(5) 별점 평가 · 즐겨찾기**

- **별점은 0~5점, 0.5점 단위**다. 별 하나가 1점, 반쪽이 0.5점이며 입력은 별 하나를 좌·우 절반으로 나눈 히트영역으로 받는다(터치 타겟은 별 높이 전체 + 상하 6px 여유). 표시는 채워진 별을 회색 별 위에 `width:%`로 잘라 겹치는 방식이라 소수점이 그대로 보인다.
- **두 곳에서 준다.** ① 레시피 상세 "내 평가"(언제든 수정·`지우기`로 0점 복귀) ② **식사 기록을 레시피로 저장한 직후 뜨는 평가 시트**(S11b). 먹은 직후가 만족도를 가장 정확히 기억하는 시점이라 평가를 먼저 묻고, 재료 차감 제안(S11a)은 그 다음에 띄운다. 사진·직접입력으로 남긴 끼니는 레시피가 없으므로 평가를 묻지 않는다.
- 점수를 저장하면 `MealLog.rating`에 끼니별로 남고 `Recipe.rating`이 그 값으로 갱신된다 → 목록 타일 크기·정렬·즐겨찾기 목록이 **전부 다시 파생**된다.
- **즐겨찾기**는 상세 우측 상단 ☆ 토글(`Recipe.favorite`). 추천 허브의 `즐겨찾기` 카드에서 개수와 함께 진입하며(S8c), 정렬은 **별점순 / 최근 등록순 / 조리시간순**. 목록 행의 ★를 누르면 해제되고 **상세로 이동하지 않는다**(행 전체가 상세 링크라 해제 버튼을 먼저 가로채야 한다).

**(6) SNS 업로드용 캡처·공유**: 상세화면 "공유" → `ShareCard`(썸네일+제목+칼로리·영양 요약+재료 3줄, 1080×1350 인스타 규격) 미리보기 → `html-to-image`로 PNG 생성 → 앱은 `@capacitor/share`(파일), 웹은 `navigator.share({files})`(Android Chrome 지원) → 폴백 다운로드. 영상은 저장된 원본 mp4를 같은 경로로 공유. 결과는 `SharePost`에 기록.

### 7-2. 레시피 검색(요구 2)
검색 결과가 없거나 부족하면 같은 화면에서 **"이 키워드로 레시피 만들기"**(텍스트 LLM 생성 → 등록 폼 프리필) 또는 **"영상 찾기"**(`yt-dlp "ytsearch5:<키워드> 레시피"` → 후보 5개 → 선택 시 URL 인제스트) 로 등록 절차로 이어진다.

### 7-3. 식재료 관리
- **재고**: 냉장/냉동/상온 탭, 수량·단위·유통기한, D-day 색상(≤3일 경고, 지남 위험), 정렬(유통기한/이름/최근). 행마다 **`사용` / `폐기` 두 버튼**을 두고 각각 `InventoryEvent`(CONSUME / DISCARD)로 남긴다.
  - **사용 시트**: 수량(전량 / 일부 — 숫자만 입력, 단위는 접미 표기) → 재고에서 차감, 0이 되면 항목 제거. 이력에는 스냅샷이 남는다.
  - **폐기 시트**: 수량 + **사유 필수** + 메모(선택). 사유 프리셋 6종 — `유통기한 경과` · `상함·곰팡이` · `냄새·변색` · `먹다 남김` · `너무 오래됨` · `기타`. 기타는 메모를 함께 받는다. 무엇을 왜 버렸는지가 남지 않으면 이력을 봐도 다음에 덜 버릴 방법을 알 수 없다.
  - **등록 폼**(하단 시트): 이름(필수) · 수량+단위(개/g/kg/ml/L/모/대/포기/병/팩) · **구매 금액(선택, 총액)** · 보관 위치(냉장·냉동·상온) · 유통기한(프리셋 3일/1주/2주/1달/없음 → 날짜 자동 계산, 직접 지정 가능) · 메모. **이름만 넣어도 저장**되고 나머지는 나중에 채운다(빠른 추가). 저장 시 목록 맨 위에 D-day 배지와 함께 추가.
  - **금액은 총액으로 입력받고 단가(`총액 ÷ 수량`)로 저장**한다. 입력하는 동안 `단가 1,500원 / 개`처럼 환산 결과를 바로 보여줘 자릿수 실수를 잡는다. 재고 목록 행에는 `수량 · 총액(수량×단가)`을 표시한다.
- **유통기한 자동 폐기**: 기한이 지난 항목은 **자동으로 폐기 처리**된다(`reason=EXPIRED`, `auto=true`).
  - 실행은 **스케줄러 없이 지연 평가(lazy sweep)** 로 한다 — 냉장고·홈·분석을 조회할 때 `inventory/expire.ts`의 `sweepExpired(userId)`가 기한 경과 항목을 한 트랜잭션에서 폐기한다. 개인용 앱에 데몬을 하나 더 띄우지 않으면서도, 사용자가 화면에서 보는 값은 항상 정리된 뒤의 값이다. **멱등**이어야 한다(두 번 돌아도 이벤트가 두 개 생기지 않는다).
  - 처리되면 냉장고 상단에 **`유통기한이 지나 N건이 자동 폐기됐습니다 [보기]`** 배너를 띄운다. 말없이 사라지면 사용자는 재고가 왜 줄었는지 알 수 없다.
- **되돌리기**: 폐기 이력에서 되돌리면 재고로 복원되고 이벤트에 `revertedAt`이 찍힌다(행은 지우지 않고 '되돌림'으로 표시, 폐기율 집계에서 제외).
  - **되돌릴 때 새 유통기한을 반드시 다시 받는다**(3일 / 1주 / 기한 없음 / 직접 지정). 기한을 그대로 두면 `expiresAt`이 여전히 과거라 **다음 조회에서 또 자동 폐기된다** — 되돌리기가 무한 반복되는 구조적 결함이 된다. 새 기한 입력은 "아직 쓸 수 있다"는 사용자의 판단을 데이터로 남기는 일이기도 하다.
- **사용/폐기 이력 화면(S6c)**: 냉장고 헤더의 이력 아이콘으로 진입한다(자동 폐기 배너의 `[보기]`, 분석 화면 '식재료 현황'의 `자세히`도 같은 화면으로 온다).
  - 기간 칩(이번 주·이번 달·전체) + 유형 칩(전체·사용·폐기·추가) + 날짜별 그룹 목록. 각 행은 `유형 아이콘 · 이름 · 수량 · 사유 배지 · 시각`이고 폐기 행은 **사유가 항상 보인다**(자동 폐기는 `자동` 배지를 덧붙여 사용자가 버린 것과 구분).
  - 상단 요약: 기간 내 **사용 N건 · 폐기 N건 · 폐기율**. 폐기 행을 누르면 되돌리기 시트.
  - **재고·요약·분석은 전부 이 원장에서 파생된다.** 이력을 별도 화면으로 두고 요약 숫자를 따로 굴리면, 폐기를 해도 숫자가 안 바뀌는 [[derived-state-not-incremental]]과 같은 결함이 그대로 재현된다.
- **식재료 가격**: 재고는 `unitPrice`(원/단위) 하나만 들고, 총액·레시피 재료비는 전부 여기서 파생한다.
  - **환산은 같은 계열끼리만** 한다 — 질량(g↔kg) · 부피(ml↔L). `1큰술`이 `1통`의 몇 분의 일인지 알 수 없으므로 **계열이 다르면 금액을 추정하지 않고 제외**한다(재료 차감 제안 §7-5와 같은 판단).
  - 레시피 상세의 **재료 총액** = Σ(재고 단가 × 레시피 사용량). 재고가 없거나·가격 미입력이거나·단위 환산이 안 되는 재료는 빼고, **몇 개를 왜 뺐는지 함께 적는다**(`3/7개 기준 · 제외 재고 없음 2·단위 다름 2`). 총액만 덩그러니 보여주면 사용자는 그게 전체 비용인 줄 안다.
  - 재고가 바뀌면(장보기·추가·사용·폐기) 총액도 같은 경로로 다시 계산된다 — 저장된 값이 아니다.

- **장보기**: 레시피 상세 "장보기 목록 만들기" → 부족 재료만 자동 담김(보유분 제외) → 항목별 구매 체크·대체 재료명·금액 입력 → 총액 자동 합산.
  - **항목 출처를 배지로 구분**한다 — `레시피`(부족 재료 자동) / `직접 추가`(사용자가 넣은 것, 예: 곁들일 현미). 목록에 레시피 재료가 아닌 항목이 섞여도 왜 있는지 바로 알 수 있어야 한다.
  - **금액 입력란에는 천단위 구분자를 넣지 않는다**(숫자 키패드 입력·수정 방해). 합계·총액 표시에만 콤마를 쓴다.
  - **완료 시 체크된 항목이 재고(`InventoryItem`)로 들어가고**, 그 재료를 쓰는 레시피의 표시가 `부족` → `보유`로 즉시 바뀐다. 수량·유통기한은 담을 때 입력하거나 나중에 채운다.
  - **입력한 금액은 단가로 환산돼 재고에 붙는다.** 같은 재료가 이미 있고 단위를 환산할 수 있으면 **양 대비 가중평균**으로 합친다 — `(기존 수량×기존 단가 + 구매 수량×구매 단가) ÷ 합친 수량`. 예: 계란 4개 350원/개 + 10개 4,900원 → **14개 450원/개**. 한쪽 가격을 모르면 아는 쪽 단가로 전체를 매기지 않고 아는 쪽 몫만 반영한다.
  - **합치기도 되돌릴 수 있어야 한다.** 기존 행에 합쳐 넣은 경우 `src='shop'` 필터만으로는 못 지우므로, 합치기 직전의 수량·단가·단위를 함께 남겨 두고 다시 완료할 때 **먼저 원상복구한 뒤** 체크 상태로 새로 합친다. 체크를 모두 풀고 완료하면 재고·단가가 정확히 장보기 이전 값으로 돌아간다(라운드트립·멱등 검증 항목).
  - **이 반영은 양방향이며 증분이 아니라 전량 재계산이다.** 체크를 풀고 다시 완료하면 해당 항목이 재고에서 빠지고 표시도 `보유` → `부족`으로 되돌아간다. 구현은 "바뀐 것만 갱신"이 아니라 **완료 시점의 체크 상태로 재고와 표시를 통째로 다시 그리는** 방식이어야 한다 — 증분으로 만들면 되돌리는 경로가 빠져 요약 카운트만 바뀌고 개별 재료 배지는 `보유`에 남는다(데모 v5에서 실제로 발생). 보유/부족은 저장된 플래그가 아니라 **`inventory/match.ts`가 재고를 조회해 그때그때 판정하는 파생값**으로 두면 이 문제가 구조적으로 생기지 않는다.
  - 완료를 두 번 눌러도 재고에 같은 항목이 중복으로 쌓이지 않아야 한다(멱등).
  - **완료 후에는 장보기로 들어온 화면으로 돌아간다** — 냉장고에서 왔으면 냉장고 재고, 레시피 상세에서 왔으면 그 레시피, 추천 카드에서 왔으면 추천 화면. 장보기는 세 경로에서 진입하므로 복귀 대상을 한 곳으로 고정하면 안 된다.

### 7-4. 레시피 추천 (`/recommend`, 텍스트 LLM)
| 요구 | 설계 |
|------|------|
| (1) 카테고리 추천 | **별도 진입점을 두지 않는다.** (5) 오늘뭐먹지의 조건 입력이 나라·조리시간·난이도·칼로리·예산을 모두 받으므로 같은 기능이다 — 추천 허브에 따로 두었다가 중복이라는 사용자 판단으로 제거(2026-09-11) |
| (2) 냉장고 재료 추천 | **냉장고 화면의 "냉장고 털기"(S8b)가 전담한다.** (5)의 `냉장고 재료 우선`은 *정렬*이라 부족한 재료가 있는 요리도 나오지만, 냉장고 털기는 **고른 재고만으로 만들 수 있는 것만** 남긴다 — 둘은 다른 기능이다. 상세는 아래 §7-4-2 |
| (3) 보유/부족 표기 | `inventory/match.ts`가 **결정적으로** 판정(NFC 정규화·공백/조사 제거·동의어 사전(대파↔파, 계란↔달걀…)·Dice 계수 ≥0.8) — LLM 판단에 의존하지 않음. 카드·상세·장보기 전부 같은 함수 |
| (4) 식단 계획표 | **기간 설정 카드**(프리셋: 이번 주·다음 주·오늘부터 7일·14일 / 시작·종료 날짜 직접 지정, **최대 14일**로 클램프) + **끼니 복수 선택**(아침·점심·저녁·간식 → 표의 열이 늘고 줄어든다) + 하루 목표 칼로리(프로필 연동, 읽기 전용) → `POST /api/recommend/plan` → 초안(날짜×끼니 표, 오늘 행 강조) → 셀 단위 교체·비우기 → 저장(`MealPlan`) |
| (5) 오늘뭐먹지 | **① 조건 입력 → ② 카드 생성 → ③ 스와이프 덱 → ④ 레시피 등록 → ⑤ 달력 추가** 순서. 상세는 아래 §7-4-5 |

#### 7-4-2. 냉장고 털기 (S8b, `POST /api/recommend/fridge`)

냉장고 화면 하단의 "냉장고 털기"로 진입한다. **지금 있는 재료만으로 만들 수 있는 요리**를 찾는 것이 목적이며, 장을 보러 가지 않아도 되는 선택지만 보여준다.

- **① 쓸 재료 고르기** — 재고 전체를 기본 선택한다(있는 걸 다 쓰겠다는 것이 이 기능의 전제다. 임박 항목만 켜두면 가능한 요리가 0개로 시작해 화면이 아무것도 못 보여준다). 유통기한 임박(D-3 이내) 재료는 칩에 D-day를 붙여 강조하고 `임박한 것만`·`전체 선택` 단축 버튼을 둔다.
- **② AI 탐색** — 고른 재고(이름·수량·유통기한)를 프롬프트에 넣고 **"이 목록 밖의 재료는 쓰지 말라"**는 제약을 명시해 home-m4-api로 생성한다.
- **③ 서버가 한 번 더 거른다** — LLM이 목록에 없는 재료를 지어낼 수 있으므로, 반환된 재료가 실제로 재고에 있는지 `inventory/match.ts`로 검증하고 **하나라도 빠지면 그 요리를 버린다.** 모델의 말을 그대로 믿지 않는다.
- **④ 정렬·표시** — 임박 재료를 많이 쓰는 순 → 조리시간 짧은 순. 카드마다 쓰는 재료를 칩으로 보여주고 임박 재료는 강조하며, `부족 0` 배지와 "〈재료〉 소진" 태그를 단다.
- **⑤ 등록** — 카드의 `상세`/`레시피로 등록`은 오늘뭐먹지와 **같은 시트·같은 흐름**을 쓴다(§7-4-5 ④·⑤).

재고는 `InventoryItem`을 그때그때 조회한 **파생값**이라, 사용·폐기·장보기로 재고가 바뀌면 다음 탐색 결과가 자동으로 달라진다.

#### 7-4-5. '오늘 뭐먹지?' 상세 흐름

**① 조건 입력** — 화면에 들어오는 것만으로 카드를 뽑지 않는다. LLM 호출이 드는 작업이고, 조건을 정하기도 전에 뽑힌 카드는 버려지기 때문이다. **성격이 다른 축은 각각 독립된 그룹으로 나눈다**(한 줄에 섞으면 서로 배타인지 아닌지 알 수 없다):

| 그룹 | 선택 | 값 |
|------|------|----|
| 나라 | 단일 | 전체 · 한식 · 일식 · 양식 · 중식 · 동남아 |
| 조리 시간 | 단일 | 전체 · 15분 이내 · 30분 이내 · 1시간 이내 · **직접 입력**(분) |
| 난이도 | 단일 | 전체 · 초간단 · 일반 · 복잡 |
| 칼로리 | 단일 | 전체 · 600kcal 이하 · 900kcal 이하 · **1200kcal 이상** · **직접 입력**(이하) |
| 그 밖의 조건 | 복수 | 냉장고 재료 우선 · 1만원 이하 |
| 카드 장수 | 단일 | 3 · 5 · 7 · **직접 입력**(1~12) |

> 칼로리는 `이하`가 기본이지만 `1200kcal 이상`만 방향이 반대다 — 많이 먹어야 하는 날을 위한 항목이므로 비교 연산자를 값과 함께 넘긴다(`{op:'gte'|'lte', v}`).

**② 카드 생성** — `POST /api/recommend/today` 로 조건과 장수를 보내 그 수만큼 카드를 받는다. 조건에 맞는 결과가 요청 장수보다 적으면 있는 만큼만 주고 그 사실을 알린다.

**③ 스와이프 덱** — 주짓수일상(bjj-trainning) `web/src/components/SwipeCardDeck.jsx`의 제스처 규칙을 이식한다. 카드 한 장이 앞에 서고 뒤에 2장이 살짝 겹쳐 보이며, 상단에 `현재 / 전체` 진행 표시.

| 제스처 | 임계값 | 동작 |
|--------|--------|------|
| 탭 | 총 이동 10px 미만 | 카드 상세(영양 4칸·재료 보유/부족·조리 순서 요약) |
| 좌 스와이프 | dx < −60 | 다음 카드 (마지막이면 알림) |
| 우 스와이프 | dx > +60 | 이전 카드 (첫 장이면 알림) |
| **위 스와이프** | dy < −80 | 카드가 위로 빠지며 **등록 여부를 묻는다** |

> 픽미업과 다른 점은 위로 밀었을 때 **바로 확정하지 않고 한 번 확인한다**는 것이다 — 레시피 등록은 목록에 영구히 남는 행위라, 스치듯 민 제스처로 바로 저장되면 되돌리는 비용이 크다. 확인에서 '아니요'를 고르면 카드가 제자리로 돌아오고 인덱스도 그대로다.

**④ 레시피 등록** — 확인에서 '레시피로 등록'을 고르면 `POST /api/recipes/from-card`로 전체 레시피(재료·조리법·영양)를 생성해 저장하고, 그 레시피 상세로 이동한다. 덱은 다음 카드로 넘어간다.

**⑤ 달력 추가** — 레시피 상세의 "달력에 추가"로 `MealPlan`/`MealLog` 생성. **카드에서 달력으로 직행하지 않는다** — 식사 기록이 등록된 레시피를 참조해야 나중에 영양소·재료·조리법을 다시 볼 수 있고, 같은 음식을 다시 먹을 때 재사용된다.

**다시 추천** — 같은 조건을 유지한 채 새로 탐색한다. **이미 보여준 음식은 제외**하고 뽑되, 남은 후보가 요청 장수보다 적으면 본 목록을 비우고 다시 채운다. '조건 변경'은 ①로 되돌아간다.

### 7-5. 달력

**월 그리드의 점과 일 상세는 모두 `MealLog`에서 파생된다.** 날짜를 누르면 아래 상세가 실제로 그날 기록으로 바뀐다 — 선택 표시만 옮기고 상세는 고정이면 달력을 쓸 이유가 없다(데모 v12까지 실제로 그랬다).

**한 줄에 두 동작이 있으면 작은 쪽을 먼저 가로챈다** — 기록 줄은 **체크박스 = 먹음 토글**, **나머지 = 수정 시트**다. 이벤트를 줄 단위로만 받으면 체크하려다 수정 화면이 열린다(데모 v18 에서 실제로 그랬다). 체크박스는 24px 라 손가락으로 빗나가기 쉬우므로 **보이는 크기는 그대로 두고 히트영역만 44px**로 넓힌다(`::before` 확장).

`role="checkbox"` 로 만든 요소는 진짜 `<input>` 이 아니어서 **키보드가 안 먹는다** — 스페이스·엔터를 클릭으로 넘기는 처리를 전역에 한 번 둔다.

**수치 옆에는 단위를 붙인다** — 목록에서 `380` 만 있으면 무슨 값인지 알 수 없다. 달력 일 상세·홈 요약 모두 `380 kcal` 로 적는다.

**아직 안 먹은 끼니도 칼로리를 보여준다** — 계획된 끼니를 `—` 로 비워 두면 오늘 얼마나 더 먹을 수 있는지 가늠할 수 없다. 다만 머리말 합계는 **먹은 것만** 세므로 `예정 420 kcal` 처럼 한 단어로 구분한다 — 숫자만 보이면 합계가 틀린 것처럼 읽힌다. 달력과 홈이 같은 규칙을 쓴다.

**기록 수정·삭제(S11c)** — 일 상세의 기록 줄을 누르면 수정 시트가 열린다. **닫기는 우측 상단 `✕`**(44px 타겟), 하단 버튼은 **저장 · 삭제** 둘이다. 취소를 하단에 같이 두면 버튼이 셋이 되어 각각이 좁아지고, 무엇이 주 동작인지도 흐려진다.
- **삭제는 두 번 눌러야 지워진다** — 되돌릴 수 없는 데다 자리가 엄지 닿는 오른쪽이다. 첫 탭에 `정말 지울까요?` 로 바뀌고 4초 안에 다시 눌러야 실행되며, 시트를 다시 열면 초기 상태로 돌아온다. 이름·끼니·칼로리·탄단지를 고치고, `먹은 것으로 기록` 을 끄면 계획만 남는다. 이름을 고친 뒤 돋보기를 누르면 §8-1 웹검색으로 영양정보를 다시 채운다. 삭제도 같은 시트에서 한다.
- **고치면 홈 요약·달력 점·분석 통계가 함께 바뀐다** — 저장된 집계가 아니라 이 기록에서 파생되기 때문이다. 사진 추정이 틀렸을 때 지우고 다시 쓰는 게 아니라 **바로잡는** 경로가 있어야 한다.
- 기록이 없는 끼니에는 `추가`를 두어 그 자리에서 새 기록을 만든다.


- 월 뷰: 날짜 셀에 섭취 칼로리 점(권장 대비 색: 부족/적정/초과)과 계획 존재 표시. 일 상세: 끼니별 **계획 vs 기록** 두 줄, "먹었어요" 체크 시 계획을 기록으로 복사(`source=PLAN`).
- **체크는 그 자리에서 합계에 반영된다** — 홈의 칼로리 링과 탄단지 막대, 달력 일 합계와 그 아래 탄단지 카드가 **같은 상태를 보고 즉시 다시 그린다**(홈에서 체크해도 달력에서 체크해도 동일). 링은 권장 초과 시 색이 경고로 바뀐다.
- **탄단지는 "구성비"가 아니라 "목표 대비"로 보여준다**(task-017, 시안 A). 권장 칼로리 옆에 탄·단·지 목표 그램을 함께 두고, 등록된 식단만큼 채워 **무엇이 부족하고 무엇이 초과인지** 말한다.
  - **목표 그램은 저장값이 아니라 권장 칼로리에서 파생된다** — 비율은 KDRI 에너지적정비율(§7-6-3)의 **중앙값**(탄 60% · 단 13.5%)이고 **지방이 나머지**(26.5%)를 받는다. 지방을 제 중앙값(22.5%)으로 두면 셋의 합이 96%라 목표를 다 채워도 권장 칼로리에 닿지 못한다(분석 도넛이 지방에 나머지를 몰아 주는 것과 같은 규칙). kcal→g 는 4/4/9 로 나눈다. 계약(`TargetDto`)에 `carbTargetG`·`proteinTargetG`·`fatTargetG` 로 실려 온다 — 화면 세 곳이 각자 환산하면 같은 날 목표가 화면마다 달라진다.
  - **부족·초과 경계는 달력 점과 같은 80% · 110%** 다(`OVER_RATIO`/`LOW_RATIO`, `lib/analysis/kdri.ts` 한 곳). 양 끝은 **포함**이라 정확히 80%·110%는 `적정`이다. 권장 칼로리를 모르면(`incomplete`) 목표는 0이고 **판정하지 않는다** — 못 먹은 것이 아니라 못 센 것이다.
  - 채움은 **1로 캡**하고(칼로리 링과 같은 관례) 초과일 때 막대 색이 `--warn` 으로 바뀐다. **색만으로 말하지 않는다** — 색 점·기호(▼●▲)·글자(`부족`/`적정`/`초과`) 세 겹에 줄마다 문장형 `aria-label`.
  - 밀도는 두 가지다: **전체형**(항목당 3줄 — 라벨+숫자 → 막대 → 델타)은 프로필·달력이 쓰고, **압축형**(항목당 1줄 — 점+한 글자 라벨+짧은 막대+`실제/목표`)은 홈에서 링 옆에 쓴다. 홈은 링을 키우면서(r 56→64) 옆에 있던 "남은 칼로리/초과" 큰 숫자와 **구성비 막대를 걷어냈다** — 남은 칼로리는 링이 이미 말하고 있고, 구성비(탄 45%)는 "오늘 뭘 더 먹어야 하나"에 답하지 못한다.
- 기록 추가 3경로: **사진 촬영**(앱 `@capacitor/camera` / 웹 `<input capture>`) → `POST /api/meals/photo-estimate`(sharp 리사이즈 → **Claude CLI 비전** → `{items[{name, amount, unit, calories, carbG, proteinG, fatG}], confidence}`) → **항목 편집 후 저장**.
  - AI 추정은 초안일 뿐이므로 **모든 값을 사용자가 고칠 수 있다** — 음식 이름·양·단위(인분/g/조각/개/ml/컵)·칼로리·탄단지, 항목 삭제·추가.
  - **양을 바꾸면 칼로리·탄·단·지가 함께 바뀐다.** 각 항목은 *단위 1당 영양값*을 들고 있고 표시값 = 단위값 × 양이다. 사용자가 칼로리·영양소를 직접 고치면 그 값에서 단위값을 역산해 두어, 그 뒤에 양을 다시 바꿔도 **사용자가 고친 기준이 유지**된다(AI 원값으로 되돌아가지 않는다).
  - **이름을 고치고 돋보기를 누르면 영양정보를 다시 찾아온다**(`POST /api/nutrition/lookup`, 아래 §8-1). AI가 음식을 잘못 알아본 경우 이름만 바로잡으면 나머지 수치가 통째로 교체된다.
  - **단위를 바꿔도 총 영양값은 바뀌지 않는다.** 단위는 "1단위당 값"의 기준이라, 값만 바꾸고 기준을 그대로 두면 `400g`을 `인분`으로 고쳤을 때 **"400인분 = 198kcal"** 같은 표기가 나온다(데모 v9에서 실제로 발생). 규칙:
    - **질량·부피 ↔ 개수** 계열을 넘나들면(예: `g` → `인분`) 총량을 유지한 채 기준 양을 다시 잡는다 — 개수 단위는 `1`, `g`·`ml`은 `100`, `kg`·`L`은 `1`. 화면에 "총량은 유지하고 N〈단위〉 기준으로 다시 잡았다"고 알리고, 실제 양이 다르면 양을 고치거나 재검색하도록 안내한다.
    - **`g`↔`kg`, `ml`↔`L`** 은 배수 관계가 분명하므로 **실제로 환산**한다(180g → 0.18kg).
    - 그 밖의 같은 계열 교체(`인분`↔`조각` 등)는 단위 이름만 바꾼다(총량·양 그대로).
  - 합계(칼로리·탄단지)는 편집 중 실시간 갱신. 이름이 빈 항목은 저장 대상에서 제외
- **레시피 선택**: 저장된 레시피를 고르고 **먹은 양을 인분 배수로 지정**한다(`−`/`+`, 0.5 단위, 0~5). 기록값 = **레시피의 1인분 영양값 × 배수**이며 0인분은 기록에서 제외된다. 각 행에 `1인분 기준값`과 `= 계산된 kcal`을 함께 보여, 배수가 무엇을 곱하는 값인지 화면에서 드러나게 한다.
- **레시피로 기록하면 재료 차감을 제안한다**: 레시피 선택으로 저장한 직후 확인 시트가 뜬다 — **재고에 있는 재료만** 올리고, 수량은 `레시피 사용량 × 인분 배수`로 미리 채운다(재고보다 많으면 재고 전량으로 클램프). 항목별 체크 해제·수량 수정 가능하고, 확인하면 `CONSUME` 이벤트가 일괄 생성된다. **레시피 단위와 재고 단위가 다르면 양을 추정하지 않는다** — `다진 마늘 1큰술`을 재고 `1통`에 그대로 넣으면 통째로 차감된다(데모 v11에서 실제로 발생). 이때는 값을 비우고 체크를 해제한 채 "레시피는 1큰술 — 단위가 달라 직접 입력"으로 알려 사용자가 넣게 한다(§7-5 단위 규칙과 같은 이유: 단위는 1단위당 값의 기준이라 계열이 다르면 환산이 성립하지 않는다). **확인 없이 자동 차감하지 않는다** — 재료를 일부만 썼거나 다른 것으로 대체한 경우 재고가 실제와 어긋나기 때문이다. 차감 후 보유/부족 배지는 파생값이라 자동으로 다시 판정된다(§7-3).
- **직접 입력**: 이름·양·단위·칼로리·탄단지를 직접 넣되, **이름 옆 돋보기로 일반적인 영양정보를 찾아 채울 수 있다**(§8-1). 채워진 뒤 양을 바꾸면 검색된 1단위 기준값으로 다시 계산된다. / **레시피 선택**(분량 배수) / **직접 입력**.

### 7-6. 분석 (`/analysis`)

**기간 선택** — `이번 주` · `최근 14일`(기본) · `이번 달` · `기간 지정`. 기간 지정은 시작·종료 **날짜 입력 두 칸**(식단 계획표와 같은 방식)이고, 칩을 누르면 그 자리에서 펼쳐진다. 기간을 바꾸면 **타일·막대·도넛·리포트·지출이 전부 다시 계산된다** — 화면의 모든 숫자는 선택한 기간의 `MealLog` 슬라이스에서 파생되며 저장된 집계가 아니다.

**일별 섭취 칼로리 막대** — 하루 폭을 20~46px로 고정하고 기간이 길면 **가로로 민다**(세로 스크롤은 화면당 1곳 원칙을 지킨다). 최신 날짜가 먼저 보이도록 오른쪽 끝으로 스크롤한 상태로 연다. x축 라벨은 간격을 두고 찍되 **마지막 날은 항상** 찍고 직전 라벨이 두 칸 안쪽이면 그쪽을 버린다(겹쳐서 `9/99/10`으로 보인다). 막대를 누르면 그날 달력으로 이동한다. 오늘은 끼니가 남아 있어 최저로 잡히기 쉬우므로 `진행 중`을 덧붙인다.

#### 7-6-1. 부족 영양소 리포트 (`POST /api/analysis/nutrient-report`)

| | |
|---|---|
| **무엇을 보고 쓰나** | 선택한 기간의 **식사 기록**(음식 이름·끼니·칼로리·탄단지)과 **냉장고 사용·폐기 이력**. 식품 성분 DB가 아니라 **기록된 음식 이름**을 보고 판단하므로 추정값이며, 화면에 그 사실을 적는다 |
| **주기** | **자동으로 돌지 않는다.** 기간을 열쇠(`NutrientReport.periodKey`)로 결과를 저장해 두고 같은 기간을 다시 열면 저장본을 보여준다 |
| **다시 쓰는 때** | 그 기간의 기록 건수가 달라지면 `기록이 바뀜` 배지를 띄우고, **사용자가 `다시 분석`을 누를 때만** 새로 쓴다 |
| **왜 자동이 아닌가** | 볼 때마다 돌리면 같은 화면에서 매번 다른 조언이 나오고, 비용도 기록 수만큼 늘어난다 |

**배치** — 섹션 머리말 한 줄에 모은다: 제목 옆 **`?` 도움말 아이콘**(보이는 크기 18px, 누르는 영역 44px), 오른쪽에 **상태 배지 + 작은 분석 버튼**(`분석` / `다시 분석`). 설명을 본문 크기 버튼으로 깔면 정작 리포트보다 눈에 띄고, 볼 때마다 읽을 내용도 아니다. `?` 를 누르면 리포트 위에 도움말 상자가 펼쳐진다(`aria-expanded` 동기화).

근거는 숨기지 않되 **접어 둔다** — 자문의 근거를 아예 감추면 사용자가 그 말을 믿을지 판단할 수 없고, 늘 펼쳐 두면 본문을 밀어낸다.

#### 7-6-2. 장보기 지출

**장보기를 완료하면 그 시점의 목록을 통째로 저장한다**(`ShoppingList` + `ShoppingItem`). 재고에만 반영하면 "그때 뭘 얼마에 샀나"가 사라져 지출 항목을 눌러도 보여줄 것이 없다.

- 분석의 지출 목록은 선택 기간의 완료된 장보기에서 파생한다(날짜·제목·품목 수·금액).
- **목록은 5건씩 끊는다.** 5건 이하면 페이지 조작을 아예 감추고, 넘으면 `‹ 이전 · 9건 중 1–5 · 다음 ›` 을 붙인다. 양 끝에서는 해당 버튼을 비활성으로 둔다.
  - **합계와 건수는 페이지가 아니라 기간 전체 기준**이다 — 보이는 것만 더하면 같은 기간의 지출이 쪽을 넘길 때마다 달라 보인다.
  - 기간을 바꾸면 첫 쪽으로 돌아간다. 기간이 좁아져 쪽수가 줄면 현재 쪽을 마지막 쪽으로 당긴다(빈 화면이 뜨지 않게).
- 줄을 누르면 **상세 시트**: 품목별 수량·금액, 총액, 품목별 **단가**(`금액 ÷ 수량`), 그리고 이 단가가 레시피 재료 총액과 추천 예산 조건에 쓰인다는 안내.
- **되돌리기와 같은 규칙**을 따른다 — 완료를 다시 누르면 이전 기록을 지우고 그때의 체크 상태로 다시 쓴다(멱등).

#### 7-6-3. 그 밖의 분석
| 요구 | 설계 |
|------|------|
| (1) 칼로리 통계 | 일 평균·최고·최저·권장 달성률, 일별 막대(단일 축, 권장선 1개, 기간이 길면 가로 스크롤 — §7-6) — Prisma groupBy |
| (2) 음식 목록·영양소·부족 영양소 | 기간 내 MealLog 목록 + 매크로 합계; 탄단지 비율을 KDRI 권장 범위(탄 55~65% · 단 7~20% · 지 15~30%)와 **결정적으로 비교** + 텍스트 LLM이 음식 목록을 보고 채소·해조·유제품 부족 등 **정성 리포트**(`NutrientReport` 캐시, 자문 성격임을 UI에 명시) |
| (3) 식재료 현황 | `InventoryEvent` 집계: 추가/소비/폐기 건수·**폐기율**·유통기한 임박(D-3 이내) 품목. **폐기 사유별 분포**를 함께 보여 무엇 때문에 버리는지 드러낸다(`revertedAt`이 있는 이벤트는 제외). `자세히` → 이력 화면(S6c) |
| (4) 장보기 지출 | 완료 목록 총액 합계 + 내역 상세 — §7-6-2 |

### 7-7. 프로필
- 키·성별·나이·활동량·목표 + 날짜별 체중(`BodyLog`). 나이는 `birthDate`에서 계산해 보여주고, 나이로 입력하면 해당 연도 기준으로 저장한다.
- 권장 칼로리 = Mifflin-St Jeor BMR(남 `10W+6.25H−5A+5`, 여 `−161`) × 활동계수(거의 없음 1.2 / 가벼움 1.375 / 보통 1.55 / 많음 1.725) + 목표 보정(감량 −300, 유지 0, 증량 +300), 10 단위 반올림, 하한 1,200. `GET /api/profile/target?date=` 는 그 날짜 이전 최신 체중을 쓴다 → **날짜별 권장 칼로리**. `calorieOverride`로 수동 고정 가능.
- **입력 필드에는 숫자만 받고 단위(cm·kg·세)는 입력값이 아니라 접미 표기로 보여준다** — 값에 단위를 섞으면 숫자 키패드 입력·수정이 모두 망가진다.
- **접미 단위의 자리는 고정 padding 으로 잡지 않는다.** 단위 문자열의 길이가 제각각이라(`장` 12px vs `kcal 이하` 50px) 고정값을 쓰면 우측정렬된 숫자가 긴 단위 아래로 파고든다(2026-09-11 실기기에서 `750`+`kcal 이하` 겹침 발견). **단위 span 의 실제 폭을 재서 입력의 `padding-right = 단위폭 + right + 8px` 로 채운다** — 글꼴·글자수·다크모드 렌더링에 따라 폭이 달라지므로 실측이 유일하게 안전하다. CSS 의 고정값은 **폴백으로 남긴다**(측정 전·숨은 상태용).
  - 재측정 시점: **화면 전환 · 시트 열기 · 시트 안 탭 전환 · 조건칩 토글(숨어 있던 직접입력이 드러나는 순간) · 목록 재렌더 · 리사이즈 · 초기화**. 숨은 요소는 폭이 0이라 건드리지 않고 보이는 시점에 다시 채운다.
- **권장 칼로리 카드 안에 `권장 탄단지` 를 함께 둔다 — 단, 목표만이다**(task-017). 프로필에는 비교할 "그날 실제"가 없어서 막대는 트랙만 남고 숫자는 `목표 245g` 형태다. 여기서 오늘 섭취를 끌어와 채우면 날짜가 없는 화면이 갑자기 오늘에 매이고, 저장 전 미리보기와 오늘 기록이 한 막대에서 섞인다. 부족·초과 비교는 날짜가 있는 홈·달력이 맡는다.
- **체중·나이·활동량·목표를 바꾸면 권장 칼로리와 계산 근거(기초대사 × 활동계수 ± 목표), 그리고 탄단지 목표 그램이 즉시 다시 계산돼 보인다.**
- **저장은 자동이 아니라 명시적이다** — 변경이 생겨야 저장 버튼이 활성화되고, 저장해야 그날 목표와 홈 화면에 반영된다. 권장 칼로리는 그날의 목표를 바꾸는 값이라, 실수로 건드린 채 화면을 떠나면 그날 기록 전체의 기준이 틀어지기 때문이다. 저장 시 프로필 갱신과 **오늘 날짜 `BodyLog` 기록이 함께** 처리된다.

---

## 8. AI 연동 설계

| 모듈 | 역할 | 출처 |
|------|------|------|
| `lib/ai/llmClient.ts` | home-m4-api `/v1/chat` 유일 경로. **인증 헤더는 `X-API-Key`**(`Authorization: Bearer` 아님 — 2026-09-10 실측). `node:http`(undici headersTimeout 우회), 프롬프트 길이 기반 타임아웃 예산, system 메시지 항상 선행(주식분석가 자동주입 방지) | VoiceVault |
| `lib/ai/claudeCli.ts` | `claude --print [--tools Read] [--json-schema] --model <env>` spawn, 타임아웃·stdin 프롬프트·`CLAUDE_CLI_PATH` | bjj `claudeCli.js` + TheThinker |
| `lib/ai/visionClient.ts` | `analyzeImages({paths, prompt, schema})` 인터페이스 — 1차 구현 Claude CLI, 이후 Ollama 비전 모델로 교체 가능 | 신규 |
| `lib/ai/extractJson.ts` · `schemaValidate.ts` | 코드펜스 제거·JSON 추출, ajv(draft-07, allErrors) 검증 + 위반 목록 첨부 1회 재시도 | VoiceVault |
| `lib/ai/prompts/*.ts` | recipeFromMedia · recipeFromText · photoCalorie · recommendCards · mealPlan · nutrientReport — **모든 프롬프트에 "응답은 JSON 객체 하나뿐" 지시문 포함**(VoiceVault task-036 결함 재발 방지) | 신규 |

- 모델 배치: 텍스트 = `AI_API_MODEL`(qwen2.5:14b-instruct, 추론모델 금지), 비전 = `CLAUDE_VISION_MODEL`(sonnet 기본).
- **게이트웨이 실측(2026-09-10)**: `/v1/chat`·`/v1/generate`만 `require_api_key`가 걸려 있고 `/v1/models`는 인증이 없다. 잘못된 키는 `401 invalid or disabled api key`. `qwen2.5:14b-instruct`에 system 선행 + "JSON 객체 하나뿐" 지시로 호출 시 **2.0초**에 `{"ingredients":["김치","두부"]}` 정상 수신 — 응답은 `{model, message:{role,content}, eval_count, total_duration_ms, kb_used}` 형태다.
- 비용·시간: URL 인제스트 1건 ≈ 1~3분(다운로드 포함), 사진 칼로리 ≈ 10~30초, 추천 카드 ≈ 10~40초(qwen). 모두 백그라운드 잡 또는 로딩 상태로 처리.
- 실패 처리: 단계별 사용자 메시지(로그인 필요/유튜브 차단/시간 초과)와 서버 로그의 원문을 분리(bjj·VoiceVault 패턴).
- **⚠️ Claude CLI 의 `Read` 범위는 미해결 과제다.** `--tools` 화이트리스트는 도구 *이름*만 제한하고 읽을 수 있는 *경로*는 제한하지 않는다. Phase 0 은 프롬프트에 외부 문자열이 없어 도달 경로가 없지만, **Phase 3(SNS 캡션·전사)·Phase 6(사진 텍스트)부터는 프롬프트 인젝션으로 임의 파일이 읽힐 수 있다.** Phase 3 착수 전에 격리 방안을 결정한다 → `agent-vault/30-Knowledge/decisions/claude-cli-read-scope.md`

---

### 8-1. 영양정보 웹검색 (`POST /api/nutrition/lookup`)

음식 이름만으로 **일반적인 1회 제공량 기준 영양정보**를 찾아오는 공용 경로. 사진 추정 결과 수정과 직접 입력 두 곳에서 같은 엔드포인트를 쓴다.

- 요청 `{ name }` → 응답 `{ name, amount, unit, calories, carbG, proteinG, fatG, source }`
- 구현: `src/lib/ai/claudeCli.ts` 경유로 **`claude --print --tools WebSearch --json-schema <NutritionSchema>`** 호출. 프롬프트에 "응답은 JSON 객체 하나뿐" 지시문 포함, `extractJson` + ajv 검증 + 1회 재시도.
- **동작 확인됨(2026-09-10)**: `"김치찌개 1인분"` → `{"amount":400,"unit":"g","calories":243,"carbG":11.93,"proteinG":15.07,"fatG":11.93,"source":"필라이즈"}`
- **`source`(출처)를 반드시 받아 화면에 표시한다** — 웹 검색값은 사이트마다 편차가 크므로 사용자가 어디 기준인지 알아야 수정 여부를 판단할 수 있다.
- 결과가 없으면 값을 건드리지 않고 "찾지 못했다"고 알린다(빈 값이나 추측값으로 덮어쓰지 않는다).
- 응답은 `amount` 기준값이므로 클라이언트는 **1단위당 값**으로 환산해 보관하고, 사용자가 양을 바꾸면 그 값으로 다시 계산한다(§7-5 사진 추정과 동일 규칙).
- 캐시: 같은 이름은 `NutritionCache`(name 정규화 키)에 저장해 재검색을 줄인다. LLM+웹검색 호출이라 응답이 수 초 걸리므로 UI는 검색 중 상태를 표시한다.

## 9. 재사용 모듈 매핑 (다른 프로젝트 → TheMeal)

| 기능 | 출처 파일 | 이식 방식 |
|------|-----------|-----------|
| Google OAuth·초대코드·세션·middleware | `VoiceVault/src/lib/{auth.ts, session.ts, jwt.ts, auth/*}`, `src/app/api/auth/*`, `middleware.ts` | 거의 그대로 + `platform=app` 분기·`app-exchange` 라우트 추가 |
| home-m4-api 클라이언트·예산·JSON 검증 | `VoiceVault/src/lib/ai/{llmClient,llmBudget,extractJson,schemaValidate}.ts` | 그대로(kb 관련 제거) |
| Claude CLI 래퍼 | `bjj-trainning/backend/src/services/claudeCli.js`(옵션 풍부) + `TheThinker/src/lib/ai/claude-cli.ts`(TS) | TS로 통합 |
| yt-dlp 메타·다운로드·워치독·디스크 검사·Instagram 쿠키 검사 | `bjj-trainning/backend/src/services/{ytdlp.js, videoAnalysis.js(inspectInstagramCookie, runProcess), thumbnailExtractor.js}` | TS 이식, 프롬프트만 요리용으로 교체 |
| 프레임 추출·전사 | `videoAnalysis.js`의 `extractFrames`·`getWhisperTranscript` | 그대로 |
| NFS noexec 실행 구조 | `VoiceVault/{scripts/sync-local.sh, ecosystem.config.js, .npmrc, package.json scripts}` | 이름만 themeal/3009 |
| nginx vhost | `/etc/nginx/sites-enabled/voice.미라클펭귄.com.conf` | `client_max_body_size 32m`, `proxy_read_timeout 600s` |
| 자동배포 | `~/.local/webhook-deploy/deploy-bjj.sh` + `server.js` REPOS | `deploy-themeal.sh`, `project_TheMeal` |
| 모바일 설계 기준 | `TheRoute/.claude/agents/designer.md`(412px·터치 44px) | designer.md에 반영 |
| 스와이프 카드 덱(제스처 규칙·스택 렌더) | `bjj-trainning/web/src/components/SwipeCardDeck.jsx` | 임계값(10/60/80px)·2장 스택·회전각 그대로, 위 스와이프만 즉시 확정 → 확인 후 확정으로 변경 |
| 백그라운드 잡·orphan 정리 | VoiceVault task-022/025/035 이력 | IngestJob 러너 설계 |

---

## 10. API 엔드포인트 (요약)

| 메서드·경로 | 설명 |
|-------------|------|
| `GET /api/auth/google?platform=web\|app` · `GET /api/auth/google/callback` · `GET /api/auth/app-exchange?code=` · `POST /api/auth/complete` · `POST /api/auth/logout` · `GET /api/auth/me` | 인증 |
| `GET/POST /api/recipes` · `GET/PATCH/DELETE /api/recipes/:id` · `POST /api/recipes/ingest` · `GET /api/recipes/ingest/:jobId` · `POST /api/recipes/from-card` · `POST /api/recipes/:id/find-video` · `POST /api/recipes/:id/share-card` · `POST /api/recipes/estimate-nutrition` · **`PUT /api/recipes/:id/rating`**(0~5, 0.5 배수 검증 · null이면 평가 삭제) · **`PUT /api/recipes/:id/favorite`** · **`GET /api/recipes?favorite=1&sort=rating\|recent\|time`** · **`GET /api/recipes/:id/cost`**(재료 총액 + 제외 사유) | 레시피 |
| `GET/POST /api/inventory` · `PATCH/DELETE /api/inventory/:id`(**unitPrice 포함**) · `POST /api/inventory/:id/consume`(quantity) · `POST /api/inventory/:id/discard`(quantity, **reason, reasonNote?**) · `GET /api/inventory/events`(from·to·type·페이지) · `POST /api/inventory/events/:id/revert`(**expiresAt \| null 필수**) | 재고·이력 |
| `GET/POST /api/shopping` · `PATCH /api/shopping/:id` · `POST /api/shopping/:id/items` · `PATCH/DELETE /api/shopping/:id/items/:itemId` · `POST /api/shopping/:id/complete`(**금액→단가 환산·가중평균 합치기, 되돌리기 가능·멱등**) | 장보기 |
| `POST /api/recommend/{fridge,today,plan}` | 추천(잡 또는 동기 ≤60s). `fridge`는 고른 재고 목록을 받아 **그 안의 재료만 쓰는** 요리를 반환(§7-4-2) |
| `POST /api/nutrition/lookup` | 음식 이름 → 웹검색 기반 영양정보+출처 (§8-1) |
| `GET/POST /api/meals`(`?date=` 또는 `?from&to=`) · `PATCH/DELETE /api/meals/:id`(**기록 수정·삭제 S11c** — name·slot·calories·macros·eaten) · `POST /api/meals/photo-estimate` · **`PUT /api/meals/:id/rating`**(끼니 평가 → `Recipe.rating` 갱신) · `GET/POST /api/meals/plans` · `PATCH /api/meals/plans/:id` (eaten) | 달력 |
| `GET /api/analysis/{calories,nutrients,inventory,spending}?from&to`(**from·to 필수 — 모든 집계가 이 구간에서 파생**) · `GET /api/analysis/spending?from&to&page&size=5`(**페이징 · 합계·건수는 페이지가 아니라 구간 전체**) · `GET /api/shopping/:id`(완료 내역 상세 — 품목·수량·금액·단가) · `POST /api/analysis/nutrient-report`(periodKey 캐시 · **사용자가 요청할 때만 생성**, §7-6-1) | 분석 |
| `GET/PUT /api/profile` · `GET/POST /api/profile/body-logs` · `GET /api/profile/target?date=` | 프로필 |
| `GET/POST/DELETE /api/settings/instagram-cookie` | Instagram 쿠키 |

응답 형식: `{ success, data, message }` (TheRoute 규약). 모든 라우트 `auth()` 필수, 소유자(userId) 검사.

---

## 11. 화면 구성

하단 탭 5개: **홈 · 레시피 · 냉장고 · 달력 · 분석**. 프로필은 상단 아바타. 추천은 홈 CTA·레시피 탭 상단 "추천" 진입.

| # | 화면 | 핵심 요소 | 데모 |
|---|------|-----------|------|
| S0 | 로그인 | Google 버튼, 초대코드 안내 | ✓ |
| S1 | 홈(오늘) | 섭취/권장 칼로리 링(확대) + **탄단지 목표 대비 압축 막대**, 오늘 계획 슬롯(먹음 체크), 유통기한 임박, "오늘 뭐먹지?" CTA, 최근 레시피 | ✓ |
| S2 | 레시피 목록 | 검색, 필터 칩(라디오), 피드↔타일 토글(**타일 4:5 · 별점 4.5↑는 2×2**), 별점, **카드마다 제 재료 보유 개수**, + 등록 | ✓ |
| S3 | 레시피 등록 시트 | **URL 링크**(AI 분석 5단계) / **바코드**(밀키트 스캔) / **직접 입력**(재료 단위 공유·보유 표시) 3탭 + **공용 분류 블록**(나라·난이도·시간·칼로리 → 추천 조건, AI 초기값 수정 가능) | ✓ |
| S4 | 레시피 상세 | 영상(4:5) → **재료**(보유/부족·총액) → **조리 순서**(영상 구간) → 영양 4칸 → **내 평가**(0.5점) 순. 즐겨찾기 ☆, 액션(장보기·달력 추가·공유) | ✓ |
| S5 | SNS 공유 카드 | 1080×1350 카드 미리보기, 이미지/영상 공유 | ✓ |
| S6 | 냉장고 | 냉장/냉동/상온 탭, D-day, **행별 사용/폐기**, 자동 폐기 배너, 이력 진입, 냉장고 털기 | ✓ |
| S6b | 재료 등록 시트 | 이름·수량·단위·**구매 금액(총액→단가 환산 안내)**·위치·유통기한 프리셋·메모 (이름만으로도 저장) | ✓ |
| S6c | 사용/폐기 이력 | 기간·유형 필터, 날짜 그룹 목록, 사유 배지, 요약(사용·폐기·폐기율) | ✓ |
| S6d | 사용 / 폐기 / 되돌리기 시트 | 수량 입력 · **폐기 사유 6종 + 메모** · 되돌리기 시 **새 기한 재입력** | ✓ |
| S7 | 장보기 | 구매 체크, 대체 재료, 금액, 총액, **완료 시 기존 재고와 가중평균 단가로 합치기(되돌리기 가능)** | ✓ |
| S8 | 추천 허브 | 오늘뭐먹지 / **즐겨찾기(개수 배지)** / 식단계획표 (3항목, 코드 `RecommendHubScreen` 순서) | ✓ |
| S8c | 즐겨찾기 | 별점순·최근 등록순·조리시간순 정렬, 행 ★로 해제 | ✓ |
| S8b | 냉장고 털기 | 재료 고르기(임박 강조) → AI 탐색 → **재고만으로 가능한 요리**(부족 0) 카드 | ✓ |
| S9 | 오늘뭐먹지 | 조건 입력(나라·조리시간·난이도·칼로리·기타·카드 장수) → **카드 생성** → 스와이프 덱(탭 상세 / 좌우 이동 / 위 선택) | ✓ |
| S9-1 | 카드 상세 시트 | 영양 4칸·재료 보유/부족·조리 순서 요약 | ✓ |
| S9-2 | 등록 확인 시트 | 위 스와이프 시 등록 여부 확인 | ✓ |
| S9b | 식단 계획표 | 기간 프리셋·직접 지정(최대 14일)·끼니 선택 → 날짜×끼니 표 | ✓ |
| S10 | 달력 | 월 뷰(기록에서 파생된 점) + **날짜 선택 → 일 상세 실제 전환**(**탄단지 목표 대비 카드** + 계획 vs 기록) | ✓ |
| S11 | 기록 추가 시트 | **사진 촬영**(AI 추정 → 항목별 편집·이름 재검색·양 연동) / **레시피 선택**(인분 배수) / **직접 입력**(이름 검색으로 영양 채우기) 3탭 | ✓ |
| S11a | 재료 차감 제안 시트 | 기록한 레시피의 재료 중 **재고에 있는 것만** 제안, 단위가 다르면 값을 비우고 직접 입력 | ✓ |
| S11c | 기록 수정 시트 | 이름(웹검색 재조회)·끼니·칼로리·탄단지 수정, 먹음 여부, 삭제 | ✓ |
| S11b | 식사 평가 시트 | 레시피로 저장한 직후 별점(0.5점 단위) — 저장/건너뛰기 후 재료 차감 제안(S11a)으로 이어짐 | ✓ |
| S12 | 분석 | **기간 칩 + 기간 지정(날짜 2칸)** → 전 항목 재계산, 통계 타일, **가로 스크롤 막대**, 탄단지 도넛, **부족 영양소 리포트(캐시 + 수동 분석)**, 식재료 현황, **장보기 지출(내역 클릭)** | ✓ |
| S12b | 장보기 내역 상세 | 품목·수량·금액·총액·단가, 냉장고로 이동 | ✓ |
| S13 | 프로필 | 신체 정보 → 권장 칼로리 + **권장 탄단지(목표만)**, 체중 추이, Instagram 쿠키, 로그아웃 | ✓ |

> **버튼 순서는 확정 → 취소**: 등록·수정 화면의 하단 버튼은 **왼쪽이 확정**(저장·추가·기록 저장·레시피로 등록·사용 처리…), **오른쪽이 취소·삭제**다. 문구는 화면마다 그 동작에 맞는 말을 쓰되 **순서는 전 화면이 같아야** 손이 기억한다. 확정 동작이 primary, 나머지는 ghost.
> 이 규칙은 **확정+취소 쌍**에만 적용한다 — 나란한 실행 동작(공유 화면의 `이미지 저장`/`공유하기`)이나 화면 이동 버튼(레시피 상세의 `장보기 목록`/`달력에 추가`/`공유`)은 취소가 아니므로 해당 없다.
>
> **입력 단위 접미 표기**: 단위 폭을 실측해 입력 패딩을 맞춘다(§7-7). 고정 padding 은 긴 단위에서 숫자와 겹친다.
>
> **세로 미디어를 쓰면 본문이 접히는 선 아래로 밀린다 — 순서를 다시 잡는다.** 상세화면의 영상을 16:9(201px)에서 4:5(448px)로 키웠더니 재료가 861px 로 내려가 **첫 화면에서 레시피 내용이 하나도 안 보였다**(2026-09-11 사용자 지적: "내용과 영상이 안 나온다"). 레시피의 본문은 **재료·조리순서**이므로 영양·내 평가보다 앞에 둔다 → 첫 재료 행 687px, 접히는 선 안. 비율을 키울 때는 **그 아래 무엇이 밀려나는지 같이 잰다.**
>
> **재생되지 않는 자리는 그렇다고 적는다**: 데모의 영상 자리는 색 배경이라 "영상이 없다"로 읽힌다. 영상이 있는 레시피에는 `데모에서는 재생되지 않습니다 — 실제 앱에서는 저장해 둔 원본 영상이 이 자리에서 재생됩니다` 를 붙인다.
>
> **미디어 비율은 토큰 하나로 고정한다**: `--media-ar:4/5`. 카드 높이가 늘어나는 화면(스와이프 덱처럼 카드 전체 높이가 고정된 곳)은 **본문 자리를 같이 늘린다** — 미디어만 키우면 본문이 잘린다(덱 425→445px).
>
> **`hidden` 속성만으로 감추지 않는다**: `hidden` 은 UA 스타일이라 `.feed{display:flex}` 같은 작성자 규칙에 밀린다. 전역에 `[hidden]{display:none!important}` 를 한 번 못박아 둔다 — 없으면 피드↔타일처럼 토글하는 영역이 **눌러도 그대로** 보인다(데모 v13 실측).

모바일 원칙: **412×892 기준**(첫 화면은 주소창을 감안해 ≈780px 안에 핵심 정보·주요 CTA가 들어오게 배치), 전체 높이는 `100dvh`로 잡는다(`100vh`는 주소창이 접힌 높이라 페이지가 이중 스크롤된다 — 데모 v1 실측), 터치 44px↑(행 56px), 본문 14px, safe-area, 화면당 세로 스크롤 1곳, 데스크톱(≥900px)은 중앙 폭 제한.

---

## 12. 안드로이드 앱 (Capacitor)

- `capacitor.config.ts`: `appId com.miraclepenguin.themeal`, `appName TheMeal`, `webDir public/app-shell`(더미), `server.url https://meal.xn--lh0b87pnudm10a4vd.com`, `androidScheme https`. → 앱은 항상 운영 서버 최신 웹을 로드(배포 = 웹 배포, APK 재빌드 불필요).
- 플러그인: `app`(딥링크·뒤로가기), `browser`(OAuth Custom Tabs), `camera`(사진), `share`+`filesystem`(공유 카드·영상), `status-bar`, `splash-screen`. 웹 폴백: `<input capture>`, `navigator.share`.
- 브리지 감지: `Capacitor.isNativePlatform()` — 로그인 버튼·카메라·공유 세 곳만 분기.
- AndroidManifest: `themeal://` intent-filter, `targetSdk 35`, 인터넷 권한, 카메라 권한.
- **빌드 환경(2026-09-13 구축 완료)**: 서버에 `cmdline-tools` + **JDK 21** 설치, `~/.node-local/android-sdk`, 헤드리스 gradle 빌드. 위 선택지 ①로 확정됐다.
  > ⚠️ **이 문서가 적었던 "JDK 17+"는 틀렸다.** `@capacitor/android` 의 `capacitor/build.gradle:67` 이 `JavaVersion.VERSION_21` 을 **선언**하므로 JDK 17 에서는 빌드가 실패한다. 사용자가 17 을 설치한 뒤 다시 21 을 설치하는 왕복이 실제로 발생했다 — **버전 요구는 문서가 아니라 빌드 파일이 정한다.**
- 설치: 디버그 서명 APK 를 S25+ 에 사이드로드(Play 스토어 미배포).
  > ⚠️ `~/.android/debug.keystore` 를 **백업하라.** 잃어버리면 서명이 달라져 기존 앱 위에 덮어 설치되지 않고, 지우고 다시 깔아야 한다(로그인 상태가 날아간다).

---

## 13. 인프라·운영

| 항목 | 값 |
|------|----|
| 실행 | `~/.node-local/themeal/`에서 `next start -p 3009`, pm2 `themeal`, 로그 `~/.node-local/themeal/logs/` |
| nginx | `meal.xn--lh0b87pnudm10a4vd.com` → 127.0.0.1:3009, `client_max_body_size 32m`, `proxy_read_timeout 600s`, modsecurity PUT/PATCH/DELETE 허용 |
| 데이터 | `files/themeal/{users/<id>/{videos,thumbs,photos,share,cookies}, tmp}` (NFS, 코드 밖) |
| Git | Gitea `project_TheMeal` → webhook-deploy `deploy-themeal.sh`(fetch·reset·sync-local·npm ci·build·pm2 reload·health) |
| 자동기동 | 재부팅 자동복구 등록부(memory `project_autostart_registry`)에 추가 |
| 헬스 | `GET /api/health` (DB ping) — HOME-SERVER 순찰 스크립트 대상 등록 |
| sudo 필요 | nginx vhost·certbot(와일드카드 기존)·(선택) Android SDK — 사용자 승인 |

---

## 14. 환경 변수 (`.env.example`)

`DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES=30d`, `SIGNUP_INVITE_CODE`, `OWNER_EMAIL`, `OWNER_NAME`, `GOOGLE_CLIENT_ID/SECRET`, `OAUTH_CALLBACK_BASE`, `APP_DEEP_LINK_SCHEME=themeal`, `AI_API_BASE`, `AI_API_KEY`, `AI_API_MODEL=qwen2.5:14b-instruct`, `AI_API_TEMPERATURE=0.3`, `CLAUDE_CLI_PATH=claude`, `CLAUDE_VISION_MODEL=sonnet`, `YTDLP_PATH`, `WHISPER_PATH`, `WHISPER_MODEL=base`, `DATA_ROOT`, `MAX_VIDEO_MB=300`, `MAX_VIDEO_SEC=600`, `INGEST_CONCURRENCY=1`, `PORT=3009`.

---

## 15. Phase 로드맵

| Phase | 내용 | 완료 기준 |
|-------|------|-----------|
| 0 | 스캐폴딩: Next.js 16·Prisma 스키마 전체·OAuth+초대코드·llmClient/claudeCli/visionClient·앱 셸(하단 탭)·PWA 매니페스트·sync-local/ecosystem·`/api/health` · **nginx vhost + pm2 라이브**(S25+ 브라우저 접속) | 폰에서 https로 로그인 성공, 5개 탭 빈 화면 이동 |
| 1 | 프로필·권장 칼로리·체중 기록 + 달력 수동/레시피 기록(**저장 직후 별점 시트 S11b**)·**기록 수정/삭제(S11c)** + 홈 요약 | 오늘 섭취/권장 링이 실데이터로 동작, 기록을 고치면 홈·달력·분석이 함께 바뀜 |
| 2 | 레시피 직접입력(**공용 분류 블록** — 나라·난이도·시간·칼로리, §7-1(4))·목록(피드/타일 **4:5 · 별점 4.5↑ 2×2**, `--media-ar` 토큰)·검색·상세(재료·조리순서)·**별점(0.5 단위)**·즐겨찾기 목록(S8c) | 레시피 10건 등록·검색·전환, 별점 변경이 목록 타일 크기·정렬·즐겨찾기에 즉시 반영, 등록한 레시피가 추천 조건 필터에 걸림 |
| 3 | URL 인제스트 파이프라인(yt-dlp→프레임→전사→Claude→검증) + 잡 진행 UI + Instagram 쿠키 + **바코드 등록** + 두 경로의 **AI 초기값 분류 수정 UI** | 인스타 릴·유튜브 쇼츠 각 1건 실 등록, 분석 결과의 재료·조리순서·분류가 상세에 그대로 들어옴 |
| 4 | 냉장고 재고·이벤트 + **사용/폐기 이력(S6c)·폐기 사유·유통기한 자동 폐기·되돌리기** + 장보기(레시피 기반·대체·금액·총액·재고 반영) + 보유/부족 매칭 + **식사기록 차감 제안**(§7-5) + **식재료 단가·레시피 재료 총액·장보기 가중평균 합치기** | 상세화면 보유/부족 배지 정확, 폐기→되돌리기→재폐기 **왕복**과 sweep **멱등** 통과, 장보기 체크 해제 시 **단가까지** 이전 값으로 복원 |
| 5 | 추천 3종(**오늘 뭐먹지**(S9)·**냉장고 털기**(S8b)·**식단 계획표**(S9b)) + 즐겨찾기 허브 + 카드→레시피 생성 + 영상 찾기 | 카드 선택→레시피 등록→달력 추가 e2e, 냉장고 털기는 **재고 밖 재료가 섞이면 그 요리를 버림** |
| 6 | 사진 칼로리 추정 + 분석 4종(**기간 선택·가로 스크롤 막대**) + **영양소 리포트 캐시·수동 재분석** + **장보기 지출 내역 상세** | 기간을 바꾸면 전 항목이 다시 계산되고, 리포트는 기록이 바뀔 때만 다시 씀 |
| 7 | SNS 공유 카드·영상 공유 + Capacitor 앱(딥링크 OAuth·카메라·공유) + APK + 자동배포·자동기동 | S25+ APK에서 로그인·촬영·공유 성공 |

각 Phase = Agent Vault task 1개(Leader 이력서 작성 → Designer 가이드 → Developer → Reviewer → QA → Leader 최종 요약).

---

## 16. 범위 밖 · 리스크

- **범위 밖(1차)**: 식약처 식품영양성분 DB 연동(정확한 영양), Play 스토어 배포, iOS, 다중 사용자 공유 냉장고, 오프라인 동작, 푸시 알림(유통기한) — 2차 후보.
- **리스크**: ① Instagram 다운로드는 쿠키 만료·차단에 취약(bjj 운영 경험 — 안내문·재업로드 흐름으로 완화) ② LLM 영양 추정은 오차 큼(추정 배지·수정 UI·리포트에 자문 문구) ③ Claude CLI 구독 사용량(비전 호출 한정, 텍스트는 로컬) ④ Android SDK 미설치(§12) ⑤ NFS noexec·Turbopack 심볼릭 링크(VoiceVault 해법 그대로) ⑥ qwen JSON 이탈(ajv 재시도).

---

## 17. 팀 구성 (공통 템플릿 기반, 워크스페이스 모델 정책)

| 역할 | 모델 | 담당 |
|------|------|------|
| leader | Opus | 요구사항→사양, Phase task 이력서 큐레이션, 인프라·문서, 최종 보고 |
| designer | Opus | 화면 설계·목업(412px)·구현 가이드 — 데모(`docs/demo`) 기준 유지 |
| developer | Opus | Next.js·Prisma·AI 파이프라인·Capacitor 구현, 프롬프트 모듈 작성(prompt-engineer 미배정 — reviewer가 스키마 감사) |
| reviewer | Sonnet | 아키텍처·보안(OAuth 딥링크 코드·소유자 검사·spawn 인자·경로 탈출)·LLM JSON 계약 독립 감사 |
| qa | Haiku | 412px 뷰포트·인증 분기·잡 상태 전이·매칭 함수·Capacitor 폴백 실행 검증 |

워크플로우: Leader → Designer → Developer → Reviewer → QA → Leader.
