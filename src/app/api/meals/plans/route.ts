import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import {
  InvalidInputError,
  assertDateString,
  assertRange,
  dbDateRange,
  todayKst,
  toDbDate,
} from '@/lib/dates'
import {
  MEAL_PLAN_SELECT,
  MEAL_SLOT_ORDER,
  getDaySummary,
  parseName,
  parseSlot,
  toMealPlanDto,
} from '@/lib/meals/day'
import { parseCalories } from '@/lib/nutrition/macros'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** GET /api/meals/plans?date= 또는 ?from=&to= — 계획 목록(끼니 순 → order 순). */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const params = new URL(request.url).searchParams
    const from = params.get('from')
    const to = params.get('to')

    let where
    if (from !== null || to !== null) {
      if (from === null || to === null) {
        throw new InvalidInputError('from 과 to 는 함께 보내야 합니다')
      }
      assertRange(from, to)
      where = { userId: session.user.id, date: dbDateRange(from, to) }
    } else {
      const raw = params.get('date')
      const date = raw === null ? todayKst() : assertDateString(raw)
      where = { userId: session.user.id, date: toDbDate(date) }
    }

    const rows = await prisma.mealPlan.findMany({ where, select: MEAL_PLAN_SELECT })
    const plans = rows.map(toMealPlanDto).sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      const slotDiff = MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot]
      return slotDiff !== 0 ? slotDiff : a.order - b.order || a.id.localeCompare(b.id)
    })
    return ok(plans)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals/plans] GET failed', e)
    return fail(500, '식단 계획을 불러오지 못했습니다')
  }
}

/** POST /api/meals/plans — 계획 추가. `recipeId` 또는 `customName` 중 하나는 있어야 한다. */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id

  try {
    let parsed: unknown
    try {
      parsed = await request.json()
    } catch {
      throw new InvalidInputError('JSON 본문을 읽을 수 없습니다')
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InvalidInputError('본문은 JSON 객체여야 합니다')
    }
    const body = parsed as Record<string, unknown>

    const date = assertDateString(body.date)
    const slot = parseSlot(body.slot)
    const recipeId =
      body.recipeId === undefined || body.recipeId === null ? null : String(body.recipeId)
    const customName =
      body.customName === undefined || body.customName === null
        ? null
        : parseName(body.customName, 'customName')
    if (recipeId === null && customName === null) {
      throw new InvalidInputError('recipeId 또는 customName 중 하나는 있어야 합니다')
    }
    const calories =
      body.calories === undefined || body.calories === null ? null : parseCalories(body.calories)

    if (recipeId !== null) {
      const recipe = await prisma.recipe.findFirst({
        where: { id: recipeId, userId },
        select: { id: true },
      })
      if (!recipe) return fail(404, '요청한 레시피를 찾을 수 없습니다')
    }

    const dbDate = toDbDate(date)
    let order: number
    if (body.order === undefined || body.order === null) {
      const last = await prisma.mealPlan.findFirst({
        where: { userId, date: dbDate, slot },
        orderBy: { order: 'desc' },
        select: { order: true },
      })
      order = last === null ? 0 : last.order + 1
    } else {
      if (typeof body.order !== 'number' || !Number.isInteger(body.order) || body.order < 0) {
        throw new InvalidInputError('order 는 0 이상의 정수여야 합니다')
      }
      order = body.order
    }

    const row = await prisma.mealPlan.create({
      data: { userId, date: dbDate, slot, recipeId, customName, calories, order },
      select: MEAL_PLAN_SELECT,
    })
    return ok({ plan: toMealPlanDto(row), day: await getDaySummary(userId, date) })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals/plans] POST failed', e)
    return fail(500, '식단 계획을 저장하지 못했습니다')
  }
}
