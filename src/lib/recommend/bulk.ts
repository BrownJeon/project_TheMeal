/**
 * 식단 계획표 **일괄 저장** — `POST /api/meals/plans/bulk`(설계안 §7-4 (4)).
 *
 * ── 왜 한 방인가 ────────────────────────────────────────────────────────────
 * 셀마다 `POST /api/meals/plans` 를 부르면 14일×4끼니 = **56 요청**이고, 그 중 하나가
 * 실패하면 **반만 저장된 계획표**가 남는다. 사용자는 무엇이 저장됐는지 알 수 없고, 다시
 * 누르면 저장된 것 위에 또 쌓인다.
 *
 * ── 멱등 ────────────────────────────────────────────────────────────────────
 * 한 트랜잭션에서 **그 구간·그 끼니의 기존 계획을 지우고 새로 넣는다.** 같은 초안을 두 번
 * 저장해도 계획이 두 배가 되지 않는다. 선택하지 않은 끼니는 건드리지 않는다 — 아침만
 * 다시 짠 사람의 저녁 계획이 사라지면 안 된다.
 *
 * ── 딱 하나 예외: **이미 먹은 계획은 지우지 않는다** ────────────────────────
 * `eaten:true` 인 계획에는 `MealLog` 가 매달려 있다(`lib/meals/day.updateMealPlan` 의
 * 불변식). 그 계획을 지우면 스키마가 `MealLog.mealPlanId` 를 `SetNull` 로 두므로 기록만
 * 붕 뜨고, 새 계획이 `eaten:false` 로 들어와 **그날 합계가 두 번 세어진다**(먹은 기록 +
 * 예정 칼로리). 그래서 그 날짜·그 끼니는 통째로 건너뛰고 몇 칸을 건너뛰었는지 돌려준다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { MealPlanBulkDto, MealSlot } from '@/types/api'
import { prisma } from '@/lib/db'
import { dbDateRange, fromDbDate, toDbDate } from '@/lib/dates'
import { MEAL_PLAN_SELECT, MEAL_SLOT_ORDER, toMealPlanDto } from '@/lib/meals/day'
import { RecommendError } from '@/lib/recommend/http'
import {
  PLAN_MAX_DAYS,
  clampPlanRange,
  parseBulkCells,
  parseSlots,
  type ParsedBulkCell,
} from '@/lib/recommend/plan'

function cellKey(date: string, slot: MealSlot): string {
  return `${date}|${slot}`
}

/** 남의 레시피를 계획에 걸 수 없다. **하나라도 남의 것이면 전부 거부**한다(부분 저장 금지). */
async function assertRecipesOwned(userId: string, cells: readonly ParsedBulkCell[]): Promise<void> {
  const ids = [...new Set(cells.map((c) => c.recipeId).filter((id): id is string => id !== null))]
  if (ids.length === 0) return
  const found = await prisma.recipe.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true },
  })
  if (found.length !== ids.length) {
    // 404 로 수렴시킨다 — 403 으로 나누면 "그 id 는 존재한다"는 사실이 샌다.
    throw new RecommendError(404, '요청한 레시피를 찾을 수 없습니다')
  }
}

export async function saveMealPlansBulk(
  userId: string,
  body: Record<string, unknown>,
): Promise<{ data: MealPlanBulkDto; message: string }> {
  const range = clampPlanRange(body.startDate, body.endDate)
  const slots = parseSlots(body.slots)
  const cells = parseBulkCells(body.cells, { range, slots })
  await assertRecipesOwned(userId, cells)

  const where = {
    userId,
    date: dbDateRange(range.startDate, range.endDate),
    slot: { in: slots },
  }

  const result = await prisma.$transaction(async (tx) => {
    // ① 이미 먹은 칸을 먼저 알아 둔다 — 지우기 전에 읽어야 무엇을 건너뛸지 안다.
    const eatenRows = await tx.mealPlan.findMany({
      where: { ...where, eaten: true },
      select: { date: true, slot: true },
    })
    const eatenKeys = new Set(eatenRows.map((r) => cellKey(fromDbDate(r.date), r.slot)))

    // ② 그 구간·그 끼니의 **안 먹은** 계획만 비운다.
    const removed = await tx.mealPlan.deleteMany({ where: { ...where, eaten: false } })

    // ③ 새로 넣는다. `order` 는 (날짜, 끼니)마다 0 부터 다시 센다.
    const orderOf = new Map<string, number>()
    let keptEaten = 0
    const data: {
      userId: string
      date: Date
      slot: MealSlot
      recipeId: string | null
      customName: string | null
      calories: number | null
      order: number
    }[] = []
    for (const cell of cells) {
      const key = cellKey(cell.date, cell.slot)
      if (eatenKeys.has(key)) {
        keptEaten += 1
        continue
      }
      const order = orderOf.get(key) ?? 0
      orderOf.set(key, order + 1)
      data.push({
        userId,
        date: toDbDate(cell.date),
        slot: cell.slot,
        recipeId: cell.recipeId,
        customName: cell.customName,
        calories: cell.calories,
        order,
      })
    }
    if (data.length > 0) await tx.mealPlan.createMany({ data })

    const rows = await tx.mealPlan.findMany({ where, select: MEAL_PLAN_SELECT })
    return { removed: removed.count, saved: data.length, keptEaten, rows }
  })

  const plans = result.rows.map(toMealPlanDto).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1
    const slotDiff = MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot]
    return slotDiff !== 0 ? slotDiff : a.order - b.order || a.id.localeCompare(b.id)
  })

  const data: MealPlanBulkDto = {
    startDate: range.startDate,
    endDate: range.endDate,
    saved: result.saved,
    removed: result.removed,
    keptEaten: result.keptEaten,
    plans,
  }

  // 저장 결과를 한 줄로 — **클램프와 건너뛴 칸은 반드시 말한다.** 조용히 처리하면
  // 사용자는 자기가 고른 기간이 저장된 줄 알고, 먹은 끼니가 덮인 줄 안다.
  const parts = [`${data.saved}칸을 저장했습니다.`]
  if (range.clamped) parts.push(`기간은 최대 ${PLAN_MAX_DAYS}일까지라 종료일을 줄였습니다.`)
  if (data.keptEaten > 0) parts.push(`${data.keptEaten}칸은 이미 먹은 끼니라 그대로 두었습니다.`)

  return { data, message: parts.join(' ') }
}
