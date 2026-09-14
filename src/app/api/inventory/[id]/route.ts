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
 *
 * `nutrition`(task-015)은 **한 덩어리**다 — 키를 보내면 다섯 칸을 통째로 바꾸고,
 * `null` 을 보내면 통째로 비운다. 키를 안 보내면 손대지 않는다. 한 칸만 고치는 길은
 * 열지 않는다: "칼로리만 남고 기준량이 사라진" 행은 합계에서 곱할 근거 없이 세어진다.
 *
 * ⚠️ **재고 단위(`unit`)를 바꿔도 영양은 환산하지 않는다.** `perUnit` 은 `basisUnit`
 * 1개당이지 `unit` 1개당이 아니기 때문이다(`g` 기준 라벨은 재고가 `봉지`로 바뀌어도
 * 여전히 `g` 기준이다). 단가와 달리 버릴 이유도, 환산할 이유도 없다.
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
