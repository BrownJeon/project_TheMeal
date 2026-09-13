import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import {
  deleteInstagramCookie,
  inspectInstagramCookie,
  saveInstagramCookie,
  toCookieDto,
} from '@/lib/ingest/instagramCookie'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * Instagram 쿠키 — 비공개 릴을 받기 위한 사용자별 쿠키 파일(설계안 §7-1(1)).
 *
 * **세 메서드 모두 `{ cookie }`(`InstagramCookieMutationDto`) 로 답한다.** 한 경로만 bare DTO 면
 * 화면이 "이 경로만 다르다"는 분기를 영구히 들고 있어야 한다(Phase 1 에서 실제로 세 곳이
 * 어긋난 원인).
 *
 * **응답에 쿠키 내용은 절대 싣지 않는다**(계약 주석) — 있는지·유효한지·언제 확인했는지만.
 * 쿠키 파일은 `DATA_ROOT/users/<userId>/cookies/` 에만 있고 소유자 검사는 경로 자체가 한다
 * (세션의 userId 로만 경로를 만든다 — 요청 본문에서 사용자 id 를 받지 않는다).
 */
export async function GET() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const cookie = toCookieDto(await inspectInstagramCookie(session.user.id))
    return ok({ cookie })
  } catch (e) {
    console.error('[api/settings/instagram-cookie] GET failed', e)
    return fail(500, '쿠키 상태를 확인하지 못했습니다')
  }
}

/**
 * POST — 쿠키 등록. 본문은 `{ content: string }`(Netscape `cookies.txt` 내용 그대로).
 *
 * 키 이름이 화면(`content`)과 서버 초안(`cookie`)으로 갈렸던 적이 있다 — 계약에
 * 입력 타입이 없어서였다. 지금은 `InstagramCookieInput` 이 계약에 있으므로 **`content`
 * 하나만 받는다.** 두 이름을 계속 받으면 계약이 더 이상 단일 출처가 아니게 된다.
 *
 * **유효하지 않은 파일은 저장하지 않고 400 이다.** 저장해 두면 쓸 수 없는 쿠키가
 * `--cookies` 인자로 붙어 공개 릴까지 실패시킨다(bjj 실측 경로).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const cookie = toCookieDto(await saveInstagramCookie(session.user.id, body.content))
    return ok({ cookie }, 'Instagram 쿠키를 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/settings/instagram-cookie] POST failed', e)
    return fail(500, '쿠키를 저장하지 못했습니다')
  }
}

/** DELETE — 삭제. 없어도 200 이다(지우기는 몇 번 눌러도 같은 결과여야 한다). */
export async function DELETE() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    await deleteInstagramCookie(session.user.id)
    const cookie = toCookieDto(await inspectInstagramCookie(session.user.id))
    return ok({ cookie }, 'Instagram 쿠키를 삭제했습니다')
  } catch (e) {
    console.error('[api/settings/instagram-cookie] DELETE failed', e)
    return fail(500, '쿠키를 삭제하지 못했습니다')
  }
}
