import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { deleteShoppingList, getShoppingList } from '@/lib/inventory/shopping'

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
 * GET /api/shopping/:id — 목록 상세(`ShoppingListMutationDto` 와 같은 `{ list }`).
 *
 * 분석 화면의 '완료 내역 상세'(§7-6-2)도 이 경로를 쓴다 — 품목·수량·금액이 한 응답에
 * 다 있다. 남의 목록은 **404** 다(403 은 그 id 가 있다는 것을 알려 준다).
 */
export async function GET(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const list = await getShoppingList(session.user.id, id)
    if (list === null) return fail(404, '장보기 목록을 찾을 수 없습니다')
    return ok({ list })
  } catch (e) {
    console.error('[api/shopping/:id] GET failed', e)
    return fail(500, '장보기 목록을 불러오지 못했습니다')
  }
}

/**
 * DELETE /api/shopping/:id — 화면의 **`장보기 취소`**(피드백 2-1).
 *
 * **이미 완료 반영된 목록이면 반영을 먼저 되돌린 뒤** 지운다. 그냥 지우면 재고만 남고
 * 되돌릴 근거(합치기 직전 스냅샷)가 함께 사라진다 — 자세한 근거는
 * `lib/inventory/shopping.deleteShoppingList` 주석에 있다.
 *
 * 남의 목록은 **404** 다(403 은 그 id 가 있다는 것을 알려 준다).
 *
 * ⚠️ 설계안 §10 의 장보기 엔드포인트 표에는 이 경로가 없다 — 피드백 2-1 로 새로 생겼다.
 * → Leader 보고 항목(계약 `src/types/api.ts` 의 응답 타입도 아직 없어 `{ id, undone }`
 * 로 돌려준다).
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const result = await deleteShoppingList(session.user.id, id)
    if (result === null) return fail(404, '장보기 목록을 찾을 수 없습니다')
    return ok(
      result,
      result.undone > 0
        ? `장보기를 취소했습니다 — 냉장고에 담았던 ${result.undone}개를 되돌렸습니다`
        : '장보기를 취소했습니다',
    )
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping/:id] DELETE failed', e)
    return fail(500, '장보기를 취소하지 못했습니다')
  }
}
