import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { deleteShoppingItem, patchShoppingItem } from '@/lib/inventory/shopping'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string; itemId: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

const NOT_FOUND = '장보기 항목을 찾을 수 없습니다'

/**
 * PATCH /api/shopping/:id/items/:itemId — 항목 수정·체크(`{ list }`).
 *
 * **체크만으로 재고가 바뀌지 않는다.** 재고 반영은 `완료` 시점에 체크 상태 전체를 보고
 * 한 번에 다시 계산한다 — 체크 한 번에 재고가 조용히 바뀌면 사용자는 언제 무엇이
 * 반영됐는지 알 수 없다(§7-3).
 */
export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id, itemId } = await context.params

  try {
    const body = await readJsonObject(request)
    const list = await patchShoppingItem(session.user.id, id, itemId, body)
    if (list === null) return fail(404, NOT_FOUND)
    return ok({ list })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping/:id/items/:itemId] PATCH failed', e)
    return fail(500, '항목을 수정하지 못했습니다')
  }
}

/**
 * DELETE /api/shopping/:id/items/:itemId — 항목 삭제(`{ list }`).
 *
 * 이미 재고에 반영된 항목이면 **반영을 먼저 전부 되돌린 뒤** 지우고 나머지를 다시
 * 반영한다. 그냥 지우면 그 항목이 재고에 남긴 흔적을 되돌릴 근거(스냅샷)가 함께
 * 사라져 영영 되돌릴 수 없는 재고가 남는다.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id, itemId } = await context.params

  try {
    const list = await deleteShoppingItem(session.user.id, id, itemId)
    if (list === null) return fail(404, NOT_FOUND)
    return ok({ list }, '항목을 삭제했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping/:id/items/:itemId] DELETE failed', e)
    return fail(500, '항목을 삭제하지 못했습니다')
  }
}
