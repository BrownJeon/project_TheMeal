import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { recipeCost } from '@/lib/inventory/cost'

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
 * GET /api/recipes/:id/cost — 레시피 재료 총액(`RecipeCostDto`, 설계안 §10·§7-3).
 *
 * **아는 만큼만 말한다.** 재고가 없거나·단가를 모르거나·단위 계열이 달라 환산이 안 되는
 * 재료는 빼고, 몇 개를 왜 뺐는지(`excluded`·`note`) 함께 준다. 총액만 덩그러니 보여주면
 * 사용자는 그게 전체 비용인 줄 안다.
 *
 * **저장된 값이 아니다** — 재고가 바뀌면(장보기·추가·사용·폐기) 다음 조회에서 저절로
 * 다시 계산된다. 남의 레시피는 404 다.
 */
export async function GET(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const cost = await recipeCost(session.user.id, id)
    if (cost === null) return fail(404, '레시피를 찾을 수 없습니다')
    return ok(cost)
  } catch (e) {
    console.error('[api/recipes/:id/cost] GET failed', e)
    return fail(500, '재료 총액을 계산하지 못했습니다')
  }
}
