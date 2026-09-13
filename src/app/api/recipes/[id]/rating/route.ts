import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { setRecipeRating } from '@/lib/recipes/service'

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
 * PUT /api/recipes/:id/rating — 내 평가(설계안 §10 · §7-1(5)).
 *
 * 본문 `{ rating }` — **0~5 의 0.5 배수**, `null` 이면 '지우기'(평가 없음). 위반은 400.
 * 값이 있으면 `ratedAt` 도 함께 갱신된다.
 *
 * 별점을 바꾸면 목록 타일 크기·정렬·즐겨찾기 목록이 전부 다시 파생되므로, 응답으로
 * 상세를 그대로 돌려주고 화면은 그 값으로 다시 그린다.
 */
export async function PUT(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    if (body.rating === undefined) throw new InvalidInputError('rating 을 보내야 합니다')
    const recipe = await setRecipeRating(session.user.id, id, body.rating)
    if (recipe === null) return fail(404, '레시피를 찾을 수 없습니다')
    return ok({ recipe }, recipe.rating === null ? '평가를 지웠습니다' : '평가를 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes/:id/rating] PUT failed', e)
    return fail(500, '평가를 저장하지 못했습니다')
  }
}
