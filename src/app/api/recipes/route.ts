import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { listRecipes, parseListQuery } from '@/lib/recipes/query'
import { createRecipe } from '@/lib/recipes/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/recipes — 목록·검색(`RecipeListDto`).
 *
 * 피드형·타일형·즐겨찾기·홈 '최근 레시피' 레일이 **이 응답 하나에서 파생**된다(§7-1(2)).
 * 화면마다 다른 데이터를 들면 어디서 별점을 바꿔도 세 곳이 따로 놀게 된다.
 *
 * 지원 파라미터: `q` `cuisine` `difficulty` `maxCookTimeMin` `maxCalories` `minRating`
 * `hasVideo` `favorite` `sort(recent|rating|time)` `limit` `cursor`.
 * 필터 칩의 낱말과 이 이름들의 대응은 `taxonomy.RECIPE_FILTER_CHIPS` 가 들고 있다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const query = parseListQuery(new URL(request.url).searchParams)
    return ok(await listRecipes(session.user.id, query))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes] GET failed', e)
    return fail(500, '레시피를 불러오지 못했습니다')
  }
}

/**
 * POST /api/recipes — 직접 입력 등록.
 *
 * 응답은 `{ recipe }`(`RecipeMutationDto`) 다 — 저장 직후 상세로 넘어가는 화면이 곧바로
 * 그릴 수 있어야 왕복이 한 번 줄고, 그 사이 재고가 바뀌어 보유/부족이 어긋나지 않는다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const recipe = await createRecipe(session.user.id, body)
    return ok({ recipe }, '레시피를 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes] POST failed', e)
    return fail(500, '레시피를 저장하지 못했습니다')
  }
}
