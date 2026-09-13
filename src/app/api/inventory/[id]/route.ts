import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { deleteInventoryItem, updateInventoryItem } from '@/lib/inventory/items'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** 남의 재료는 **404** 다 — 403 으로 답하면 "그 id 는 존재한다"가 드러난다. */
const NOT_FOUND = '재료를 찾을 수 없습니다'

/**
 * PATCH /api/inventory/:id — 부분 수정(`InventoryMutationDto`).
 *
 * 단위를 바꾸면 같은 계열(g↔kg, ml↔L)에서는 수량·단가를 실제로 환산하고, 계열이 다르면
 * 단가를 버린다(환산할 수 없는 단가를 들고 있으면 재료 총액이 조용히 틀린다).
 */
export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const result = await updateInventoryItem(session.user.id, id, body)
    if (result === null) return fail(404, NOT_FOUND)
    return ok(result, '재료를 수정했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/:id] PATCH failed', e)
    return fail(500, '재료를 수정하지 못했습니다')
  }
}

/**
 * DELETE /api/inventory/:id — **이력을 남기지 않는다.**
 *
 * 삭제는 "잘못 적었다"를 지우는 동작이다. 실제로 먹었거나 버린 것은 `사용`/`폐기` 를
 * 쓴다 — 그쪽이 원장에 남아 폐기율의 분모·분자가 된다.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const result = await deleteInventoryItem(session.user.id, id)
    if (result === null) return fail(404, NOT_FOUND)
    return ok(result, '재료를 삭제했습니다')
  } catch (e) {
    console.error('[api/inventory/:id] DELETE failed', e)
    return fail(500, '재료를 삭제하지 못했습니다')
  }
}
