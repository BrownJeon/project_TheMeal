<!-- TASK-TOOL-CONTEXT:BEGIN -->
## 작업문서의 시작 도구·현재 담당·적용 절차 (2026-11-05)

새 작업문서 작성·기존 작업 재개·주 작업 인수 시 `execution_context`와 본문의 `실행 도구·절차 이력`을 확인·기록한다. 필드는 `schema_version: 1`, `origin_tool`, `current_tool`, `current_procedure`, `current_scope`, `last_event_id`다. 도구 값은 `codex | claude | unknown`, 절차 값은 `codex_scoped | claude_standard | unknown`이다.

- `origin_tool`은 최초 시작 도구로 보존한다. `current_tool`은 현재 주 작업을 실제 인수한 도구이며, 현재 절차는 최초 도구만이 아니라 **현재 주 작업 담당과 인수 범위**로 판단한다.
- 현재 Codex 담당이면 `codex_scoped`: 분석·설계와 명시적으로 맡긴 작은 구현, 필요한 구현·최종 테스트·검증·배포는 Claude에 인계한다. 현재 Claude 담당이면 `claude_standard`: 기존 Claude의 분석부터 배포까지 작업 방식을 유지한다. Claude 시작 → Codex 주 작업 인수 → Claude 재인수도 최초 시작값은 바꾸지 않고 단계별로 기록한다.
- 인계 요청·문서 열람·다른 도구의 검토/서브에이전트 호출만으로 현재 담당을 바꾸지 않는다. 실제 주 작업 인수 때 현재 메타데이터를 갱신하고 시각·이전/현재 도구·적용 절차·맡은 범위·사용자 지시/수신 근거·남은 일을 이력에 append한다. 이미 허용된 인수를 재승인받지 않으며, 실제 범위가 불명확할 때만 질문한다.
- 과거 시작 도구를 추측하지 않는다. 확인 불가하면 `origin_tool: unknown`과 이유를 남기고 현재 담당은 실제 근거대로 기록한다. 나중에 근거를 찾으면 정정 이력을 추가한다. 과거 task 전체 일괄 수정이나 완료/승인 상태 변경은 하지 않는다.
- 공통 실행 메타데이터와 전환 이력은 현재 메인 세션/조율 역할이 관리한다. 자식 역할은 자기 기록의 실제 실행 도구만 밝히며 다른 역할 기록을 대리 작성하지 않는다. 기존 승인·데모·운영·회사 자료 전송 제한을 이 필드로 대체하거나 우회하지 않는다.

정본: 워크스페이스 루트의 `docs/task-tool-context.md` 및 `docs/agent-vault-protocol.md`. 이 기록 규칙은 적용하되, 상세 역할 재정의·자동 인계 실행기의 변경은 기존처럼 사용자 초안 검토 후 진행한다.
<!-- TASK-TOOL-CONTEXT:END -->

# TheMeal (식단관리)

**SNS 레시피 수집·냉장고/장보기·추천·달력 기록·영양 분석을 하나로 묶은 개인 식단관리 앱 (meal.미라클펭귄.com)**

모바일 웹(갤럭시 S25+ Chrome)으로 테스트하고, 같은 서버를 Capacitor 안드로이드 앱(WebView `server.url`)으로 감싸 운영한다. 앱은 항상 운영 서버의 최신 웹을 로드하므로 배포 = 웹 배포다.

## 기술 스택

| 영역 | 기술 |
|------|------|
| 프론트엔드·API | Next.js 16 (App Router) + TypeScript + Tailwind v4, 포트 **3009** |
| DB | MariaDB(NAS 192.168.219.154) + Prisma 6 — `.env`의 `DATABASE_URL`만 |
| 인증 | Google OAuth(`@workspace/auth-oauth`) + httpOnly 쿠키 JWT + 초대코드. **앱은 Custom Tabs + `themeal://` 딥링크 코드 교환**(`/api/auth/app-exchange`) |
| 텍스트 LLM | home-m4-api `/v1/chat` (`AI_API_MODEL` 기본 `qwen2.5:14b-instruct`, 추론모델 금지) — `src/lib/ai/llmClient.ts` 유일 경로 |
| 비전 LLM | Claude CLI(`--print --permission-mode dontAsk --tools Read --json-schema`, `CLAUDE_VISION_MODEL` 기본 sonnet) — `src/lib/ai/claudeCli.ts` → `visionClient.ts` 경유. **cwd 가 곧 Read 권한 경계**(`bypassPermissions` 금지) |
| 영상 수집 | yt-dlp(절대경로 해석) + ffmpeg/ffprobe, 선택적 `whisper` CLI 전사 — `src/lib/ingest/*` |
| 앱 | Capacitor 7 Android(`app`·`browser`·`camera`·`share`·`filesystem`) — Phase 7 |
| 운영 | pm2 `themeal` + nginx `meal.xn--lh0b87pnudm10a4vd.com` + webhook-deploy |

## 설계 문서

> **새 세션은 `agent-vault/00-Context/ACTIVE.md`부터 읽으세요** — 현재 위치·확정 결정·데모의 시뮬레이션 범위·사용자 대기 항목·다음 작업이 한 곳에 정리돼 있습니다.

- **설계안(단일 출처)**: [docs/design-spec.md](docs/design-spec.md) — 데이터 모델·API·AI 파이프라인·앱 인증 흐름·화면·Phase 로드맵 (17개 절)
- **데모화면**: [docs/demo/themeal-demo.html](docs/demo/themeal-demo.html) → 게시본 https://claude.ai/code/artifact/dd59200d-3c37-4b85-9210-94e1e75f1a3d
  사용자가 승인한 **화면 합의 기준**이며 **흉내가 아니라 실제로 동작한다**(원장에서 파생·왕복·멱등까지). 구현이 데모와 다르게 동작하면 데모가 맞다고 보고 설계 세션에 알린다. 같은 파일 경로로 재게시하면 URL이 유지된다.
- **현재 상태·인수인계**: [agent-vault/00-Context/ACTIVE.md](agent-vault/00-Context/ACTIVE.md)
- **재발 방지 규칙**: [모바일 뷰포트 체크리스트](agent-vault/30-Knowledge/runbooks/mobile-viewport-checklist.md) · [파생상태 원칙](agent-vault/30-Knowledge/decisions/derived-state-not-incremental.md)

## 디렉토리 구조

```
TheMeal/
├── .claude/{settings.json, agents/{leader,designer,developer,reviewer,qa,deployer}.md}
├── deploy.yml               # 배포 매니페스트 (docs/dev-deploy-workflow.md §3)
├── .devmirror               # 로컬 실행 미러 대상 (scripts/sync-local.sh 공용본)
├── agent-vault/{00-Context,10-Flow,20-Log,30-Knowledge}
├── docs/{design-spec.md, demo/}
├── prisma/{schema.prisma, seed.ts}
├── public/{manifest.webmanifest, icons/, app-shell/}
├── capacitor.config.ts · android/          # Phase 7
├── scripts/sync-local.sh · ecosystem.config.js · .env.example · .npmrc
└── src/
    ├── middleware.ts                        # 화이트리스트 인증 가드
    ├── app/{(auth)/{login,invite}, (app)/{home,recipes,fridge,calendar,analysis,profile,recommend}, api/*}
    ├── components/{shell,recipes,fridge,calendar,analysis,charts,common}
    └── lib/{ai,ingest,nutrition,inventory,recipes,meals,share,auth,storage}/ + db.ts jwt.ts session.ts
```

## 데이터 루트

업로드·영상·사진·공유 산출물은 소스 트리 밖 `files/themeal/`(`DATA_ROOT`)에 둔다: `users/<userId>/{videos,thumbs,photos,share,cookies}`, `tmp/`(인제스트 임시, 잡 종료 시 삭제).

## AI 연동 원칙

- home-m4-api·Claude CLI·yt-dlp·whisper·ffmpeg 호출은 **전용 모듈만 경유**(라우트에서 spawn/fetch 금지).
- `/v1/chat`은 system 메시지를 **항상 첫 번째로** 보낸다(없으면 게이트웨이가 주식분석가 프롬프트를 자동 주입 — VoiceVault 2026-08-27 발견). `kb_collections` 자동주입 사용 금지.
- 구조화 출력은 전부 `extractJson` + ajv `schemaValidate` + 위반 목록 첨부 1회 재시도. **모든 프롬프트에 "응답은 JSON 객체 하나뿐" 지시문**을 넣는다.
- 긴 작업(URL 인제스트·사진 칼로리·식단계획)은 백그라운드 잡(`IngestJob` 등) + 폴링. 서버 기동 시 잔여 잡을 FAILED로 정리.
- 영양 수치는 LLM **추정값**이다 — `nutritionEstimated` 배지와 수정 UI를 유지하고 리포트에 자문 문구를 붙인다.
- 이름으로 영양정보를 찾을 때는 `POST /api/nutrition/lookup`(Claude CLI `--tools WebSearch`) 경유. **출처를 반드시 표시하고, 못 찾으면 기존 값을 덮어쓰지 않는다.**
- 보유/부족처럼 다른 데이터에서 유도되는 표시는 **저장 플래그가 아니라 파생값**으로 두고 상태가 바뀌면 전량 다시 그린다 — 증분 갱신은 되돌리는 경로를 빠뜨린다.

## 모바일 UI 원칙

**412×892 기준**(S25+ CSS px, 19.5:9 — 주소창 표시 시 첫 화면 ≈780px). **폭을 412 하나로 가정하지 않는다 — 앱 WebView는 ≈390px이므로 360/390/412 세 폭에서 검증한다.** 높이는 `100dvh`(100vh 금지), 최상위 그리드는 `minmax(0,1fr)`, 축소돼야 하는 flex item에 `min-width:0`, 터치 타겟 44px↑(리스트 행 56px), 본문 14px, `env(safe-area-inset-*)`, 화면당 세로 스크롤 1곳, 하단 탭 5개(홈·레시피·냉장고·달력·분석), 프로필은 상단 아바타. 카메라·공유·로그인 세 곳만 `Capacitor.isNativePlatform()` 분기, 나머지는 웹 API 폴백.

## 환경 변수

`.env.example` → `.env`. 그룹: DATABASE_URL / JWT_* / SIGNUP_INVITE_CODE·OWNER_* / GOOGLE_* · OAUTH_CALLBACK_BASE · APP_DEEP_LINK_SCHEME / AI_API_* / CLAUDE_CLI_PATH·CLAUDE_VISION_MODEL / YTDLP_PATH·WHISPER_* / DATA_ROOT·MAX_VIDEO_* / PORT. `.env`는 절대 커밋하지 않는다.

## 빌드/실행

**NFS는 noexec** — `node_modules`·빌드·pm2 실행은 `~/.node-local/themeal/`, NFS 쪽 `src/`가 유일한 편집 대상. `package.json`의 dev/build/start가 `scripts/sync-local.sh`로 먼저 동기화한다(VoiceVault·TheThinker와 동일 해법, `.npmrc install-links=true`).

```bash
cp .env.example .env            # 값 채우기
npm run dev                     # sync-local → ~/.node-local/themeal 에서 next dev -p 3009
# ⚠️ 빌드 출력을 `| head`·`| grep -m1` 로 자르지 마라 — **SIGPIPE 로 빌드가 중간에 죽고**,
#    sync-local 이 이미 미러를 갈아엎은 뒤라 `.next` 가 사라져 pm2 가 재시작 루프에 빠진다.
#    잘린 출력이 타입 오류까지 가려 "성공"으로 오독하게 된다(2026-09-12 실제 사고).
npm run build > /tmp/build.log 2>&1; echo $?; grep -E 'error TS|Failed' /tmp/build.log
pm2 reload themeal --update-env
# ⚠️ `.env` 를 고쳤으면 reload 로는 안 먹는다 — 앱이 미러에서 돌아 NFS `.env` 를 안 본다:
bash scripts/sync-local.sh && pm2 restart themeal --update-env
# ⚠️ prisma 는 **미러에서** 돌린다. NFS 루트에는 node_modules 가 없어
#    `npx prisma` 가 최신 7.x 를 받아 오고, 7 은 schema.prisma 의 `datasource url` 을 거부한다.
bash scripts/sync-local.sh                                   # NFS src/prisma → 미러
cd ~/.node-local/themeal && ./node_modules/.bin/prisma db push --skip-generate && ./node_modules/.bin/prisma generate
```

## 금기 사항

- 외부 도구(home-m4-api/Claude CLI/yt-dlp/whisper/ffmpeg) 직접 호출 — 전용 모듈 경유
- 세션 토큰을 URL·localStorage에 싣기(앱 교환은 60초 1회용 `AppAuthCode`만)
- 사용자 입력 URL·파일명을 shell 문자열로 조립(항상 argv 배열 spawn), `DATA_ROOT` 밖 경로 접근
- 라우트에서 `userId` 소유자 검사 생략
- `.env`·`files/`·`android/build` 커밋

## 에이전트 팀

| 역할 | 모델 | 담당 |
|------|------|------|
| leader | **Opus** | 요구사항→사양, Phase task 이력서 큐레이션, 인프라·문서, 최종 보고 |
| designer | **Opus** | 화면 설계·목업(412px)·구현 가이드(데모 기준) |
| developer | **Opus** | Next.js·Prisma·AI 파이프라인·Capacitor 구현, 프롬프트 모듈 |
| reviewer | **Sonnet** | 아키텍처·보안·LLM JSON 계약 독립 감사 |
| qa | **Haiku** | 412px 뷰포트·인증 분기·잡 상태·매칭·폴백 실행 검증 |
| deployer | **Haiku** | `scripts/deploy.sh TheMeal` 운영 배포 실행·RELEASE_RESULT 판정·롤백 |
| judge | **Haiku** | Jev 판정 도구 실행 — 작업 접수 분류(유형·복잡도·developer 모델)·Codex 개입 판정(C1·C2·C3). 직접 추론·코드 수정 금지 (2026-09-28 팀 프로젝트 확산, ADP-001 D-08) |
| codex | **Haiku** | judge 개입 판정 시에만 Codex CLI 읽기 전용 검토 실행·기록. 실패해도 작업 진행 후 실패 내역 보고 |

화면 신규·구조 변경 작업은 데모 검토 게이트(워크스페이스 [`docs/demo-review-gate.md`](../docs/demo-review-gate.md))를 거친다 — designer 버전별 데모(`docs/demo/<task-id>-<slug>-v<N>.html`) → 사용자 승인 → 구현 (2026-09-28, ADP-001 D-09).

## Phase 로드맵

| Phase | 내용 | 상태 |
|-------|------|------|
| 설계 | 설계안 + 데모화면 + 팀·vault 구성 | ✅ **완료** (2026-09-11, 피드백 20라운드 반영 — 데모가 곧 화면 합의 기준) |
| 0 | 스캐폴딩·OAuth·AI 클라이언트·앱 셸·pm2 3009 | ✅ 완료 (2026-09-11) — **nginx vhost 적용만 사용자 sudo 대기** → [OPS-QUEUE](agent-vault/00-Context/OPS-QUEUE.md) |
| 1 | 프로필·권장칼로리·달력 기록·**기록 수정/삭제**·홈 요약 | ✅ 완료 (2026-09-12) |
| 2 | 레시피 직접입력(**분류 블록**)·목록(피드/타일 4:5)·검색·상세·**별점**·**즐겨찾기** | ✅ 완료 (2026-09-12) |
| 3 | URL 인제스트 AI 파이프라인·**바코드**·Instagram 쿠키 | ✅ 완료 (2026-09-12) |
| 4 | 냉장고·장보기·보유/부족 매칭·**식재료 단가·재료 총액** | ✅ 완료 (2026-09-12) |
| 5 | 추천 3종(오늘뭐먹지·냉장고 털기·계획표)·카드→레시피·영상 찾기 | ✅ 완료 (2026-09-13) |
| 6 | 사진 칼로리·분석(**기간 선택**)·**영양 리포트 캐시**·**지출 내역** | ✅ 완료 (2026-09-13) |
| 7 | SNS 공유·Capacitor 앱·APK·자동배포 | ✅ 완료 (2026-09-13) — 실기기 APK 로그인 확인, 자동배포 수신기까지. **Gitea 저장소 생성·webhook 등록만 사용자 대기** |

> Phase별 상세 범위와 **완료 기준**은 [설계안 §15](docs/design-spec.md)에 있다. 착수 전 반드시 읽을 것.

## Compact instructions

컴팩트 시 변경 파일 경로, Phase 진행 상태, 미해결 결정(Android SDK 설치 위치·Instagram 쿠키·영양 DB)을 우선 보존한다. 탐색 출력·중간 디버깅은 버린다.

---

**현재 상태·다음 작업은 `agent-vault/00-Context/ACTIVE.md` 참조**

## 배포

배포 절차의 **정본은 [`docs/deploy-order.md`](docs/deploy-order.md)** 다. 배포 전에 그 문서를 먼저 읽는다.

| 항목 | 값 |
|---|---|
| 배포 명령 | `scripts/deploy.sh TheMeal` |
| 실행 주체 | `.claude/agents/deployer.md` (QA PASS 이후에만 기동) |
| 대상 프로세스 | themeal |
| 현재 상태 | ⚠️ 산출물은 다 갖춰졌고 **원격 저장소만 없다**. 그것만 만들면 가장 짧은 컷오버 경로다 |

- 배포는 **`origin` 의 ref 기준**이다 — push 되지 않은 커밋은 나가지 않는다.
- `--with-migrate`(DB 마이그레이션)는 **사용자 승인 사항**이다. 개발과 운영이 같은 NAS MariaDB 를 보고, 롤백은 코드만 되돌린다.
- 배포 실패로 수정했다면 곧바로 재배포하지 않고 **Reviewer 부터 전체 재순환**한다.

워크스페이스 공통: [배포 메커니즘](../docs/dev-deploy-workflow.md) · [연계 정책](../docs/deployer-integration-procedure.md) · [롤아웃 순서](../docs/deploy-rollout-order.md)

## 에이전트 팀 세션 프로토콜

이 CLAUDE.md 로드 및 현재 상태 요약 완료 후, 아래 팀 소집 문구를 자동 출력한다.

```
---
🚀 에이전트 팀 소집
프로젝트: 식단관리 (TheMeal)
팀 구성:
  - leader    (Opus)   — 요구사항 분석·Phase task 큐레이션·인프라·최종 보고
  - designer  (Opus)   — 화면 설계·목업(412px)·구현 가이드 (docs/demo 기준)
  - developer (Opus)   — Next.js·Prisma·AI 파이프라인(yt-dlp/Claude/home-m4-api)·Capacitor 구현
  - reviewer  (Sonnet) — 아키텍처·보안(OAuth 딥링크·spawn 인자·경로)·LLM JSON 계약 독립 감사
  - qa        (Haiku)  — 412px 뷰포트·인증 분기·잡 상태·보유/부족 매칭·폴백 실행 검증
  - deployer  (Haiku)  — 운영 배포 실행·결과 판정·롤백 (QA PASS 이후에만 기동)
  - judge     (Haiku)  — Jev 판정: 작업 접수 분류·developer 모델·Codex 개입(C1 설계·C2 리뷰 후·C3 재발)
  - codex     (Haiku)  — judge 판정 시에만 Codex 읽기 전용 외부 검토, 실패는 보고 후 진행

워크플로우: Leader(→Judge 접수) → Designer → [Judge C1 → Codex?] → Developer → Reviewer → [Judge C2 → Codex? → Reviewer 판정] → QA → Deployer → Leader
작업 지시 방법:
  → leader에게 직접 요청하면 팀이 역할별로 분담해서 처리합니다.
  → 팀 정리 시: "팀 정리해줘" 또는 "Clean up the team"
---
```
