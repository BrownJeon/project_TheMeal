import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { revertEvent } from '@/lib/inventory/events'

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
 * POST /api/inventory/events/:id/revert — 폐기 되돌리기(`InventoryMutationDto`).
 *
 * 본문에 **`expiresAt` 이 반드시 있어야 한다**(`null` = 기한 없음, 생략은 400).
 * 그대로 되살리면 `expiresAt` 이 여전히 과거라 다음 조회의 sweep 에서 또 폐기된다 —
 * 되돌리기가 무한 반복되는 구조적 결함이 된다(§7-3).
 *
 * 이벤트 행은 지우지 않고 `revertedAt` 을 찍는다(폐기율 집계에서 빠진다).
 */
export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const result = await revertEvent(session.user.id, id, body)
    if (result === null) return fail(404, '폐기 이력을 찾을 수 없습니다')
    return ok(result, '재고로 되돌렸습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/events/:id/revert] POST failed', e)
    return fail(500, '되돌리지 못했습니다')
  }
}
