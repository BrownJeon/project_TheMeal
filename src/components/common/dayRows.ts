/**
 * 하루치 응답(`DaySummaryDto`) → 화면이 그리는 **끼니별 줄** 로 푸는 곳.
 *
 * **홈과 달력이 이 함수 하나를 함께 쓴다.** 두 화면이 각자 계획·기록을 짝지으면 같은
 * 날이 화면마다 다르게 보인다(데모에서 홈 910kcal / 달력 1,240kcal 로 실제 발생).
 *
 * 합계는 여기서 **절대 다시 더하지 않는다** — `eaten`·`remaining`·`plannedCalories` 는
 * 서버가 한 번만 계산해 내려주는 값이고, 화면은 그대로 쓴다.
 */
import {
  MEAL_SLOTS,
  SLOT_LABEL,
  type DaySummaryDto,
  type MealLogDto,
  type MealPlanDto,
  type MealSlot,
} from '@/types/api'

export const SOURCE_LABEL: Record<MealLogDto['source'], string | null> = {
  MANUAL: null,
  PHOTO: '사진',
  RECIPE: '레시피',
  PLAN: '계획',
}

export interface SlotRow {
  key: string
  slot: MealSlot
  /** 기록이 있으면 = 먹은 것. 없으면 계획만 있는 줄이다. */
  log: MealLogDto | null
  plan: MealPlanDto | null
  name: string
  /** 먹었으면 기록 칼로리, 아니면 계획 칼로리(`예정` 으로 구분해 보여준다) */
  calories: number
  eaten: boolean
  sourceLabel: string | null
}

export interface SlotGroup {
  slot: MealSlot
  label: string
  rows: SlotRow[]
}

function planName(plan: MealPlanDto): string {
  const custom = plan.customName?.trim()
  if (custom) return custom
  return plan.recipeId ? '레시피' : '계획'
}

function rowFrom(slot: MealSlot, log: MealLogDto | null, plan: MealPlanDto | null): SlotRow {
  return {
    key: log ? `log:${log.id}` : `plan:${plan!.id}`,
    slot,
    log,
    plan,
    name: log ? log.name : planName(plan!),
    calories: log ? log.calories : (plan?.calories ?? 0),
    eaten: log !== null,
    sourceLabel: log ? SOURCE_LABEL[log.source] : null,
  }
}

/**
 * 끼니 순서(아침·점심·저녁·간식)대로 묶는다. 한 끼니에 여러 줄이 있을 수 있다
 * (계획 두 개, 계획에 없던 간식 등) — 데모는 끼니당 한 줄이지만 데이터가 그렇게만
 * 들어온다는 보장이 없어 목록으로 다룬다.
 */
export function buildSlotGroups(day: DaySummaryDto): SlotGroup[] {
  return MEAL_SLOTS.map((slot) => {
    const plans = day.plans.filter((p) => p.slot === slot).sort((a, b) => a.order - b.order)
    const logs = day.logs.filter((l) => l.slot === slot)

    const takenLogIds = new Set<string>()
    const rows: SlotRow[] = []

    for (const plan of plans) {
      const log = logs.find((l) => l.mealPlanId === plan.id && !takenLogIds.has(l.id)) ?? null
      if (log) takenLogIds.add(log.id)
      rows.push(rowFrom(slot, log, plan))
    }

    for (const log of logs) {
      if (takenLogIds.has(log.id)) continue
      rows.push(rowFrom(slot, log, null))
    }

    return { slot, label: SLOT_LABEL[slot], rows }
  })
}

/** 홈은 비어 있는 끼니를 건너뛴다(데모 S1) — 달력만 `추가` 자리를 남긴다. */
export function nonEmptyGroups(groups: SlotGroup[]): SlotGroup[] {
  return groups.filter((g) => g.rows.length > 0)
}
