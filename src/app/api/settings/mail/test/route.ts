import { NextResponse } from 'next/server'

import { auth, isOwner } from '@/lib/auth'
import { sendMailSettingsTest } from '@/lib/mail/notify'
import { checkMailTest } from '@/lib/mail/rateLimit'
import type { MailTestResultDto } from '@/types/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/settings/mail/test — 저장된 설정 그대로 테스트 메일 1통.
 *
 * ## 🔒 본문을 받지 않는다
 *
 * 수신자를 인자로 받는 순간, 로그인한 사람이 **원하는 주소로 서버 메일을 쏘는 엔드포인트**가
 * 된다(그 본문에는 초대코드가 없더라도, 발신 도메인을 빌려주는 것 자체가 문제다).
 * 그래서 화면은 "저장 → 테스트" 순서로만 확인할 수 있고, 발송은 언제나 저장된
 * `effectiveAdminEmail` 로만 간다 — 가입요청 통보와 **완전히 같은 경로**다.
 * 테스트가 실제와 다른 길로 가면 Gmail 의 발신 주소 제약을 재현하지 못해 의미가 없다.
 *
 * ## 왜 실패도 200 인가
 *
 * "SMTP 가 거절했다"는 것은 요청 처리의 실패가 아니라 **확인하려던 결과 그 자체**다.
 * 화면은 `data.ok`·`data.reason` 을 그대로 보여주고, 어디로·어떤 발신 주소로 갔는지까지
 * 함께 받는다(그걸 못 보면 무엇이 잘못됐는지 추적할 수 없다).
 * 인증·권한·빈도 제한처럼 요청 자체가 거부된 경우만 4xx 다.
 */
export async function POST() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  if (!isOwner(session)) return fail(403, '관리자만 보낼 수 있습니다')

  const decision = checkMailTest(session.user.id)
  if (!decision.allowed) {
    const minutes = Math.ceil(decision.retryAfterMs / 60_000)
    return fail(429, `테스트 메일이 너무 잦습니다. ${minutes}분 후 다시 시도해 주세요.`)
  }

  try {
    const { result, identity } = await sendMailSettingsTest()
    const data: MailTestResultDto = {
      ok: result.ok,
      reason: result.ok ? null : result.reason,
      sentTo: identity.effectiveAdminEmail,
      sentFrom: identity.effectiveFrom,
      settings: identity,
    }
    return ok(
      data,
      result.ok
        ? '테스트 메일을 보냈습니다. 받은편지함을 확인해 주세요.'
        : '테스트 메일을 보내지 못했습니다.',
    )
  } catch (e) {
    console.error('[api/settings/mail/test] POST failed', e)
    return fail(500, '테스트 메일을 보내지 못했습니다')
  }
}
