---
project: TheMeal
updated: 2026-09-13
tags:
  - type/context
---
# 현재 상태 — 다음 세션은 이 문서부터 읽으세요

> **2026-09-11 3세션 체제**: **설계**(설계안·데모·아티팩트 게시) / **구현**(`themeal-42` — `src/`·`prisma/`) / **인프라**(nginx·pm2·Gitea·`.env` 값).
> 역할별 파일 쓰기 범위와 세션 간 인계 사항은 [[OPS-QUEUE]]에 있다 — NFS에 잠금이 없어 **같은 파일을 두 세션이 쓰면 조용히 덮어쓰므로** 경계를 지키는 것이 유일한 안전장치다.
>
> **설계 세션이 지금 확인할 것**: 데모에 반영됐지만 **아직 게시되지 않은 수정 1건**(입력 단위 겹침)이 있다 → [[OPS-QUEUE]] "설계 세션 인계" 절.

## 한 줄 요약

**Phase 0~7 전부 완료**(2026-09-13). 설계안 §15 의 7단계가 끝났다.

**폰에서 실제로 돈다.** 디버그 APK(`com.miraclepenguin.themeal`, 6MB)를 S25+ 에 설치해
구글 로그인·화면 확인까지 끝냈다. 앱은 `server.url` 로 **운영 웹을 그대로 로드**하므로
**배포 = 웹 배포**이고, 실기기 버그 3건도 전부 **APK 재설치 없이** 고쳤다.

**Phase 7 마무리로 한 것**
- **공유 카드**: reviewer PASS. High 1 건은 **Leader 실측으로 오탐 확정** — Next 16.3.2 는 GET 만
  있어도 HEAD 를 자동 처리한다(`content-length` 가 파일 크기와 정확히 일치). QA 가 "못 쟀음"으로
  넘긴 HTTP 검증 9건은 **Leader 가 세션 토큰을 직접 발급해 실행**했다(전부 통과).
- **배달 주문내역 기록**([[task-013-delivery-order]]): 주문 스크린샷 → 메뉴·수량 읽기 →
  항목별 영양 웹검색(순차). URL 방식은 배민 robots·쿠팡이츠 구조·영양정보 부재로 **막혀 있다**.
- **자동기동**: 등록부 등재 + 순찰 실측(`식단관리 (TheMeal) (themeal): 정상`) + `pm2 save`.
  3중이다 — pm2 systemd resurrect · `@reboot` 순찰 · 5분 주기 순찰.
- **자동배포**: git 저장소·`deploy-themeal.sh`·receiver 매핑·서명 체인 실호출 검증까지 완료.
  **Gitea 저장소 생성 + webhook 등록도 완료**(2026-09-21) — blue/green 릴리스 체계로 전환,
  `git push origin main` → webhook → 빌드 → 헬스체크 → `current` 전환까지 실동작 확인됨
  (task-017 착수 직전에도 push→자동배포 성공 재확인).
- **터치 타겟**: `Segmented` 36px → 히트영역 **44px**(보이는 크기는 유지).

### 최근에 잡은 것 — 전부 "재 보니 달랐다" 류

- **실제 배민 스크린샷이 합성본이 못 잡은 결함을 드러냈다** — 옵션 줄에 있던 **감자튀김·
  해쉬브라운·콘샐러드가 통째로 빠졌다**(수백 kcal). 프롬프트가 *"옵션은 항목으로 만들지 마라"*
  였는데 **실제 배달 주문은 사이드·음료가 전부 옵션 줄에 있다.** 기준을 "옵션이냐"에서
  **"먹는 것이냐"** 로 바꿔 해결. 고친 뒤 회귀에서 **반대쪽으로 흘러**(소스가 항목이 됐다)
  양념류를 따로 제외했다 — **한 걸음 고칠 때마다 반대쪽을 재야 한다.**
- **못 찾은 영양정보가 캐시되지 않았다** — 같은 이름이 첫 번째 404, 두 번째 **502(타임아웃)**.
  같은 질문에 답이 두 번 달랐다. `NutritionLookupMiss`(TTL 7일) 신설.
  **타임아웃은 일부러 기억하지 않는다** — 못 찾음과 못 물어봄은 다른 사건이고, 후자를 기억하면
  일시적 장애가 영구화된다.
- **`truncate` 가 `::before` 히트영역을 잘라먹었다** — `overflow:hidden` 이 44px 박스를 36px 로
  자른다. 마크업만 보면 멀쩡한데 실제 클릭은 빗나갔다. 헤드리스에서 `elementFromPoint` 로
  **눌러 봐야** 잡히는 종류다(라벨만 `<span>` 으로 감싸 해결).
- **Claude CLI OAuth 만료**(Phase 6 착수 전 발견) — URL 인제스트·바코드도 **함께 죽어 있었다.**
  사용자 재로그인으로 복구. 실측: 사진 31초 · 웹검색 32.9초(설계안 §8-1 값과 일치) · 캐시 0.01초
- **Ollama 콜드 스타트 147.7초**(Phase 5) — 생성이 아니라 **모델 적재**였다. `keep_alive=8h` 적용
- **앱 딥링크 수신기 부재** — 서버·APK 는 맞는데 **받는 코드가 없어** 로그인이 안 끝났다
- **상태바 겹침**(`targetSdk 35` edge-to-edge) · **앱바 아래 0px 여백** — 둘 다 셸 한 곳에서 수정
- **설계안 §12 의 "JDK 17+" 가 틀렸다** → 실제 **21** (`@capacitor/android` 가 선언)

### 사용자만 할 수 있는 것
(현재 없음) — **Gitea 저장소 생성 + webhook 등록도 2026-09-21에 완료**되어 자동배포가 살아
있다. nginx vhost · Gmail 앱 비밀번호 · Ollama `keep_alive` · Claude 재로그인 · JDK 21도
**전부 처리됐다.**

### 데이터 현황 (2026-09-13 정리 후)
실사용자 **1명**(레시피 1건). 검증용 계정 2개(`row2`·`p6-verify`, MealLog 99건 포함)와
고아 디렉터리 2개(`_probe`·`u1`)를 **사용자 승인 후 삭제**했다.
> ⚠️ **아직 실사용 데이터가 거의 없다** — 지금까지의 검증은 대부분 합성 데이터 위에서 돌았고,
> 배민 스크린샷이 보여 준 대로 **실물은 다르다.** 실제로 쓰기 시작하면 새로 드러날 것이 있다.
> 또 **사용자 삭제 시 `users/<id>/` 파일 트리를 지우는 경로가 코드에 없다** — 지금은 삭제 기능
> 자체가 없어 급하지 않지만, 만들면 함께 넣어야 한다.

### 운영 메모
- **디버그 키스토어**(`~/.android/debug.keystore`)가 사라지면 APK 덮어쓰기 설치가 막힌다 — 백업 대상
- **자동배포 라이브**(2026-09-21~): Gitea 저장소·webhook 등록 완료, blue/green 릴리스
  체계(`/home/brownjeon/apps/themeal/releases/`)로 전환됨 — `git push origin main` 하면
  webhook-deploy 가 빌드·헬스체크·`current` 전환까지 자동으로 한다. 실패해도 운영 무영향
- Android SDK: `~/.node-local/android-sdk`(458MB) · APK 빌드는 `JAVA_HOME=…java-21…` 필요

**인프라: 라이브.** `https://meal.미라클펭귄.com` 이 TheMeal 로 뜬다(2026-09-12 사용자 sudo 적용). `OAUTH_CALLBACK_BASE` 도 https 로 교체.

> ⚠️ **`.env` 를 고치면 `sync-local.sh` + `pm2 restart` 가 필요하다.** 앱이 미러에서 돌아 NFS `.env` 를 안 본다 — `pm2 reload --update-env` 만으로는 안 바뀐다(실제로 당했다).

**남은 사용자 작업**: 구글 콘솔 리디렉션 URI 등록 → `https://meal.xn--lh0b87pnudm10a4vd.com/api/auth/google/callback` (**퓨니코드**). 그 전에는 로그인이 `redirect_uri_mismatch` 로 떨어진다. 그 외 nginx 443 catch-all·Gitea·JDK17 → [[OPS-QUEUE]]

**설계 세션 대기**: 데모 가중평균 결함 · 데모 `invMatch` 부분일치(쓰기에 쓰면 `대파`→`파` 합쳐짐) · 평가 `나중에` 가 차감으로 이어지도록 · 활동량 4 vs 5단계 · 가입 이전 날짜 권장칼로리 · 영양소 "모름" · `DELETE /api/meals/plans/:id` · §8 `dontAsk` · 문자열 상한=컬럼 폭 · 공용 ChipRow 터치 타겟 → [[OPS-QUEUE]]

## 1. 읽는 순서

| 순서 | 문서 | 무엇이 있나 |
|------|------|------------|
| 1 | [`../../CLAUDE.md`](../../CLAUDE.md) | 프로젝트 정체성·스택·금기·빌드 규약·팀 구성 |
| 2 | [`../../docs/design-spec.md`](../../docs/design-spec.md) | **설계 단일 출처** — 17개 절(데이터 모델·API·AI 파이프라인·앱 인증·화면·Phase) |
| 3 | https://claude.ai/code/artifact/dd59200d-3c37-4b85-9210-94e1e75f1a3d | **데모 v11** — 눌러볼 수 있는 목업. 사용자가 승인한 화면 기준 (v11에서 냉장고 사용·폐기 이력 추가 → [[task-003-inventory-usage-discard-history]]) |
| 4 | [[task-001-design-and-demo]] | 설계 과정 전체 기록 — 무엇을 왜 바꿨는지 시간순 |
| 5 | [[mobile-viewport-checklist]] · [[derived-state-not-incremental]] | **같은 실수를 반복하지 않기 위한 규칙** (§5) |

데모 원본 파일은 `docs/demo/themeal-demo.html`(2,035줄, 바닐라 HTML/CSS/JS 단일 파일). 수정 후 재게시하려면 같은 파일 경로로 Artifact를 다시 publish하면 URL이 유지된다.

## 2. 확정된 결정

### 기술 선택 (2026-09-10 사용자 확정)
- **인증**: Google OAuth + 초대코드. **앱은 Custom Tabs + `themeal://` 딥링크 + 60초·1회용 `AppAuthCode` 교환**(WebView에서 Google 로그인이 차단되므로)
- **AI 하이브리드**: 텍스트 추론은 home-m4-api(`qwen2.5:14b-instruct`), 영상 프레임·사진 비전은 **Claude CLI**(M4에 비전 모델 없음)
- **앱**: Capacitor 7, `server.url`로 운영 서버를 WebView 로딩 → **배포 = 웹 배포**(APK 재빌드 불필요)
- **이름·주소**: TheMeal / meal.미라클펭귄.com / 포트 3009 / pm2 `themeal` / Gitea `project_TheMeal`
- **기능 구현은 다른 프로젝트 검증 모듈 이식**(설계안 §9 매핑표)

### 사용자 피드백에서 나온 UX·설계 결정 (전부 설계안에 반영됨)
| 주제 | 결정 | 설계안 |
|------|------|--------|
| 재료 줄 기본 단위 | **`g`**(`DEFAULT_INGREDIENT_UNIT`). 영양 웹검색이 전부 `100g` 기준이라 계수 단위로 시작하면 찾아온 값을 버린다. **데모(`개`)는 고치지 않는다 — 사용자 확정(2026-09-15)**, 데모의 그 기본값은 돋보기가 없던 시절 것이다 | [[task-016-ingredient-lookup-not-filling]] |
| 단위 변경 시 수량 | **자동으로 안 고친다 — 사용자 몫**(2026-09-15 사용자 확정). 전부는 못 맞추고 반만 맞추면 예측이 안 된다. 화면은 대신 **수량도 고치라고 말한다** | [[unit-change-quantity-is-users]] |
| 프로필 저장 | **자동저장 아님** — 변경 시에만 버튼 활성, 저장해야 홈 목표에 반영. 권장 칼로리는 그날 기록 전체의 기준값이라 실수 이탈 시 피해가 큼 | §7-7 |
| 입력 단위 | 값에 단위를 섞지 않는다 — 숫자만 받고 단위는 접미 표기 또는 placeholder | §7-7, §7-1 |
| 단위 변경 | **총량은 절대 안 바뀐다.** 계열 넘으면 기준 양 재설정(개수 1 / g·ml 100 / kg·L 1), g↔kg·ml↔L은 실제 환산 | §7-5 |
| 장보기 완료 | 재고 반영은 **양방향·전량 재계산·멱등**. 완료 후 **진입한 화면으로 복귀**(냉장고/레시피/추천) | §7-3 |
| 장보기 항목 | 출처 배지(`레시피` 자동 / `직접 추가`), 금액 입력란은 콤마 없음(총액만 콤마) | §7-3 |
| 유통기한 만료 | **즉시 자동 폐기 + 되돌리기**(지연 평가·멱등). 되돌릴 때 **새 기한 필수** — 안 그러면 다음 조회에서 또 폐기된다 | §7-3 |
| 폐기 사유 | 6종 프리셋 필수 선택 + 메모. 자동 폐기는 `자동` 배지로 구분 | §7-3 |
| 재료 차감 | 식사기록(레시피)에서 **확인 후 차감**, 자동 차감 아님. **단위가 다르면 양을 추정하지 않는다** | §7-5 |
| 추천 카드 | 진입 즉시 뽑지 않고 **조건 입력 → 카드 생성**. 카드는 **레시피 등록 먼저**, 달력은 그 다음 | §7-4-5 |
| 추천 제스처 | 주짓수일상 픽미업 규칙 이식(탭 10px / 좌우 60px / 위 80px). **위 스와이프는 즉시 확정 대신 확인 시트** | §7-4-5 |
| 추천 필터 | 시간·난이도·칼로리를 **독립 그룹**으로 분리, 시간·칼로리는 직접 입력 지원 | §7-4-5 |
| 영양정보 | 이름으로 **웹검색 조회**(`POST /api/nutrition/lookup`, Claude CLI `--tools WebSearch`). **출처 필수 표시**, 못 찾으면 덮어쓰지 않음 | §8-1 |
| 레시피 재료 | 단위 selectbox를 **냉장고와 공유**, 이름 입력 즉시 **냉장고 재고 대조해 보유/부족 표시** | §7-1 |
| 밀키트 | **바코드 등록** 경로 추가(EAN-13 → 캐시 → 공개 DB → 웹검색 → 직접입력 폴백) | §7-1 |
| 난이도 라벨 | **초간단 / 일반 / 복잡** (전 화면 통일) | §6, §7-4-5 |
| 모바일 기준 | **412×892**(S25+ CSS px). 앱 WebView는 ≈390px이므로 **360/390/412 세 폭 검증 필수** | §11 |

## 3. 데모에서 "진짜로 도는 것" vs "흉내만 내는 것"

다음 세션이 데모 동작을 구현 완료로 오해하지 않도록 구분한다. **데모는 브라우저 단일 파일 목업이라 네트워크·DB·AI를 전혀 쓰지 않는다.**

**실제 로직이 도는 것** (구현 시 그대로 옮기면 됨)
- 홈 칼로리·탄단지 실시간 재계산, 프로필 권장 칼로리 계산(Mifflin-St Jeor)
- 단위 변경 규칙, 양 변경 시 영양 스케일, 사용자 수정값 기준 유지
- 장보기 ↔ 재고 ↔ 레시피 보유표시 양방향 반영(멱등)
- **냉장고 사용/폐기 원장** — 자동 폐기(지연 평가)·되돌리기·이력 필터·폐기율·차감 제안, 재고/요약/분석 타일이 전부 원장에서 파생
- 재료명 → 냉장고 재고 대조, 추천 필터링·카드 덱 제스처, 계획표 기간 생성

**시뮬레이션 (실제 구현 필요)**
- URL 인제스트 5단계 진행바 → 실제는 yt-dlp+ffmpeg+whisper+Claude CLI 파이프라인(§7-1)
- 영양정보 돋보기 검색 → 14종 예시표. 실제는 `/api/nutrition/lookup`(§8-1, CLI 웹검색 **동작 확인됨**)
- 바코드 스캔 → 3종 고정 응답. 실제는 BarcodeDetector + 제품 DB/웹검색(§7-1)
- 추천 카드 생성 → 12종 로컬 풀 필터링. 실제는 home-m4-api LLM 호출(§7-4)
- 사진 칼로리 추정 초기값 → 고정. 실제는 Claude CLI 비전(§7-5)

## 4. 사용자 액션 대기 (Phase 0 착수 전 필요)

> **실행 절차·명령·상태표는 [[phase0-infra-prep]]에 정리돼 있다.**
>
> **2026-09-10 23:4x 기준 — 1·2·3번 완료·검증, 남은 건 4번(nginx)뿐이다.**
> - ✅ **DB**: MariaDB 10.11.11 @ `brownjeon_nas` · `themeal@'%'` · utf8mb4 · 권한 왕복 검증 · 빈 DB
> - ✅ **Google OAuth**: ID/Secret `.env` 반영
> - ✅ **home-m4-api 키**: themeal 전용 키로 `/v1/chat` 2.0초 정상 응답
> - ✅ **`.env` 생성 완료**(600, git 제외) + `files/themeal/{tmp,users}` 생성
> - ⬜ **nginx**: 설정 파일 `docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf` 준비됨 → sudo 1줄. 적용 후 `.env`의 `OAUTH_CALLBACK_BASE`를 https 주소로 교체
> - ⬜ Gitea+webhook(Phase 0 막바지) · JDK 17(Phase 7 전)
>
> DNS(`meal.*` → 125.177.194.26)와 TLS(와일드카드 `*.미라클펭귄.com`, 11/15까지)는 **이미 되어 있어 손댈 필요 없다**.

1. **NAS MariaDB** `themeal` DB·계정 생성 → `.env`의 `DATABASE_URL`
2. **Google OAuth 클라이언트** 발급 — redirect URI `https://meal.미라클펭귄.com/api/auth/google/callback`
3. **home-m4-api API 키** 발급(`/admin/keys`, `HOME-SERVER_CONFIG/docs/ai-api-integration.md`)
4. **nginx vhost** `meal.xn--lh0b87pnudm10a4vd.com` → `127.0.0.1:3009` 적용 (sudo)
5. **Android SDK 설치 위치 결정** — 서버(JDK 17 + cmdline-tools, ~2GB, 자동화 가능) vs PC Android Studio. Phase 7 전까지만 정하면 됨. 서버에는 현재 **JDK 11만** 있고 Capacitor 7은 JDK 17 필요

Gitea 저장소 `project_TheMeal` 생성 + webhook 등록은 Phase 0 막바지에 함께(설계안 §13, `docs/webhook-deploy-guide.md`).

## 5. 다음 세션이 반드시 지켜야 할 것

이번 설계 중 **사용자가 세 번 지적해서야 잡힌 결함**들이다. 구현에서 똑같이 재현될 수 있다.

- **[[mobile-viewport-checklist]]** — `100vh` 금지(`100dvh`), 최상위 그리드 `minmax(0,1fr)`, 축소돼야 하는 flex item에 `min-width:0`, 프레임 폭을 인라인 style로 박지 말 것. **폭은 412 하나로 가정 금지 — 앱 WebView는 390px**
- **[[derived-state-not-incremental]]** — 보유/부족처럼 유도되는 표시는 저장 플래그가 아니라 파생값으로 두고 전량 다시 그린다. 검증은 **왕복(켜기→끄기→다시 켜기)과 멱등(2회 실행)**으로
- **LLM JSON 계약** — 모든 프롬프트에 "응답은 JSON 객체 하나뿐" 지시문, `extractJson`+ajv+1회 재시도. `/v1/chat`은 system 메시지 선행 필수(없으면 게이트웨이가 주식분석가 프롬프트 자동 주입)
- **NFS noexec** — `node_modules`·빌드·pm2는 `~/.node-local/themeal/`, NFS `src/`가 유일한 편집 대상

## 6. 다음 작업 — Phase 0

**[[task-002-phase0-scaffolding]] 이력서 작성 완료(2026-09-10, status: doing).** 범위 9항목·역할별 지시·환경 실측표가 그 파일에 있다.
다음 세션은 그 파일을 열어 designer → developer → reviewer → qa 순으로 배정하면 된다.

**인프라는 DB·OAuth·AI 키까지 준비·검증이 끝났고 `.env`도 채워져 있으므로, 스캐폴딩 → `prisma db push` → 로컬 로그인 검증까지 바로 갈 수 있다.** 남은 nginx(sudo 1줄)는 마지막 배포 검증에서만 필요하다.

**설계 변경 반영분**: [[task-003-inventory-usage-discard-history]]에서 냉장고 사용/폐기 이력·자동 폐기·폐기 사유·차감 제안이 설계안 §6·§7-3·§7-5·§7-6·§10·§11·§15와 데모 v12에 들어갔다. Phase 4 범위가 그만큼 늘었다.

**범위**: Next.js 16 스캐폴딩 · Prisma 스키마 전체(§6) · Google OAuth+초대코드+앱 딥링크 교환(§5) · `llmClient`/`claudeCli`/`visionClient`/`extractJson`/`schemaValidate`(§8) · 하단 탭 5개 앱 셸 · PWA 매니페스트 · `scripts/sync-local.sh`+`ecosystem.config.js` · `/api/health` · **nginx+pm2 라이브까지**

**완료 기준**: 갤럭시 S25+ 브라우저에서 `https://meal.미라클펭귄.com` 접속 → Google 로그인 성공 → 5개 탭 이동. 360/390/412 세 폭에서 잘림 0건.

이후 Phase 1~7은 설계안 §15 표 순서대로.
