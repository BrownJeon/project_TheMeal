---
task_id: task-008
title: "공용 메일 @workspace/mail — 초대코드 가입요청 메일·발신 주소 설정·서버 알림"
status: done
roles_involved: [leader, developer, reviewer]
related_tasks: [task-002-phase0-scaffolding]
tags:
  - type/task
  - domain/infra
  - domain/security
aliases:
  - 메일
  - SMTP
created: 2026-09-12
updated: 2026-09-12
---

## 왜 하나 (사용자 요청, 2026-09-12)

사용자가 구글 로그인 후 **초대코드를 메일로 기다렸다.** 그런데 이 코드베이스에는 **메일 발송 코드가 한 줄도 없다** — 초대코드는 `.env` 고정값이고 화면에 직접 입력하는 방식이다. 안내가 부족해 생긴 오해지만, 사용자는 "다른 프로젝트나 알람 용도로도 쓸 것"이라며 **공용 메일 발송 구현**을 요청했다.

## 이미 있는 것 — 새로 만들지 말 것

**VoiceVault·StockInvest 에 각각 `src/lib/mail/` 이 있다**(nodemailer, 헤더 인젝션 방어 포함). 그런데:
- 세 파일이 **전부 갈라졌다**(config 118줄·send 160줄·header-safe 53줄 차이)
- `.env` 의 `SMTP_HOST`·`SMTP_USER` 가 **비어 있어 한 번도 보낸 적이 없다**(`SMTP_FROM` 은 `no-reply@example.com` 자리표시자)

즉 **코드는 두 벌인데 동작한 적은 없다.** 이번 일은 "구현"이 아니라 **통합 + 실제 연결**이다.

전문화 방향이 서로 다른 것이 핵심 단서다:
- VoiceVault `sendShareMail(to, content)` — 수신자를 **호출부가 정한다**
- StockInvest `sendAdminMail(content)` — 수신자를 **설정에서 읽는다. 호출부가 못 정한다**

## Leader 가 먼저 해 둔 것

### 1. SMTP 연결 — 이미 살아 있다

TheMeal `.env` 에 `smtp.gmail.com:587`(STARTTLS) + 앱 비밀번호 설정 완료. `nodemailer.verify()` AUTH 성공, 관리자 주소로 **테스트 메일 실제 도착 확인**(`250 2.0.0 OK`, rejected 0). `.env.example` 에는 **자리표시자만** 넣었다(Phase 0 의 "`.env.example` 시크릿" Critical 재발 방지).

> **Gmail 제약**: `SMTP_FROM` 의 주소는 `SMTP_USER` 와 **같아야 한다** — 인증한 계정이 아닌 주소로 보내면 거절한다(별칭 등록분만 예외). 나중에 도메인 메일로 바꿀 때 이 제약은 화면으로 못 넘는다.

### 2. 사용자가 정한 것

- 발송 계정: **우선 기존 관리자 Gmail**, 추후 도메인 메일로 교체
- → 그래서 **"설정 화면에서 발신/수신 주소를 바꿀 수 있어야 한다"** 는 요구가 붙었다
- 첫 적용: **TheMeal 초대코드 메일** + **HOME-SERVER 서버 장애·배포 알림**

## ⚠️ 이 작업의 보안 불변식

**초대코드는 관리자 주소로만 간다. 가입을 시도한 사람에게는 어떤 경우에도 가지 않는다.**

보내면 아무나 구글 계정으로 로그인 → 메일로 코드 수령 → 가입이 되어 **자물쇠가 통째로 풀린다.**

StockInvest `signup-request-mail.ts` 가 이 문제를 이미 풀어 뒀고 주석에 근거가 남아 있다:
> *"순수 함수다. 네트워크·env 접근이 없고, 무엇보다 **수신자 주소를 만들지 않는다** — 반환 타입에 `to`·`cc`·`bcc` 가 없다. 수신자는 `sendAdminMail` 이 env 에서 직접 읽는다."*

**본문 조립 함수가 수신자를 만들 수 없게 타입으로 막는다.** 이게 이 작업의 핵심 설계다.

## Developer 기록

- [14:10] **공용 패키지 `shared/mail` (`@workspace/mail`) 신규.** `shared/auth-oauth` 와 같은 포장(plain CJS + `main: index.js` + `peerDependencies`), 다만 **타입은 패키지가 직접 제공**한다(`types: "index.d.ts"`). auth-oauth 는 타입이 없어 소비자가 `src/types/workspace-auth-oauth.d.ts` 를 따로 들고 있는데, 그러면 **불변식을 표현한 타입이 프로젝트마다 복제**된다 — 수신자 필드를 막는 타입이 여기서는 핵심 산출물이라 패키지 안에 둬야 세 프로젝트가 같은 것을 본다.
  - `header-safe.js` — `sanitizeHeaderText`·`isSafeHeaderAddress`·`escapeHtml`. 두 원본의 **본문은 이미 동일**했고(주석만 갈라져 있었다) 그대로 통합.
  - `config.js` — `getSmtpConfig(env)`·`resolveMailFrom`·`getMailFrom`·`extractAddress`.
  - `result.js` — `{ok:true} | {ok:false, reason, skipped?}`. 던지지 않는다.
  - `send.js` — `sendMail({to,…})`(VoiceVault 갈래) / `sendAdminMail(body, {adminEmail,…})`(StockInvest 갈래).
  - `index.js` · `index.d.ts` · `package.json`.
- [14:12] **🔒 수신자 불변식을 2중으로 건다.** ① `index.d.ts` 의 `AdminMailBody` 에 `to`/`cc`/`bcc` 가 없어 TS 호출부는 컴파일 에러. ② `send.js` 가 본문에 `to`·`cc`·`bcc`·`replyTo`·`envelope` 키가 있으면 **발송을 거부**(`recipient_field_forbidden`). 런타임 가드를 더한 이유는 HOME-SERVER 알림 스크립트가 **plain JS 소비자**라 타입이 아무것도 막아주지 않기 때문이다. StockInvest 는 TS 전용이라 ①만으로 충분했다.
- [14:15] **⚠️ 원본 두 구현과 의도적으로 다른 점 — Gmail 기본값을 코드에서 뺐다.** StockInvest·VoiceVault 는 `SMTP_HOST` 기본 `smtp.gmail.com`, `SMTP_PORT` 기본 `587` 을 코드에 두었다. 공용 모듈은 **네 값 중 하나라도 비면 `null`**(Leader 사양대로). 근거는 StockInvest 자신의 `getAdminNotifyEmail()` 주석 — *"설정을 덜 했는데 조용히 어딘가로 발송되는" 상태를 만들지 않는다.* 편의는 `.env.example` 이 제공한다.
  → **VoiceVault·StockInvest 가 나중에 옮겨올 때 각자 `.env` 에 `SMTP_HOST`·`SMTP_PORT` 를 명시해야 한다.** 두 프로젝트 모두 지금 SMTP 가 비어 한 번도 보낸 적이 없으므로 동작 회귀는 없다. (두 프로젝트 코드는 지시대로 **건드리지 않았다.**)
- [14:20] **TheMeal — 순수 정책 / DB 접근 분리.** 처음엔 `identity.ts` 한 파일에 Prisma 조회까지 넣었다가 **테스트가 돌 수 없음**을 발견해 나눴다: `src/lib/db.ts` 가 모듈 로드 시점에 `new PrismaClient()` 를 하므로, 정책 함수를 import 하는 것만으로 DB 설정이 필요해진다(`auth-gate.test.ts` 가 `app-code.ts`·`users.ts` 를 아예 import 하지 않는 것과 같은 함정). → `identity.ts`(Prisma 없음, 순수) + `store.ts`(Prisma).
- [14:22] **설정은 "OWNER 한 행"만 읽고 쓴다.** 가입요청 메일이 나가는 시점에는 **세션이 없다**(가입 전이다). 그래서 `UserSetting`(`mail.from`·`mail.adminEmail`)에 저장하되 읽고 쓰는 주체를 *가장 먼저 만들어진 OWNER* 로 고정했다 — 쓰는 행과 읽는 행이 갈리면 "저장은 됐다는데 화면 값이 안 바뀌는" 상태가 된다. 설정 API 도 OWNER 전용(403)이라 화면 값 = 서버가 쓰는 값이 보장된다.
- [14:25] **초대코드 통보 — 콜백에서 `await` 하지 않는다.** 호출 지점이 `/api/auth/google/callback` 의 302 직전이라, SMTP 왕복(최악 20초)을 묶으면 곁다리 통보가 로그인 흐름을 인질로 잡는다. `notifySignupRequest()` 는 **동기 함수**이며 던지지 않는다 — **빈도 제한 예약만 동기**로 하고(비동기 안에 두면 동시 요청 둘이 모두 통과해 두 통 나간다) 발송은 배경에서 끝낸다. pm2 단일 상주 프로세스라 응답 후에도 계속 돈다.
- [14:27] **빈도 제한은 IP 가 아니라 이메일 기준.** `completeRateLimit.ts` 는 초대코드 무차별대입을 막는 것이라 "누가 시도하는가"가 IP 밖에 없다. 여기는 구글이 **검증한 이메일**을 이미 쥐고 있어, LTE↔WiFi 로 IP 가 바뀌어도 같은 사람이면 한 통으로 묶이는 이메일 기준이 맞다. 이메일당 시간당 1통 / 테스트 메일은 사용자당 5통. 인메모리(단일 인스턴스 전제, `completeRateLimit` 과 동일 한계).
- [14:30] **StockInvest 의 "이메일 검증 안 됨" 경고는 뺐다.** 여기서는 콜백 판정 2(`emailVerified`)를 통과한 주소만 이 지점에 도달한다 — 사실이 아닌 경고를 달면 관리자가 진짜 경고까지 흘려보게 된다. 대신 *"아는 사람인지 확인하고 직접 전달하라"* 는 문구는 유지했다(검증된 주소 ≠ 초대할 사람).
- [14:33] **테스트 메일 엔드포인트는 본문을 받지 않는다.** 수신자를 인자로 받는 순간 "로그인한 사람이 원하는 주소로 서버 메일을 쏘는" 경로가 된다(본문에 코드가 없어도 발신 도메인을 빌려주는 것 자체가 문제). 화면은 **저장 → 테스트** 순서로만 확인하고(바꾼 값이 있으면 버튼이 잠긴다), 발송은 가입요청과 **완전히 같은 경로**(`deliverAdmin`)를 탄다 — 그래야 Gmail 발신 주소 제약이 테스트에서 그대로 재현된다.
- [14:35] **Gmail 제약은 화면에 적었고 저장은 막지 않는다.** 별칭 등록 여부를 서버가 알 수 없고, 도메인 메일 이전 과도기에 미리 적어 둘 수 있어야 한다. `from` 주소 ≠ `SMTP_USER` 면 카드가 경고색으로 바뀌고 "테스트 메일로 확인" 을 안내한다. 실패 응답에는 `sentFrom`·`sentTo` 를 실어 원인을 바로 본다.
- [14:40] **HOME-SERVER 알림** `servers/linux/notify/` — `check-pm2.js`(pm2 jlist, argv 배열 실행)·`check-disk.js`(`df -P -B1`)·`deploy-failed.js`(로그는 stdin, 비밀값 redact)·`lib/alert.js`(.env 로더 + 쿨다운).
  - **쿨다운이 핵심이다.** cron 5분 주기에서 프로세스 하나가 죽어 있으면 하루 288통이 나가고 그 순간 알림은 꺼진 것과 같다. 같은 문제는 6시간에 1통, **복구되면 복구 알림 1통** 후 상태 삭제. 상태는 `~/.cache/homeserver-notify/state.json`(NFS 밖 — 잠금이 없어 두 호스트가 같은 파일을 쓰면 조용히 덮어쓴다).
  - 배포 실패만 쿨다운 없음 — 사람이 의도해 돌리는 이벤트라 반복 자체가 정보다.
  - **NFS noexec**: 셔뱅 실행(`./check-pm2.js`) 불가 → 항상 `node <스크립트>`. `node_modules` 는 순수 JS 라 NFS 에 둬도 `require` 가 된다.
  - 등록(cron/systemd user timer)은 **명령만 README 에 적었고 실행하지 않았다.** `loginctl enable-linger` 만 sudo 필요.
- [14:45] **검증.** 지시대로 `npm`·`next build`·`typecheck`·`sync-local.sh` 는 **실행하지 않았다.** 대신 ① `shared/mail` 을 node 로 직접 로드해 전 함수 스모크(헤더 인젝션 거부·수신자 필드 거부·설정 파싱) ② TheMeal 순수 로직(`normalizeFromInput`/`resolveMailIdentity`/`decideRate`/제목 안전화)을 타입만 걷어낸 동일 코드로 재현해 **테스트 파일의 단언과 1:1 대조** ③ notify 스크립트 4종 `node --check` + `.env` 로더·df 정규식·redact 검증. 전부 통과.
- [14:47] **트러블슈팅 기록**: Write 로 만든 `shared/mail/config.js` 에 정규식 문자클래스가 **원시 제어문자(NUL·US·DEL·U+2028)** 로 들어갔다. 동작은 맞지만 소스에 원시 제어문자가 남으면 도구에 따라 파일이 깨진다 → `\uXXXX` 이스케이프로 교체. 같은 이유로 테스트 파일의 U+2028 리터럴도 이스케이프했다. **작성 후 `python3` 로 전 파일 제어문자 스캔**하는 것을 습관으로 둘 것.

### ⚠️ Leader 확인 필요

1. **설치** — `package.json` 에 **선언만** 추가했다(지시대로 설치 안 함): `@workspace/mail`(file:) · `nodemailer@9.0.5`. `npm install` + `sync-local.sh` 필요. `.npmrc install-links=true` 라 **`shared/mail` 을 고치면 재설치**해야 반영된다.
2. **계약(`src/types/api.ts`) 추가 필요** — Leader 소유라 손대지 않고 `src/lib/mail/settingsDto.ts` 에 임시로 뒀다. 서버·화면이 같은 타입 하나를 보게 하려는 것이니, 계약으로 옮기면 그 파일을 지우고 import 경로만 바꾸면 된다:
   - `MailValueSource`(`'setting'|'env'|'none'`) · `MailSettingsDto` · `MailSettingsInput` · `MailTestResultDto`
3. **`.env` 변경 없음.** 기존 `SMTP_*`·`OWNER_EMAIL`·`SIGNUP_INVITE_CODE` 를 그대로 읽는다. `.env.example` 도 손대지 않았다(이미 자리표시자가 있다).
4. **HOME-SERVER `notify/` 는 별도 설치**가 필요하다(`npm install` in that dir) — TheMeal 미러와 무관하다.
5. **VoiceVault·StockInvest 마이그레이션은 별도 작업.** API 는 맞춰 뒀고, 옮길 때 `.env` 에 `SMTP_HOST`·`SMTP_PORT` 명시가 필요하다는 점만 인계.

## Reviewer 기록

## Leader 통합·검증 (2026-09-12)

### 통합 작업

- `@workspace/mail`(`file:`) + `nodemailer@9.0.5` 설치, 미러 동기화
- developer 가 `src/lib/mail/settingsDto.ts` 에 임시로 둔 DTO 4종(`MailValueSource`·`MailSettingsDto`·`MailSettingsInput`·`MailTestResultDto`)을 **계약(`src/types/api.ts`)으로 이관**하고 임시 파일 제거, import 6곳 재배선

### 🔴 안내 문구가 사실과 달랐다 — 실측으로 잡음

developer 가 적은 문구(그리고 **내가 지시서에 적어 준 내용**)는 *"발신 주소가 `SMTP_USER` 와 다르면 구글이 **거절한다**"* 였다. 실제로 해 보니 **거절하지 않는다.**

```
from: TheMeal <no-reply@xn--lh0b87pnudm10a4vd.com>   (SMTP_USER 와 다름)
→ ok: True, reason: None        ← 250 OK. 성공한다.
```

Gmail 은 인증 계정이 아닌 주소를 **거절하는 대신 조용히 바꿔서** 보낸다(또는 `on behalf of` 를 붙인다). "다른 주소에서 메일 보내기"에 등록·인증한 별칭만 적은 그대로 나간다.

**이 실패 방식이 더 나쁘다** — 화면에 "보냈습니다"가 뜨므로 사용자는 잘 된 줄 알고, 받는 쪽에는 다른 주소가 찍힌다. 문구가 "거절한다"였다면 사용자는 성공 토스트를 보고 **문제가 없다고 결론**낸다.

→ `identity.ts`·`MailSettingsCard.tsx`·`signup-request-mail.ts` 세 곳의 문구를 실측대로 고치고, 화면이 **"받은 메일의 발신자를 직접 확인하라"**고 말하게 했다. 성공 토스트만으로는 확인이 안 된다는 것이 핵심이다.

### 실측 검증

| 확인 | 결과 |
|------|------|
| **수신자 필드 차단(타입)** | `buildSignupRequestMail` 반환 키 = `subject·text·html`. `to`/`cc`/`bcc` **없음** |
| **수신자 필드 차단(런타임)** | 본문에 `to` 를 강제 주입 → **발송 거부** `recipient_field_forbidden` |
| 가입요청 메일 실발송 | `[mail] 가입요청 통보 발송` — 관리자 주소로 도착 |
| 빈도 제한 | 즉시 재시도 → `생략 — 시간당 1통 제한 (60분 후 가능)` |
| 설정 저장·출처 | 저장 시 `fromSource=setting`, 비우면 `env` 로 복귀 |
| 테스트 발송 | `sentFrom`·`sentTo` 를 응답에 동봉 — 어디로 갔는지 보인다 |
| 접근 제어 | MEMBER → GET/PUT/POST **전부 403**, 인증 없음 **401** |
| 3폭 프로필 | 360·412 이탈 0, 카드·안내 문구 표시 |
| 테스트 | **292/292** |
| 비밀번호 유출 | 전 트리 스캔 → **`.env` 밖에 없음** |

### developer 판단 — 승인

1. **정책/DB 분리**(`identity.ts` 순수 / `store.ts` Prisma) — `db.ts` 가 로드 시점에 `new PrismaClient()` 를 해서 테스트가 import 만으로 DB 를 요구했다. 맞는 분리다.
2. **콜백에서 `await` 하지 않는다** — 302 직전이라 SMTP 20초가 로그인을 인질로 잡는다. **빈도 제한 예약만 동기**로 둔 것이 정확하다(비동기 안에 두면 동시 요청 둘이 모두 통과한다).
3. **빈도 제한 기준을 IP 가 아니라 구글이 검증한 이메일로** — LTE↔WiFi 로 IP 가 바뀌어도 한 통. 맞다.
4. **테스트 엔드포인트가 본문을 받지 않는다** — 수신자를 인자로 받으면 "로그인한 사람이 원하는 주소로 서버 메일을 쏘는" 경로가 된다.
5. **SMTP 호스트/포트 기본값 제거** — StockInvest 주석의 근거("설정을 덜 했는데 조용히 어딘가로 발송되는 상태를 만들지 않는다")를 따랐다. VoiceVault·StockInvest 가 나중에 옮겨올 때 `.env` 에 HOST/PORT 명시가 필요하다(둘 다 지금 SMTP 가 비어 있어 회귀 없음).

### 남은 것

- **VoiceVault·StockInvest 를 `@workspace/mail` 로 이관** — 지금 잘 돌고 있어 건드리지 않았다. 별도 작업.
- **HOME-SERVER `notify/` 실행 등록** — 스크립트·README 는 준비됐고 cron/systemd 등록은 **sudo 필요**(사용자 작업) → [[OPS-QUEUE]]

## 최종 요약 (사용자용)

**메일 발송이 실제로 동작합니다.** 가입 요청이 오면 **관리자 메일로 초대코드가 함께** 날아갑니다 — 이제 `.env` 를 열지 않아도 됩니다.

- **초대코드는 관리자에게만 갑니다.** 가입하려는 사람에게는 어떤 경우에도 가지 않습니다 — 보내면 아무나 구글 로그인만으로 가입할 수 있게 되어 자물쇠가 통째로 풀립니다. 본문을 만드는 함수에 **수신자 칸 자체를 두지 않았고**, 누가 억지로 넣어도 발송이 거부되는지 실제로 시험했습니다.
- **같은 사람이 반복해서 로그인해도 한 시간에 한 통**입니다. 안 그러면 알림이 쏟아져 결국 안 읽게 됩니다.
- **메일이 실패해도 로그인은 막히지 않습니다.** 실패는 서버 기록에만 남습니다.
- **프로필 > 알림 메일**에서 발신·수신 주소를 바꾸고 **테스트 메일**을 보낼 수 있습니다. 비우면 서버 기본값으로 돌아갑니다. 나중에 도메인 메일을 만드시면 여기서 바꾸시면 됩니다.

> ⚠️ **한 가지 주의**: 발신 주소를 SMTP 계정과 다르게 두면 **구글이 거절하지 않고 조용히 자기 계정 주소로 바꿔서** 보냅니다. 화면에는 "보냈습니다"가 뜨는데 받는 쪽에는 다른 주소가 찍힙니다. 그래서 테스트 메일을 보낸 뒤 **받은 메일의 발신자를 직접 확인**하셔야 합니다. 적은 그대로 나가게 하려면 Gmail 의 '다른 주소에서 메일 보내기'에 그 주소를 등록·인증하셔야 합니다. (처음에는 저도 "거절한다"고 안내했는데, 실제로 해 보니 아니어서 문구를 고쳤습니다.)

**서버 알림**(pm2 다운·디스크 부족·배포 실패)도 스크립트까지 준비됐습니다. 같은 문제로 하루 288통이 오지 않도록 **6시간에 한 통, 복구되면 복구 알림 한 통**으로 묶었습니다. 실행 등록만 `sudo` 가 필요합니다.
