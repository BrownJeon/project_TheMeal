import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { discardItem } from '@/lib/inventory/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/inventory/:id/discard — 폐기 처리(`InventoryMutationDto`).
 *
 * **사유가 필수**다(6종). `OTHER` 면 메모까지 필수 — 사유가 '기타'뿐이면 이력을 봐도
 * 다음에 덜 버릴 방법을 알 수 없다(§7-3).
 *
 * 사용자가 직접 버린 건이라 `auto=false` 이고, 유통기한 자동 폐기와는 이력에서
 * `자동` 배지로 구분된다.
 */
export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const result = await discardItem(session.user.id, id, body)
    if (result === null) return fail(404, '재료를 찾을 수 없습니다')
    return ok(result, '폐기 처리했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/:id/discard] POST failed', e)
    return fail(500, '폐기 처리하지 못했습니다')
  }
}
