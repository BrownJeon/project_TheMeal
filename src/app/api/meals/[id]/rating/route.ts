/**
 * PUT /api/meals/:id/rating — 끼니 평가(설계안 §10 · §7-1(5) S11b).
 *
 * **왜 전용 라우트인가**: 이 동작은 **두 곳을 함께** 바꾼다 — `MealLog.rating`(그 끼니에
 * 매긴 점수)과 `Recipe.rating`(그 레시피의 **최신** 점수). 화면이 `PATCH /api/meals/:id` 와
 * `PUT /api/recipes/:id/rating` 을 잇달아 부르면 **둘째가 실패했을 때 끼니 점수만 남는
 * 중간 상태**가 된다 — 목록 타일 크기·정렬·즐겨찾기가 전부 `Recipe.rating` 에서 파생되므로
 * 사용자에게는 "별점을 줬는데 목록이 그대로"로 보인다. 한 트랜잭션으로 묶는다.
 *
 * 레시피가 없는 끼니(사진·직접 입력)도 점수는 남는다 — 그때는 `MealLog` 만 바뀐다.
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { InvalidInputError, fromDbDate } from '@/lib/dates'
import { MEAL_LOG_SELECT, getDaySummary, parseRating, toMealLogDto } from '@/lib/meals/day'
import { readJsonObject } from '@/lib/recipes/dto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

export async function PUT(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params
  const userId = session.user.id

  try {
    const body = await readJsonObject(request)
    const rating = parseRating(body.rating)

    const outcome = await prisma.$transaction(async (tx) => {
      // 소유자 조건을 **쿼리 안에** 둔다 — 가져온 뒤 비교하면 한 곳만 빠뜨려도 뚫린다.
      const log = await tx.mealLog.findFirst({
        where: { id, userId },
        select: { id: true, date: true, recipeId: true },
      })
      if (log === null) return null

      await tx.mealLog.update({ where: { id: log.id }, data: { rating } })

      // `Recipe.rating` 은 평균이 아니라 **최신값**이다(§7-1(5)) — "지난번엔 별로였는데
      // 이번엔 좋았다"가 최신 판단이기 때문. 그래서 덮어쓴다.
      if (log.recipeId !== null) {
        await tx.recipe.updateMany({
          where: { id: log.recipeId, userId },
          data: { rating, ratedAt: rating === null ? null : new Date() },
        })
      }

      const row = await tx.mealLog.findUniqueOrThrow({ where: { id: log.id }, select: MEAL_LOG_SELECT })
      // `@db.Date` 는 `Date` 로 나온다. **문자열로 되돌릴 때 반드시 `fromDbDate`** 를
      // 거친다 — 서버 TZ 가 KST 라 `toISOString()` 을 쓰면 하루 밀린다(Phase 1 실측).
      return { row, date: fromDbDate(log.date) }
    })

    if (outcome === null) return fail(404, '기록을 찾을 수 없습니다')

    // 다른 식사 변경과 같은 `MealMutationDto` 봉투 — 화면이 이 경로만 다르게 처리하지
    // 않도록 그날 합계까지 함께 돌려준다.
    const day = await getDaySummary(userId, outcome.date)
    return ok({ log: toMealLogDto(outcome.row), day }, rating === null ? '평가를 지웠습니다' : '평가를 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals/:id/rating] PUT failed', e)
    return fail(500, '평가를 저장하지 못했습니다')
  }
}
