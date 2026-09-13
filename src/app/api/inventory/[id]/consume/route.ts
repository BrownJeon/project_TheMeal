import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { consumeItem } from '@/lib/inventory/events'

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
 * POST /api/inventory/:id/consume — 사용 처리(`InventoryMutationDto`).
 *
 * `quantity` 를 비우면 **전량**이다. 재고보다 많은 값을 보내면 재고량으로 클램프한다 —
 * 음수 재고가 한 번 생기면 이후 모든 합계가 오염된다.
 *
 * 0 이 되면 재고 행은 사라지지만 이력에는 이름·단위·위치가 스냅샷으로 남는다.
 */
export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const result = await consumeItem(session.user.id, id, body)
    if (result === null) return fail(404, '재료를 찾을 수 없습니다')
    return ok(result, '사용 처리했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/:id/consume] POST failed', e)
    return fail(500, '사용 처리하지 못했습니다')
  }
}
