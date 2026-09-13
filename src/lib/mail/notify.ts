/**
 * 관리자 통보 — TheMeal 이 메일을 보내는 **유일한 경로**.
 *
 * 라우트는 `@workspace/mail` 을 직접 부르지 않는다(프로젝트 금기: 외부 도구는 전용 모듈만
 * 경유). 여기서 설정 해석·레이트리밋·로깅을 한데 묶어, 수신자가 정해지는 자리를 한 곳으로
 * 모은다.
 *
 * ## 🔒 수신자는 이 파일 밖에서 정할 수 없다
 *
 * 두 함수 모두 **수신자 인자를 받지 않는다.** `loadMailIdentity()` 가 계산한
 * `effectiveAdminEmail`(관리자 설정 → `.env OWNER_EMAIL`)로만 나간다. 초대코드가 가입
 * 시도자에게 갈 수 있는 경로 자체를 만들지 않는 것이 이 기능의 전부다.
 */
import { MAIL_REASON, sendAdminMail, type MailResult } from '@workspace/mail'

import { maskEmail } from '@/lib/auth/oauth/users'
import { MAIL_FROM_NAME } from '@/lib/mail/identity'
import { loadMailIdentity } from '@/lib/mail/store'
import { checkSignupNotify } from '@/lib/mail/rateLimit'
import type { MailSettingsDto } from '@/types/api'
import { buildMailTestBody, buildSignupRequestMail } from '@/lib/mail/signup-request-mail'

/**
 * 현재 초대코드. **이 값이 env 를 벗어나는 유일한 지점이고, 가는 곳은 관리자 본문뿐이다.**
 * 미설정이면 `null` — 본문이 "가입이 개방돼 있다"는 경고로 바꿔 싣는다.
 */
function currentInviteCode(): string | null {
  const v = process.env.SIGNUP_INVITE_CODE
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

async function deliverAdmin(
  identity: MailSettingsDto,
  body: { subject: string; text: string; html?: string },
): Promise<MailResult> {
  // 🔒 유일한 수신자. 요청에서 파생되지 않는다.
  const adminEmail = identity.effectiveAdminEmail
  if (adminEmail === null) {
    return { ok: false, reason: MAIL_REASON.NO_ADMIN_EMAIL, skipped: true }
  }

  const settings: { adminEmail: string; from?: string; fromName: string } = {
    adminEmail,
    fromName: MAIL_FROM_NAME,
  }
  // `from` 을 못 구했으면 아예 넘기지 않는다 — 그러면 공용 모듈이 `SMTP_FROM` → `SMTP_USER`
  // 순으로 스스로 결정한다(빈 문자열을 넘기면 그 폴백이 막힌다).
  if (identity.effectiveFrom !== null) settings.from = identity.effectiveFrom

  return sendAdminMail(body, settings)
}

function describe(result: MailResult): string {
  return result.ok ? 'ok' : `${result.reason}${result.skipped ? ' (미시도)' : ''}`
}

/**
 * 초대코드 대기 상태가 된 신규 로그인을 관리자에게 알린다.
 *
 * ## 왜 `await` 하지 않고 던져 두나
 *
 * 호출 지점이 **OAuth 콜백의 302 응답 직전**이다. SMTP 왕복(최악 20초, 연결 10초)을 여기에
 * 묶으면 사용자는 구글 동의 후 초대코드 화면이 뜰 때까지 그만큼 멈춰 있게 된다 — 메일은
 * 곁다리 통보인데 본 흐름을 인질로 잡는 셈이다. pm2 단일 상주 프로세스라 응답 후에도
 * 계속 실행되므로, 응답을 보내고 배경에서 끝낸다.
 *
 * 그래서 **레이트리밋 예약만 동기로** 처리한다. 예약이 비동기 안에 있으면 거의 동시에
 * 들어온 두 로그인이 둘 다 통과해 메일이 두 통 나간다.
 *
 * 이 함수는 **어떤 경우에도 던지지 않는다.** 실패는 서버 로그에만 남고 사용자에게는
 * 평소대로 초대코드 화면이 보인다.
 */
export function notifySignupRequest(input: { email: string; name: string | null }): void {
  const masked = maskEmail(input.email)

  const decision = checkSignupNotify(input.email)
  if (!decision.allowed) {
    const minutes = Math.ceil(decision.retryAfterMs / 60_000)
    console.log(`[mail] 가입요청 통보 생략 — 시간당 1통 제한 (${masked}, ${minutes}분 후 가능)`)
    return
  }

  void (async () => {
    try {
      const identity = await loadMailIdentity()
      if (!identity.enabled) {
        console.warn(`[mail] 가입요청 통보 미발송 — SMTP 미설정 (${masked})`)
        return
      }
      const body = buildSignupRequestMail({
        email: input.email,
        name: input.name,
        inviteCode: currentInviteCode(),
        requestedAt: new Date(),
      })
      const result = await deliverAdmin(identity, body)
      if (result.ok) {
        console.log(`[mail] 가입요청 통보 발송 (${masked})`)
      } else {
        console.error(`[mail] 가입요청 통보 실패 — ${describe(result)} (${masked})`)
      }
    } catch (e) {
      // 여기까지 오면 버그다. 그래도 로그인 흐름은 이미 끝나 있어 사용자에겐 영향이 없다.
      console.error('[mail] 가입요청 통보 중 예외', e instanceof Error ? e.message : String(e))
    }
  })()
}

/**
 * 설정 화면의 "테스트 메일 보내기". **수신자를 인자로 받지 않는다** — 저장된 관리자 주소로만
 * 간다. 가입요청 메일과 똑같은 경로(`deliverAdmin`)를 타야 Gmail 의 발신 주소 제약까지
 * 그대로 재현된다(테스트가 실제와 다른 길로 가면 테스트의 의미가 없다).
 */
export async function sendMailSettingsTest(): Promise<{
  result: MailResult
  identity: MailSettingsDto
}> {
  const identity = await loadMailIdentity()
  if (!identity.enabled) {
    return { result: { ok: false, reason: MAIL_REASON.NOT_CONFIGURED, skipped: true }, identity }
  }
  const body = buildMailTestBody({
    requestedAt: new Date(),
    from: identity.effectiveFrom ?? '(알 수 없음)',
  })
  const result = await deliverAdmin(identity, body)
  console.log(
    `[mail] 테스트 메일 — ${describe(result)} → ${
      identity.effectiveAdminEmail === null ? '(수신자 없음)' : maskEmail(identity.effectiveAdminEmail)
    }`,
  )
  return { result, identity }
}
