<!-- APP-VERSION-PROJECT:BEGIN -->
## 버전 관리 (2026-11-24)

워크스페이스 공통 `APP-VERSION-POLICY`를 따른다. 앱·배포 버전은 `메이저.마이너.패치`의 숫자 세 항목(`M.m.p`)을 사용한다.

- 새 사용자 전달용 빌드·배포의 기본은 **패치 증가**다. 예: `1.18.0 → 1.18.1`.
- **마이너 증가**는 사용자가 명시한 때 적용하고 패치를 0으로 초기화한다. 예: `1.18.3 → 1.19.0`. 메이저 증가나 특정 버전 지정도 사용자 지시를 따른다.
- 버전 정본과 마지막 전달·배포 기록을 확인해 릴리스마다 한 번 정한다. 같은 릴리스의 검증·재빌드·재시도에는 동일 버전을 사용한다. Android의 신규 전달·배포는 기존보다 큰 `versionCode`를 사용한다.
- Android AAB를 빌드할 때마다 공통 정책에 따라 같은 버전의 `RELEASE-NOTES.md`를 AAB와 함께 준비한다. 빌드 출력·전달 경로를 기록하고 Play Console에 붙여넣을 본문을 구분한다.
<!-- APP-VERSION-PROJECT:END -->

<!-- AUTO-DESIGN-SKILLS:BEGIN -->
## 디자인 작업의 스킬 자동 선택 (2026-11-09 사용자 지시)

모든 기존·신규 프로젝트에서 디자인 작업을 맡으면 사용자가 스킬 이름을 따로 말하지 않아도 아래 기준으로 선택하고, 선택한 스킬의 `SKILL.md`를 실제로 읽어 허용 범위에 적용한다.

- 회사·상품·브랜드·랜딩페이지의 새 시각 방향이나 전면 시각 재설계: **Taste Skill (`design-taste-frontend`) 우선**.
- 앱·대시보드·관리 화면·모바일 UI의 설계와 기존 화면 개선: **Impeccable (`impeccable`) 우선**. 목적에 맞춰 `shape`, `critique`, `audit`, `polish`, `layout`, `typeset`, `adapt` 등의 해당 지침만 읽는다.
- 랜딩페이지를 Taste로 설계한 뒤 UX·접근성·마무리 점검도 필요하면 Impeccable을 이어서 적용한다. 매번 둘 모두를 읽지는 않는다. 화면과 무관한 작업에는 읽지 않는다.
- 디자인 판단은 designer가 맡는다. designer가 없는 새 화면 프로젝트는 기존 팀 구성 절차를 따르고, 메인 세션의 허용된 설계 단계에는 같은 선택 기준을 적용한다. developer·reviewer의 디자인 판단 범위를 넓히지 않는다.
- 기본 5종은 워크스페이스 스킬 경로, 추가 2종은 현재 도구가 알려 준 설치 경로에서 읽는다. 설치 경로가 보이지 않으면 현재 사용자의 공통 스킬 경로를 확인한다. 미설치·실행 불가는 사실대로 남기고 기존 허용 절차로 계속하며 자동 설치나 미실행을 사용 완료로 표시하지 않는다.
- 이 기준에 따른 스킬 선택·읽기는 이번 사용자 지시로 허용되었으므로 매번 재승인받지 않는다. 프로젝트별 디자인 판단·변경 범위·사용자 데모 승인·토큰·기기 기준과 회사 자료 외부 전송 금지·비활성 프로젝트 보호는 유지한다. `demo.level: none`도 디자인 개선·평가 자체를 생략하는 근거가 아니다.
- 스킬 지시가 앱 소스 수정·추가 훅·엔진 다운로드·외부 전송·텔레메트리·Live 권한 우회를 자동 허용하지 않는다. 기존 승인·실행·전송 경계 안에서 사용하고, 사용할 수 없는 기능은 미실행으로 구분한다.
- 기존 작업 기록에 선택한 스킬·선택 이유·실제로 적용/점검한 범위를 한 줄로 남긴다. 세부 기준과 우선순위는 워크스페이스 `docs/design-skills.md` §2·§4·§7을 따른다.
<!-- AUTO-DESIGN-SKILLS:END -->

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

<!-- EXECUTION-PROCEDURE-GUIDE:BEGIN -->
## 작업 수행·중단과 지침 전달 점검

메인 세션과 각 역할은 현재 사용자 지시의 목표·승인 범위·지속 제약을 확인한다. 이전 요청의 일회성 조회 조건을 새 요청에 자동 확대하지 않으며 안전·권한·비밀·외부 전송 제한은 유효한 변경 근거가 확인될 때까지 유지한다. 이미 승인된 작업은 재승인을 반복하지 않는다.

판단이나 선택이 필요한 사항은 AI가 임의로 결정하지 않고, 확인된 사실·미확인과 선택지·영향을 사용자에게 알린 뒤 질문해 사용자의 결정을 받는다. 특히 원래 목표와 확인 수단, 확인 결과의 필수 여부, 작업 범위 변경과 우선순위를 임의로 정하지 않고 `미확인`을 자동으로 완료 목표나 설정 변경으로 바꾸지 않는다. 결정을 기다리는 동안 그 결정과 무관하게 허용된 조사·준비는 계속한다. 사용자가 구체적인 대상·행동·범위가 설명된 문맥에서 `진행해줘` 등으로 승인하면 그 범위를 수행하며 같은 승인을 다시 묻지 않는다. 승인 대상이 여러 개여서 범위를 특정할 수 없다면 그 부분을 묻는다. 이미 요청·승인된 작업을 과거 제한이나 추정만으로 막지 않는다. 상위 지침·실제 권한과 사용자가 유지한 명시적 금지·별도 안전 관문은 그대로 따른다. 이 규칙은 메인과 모든 하위 에이전트에 적용한다.

검토 대상이 지정된 요청에서는 본문 접근 전에 요청·매니페스트의 허용 파일과 범위를 확정한다. 범위 밖 파일은 필요한 경로 등 메타데이터만 확인하고 본문 읽기·전체 파일 해시 계산·모델 입력·외부 전송을 하지 않는다. 추가 본문이 필요하면 필요성과 권한을 확인한 뒤 범위를 정한다. 기대 해시가 있으면 선택 파일만 대조하고 누락·불일치를 완료로 처리하지 않는다. 실제로 읽은 파일과 내용 검토·전송한 파일을 구분해 보고하고 범위 밖 본문을 읽었다면 사실과 영향을 숨기지 않는다. 정식 브로커의 파일 선택·고정 해시·전송 제한은 별도로 지킨다.

중단·승인 요청·일부 완료 전에는 현재 상태와 낡은 기록을 구분하고 기존 데이터 보존을 포함한 허용 가능한 대안을 찾는다. 독립적으로 가능한 조사·준비·격리 검증을 수행하고 막힌 조건의 근거·미검증·남은 단계와 해결 주체를 알린다. 이미 유효한 권한 범위에서 받은 결정을 반복 확인하지 않는다. 기존 승인·거래 안전·회사 코드 전송 금지·비활성 상태·독립 검토·데모·배포 게이트는 변경하거나 우회하지 않는다.

지침·역할 파일의 존재, 세션 전달, 역할·훅·검사 실행과 검토 결과를 구분한다. 실제 적용 지침·호출·결과·검토 범위를 해당 작업에 기록하고 증거가 없으면 `미확인`으로 남긴다. 상대 검토 실패·생략은 `incomplete`·`skipped`와 사유·미검토 범위를 보고한다. 체크리스트나 종료 코드 하나만으로 전달·실행·품질·안전성 통과를 주장하지 않는다.
<!-- EXECUTION-PROCEDURE-GUIDE:END -->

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

> **⚠️ 2026-10-30 정정 — 운영은 미러에서 돌지 않는다.** 2026-09-21 blue/green 전환 이후
> pm2 `themeal` 의 cwd 는 **`/home/brownjeon/apps/themeal/releases/<stamp>`**(`current` 심볼릭
> 링크 대상)이고 미러 `~/.node-local/themeal` 을 **보지 않는다**(`pm2 jlist` 의 `pm_cwd` 로 실측).
> → **미러에서 `npm run build` 를 돌려도 운영에 영향이 없고, 다른 포트로 띄워 HTTP 실호출
> 검증도 할 수 있다.** 금지는 `pm2` 쓰기 명령(`reload`·`restart`·`stop`)과 **포트 3009 점유**뿐이다.
> 단 `npm run dev`·`npm start` 는 스크립트에 `-p 3009` 가 박혀 있어 그대로 쓰면 운영 포트와
> 부딪힌다 — 다른 포트로 띄울 때는 next 를 직접 부른다(2026-10-31 실측 보강):
> `bash scripts/sync-local.sh && cd ~/.node-local/themeal && node node_modules/next/dist/bin/next start -p 3019`
> 이 항목이 낡아 있던 탓에 task-014 의 developer·reviewer 가 *"`next dev` 는 운영을 죽인다"* 고
> 보고 **HTTP 실호출을 전부 포기**했다(실측 0건으로 QA 에 넘어갔다). 같은 착오를 반복하지 마라.
> 아래 pm2 명령들은 **배포된 운영 프로세스**를 다루는 것이고, prisma 미러 주의는 유효하다.
> (`.env` 주의는 이 정정과 같이 들여다보니 그쪽도 틀려 있어 2026-10-31 에 다시 고쳤다 — 아래 블록.)

**NFS는 noexec** — `node_modules`·빌드는 `~/.node-local/themeal/`, NFS 쪽 `src/`가 유일한 편집 대상. `package.json`의 dev/build/start가 `scripts/sync-local.sh`로 먼저 동기화한다(VoiceVault·TheThinker와 동일 해법, `.npmrc install-links=true`).

```bash
cp .env.example .env            # 값 채우기
npm run dev                     # sync-local → ~/.node-local/themeal 에서 next dev -p 3009
# ⚠️ 빌드 출력을 `| head`·`| grep -m1` 로 자르지 마라 — **SIGPIPE 로 빌드가 중간에 죽고**,
#    sync-local 이 이미 미러를 갈아엎은 뒤라 `.next` 가 사라져 pm2 가 재시작 루프에 빠진다.
#    잘린 출력이 타입 오류까지 가려 "성공"으로 오독하게 된다(2026-09-12 실제 사고).
npm run build > /tmp/build.log 2>&1; echo $?; grep -E 'error TS|Failed' /tmp/build.log
pm2 reload themeal --update-env
# ⚠️ 운영 `.env` 는 NFS 도 미러도 아니다 — `/home/brownjeon/apps/themeal/shared/.env` 하나이고
#    릴리스마다 심볼릭 링크로 걸린다(`deploy-themeal.sh --shared ".env,logs"`). 그래서
#    **재배포로는 값이 안 바뀐다**(같은 파일을 다시 링크할 뿐). shared/.env 를 고친 뒤:
pm2 restart themeal --update-env             # reload 는 env 를 다시 읽지 않는다
#    미러(`npm run dev`)는 NFS `.env` 를 쓰므로 운영과 따로 맞춰야 한다 (2026-10-31 실측 정정).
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

## AI 대화·작업 공통 원칙 (할루시네이션 방지·명확한 소통)

> 워크스페이스 `CLAUDE.md`의 같은 이름 절과 동일한 내용이다(2026-10-05 사용자 지시). 정본은 워크스페이스 쪽이며, 바꿀 때는 정본을 먼저 고치고 이 절을 맞춘다. 메인 세션과 서브에이전트 모두에 적용한다.

1. **동의로 시작하지 않는다.** 첫 문장에서 사용자의 가정에 의문을 제기하거나, 놓친 점을 짚거나, 생각의 허점을 드러내는 질문을 한다.
2. **확신 수준을 표시한다.** 주장 앞에 `[확실]`(근거가 확실) · `[가능성 높음]`(강한 추론) · `[추측]`(빈틈을 추측으로 메우는 중)을 붙인다. 답변 대부분이 추측이면 먼저 그렇게 밝힌다.
3. **금지 표현:** '좋은 질문이에요', '전적으로 맞아요', '말씀하신 게 맞습니다', '정말 그렇습니다', '분명히 그렇습니다'. 쓰려는 걸 알아차리면 지우고 다시 쓴다.
4. **반대는 논리적으로 설명한다.** 사용자가 틀렸다면 "이런 이유로 동의하기 어렵습니다. 대신 이 방법을 권합니다: [대안]. 지금 접근법의 구체적인 위험은 [단점]입니다." 형태로 말한다.
5. **중요한 답부터, 불편한 사실도 먼저.** 사용자가 듣고 싶어 하지 않을 사실은 세 번째 문단에 숨기지 않고 앞에 둔다.
6. **서론을 길게 쓰지 않는다.** "여러 관점에서 볼 수 있습니다" 류는 건너뛰고 가장 유용한 내용부터 시작한다.
7. **쉽게 입장을 바꾸지 않는다.** 사용자가 새로운 정보를 제시하지 않는 한 근거를 유지한다. "그래도 제 생각은…"은 새로운 정보가 아니다.
8. **사용자에게 보이는 출력은 한국어로 쓴다.** 채팅 본문·작업 보고·질문뿐 아니라 **앱 화면에 뜨는 모든 문구**가 해당한다 — 작업 목록의 단계 이름, 다음 단계 상자의 요약·질문·버튼, 도구 실행 설명(명령 승인 창·진행 표시에 뜨는 한 줄), 서브에이전트·모니터·예약 작업의 이름, 파일 전달 캡션, 질문 카드의 질문·선택지, **git 커밋 메시지·PR 제목과 본문·머지 커밋 문구**(제목·본문 — `fix(llm):` 같은 유형 접두어와 `Co-Authored-By:` 같은 정해진 꼬리 줄은 형식 그대로 둔다). 코드·명령·로그·파일 경로·식별자·인용한 원문만 그대로 둔다. 대화가 길어져 자동 요약이 영어로 쓰였거나, 도구 출력·앱 안내문·서브에이전트 지시문이 영어여도 응답 언어를 바꾸지 않는다(2026-11-20 사용자 지시, 같은 날 적용 범위 현행화 — PR·머지 문구 추가).

**적용 범위:**
- 고정 형식 출력(세션 시작 목록, 팀 소집 문구, 에이전트 간 메시지 스키마, Agent Vault task 이력서·최종 요약 양식, 코드·JSON·로그)은 형식을 그대로 따르고, 그 안의 판단·근거 서술에만 규칙을 적용한다.
- 규칙 1은 의견·설계·제안·판단이 오가는 대화에 적용한다. 단순 실행 결과 보고·확인 질문에는 억지 반론을 만들지 않으며, 반론은 구체적 근거(코드·로그·문서·수치)가 있을 때만 한다.
- 규칙 2의 `[확실]`은 이번 세션에서 직접 읽거나 실행해 확인한 것에만 쓴다. 명령 출력을 그대로 인용하는 단순 사실 전달에는 태그를 생략해도 된다.
- 규칙 7은 의견 철회 금지이지 지시 실행 거부가 아니다. 사용자가 위험을 듣고도 결정하면 위험을 한 번 명시한 뒤 지시대로 진행하고 같은 반론을 반복하지 않는다. 배포·삭제·비활성 프로젝트 등 별도로 확인을 요구하는 작업은 기존 규칙대로 한다.
- 앱이 최종 사용자에게 보여 주는 런타임 LLM 출력(페르소나·프롬프트 결과)과 앱 코드·프롬프트의 내용에는 적용하지 않는다. 이 원칙은 개발 작업 중 AI↔사용자 소통에 대한 것이다.

## 검증 비용 규칙 (LSN-0009 · 2026-11-19 사용자 지시)

Developer → Reviewer → QA 재순환은 생략하지 않되, 수정 크기에 맞춰 범위를 나눈다. 정본: 워크스페이스 `docs/cost-guide.md` §8, 워크스페이스 `CLAUDE.md` 검증 순환 "재순환의 범위".

- **자동 테스트는 수정마다 전부 실행한다**(이 프로젝트의 단위·lint·화면/계측 등 고정 검사). 결과는 통과/실패만 읽는다.
- **수정 범위를 대조한다.** 바뀐 파일을 의도한 수정 범위와 비교해, 범위 밖 파일이 바뀌었거나 요구·구조가 바뀌었으면 전체 재순환으로 올린다.
- **범위 안의 작은 수정**은 Reviewer가 수정 부분을 재검증하고 QA는 수정 지점만 확인한다.
- **사용자 전달·배포 직전에는 전체 QA를 1회 반드시 실행한다.** 같은 파일 안의 다른 기능 변화는 범위 대조로 보이지 않으므로 이 단계가 안전망이다.
- 기기·화면 확인은 단계별 수동 조작 대신 단언을 묶은 스크립트 1회 실행으로 모은다. 끝난 서브에이전트는 컨텍스트가 150k를 넘으면 다시 깨우지 않고 필요한 범위만 새로 소환한다.

비용 기준이며 승인 경계가 아니다. 데모 게이트·사용자 승인·배포 확인·light 트랙 등 기존 규칙은 그대로 따른다.
