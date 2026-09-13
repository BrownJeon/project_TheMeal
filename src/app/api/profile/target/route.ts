import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError, assertDateString, todayKst } from '@/lib/dates'
import { resolveTargetForDate } from '@/lib/meals/day'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/profile/target?date= — 그 날짜의 권장 칼로리와 **계산 근거**.
 *
 * 근거(`bmr`·`activityFactor`·`goalAdjust`)를 함께 주는 이유는 화면이 공식을 다시
 * 구현하지 않게 하기 위함이다(§7-7). 체중은 **그 날짜 이전의 최신 기록**을 쓰므로
 * 같은 프로필이어도 날짜마다 값이 다를 수 있다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const raw = new URL(request.url).searchParams.get('date')
    const date = raw === null ? todayKst() : assertDateString(raw)
    return ok(await resolveTargetForDate(session.user.id, date))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/profile/target] GET failed', e)
    return fail(500, '권장 칼로리를 계산하지 못했습니다')
  }
}
