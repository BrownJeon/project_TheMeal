import { NextResponse } from 'next/server'

import { auth, isOwner } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { normalizeAdminEmailInput, normalizeFromInput } from '@/lib/mail/identity'
import { loadMailIdentity, saveMailSettings } from '@/lib/mail/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * 알림 메일 설정 — 발신 표시 주소 · 수신 관리자 주소 (사용자 요청 2026-09-12).
 *
 * ## 왜 OWNER 만인가 (403 이지 404 가 아니다)
 *
 * 이 값들은 **서버 전체의 정체성**이다. 특히 수신 주소는 초대코드가 나가는 유일한 주소라,
 * 회원이 바꿀 수 있으면 가입 게이트를 자기 주소로 돌려놓을 수 있다.
 *
 * 이 저장소는 "남의 리소스는 404 로 수렴"이 규약이지만 그것은 *존재 여부를 흘리지 않기
 * 위한* 것이다. 여기는 리소스가 아니라 **역할 게이트**이고, 기능이 있다는 사실 자체는
 * 비밀이 아니다 — 404 로 감추면 관리자 본인이 로그인 계정을 착각했을 때 원인을 못 찾는다.
 *
 * ## 🔒 수신자를 응답이 아니라 설정에서만 정한다
 *
 * 이 라우트는 주소를 **저장**할 뿐 어떤 메일도 보내지 않는다. 발송은 `POST .../test` 와
 * OAuth 콜백의 통보뿐이고, 둘 다 수신자를 요청에서 받지 않는다.
 */
export async function GET() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  if (!isOwner(session)) return fail(403, '관리자만 볼 수 있습니다')

  try {
    return ok(await loadMailIdentity())
  } catch (e) {
    console.error('[api/settings/mail] GET failed', e)
    return fail(500, '메일 설정을 불러오지 못했습니다')
  }
}

/**
 * PUT — 보낸 키만 바꾼다. **빈 문자열·null 은 "설정 삭제"** 이고, 그러면 `.env` 의
 * `SMTP_FROM`·`OWNER_EMAIL` 로 떨어진다(화면이 이 동작을 문구로 알린다).
 *
 * ⚠️ 형식이 틀린 값은 저장하지 않고 400 이다. 개행이 섞인 주소를 저장해 두면 나중에
 *    From/To 헤더에 실려 헤더 인젝션이 된다 — 입구에서 끊는다.
 *
 * ⚠️ Gmail 제약(발신 주소 = `SMTP_USER`)은 **여기서 막지 않는다.** 도메인 메일로 옮기는
 *    과도기에 미리 적어 둘 수 있어야 하고, 별칭을 등록했는지는 서버가 알 수 없다.
 *    대신 응답의 `smtpUser` 로 화면이 경고하고, 테스트 메일로 즉시 확인하게 한다.
 */
export async function PUT(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  if (!isOwner(session)) return fail(403, '관리자만 변경할 수 있습니다')

  try {
    const body = await readJsonObject(request)
    const patch: { from?: string | null; adminEmail?: string | null } = {}

    if (body.from !== undefined) {
      if (body.from === null || (typeof body.from === 'string' && body.from.trim() === '')) {
        patch.from = null
      } else {
        const normalized = normalizeFromInput(body.from)
        if (normalized === null) {
          throw new InvalidInputError('발신 주소 형식이 올바르지 않습니다 (예: TheMeal <me@gmail.com>)')
        }
        patch.from = normalized
      }
    }

    if (body.adminEmail !== undefined) {
      if (
        body.adminEmail === null ||
        (typeof body.adminEmail === 'string' && body.adminEmail.trim() === '')
      ) {
        patch.adminEmail = null
      } else {
        const normalized = normalizeAdminEmailInput(body.adminEmail)
        if (normalized === null) {
          throw new InvalidInputError('수신 관리자 주소 형식이 올바르지 않습니다')
        }
        patch.adminEmail = normalized
      }
    }

    if (patch.from === undefined && patch.adminEmail === undefined) {
      throw new InvalidInputError('바꿀 값이 없습니다')
    }

    // 소유자 계정이 없을 수는 없다(세션이 OWNER 다). 그래도 false 를 조용히 넘기지 않는다 —
    // 저장 안 됐는데 "저장했습니다"가 뜨면 원인을 찾을 수 없다.
    const saved = await saveMailSettings(patch)
    if (!saved) return fail(500, '소유자 계정을 찾지 못해 저장하지 못했습니다')

    return ok(await loadMailIdentity(), '메일 설정을 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/settings/mail] PUT failed', e)
    return fail(500, '메일 설정을 저장하지 못했습니다')
  }
}
