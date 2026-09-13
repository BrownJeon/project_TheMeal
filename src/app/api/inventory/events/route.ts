import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { listHistory, parseHistoryQuery } from '@/lib/inventory/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/inventory/events — 사용/폐기 이력(S6c, `HistoryDto`).
 *
 * 파라미터: `period`(week|month|all, 기본 week) · `filter`(all|consume|discard|add).
 *
 * **날짜 그룹은 서버가 묶어 준다**(KST 기준) — 화면이 다시 묶으면 KST 오전 0~9시의
 * 기록이 전날로 밀린다. **요약은 유형 칩과 무관하게 기간 전체**에서 낸다(‘폐기’만 보고
 * 있다고 사용 건수가 0 이 되면 폐기율이 100% 로 보인다).
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const query = parseHistoryQuery(new URL(request.url).searchParams)
    return ok(await listHistory(session.user.id, query))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/events] GET failed', e)
    return fail(500, '이력을 불러오지 못했습니다')
  }
}
