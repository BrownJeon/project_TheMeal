import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { deleteRecipe, getRecipeDetail, updateRecipe } from '@/lib/recipes/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** 남의 레시피는 **404** 다 — 403 으로 답하면 "그 id 는 존재한다"가 드러난다. */
const NOT_FOUND = '레시피를 찾을 수 없습니다'

/** GET /api/recipes/:id — 상세(`RecipeDetailDto`). 재료의 보유/부족은 지금 센 파생값이다. */
export async function GET(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const recipe = await getRecipeDetail(session.user.id, id)
    if (recipe === null) return fail(404, NOT_FOUND)
    // 다른 레시피 엔드포인트와 같은 `{ recipe }` 봉투로 돌려준다 — 한 곳만 bare DTO 면
    // 클라이언트가 "이 경로만 다르다"는 분기(unwrap)를 영구히 들고 있어야 한다.
    return ok({ recipe })
  } catch (e) {
    console.error('[api/recipes/:id] GET failed', e)
    return fail(500, '레시피를 불러오지 못했습니다')
  }
}

/**
 * PATCH /api/recipes/:id — 수정(`RecipeMutationDto`).
 *
 * `ingredients` 를 보내면 통째로 교체된다. `favorite`·`rating` 도 받지만 정식 경로는
 * 전용 엔드포인트(`/rating`·`/favorite`)이고, 두 경로 모두 같은 검증을 탄다.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const recipe = await updateRecipe(session.user.id, id, body)
    if (recipe === null) return fail(404, NOT_FOUND)
    return ok({ recipe }, '레시피를 수정했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes/:id] PATCH failed', e)
    return fail(500, '레시피를 수정하지 못했습니다')
  }
}

/**
 * DELETE /api/recipes/:id.
 *
 * 재료는 cascade 로 함께 지워지고, **이 레시피로 남긴 식사 기록은 남는다**
 * (`MealLog.recipeId` 가 `SetNull`) — 레시피를 지웠다고 지난 달력의 합계가 바뀌면 안 된다.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const removed = await deleteRecipe(session.user.id, id)
    if (!removed) return fail(404, NOT_FOUND)
    return ok({ id }, '레시피를 삭제했습니다')
  } catch (e) {
    console.error('[api/recipes/:id] DELETE failed', e)
    return fail(500, '레시피를 삭제하지 못했습니다')
  }
}
