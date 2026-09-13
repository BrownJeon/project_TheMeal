---
tags:
  - type/runbook
  - domain/infra
aliases:
  - Phase0 인프라 준비
  - infra-prep
---
# Phase 0 인프라 준비 절차 (사용자 실행)

> [[task-002-phase0-scaffolding]] 착수 전 사용자가 해야 하는 일. 값은 전부 `.env`에만 넣고 **채팅·로그·git 어디에도 출력하지 않는다**.
>
> **이미 되어 있어 손댈 필요 없는 것** (2026-09-10 실측):
> - **DNS** `meal.미라클펭귄.com` → `125.177.194.26` 이미 등록됨(voice·climb과 동일 IP)
> - **TLS** 와일드카드 인증서 `*.xn--lh0b87pnudm10a4vd.com` (2026-11-15까지) — 서브도메인 추가 발급 불필요
> - 포트 3009 비어 있음 · Node 20.20.2 / pm2 6.0.14 · yt-dlp / ffmpeg / ffprobe / whisper / claude CLI 전부 존재
> - 3009는 localhost 바인딩이라 **방화벽 개방 불필요**(외부 노출은 nginx만)
>
> ## 진행 상태 (2026-09-10 23:4x 기준)
>
> | # | 항목 | 상태 |
> |---|------|------|
> | 1 | NAS MariaDB `themeal` DB·계정 | **✅ 완료·검증** — MariaDB 10.11.11 @ `brownjeon_nas`, `themeal@'%'`, utf8mb4/utf8mb4_unicode_ci, 테이블 생성·한글 삽입·삭제 왕복 성공, 빈 DB |
> | 2 | Google OAuth 클라이언트 | **✅ 완료** — ID/Secret `.env` 반영, 형식 검증 통과 |
> | 3 | home-m4-api API 키 | **✅ 완료·검증** — themeal 전용 키 발급, `/v1/chat` 2.0초 정상 응답 |
> | 4 | nginx vhost | ⬜ **남음** — 설정 파일은 `docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf` 에 준비됨(sudo 3줄만 실행) |
> | 5 | Gitea + webhook | ⬜ Phase 0 막바지 |
> | 6 | JDK 17 + Android SDK | ⬜ Phase 7 전까지 |
>
> `.env`는 `TheMeal/.env`(권한 600, git 제외)에 생성 완료 — `JWT_SECRET`(랜덤 생성)·`SIGNUP_INVITE_CODE`·`OWNER_*`·`DATA_ROOT`·경로류까지 전부 채워져 있다. `files/themeal/{tmp,users}` 생성 완료.

## 1. NAS MariaDB — `themeal` DB·계정

192.168.219.154:3306 은 이 서버에서 도달 가능하고 `mysql` 클라이언트도 있다(`/usr/bin/mysql`).
관리자 계정으로 접속해 DB와 전용 계정을 만든다.

```sql
CREATE DATABASE themeal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'themeal'@'%' IDENTIFIED BY '<비밀번호>';
GRANT ALL PRIVILEGES ON themeal.* TO 'themeal'@'%';
FLUSH PRIVILEGES;
```

확인:
```bash
mysql -h 192.168.219.154 -u themeal -p -e "SELECT 1" themeal
```

→ `.env`
```
DATABASE_URL="mysql://themeal:<비밀번호>@192.168.219.154:3306/themeal"
```

## 2. Google OAuth 클라이언트

Google Cloud Console → API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션).

- **기존 클라이언트 재사용도 가능하다** — 한 OAuth 클라이언트에 리디렉션 URI를 여러 개 등록할 수 있으므로, VoiceVault 등에서 쓰던 클라이언트에 아래 URI만 추가하고 같은 ID/Secret을 써도 된다. 분리하면 관리가 깔끔하고, 재사용하면 발급 단계가 없어진다.
- OAuth 동의 화면이 **'테스트' 상태면 본인 이메일을 테스트 사용자로 추가**해야 로그인이 된다(추가 안 하면 `403 access_denied`).
- 승인된 리디렉션 URI **2개**를 모두 등록한다:
  - `https://meal.미라클펭귄.com/api/auth/google/callback` (운영)
  - `http://localhost:3009/api/auth/google/callback` (로컬 개발)
- 앱(Capacitor)은 별도 클라이언트가 **필요 없다** — Custom Tabs가 위 웹 콜백을 그대로 쓰고, 서버가 `themeal://auth/callback?code=`로 되돌린다([[task-002-phase0-scaffolding]] 범위 3, 설계안 §5-2).

→ `.env`
```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
OAUTH_CALLBACK_BASE=https://meal.미라클펭귄.com     # 로컬 개발 시 http://localhost:3009
APP_DEEP_LINK_SCHEME=themeal
```

## 3. home-m4-api API 키

`HOME-SERVER_CONFIG/docs/ai-api-integration.md` §1 절차. M4 `.env`의 `ADMIN_TOKEN`이 필요하다.

```bash
ADMIN_TOKEN=<M4 .env에서 복사>
curl -sX POST http://192.168.219.100:8000/admin/keys \
  -H "X-Admin-Token: ${ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"project": "themeal", "rpm": 60, "rpd": 20000, "allowed_collections": []}' \
  | python3 -m json.tool
```

응답의 `key`(`mk_...`)는 **이때만 평문 노출**된다 → 즉시 `.env`의 `AI_API_KEY`에.
TheMeal은 KB(RAG)를 쓰지 않으므로 `allowed_collections`는 비운다(설계안: `kb_collections` 자동주입 금지).

### ⚠️ 키 교체 시 반드시 지킬 순서

`DELETE /admin/keys/<key>`는 **삭제가 아니라 비활성화**(Redis `disabled=1`)이고, 인증은 요청마다 Redis를 조회하며 **캐시가 없다**(`app/auth.py`·`app/store.py` 실측). 즉 **끄는 즉시 그 키를 쓰는 모든 프로젝트가 `401`로 죽는다.** 재활성화 API는 없다(`POST`/`GET`/`DELETE`만 존재).

한 프로젝트가 키를 여러 개 가질 수 있으므로 **겹치는 구간을 두고** 교체한다:

1. 새 키 발급 (옛 키·새 키 둘 다 유효)
2. 각 프로젝트 `.env`의 `AI_API_KEY` 교체
3. `pm2 reload <앱>`
4. **각 프로젝트에서 AI 기능을 실제로 1회 호출해 확인**
5. 그때 비로소 옛 키 비활성화

`GET /admin/keys`는 `key_preview`(앞 8자+뒤 4자)만 돌려준다 — **평문 키는 발급 순간에만 보인다.** 발급 출력을 놓치면 그 키는 되찾을 수 없고 재발급해야 한다.

> **미해결 항목**: 2026-09-10 대화에서 `mk_Fng…j2E` 공용 키(VoiceVault·bjj 공유)가 노출됐다. 두 프로젝트는 **아직 그 키를 그대로 쓰고 있고 정상 동작 중**이다. 교체할 때 위 5단계를 따를 것. TheMeal은 전용 키로 이미 분리돼 있어 영향 없다.

## 4. nginx vhost (sudo 필요)

`/etc/nginx/sites-available/meal.xn--lh0b87pnudm10a4vd.com.conf` 를 아래로 만들고 sites-enabled에 링크한다.
`voice.미라클펭귄.com.conf`를 기준으로 하되 **업로드 상한은 32m**(사진·짧은 영상만 올림, 설계안 §9).

```nginx
# TheMeal (Next.js — SNS 레시피 수집·냉장고·추천·달력·영양 분석)
server {
    listen 443 ssl;
    server_name meal.xn--lh0b87pnudm10a4vd.com;

    ssl_certificate     /etc/letsencrypt/live/xn--lh0b87pnudm10a4vd.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/xn--lh0b87pnudm10a4vd.com/privkey.pem;
    include /etc/nginx/snippets/ssl-params.conf;

    # Next.js API Route는 PUT/PATCH/DELETE 사용 (CRS Rule 911100 우회)
    modsecurity_rules '
        SecAction "id:9001009,phase:1,nolog,pass,t:none,setvar:tx.allowed_methods=GET HEAD POST OPTIONS PUT PATCH DELETE"
    ';

    # 사진(식사기록)·공유 카드 업로드. 영상은 서버가 yt-dlp로 직접 받으므로 업로드 경로가 아니다.
    client_max_body_size 32m;
    proxy_send_timeout   600s;

    location / {
        proxy_pass http://127.0.0.1:3009;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # URL 인제스트·비전 호출은 백그라운드 잡이지만, 동기 LLM 경로(추천·영양 조회)가
        # 수십 초 걸릴 수 있어 여유를 둔다(voice/thinker vhost와 동일 원칙).
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 600s;
    }
}
```

설정 파일은 **저장소에 있다** — `docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf`. 아래 한 줄이면 끝난다.

```bash
sudo cp docs/nginx/meal.xn--lh0b87pnudm10a4vd.com.conf /etc/nginx/sites-available/ && sudo ln -sf /etc/nginx/sites-available/meal.xn--lh0b87pnudm10a4vd.com.conf /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

적용 후 `.env`의 `OAUTH_CALLBACK_BASE`를 `https://meal.미라클펭귄.com`으로 바꾼다(현재는 로컬 검증용 `http://localhost:3009`).

⚠️ **modsecurity `id:` 는 전역 유일**해야 한다 — 2026-09-10 `grep -rhoE 'id:9[0-9]{6}' /etc/nginx/` 실측 결과 **9001000~9001008이 모두 사용 중**이라 위에서 **9001009**를 잡았다(사용 목록에 없음을 확인). 적용 전 같은 명령으로 재확인할 것.
DNS는 와일드카드/기존 A 레코드가 `미라클펭귄.com`을 이미 이 서버로 보내고 있는지 확인이 필요하다(voice·thinker와 동일 인증서를 쓰므로 서브도메인 인증서 재발급은 불필요할 가능성이 높다 — `nginx -t` 후 실제 접속으로 확인).

## 5. (Phase 0 막바지) Gitea + 자동배포

- Gitea에 `project_TheMeal` 저장소 생성 → 이 디렉토리에서 `git init` + 첫 커밋 + push
- `~/.local/webhook-deploy/deploy-themeal.sh` 작성(`deploy-bjj.sh` 기준, `npm ci` → `npm run build` → `pm2 reload themeal`)
- Gitea webhook 등록 시 **Secret 칸에는 `~/.local/webhook-deploy/.secret` 파일의 값**을 그대로 넣는다(모든 저장소가 같은 값을 공유). 서버는 그 파일을 읽어 HMAC을 검증한다
- `~/.local/webhook-deploy/server.js`의 `REPOS`에 `'project_TheMeal': '.../deploy-themeal.sh'` 추가 후 webhook 등록
- 상세: `project/docs/webhook-deploy-guide.md`

## 6. (Phase 7 전까지) JDK 17 + Android SDK

현재 서버는 **JDK 11**뿐이라 Capacitor 7 빌드가 불가하다. 서버에 `openjdk-17-jdk` + cmdline-tools(~2GB)를 설치할지, PC의 Android Studio로 APK를 뽑을지 Phase 7 전까지 결정하면 된다.

## 7. 역할 구분 — 사용자 vs 에이전트

| 사용자만 할 수 있는 것 | 이유 |
|---|---|
| NAS MariaDB DB·계정 생성(§1) | NAS 관리자 자격이 필요 |
| Google OAuth 클라이언트(§2) | Google Cloud Console 로그인 필요 |
| home-m4-api 키 발급(§3) | M4의 `ADMIN_TOKEN`을 알아야 함 (토큰만 알려주면 명령 실행은 에이전트가 가능) |
| nginx vhost 배치·reload(§4) | `sudo` 필요 |
| Gitea 저장소 생성·webhook 등록(§5) | Gitea 계정 필요 |
| JDK 17 설치(§6, Phase 7 전) | `sudo` 필요 |

**에이전트가 처리하는 것**(사용자 액션 아님): `.env` 작성, `files/themeal/` 데이터 루트 생성, `~/.node-local/themeal/` 구성·npm install, `prisma generate` / `db push`(스키마 생성 — **사용자가 SQL을 칠 일은 §1의 DB·계정 생성 한 번뿐**), pm2 등록·`pm2 save`, `deploy-themeal.sh` 작성 및 `server.js` REPOS 등록, nginx 설정 파일 초안 작성.
