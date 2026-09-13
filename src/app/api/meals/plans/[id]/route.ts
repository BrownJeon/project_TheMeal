import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError, fromDbDate } from '@/lib/dates'
import {
  type MealPlanPatch,
  getDaySummary,
  parseName,
  parseSlot,
  updateMealPlan,
} from '@/lib/meals/day'
import { parseCalories } from '@/lib/nutrition/macros'
import { prisma } from '@/lib/db'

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
 * PATCH /api/meals/plans/:id — 계획 수정 + **먹음 토글**.
 *
 * 토글의 왕복·멱등 보장은 `updateMealPlan`(`src/lib/meals/day.ts`)에 있다 — 같은 불변식을
 * 기록 삭제 경로와 공유해야 해서 라우트가 아니라 도메인 모듈에 뒀다.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id
  const { id } = await context.params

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

    if (body.date !== undefined) throw new InvalidInputError('계획의 날짜는 수정할 수 없습니다')
    if (body.eaten !== undefined && typeof body.eaten !== 'boolean') {
      throw new InvalidInputError('eaten 은 true/false 여야 합니다')
    }

    const patch: MealPlanPatch = {}
    if (body.slot !== undefined) patch.slot = parseSlot(body.slot)
    if (body.customName !== undefined) {
      patch.customName = body.customName === null ? null : parseName(body.customName, 'customName')
    }
    if (body.calories !== undefined) {
      patch.calories = body.calories === null ? null : parseCalories(body.calories)
    }
    if (body.order !== undefined) {
      if (typeof body.order !== 'number' || !Number.isInteger(body.order) || body.order < 0) {
        throw new InvalidInputError('order 는 0 이상의 정수여야 합니다')
      }
      patch.order = body.order
    }

    const result = await updateMealPlan(userId, id, patch, body.eaten as boolean | undefined)
    if (result === null) return fail(404, '계획을 찾을 수 없습니다')

    return ok({ plan: result.plan, day: await getDaySummary(userId, result.date) })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals/plans/:id] PATCH failed', e)
    return fail(500, '계획을 수정하지 못했습니다')
  }
}

/**
 * DELETE /api/meals/plans/:id — 잘못 만든 계획을 지운다.
 *
 * 왜 필요한가: 계획은 만들 수는 있는데 지울 수가 없어, 오타 하나가 그 날짜에 영원히 남았다
 * (Phase 1 QA LOW-4). 설계안 §10 의 API 표에 없던 경로라 **설계 세션에 추가를 요청**해 뒀다.
 *
 * **이미 먹은 기록은 지우지 않는다.** 스키마가 `MealLog.mealPlanId` 를 `onDelete: SetNull` 로
 * 두었으므로 계획만 사라지고 기록은 독립 기록으로 남는다 — "계획을 치웠다고 먹은 사실이
 * 없어지지는 않는다"가 사용자의 기대이고, 그날 합계도 그대로다.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id
  const { id } = await context.params

  // 지우기 **전에** 날짜를 읽어 둔다 — 지운 뒤에는 어느 날의 요약을 만들어야 할지 알 수 없다.
  // 소유자 검사는 삭제 조건에 함께 넣는다(조회 후 삭제로 나누면 그 사이에 바뀔 수 있다).
  const removed = await prisma.$transaction(async (tx) => {
    const plan = await tx.mealPlan.findFirst({
      where: { id, userId },
      select: { date: true },
    })
    if (!plan) return null
    const res = await tx.mealPlan.deleteMany({ where: { id, userId } })
    return res.count === 1 ? plan.date : null
  })

  if (removed === null) return fail(404, '요청한 계획을 찾을 수 없습니다')

  // 다른 변경 API 와 같은 계약으로 그날 요약을 함께 돌려준다 — 화면이 재조회하지 않아도 된다.
  const day = await getDaySummary(userId, fromDbDate(removed))
  return ok({ day }, '계획을 지웠습니다')
}
