import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { completeShoppingList } from '@/lib/inventory/shopping'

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
 * POST /api/shopping/:id/complete — 체크된 항목을 재고에 반영(`ShoppingCompleteDto`).
 *
 * **증분이 아니라 전량 재계산이다**: ① 이전 반영을 전부 되돌리고 ② 지금 체크 상태로
 * 새로 반영한다. 그래서
 *   - 두 번 눌러도 결과가 같고(멱등),
 *   - 체크를 모두 풀고 완료하면 재고·단가가 **정확히 장보기 이전 값**으로 돌아간다.
 *
 * 같은 재료가 이미 있고 단위를 환산할 수 있으면 양 대비 **가중평균 단가**로 합친다
 * (계란 4개 350원/개 + 10개 4,900원 → 14개 450원/개). 한쪽 가격을 모르면 아는 쪽
 * 단가로 전체를 매기지 않고 **아는 쪽 몫만** 반영한다.
 *
 * 응답에 반영 후 재고(`items`)를 함께 싣는다 — 화면이 다시 조회하지 않아도 되고, 그
 * 사이 값이 바뀌어 잠깐 어긋나는 일도 없다. 완료 후 복귀 화면은 **클라이언트가**
 * 정한다(냉장고·레시피 상세·추천 세 경로가 있다 — 서버가 한 곳으로 고정하지 않는다).
 */
export async function POST(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const result = await completeShoppingList(session.user.id, id)
    if (result === null) return fail(404, '장보기 목록을 찾을 수 없습니다')
    const message =
      result.applied === 0
        ? '구매한 항목이 없어 재고를 바꾸지 않았습니다'
        : `${result.applied}개를 냉장고에 담았습니다`
    return ok(result, message)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping/:id/complete] POST failed', e)
    return fail(500, '장보기를 반영하지 못했습니다')
  }
}
