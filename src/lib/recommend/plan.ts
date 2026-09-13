/**
 * 식단 계획표 — 기간 클램프·초안 정규화·일괄 저장 입력 검증(설계안 §7-4 (4)).
 *
 * 순수 함수만 둔다(DB 조회 없음). 실제 저장은 `lib/recommend/bulk.ts` 가 한다.
 *
 * ⚠️ **서버 전용 모듈**(`meals/day.ts` 를 거쳐 `@/lib/db` 가 딸려 온다). 화면은 `@/types/api` 만 쓴다.
 *
 * ── 기간은 **서버가** 자른다 ────────────────────────────────────────────────
 * 클라이언트가 보낸 `endDate` 를 믿으면 `2026-01-01 ~ 2030-12-31` 한 방으로 LLM 예산과
 * DB 를 동시에 태울 수 있다. 14일은 설계안이 정한 수이고, 잘렸다는 사실을 응답에 실어
 * 화면이 "14일로 줄였습니다"라고 말할 수 있게 한다(조용히 자르면 사용자는 자기가 고른
 * 기간이 저장된 줄 안다).
 */
import type { MealSlot, RecommendPlanCellDto, RecommendPlanDto } from '@/types/api'
import {
  InvalidInputError,
  addDays,
  assertDateString,
  compareDateStrings,
  countDays,
  eachDateInRange,
} from '@/lib/dates'
import { MEAL_SLOTS } from '@/types/api'
import { MEAL_NAME_MAX, MEAL_SLOT_ORDER, parseSlot } from '@/lib/meals/day'
import { PLAN_MAX_DAYS } from '@/lib/ai/prompts/mealPlan'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { MAX_CALORIES } from '@/lib/nutrition/macros'

export { PLAN_MAX_DAYS }

/** 한 번에 저장할 수 있는 셀 수 상한 = 14일 × 4끼니 + 여유. */
export const BULK_CELLS_MAX = 60

export interface PlanRange {
  startDate: string
  endDate: string
  dayCount: number
  /** 클라이언트가 보낸 종료일이 잘렸는가. */
  clamped: boolean
}

/** `startDate` 포함 최대 `PLAN_MAX_DAYS` 일. 시작일이 종료일보다 늦으면 400. */
export function clampPlanRange(startRaw: unknown, endRaw: unknown): PlanRange {
  const startDate = assertDateString(startRaw, 'startDate')
  const requestedEnd = assertDateString(endRaw, 'endDate')
  if (compareDateStrings(startDate, requestedEnd) > 0) {
    throw new InvalidInputError('startDate 는 endDate 보다 늦을 수 없습니다')
  }
  const maxEnd = addDays(startDate, PLAN_MAX_DAYS - 1)
  const clamped = compareDateStrings(requestedEnd, maxEnd) > 0
  const endDate = clamped ? maxEnd : requestedEnd
  return { startDate, endDate, dayCount: countDays(startDate, endDate), clamped }
}

/**
 * 끼니 선택. **빈 배열은 400** 이다(§7-4 (4) 계약) — 열이 하나도 없는 표는 만들 수 없고,
 * 빈 배열을 "전체"로 해석하면 사용자가 모든 열을 끈 것과 구분되지 않는다.
 */
export function parseSlots(value: unknown): MealSlot[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new InvalidInputError('끼니를 하나 이상 선택하세요')
  }
  if (value.length > MEAL_SLOTS.length) {
    throw new InvalidInputError('끼니 선택이 올바르지 않습니다')
  }
  const out: MealSlot[] = []
  for (const raw of value) {
    const slot = parseSlot(raw)
    if (!out.includes(slot)) out.push(slot)
  }
  return out.sort((a, b) => MEAL_SLOT_ORDER[a] - MEAL_SLOT_ORDER[b])
}

// ── 초안 정규화 ──────────────────────────────────────────────────────────────

function posInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n <= 0) return null
  return Math.min(n, max)
}

function cellName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, MEAL_NAME_MAX)
}

export interface PlanDraftContext {
  range: PlanRange
  slots: readonly MealSlot[]
  /** 정규화된 레시피 제목 → id. 이름이 맞으면 셀에서 상세로 갈 수 있다. */
  recipeIdByTitle: ReadonlyMap<string, string>
  targetCalories: number | null
}

/**
 * `{ days: [{ dayIndex, cells }] }` → 화면이 그리는 날짜×끼니 표.
 *
 * **모든 날짜를 반드시 한 줄씩 낸다**(모델이 빠뜨린 날도). 표에 구멍이 나면 화면은 그날을
 * 아예 못 그리고, 사용자는 "왜 수요일이 없지?"를 서버 로그 없이는 알 수 없다. 셀이 비는
 * 것은 정상이다 — 셀 교체·비우기가 이미 있는 기능이다.
 *
 * 요청하지 않은 끼니, 범위 밖 `dayIndex`, 같은 날 같은 끼니 중복은 **조용히 버린다.**
 * 표 한 칸 때문에 30초짜리 호출을 다시 돌 값어치가 없다(`mealPlanExtraCheck` 주석).
 */
export function normalizePlanDraft(raw: unknown, ctx: PlanDraftContext): RecommendPlanDto {
  const dates = eachDateInRange(ctx.range.startDate, ctx.range.endDate)
  const allowedSlots = new Set<MealSlot>(ctx.slots)

  const byIndex = new Map<number, Record<string, unknown>>()
  const rawDays = (raw as { days?: unknown } | null)?.days
  if (Array.isArray(rawDays)) {
    for (const entry of rawDays) {
      if (entry === null || typeof entry !== 'object') continue
      const day = entry as Record<string, unknown>
      const idx = posInt(day.dayIndex, PLAN_MAX_DAYS)
      if (idx === null || idx > dates.length) continue
      // 같은 날이 두 번 오면 **먼저 온 것**을 쓴다(뒤엣것으로 덮으면 앞의 셀이 사라진다).
      if (!byIndex.has(idx)) byIndex.set(idx, day)
    }
  }

  const days = dates.map((date, i) => {
    const day = byIndex.get(i + 1)
    const cells: RecommendPlanCellDto[] = []
    const usedSlots = new Set<MealSlot>()
    const rawCells = day?.cells
    if (Array.isArray(rawCells)) {
      for (const entry of rawCells) {
        if (entry === null || typeof entry !== 'object') continue
        const cell = entry as Record<string, unknown>
        const slot = typeof cell.slot === 'string' && (MEAL_SLOTS as string[]).includes(cell.slot)
          ? (cell.slot as MealSlot)
          : null
        if (slot === null || !allowedSlots.has(slot) || usedSlots.has(slot)) continue
        const name = cellName(cell.name)
        if (name === null) continue
        usedSlots.add(slot)
        cells.push({
          slot,
          name,
          calories: posInt(cell.calories, MAX_CALORIES),
          recipeId: ctx.recipeIdByTitle.get(normalizeIngredientName(name)) ?? null,
        })
      }
    }
    cells.sort((a, b) => MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot])
    return { date, cells }
  })

  return {
    days,
    targetCalories: ctx.targetCalories,
    startDate: ctx.range.startDate,
    endDate: ctx.range.endDate,
    clamped: ctx.range.clamped,
  }
}

// ── 일괄 저장 입력 ───────────────────────────────────────────────────────────

export interface ParsedBulkCell {
  date: string
  slot: MealSlot
  recipeId: string | null
  customName: string | null
  calories: number | null
}

/**
 * 저장할 셀 검증.
 *
 * 범위 밖 날짜·선택하지 않은 끼니는 **조용히 버리지 않고 400** 이다. 초안 정규화(위)와
 * 반대인 이유: 저장은 사용자가 명시적으로 누른 행위라, 보낸 것 중 일부만 저장되고 아무 말도
 * 없으면 "저장했는데 사라진 칸"이 된다. 여기서 막으면 화면이 무엇을 잘못 보냈는지 안다.
 */
export function parseBulkCells(
  value: unknown,
  ctx: { range: PlanRange; slots: readonly MealSlot[] },
): ParsedBulkCell[] {
  if (!Array.isArray(value)) throw new InvalidInputError('cells 는 배열이어야 합니다')
  if (value.length > BULK_CELLS_MAX) {
    throw new InvalidInputError(`한 번에 저장할 수 있는 계획은 ${BULK_CELLS_MAX}칸까지입니다`)
  }
  const allowedSlots = new Set<MealSlot>(ctx.slots)
  const out: ParsedBulkCell[] = []

  for (const raw of value) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvalidInputError('cells 의 항목은 객체여야 합니다')
    }
    const cell = raw as Record<string, unknown>
    const date = assertDateString(cell.date, 'cells[].date')
    if (
      compareDateStrings(date, ctx.range.startDate) < 0 ||
      compareDateStrings(date, ctx.range.endDate) > 0
    ) {
      throw new InvalidInputError(
        `${date} 는 저장 구간(${ctx.range.startDate} ~ ${ctx.range.endDate}) 밖입니다`,
      )
    }
    const slot = parseSlot(cell.slot)
    if (!allowedSlots.has(slot)) {
      throw new InvalidInputError('선택하지 않은 끼니는 저장할 수 없습니다')
    }

    const recipeId =
      cell.recipeId === undefined || cell.recipeId === null || cell.recipeId === ''
        ? null
        : String(cell.recipeId)
    const customName =
      cell.customName === undefined || cell.customName === null ? null : cellName(cell.customName)
    if (recipeId === null && customName === null) {
      throw new InvalidInputError('recipeId 또는 customName 중 하나는 있어야 합니다')
    }

    out.push({
      date,
      slot,
      recipeId,
      customName,
      calories: cell.calories === undefined || cell.calories === null ? null : posInt(cell.calories, MAX_CALORIES),
    })
  }
  return out
}
