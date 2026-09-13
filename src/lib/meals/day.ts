/**
 * 하루치 묶음(`DaySummaryDto`) 조립 — **홈과 달력이 이 함수 하나를 공유한다.**
 *
 * 합계는 여기서 **조회 시점에** 계산하고 어디에도 저장하지 않는다. 컬럼에 캐시하면
 * 되돌리는 경로(기록 삭제·먹음 해제·수정)를 하나라도 빠뜨리는 순간 값이 굳는다 —
 * 데모에서 같은 날이 홈 910kcal / 달력 1,240kcal 로 갈렸던 원인이 정확히 이것이다.
 * → `agent-vault/30-Knowledge/decisions/derived-state-not-incremental.md`
 */
import type {
  DaySummaryDto,
  Goal,
  Macros,
  MealItemInput,
  MealLogDto,
  MealPlanDto,
  MealSlot,
  MealSource,
  Sex,
  TargetDto,
} from '@/types/api'
import { MEAL_SLOTS } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError, fromDbDate, toDbDate } from '@/lib/dates'
import { sumMacros } from '@/lib/nutrition/macros'
import { UNIT_MAX } from '@/lib/recipes/dto'
import { DEFAULT_ACTIVITY_LEVEL, computeTarget } from '@/lib/nutrition/target'

/** 끼니 정렬 순서 — 아침·점심·저녁·간식. DB enum 선언 순서에 기대지 않는다. */
export const MEAL_SLOT_ORDER: Readonly<Record<MealSlot, number>> = {
  BREAKFAST: 0,
  LUNCH: 1,
  DINNER: 2,
  SNACK: 3,
}

export const MEAL_SOURCES: readonly MealSource[] = ['MANUAL', 'PHOTO', 'RECIPE', 'PLAN']

export const MEAL_NAME_MAX = 100
export const MEMO_MAX = 500

/**
 * 별점 범위·단위는 **`src/lib/recipes/taxonomy.ts` 하나에서 온다**(§7-1(5)).
 * 여기서 다시 선언하면 "저장할 때 쓰는 상수"와 "목록 필터가 쓰는 상수"가 갈라져,
 * 언젠가 한쪽만 바뀌면 저장은 되는데 필터에 안 걸리는 값이 생긴다(REV-003 Medium-1).
 */
export { RATING_MAX, RATING_MIN, RATING_STEP } from '@/lib/recipes/taxonomy'
// `RATING_MIN` 은 재-export 만 하고 이 파일에서는 쓰지 않는다(0 비교를 상수로 감싸면
// 오히려 읽기 어렵다). 값 import 에서는 빼 둔다.
import { RATING_MAX, RATING_STEP } from '@/lib/recipes/taxonomy'
import { removeStoredFiles } from '@/lib/storage/removeStored'

export function parseSlot(value: unknown): MealSlot {
  if (typeof value !== 'string' || !MEAL_SLOTS.includes(value as MealSlot)) {
    throw new InvalidInputError(`slot 은 ${MEAL_SLOTS.join('·')} 중 하나여야 합니다`)
  }
  return value as MealSlot
}

export function parseSource(value: unknown): MealSource {
  if (typeof value !== 'string' || !MEAL_SOURCES.includes(value as MealSource)) {
    throw new InvalidInputError(`source 는 ${MEAL_SOURCES.join('·')} 중 하나여야 합니다`)
  }
  return value as MealSource
}

export function parseRating(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError('rating 은 숫자이거나 null 이어야 합니다')
  }
  if (value < 0 || value > RATING_MAX) {
    throw new InvalidInputError(`rating 은 0 이상 ${RATING_MAX} 이하여야 합니다`)
  }
  // 0.5 배수 검사 — 부동소수 오차를 피하려 2배해서 정수인지 본다.
  if (!Number.isInteger(value / RATING_STEP)) {
    throw new InvalidInputError(`rating 은 ${RATING_STEP} 단위여야 합니다`)
  }
  return value
}

export function parseName(value: unknown, field = 'name'): string {
  if (typeof value !== 'string') throw new InvalidInputError(`${field} 은 문자열이어야 합니다`)
  const trimmed = value.trim()
  if (trimmed.length === 0) throw new InvalidInputError(`${field} 을 입력하세요`)
  if (trimmed.length > MEAL_NAME_MAX) {
    throw new InvalidInputError(`${field} 은 ${MEAL_NAME_MAX}자 이하여야 합니다`)
  }
  return trimmed
}

export function parseMemo(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidInputError('memo 는 문자열이거나 null 이어야 합니다')
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > MEMO_MAX) {
    throw new InvalidInputError(`memo 는 ${MEMO_MAX}자 이하여야 합니다`)
  }
  return trimmed
}

// ── 행 → DTO ────────────────────────────────────────────────────────────

/** DTO 로 바꿀 때 필요한 최소 컬럼. 라우트도 같은 select 를 써서 모양을 맞춘다. */
export const MEAL_LOG_SELECT = {
  id: true,
  date: true,
  slot: true,
  name: true,
  source: true,
  recipeId: true,
  mealPlanId: true,
  photoPath: true,
  items: true,
  rating: true,
  memo: true,
  loggedAt: true,
  calories: true,
  carbG: true,
  proteinG: true,
  fatG: true,
} as const

export const MEAL_PLAN_SELECT = {
  id: true,
  date: true,
  slot: true,
  recipeId: true,
  customName: true,
  calories: true,
  eaten: true,
  order: true,
} as const

type MealLogRow = {
  id: string
  date: Date
  slot: MealSlot
  name: string
  source: MealSource
  recipeId: string | null
  mealPlanId: string | null
  photoPath: string | null
  /** Prisma `Json?` — 모양이 보장되지 않아 `parseStoredItems` 가 다시 검증한다. */
  items: unknown
  rating: number | null
  memo: string | null
  loggedAt: Date
  calories: number
  carbG: number
  proteinG: number
  fatG: number
}

type MealPlanRow = {
  id: string
  date: Date
  slot: MealSlot
  recipeId: string | null
  customName: string | null
  calories: number | null
  eaten: boolean
  order: number
}

/** 한 기록에 담을 수 있는 항목 수 상한. */
export const MEAL_ITEMS_MAX = 12

/**
 * 항목의 이름·단위 길이 상한.
 *
 * **이 코드베이스는 자유 텍스트마다 예외 없이 상한을 둔다**(`MEAL_NAME_MAX` 100 ·
 * `MEMO_MAX` 500 · `UNIT_MAX` 10 · `INGREDIENT_NAME_MAX` 60). `items[]` 만 그 관행에서
 * 빠져 있었다(REV-007 HIGH-1) — 배열 길이는 막으면서 **개별 필드는 무제한**이라, 인증된
 * 사용자가 항목 하나에 초장문을 넣어 `Json` 컬럼을 부풀릴 수 있었다. 실제 상한이
 * 검증되지 않은 nginx 본문 크기에만 달려 있는 상태였다.
 *
 * 값은 형제 상수를 그대로 따른다 — 항목 이름은 음식 이름이고(`MEAL_NAME_MAX`),
 * 단위는 재료 단위와 같은 것이다(`UNIT_MAX`).
 */
export const ITEM_NAME_MAX = MEAL_NAME_MAX
export const ITEM_UNIT_MAX = UNIT_MAX

/**
 * 저장된 `MealLog.items`(Json) → 계약 타입.
 *
 * **DB 에서 온 값도 믿지 않는다** — `Json` 컬럼이라 스키마가 모양을 보장하지 않고, 예전
 * 버전이 넣어 둔 다른 모양이 섞여 있을 수 있다. 모양이 어긋나면 `null` 로 접는다(화면이
 * 항목 편집을 못 할 뿐, 칼로리 합계는 `MealLog` 본체에 따로 있어 기록은 멀쩡하다).
 */
export function parseStoredItems(raw: unknown): MealItemInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const out: MealItemInput[] = []
  for (const it of raw) {
    if (it === null || typeof it !== 'object' || Array.isArray(it)) return null
    const o = it as Record<string, unknown>
    const per = o.perUnit
    if (typeof o.name !== 'string' || typeof o.unit !== 'string') return null
    // 길이도 **모양의 일부**다 — DB 에서 읽은 값도 여기를 지나야 한다(예전 버전이 넣어 둔
    // 긴 값이 화면으로 새어 나가면 레이아웃이 무너진다).
    if (o.name.length > ITEM_NAME_MAX || o.unit.length > ITEM_UNIT_MAX) return null
    if (typeof o.amount !== 'number' || !Number.isFinite(o.amount)) return null
    if (per === null || typeof per !== 'object' || Array.isArray(per)) return null
    const m = per as Record<string, unknown>
    const nums = ['calories', 'carbG', 'proteinG', 'fatG'] as const
    if (nums.some((k) => typeof m[k] !== 'number' || !Number.isFinite(m[k] as number))) return null
    out.push({
      name: o.name,
      amount: o.amount,
      unit: o.unit,
      perUnit: {
        calories: m.calories as number,
        carbG: m.carbG as number,
        proteinG: m.proteinG as number,
        fatG: m.fatG as number,
      },
    })
  }
  return out
}

/**
 * 요청 본문의 `items` 를 검증한다. **길이 상한이 있는 이유**: 이 값은 `Json` 컬럼에 통째로
 * 들어가므로 상한이 없으면 본문 하나로 행을 무한정 키울 수 있다. 사진 한 장에서 나오는
 * 항목은 비전 쪽 상한(`MAX_IMAGES_PER_CALL` 과 같은 자리)과 맞춰 12 개면 충분하다.
 */
export function parseItemsInput(raw: unknown): MealItemInput[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) throw new InvalidInputError('items 는 배열이어야 합니다')
  if (raw.length > MEAL_ITEMS_MAX) {
    throw new InvalidInputError(`항목은 최대 ${MEAL_ITEMS_MAX}개까지입니다`)
  }
  const parsed = parseStoredItems(raw)
  if (parsed === null) throw new InvalidInputError('items 의 형식이 올바르지 않습니다')
  return parsed
}



/**
 * `items` 에서 **합계 매크로를 다시 계산**한다.
 *
 * 클라이언트가 보낸 `calories` 를 그대로 믿으면 항목 합과 총합이 갈라진다 — 같은 기록을
 * 항목으로 보면 615kcal 인데 합계는 700kcal 인 상태가 저장된다(REV-007 HIGH-2).
 * **항목이 있으면 항목이 진실**이고, 합계는 거기서 나온 파생값이다([[derived-state-not-incremental]]).
 *
 * 반올림은 저장 직전 한 번만 한다 — 항목마다 반올림하면 합이 표시값과 1~2kcal 어긋난다.
 */
export function macrosFromItems(items: readonly MealItemInput[]): Macros {
  let calories = 0
  let carbG = 0
  let proteinG = 0
  let fatG = 0
  for (const it of items) {
    calories += it.perUnit.calories * it.amount
    carbG += it.perUnit.carbG * it.amount
    proteinG += it.perUnit.proteinG * it.amount
    fatG += it.perUnit.fatG * it.amount
  }
  return {
    calories: Math.round(calories),
    carbG: Math.round(carbG * 10) / 10,
    proteinG: Math.round(proteinG * 10) / 10,
    fatG: Math.round(fatG * 10) / 10,
  }
}

export function toMealLogDto(row: MealLogRow): MealLogDto {
  return {
    id: row.id,
    date: fromDbDate(row.date),
    slot: row.slot,
    name: row.name,
    source: row.source,
    recipeId: row.recipeId,
    mealPlanId: row.mealPlanId,
    photoPath: row.photoPath,
    items: parseStoredItems(row.items),
    rating: row.rating,
    memo: row.memo,
    loggedAt: row.loggedAt.toISOString(),
    calories: row.calories,
    carbG: row.carbG,
    proteinG: row.proteinG,
    fatG: row.fatG,
  }
}

export function toMealPlanDto(row: MealPlanRow): MealPlanDto {
  return {
    id: row.id,
    date: fromDbDate(row.date),
    slot: row.slot,
    recipeId: row.recipeId,
    customName: row.customName,
    calories: row.calories,
    eaten: row.eaten,
    order: row.order,
  }
}

function bySlotThen<T extends { slot: MealSlot }>(secondary: (a: T, b: T) => number) {
  return (a: T, b: T): number => {
    const diff = MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot]
    return diff !== 0 ? diff : secondary(a, b)
  }
}

// ── 권장 칼로리 ──────────────────────────────────────────────────────────

export interface ProfileRow {
  heightCm: number | null
  sex: Sex | null
  birthDate: Date | null
  activityLevel: number
  goal: Goal
  calorieOverride: number | null
}

export const PROFILE_SELECT = {
  heightCm: true,
  sex: true,
  birthDate: true,
  activityLevel: true,
  goal: true,
  calorieOverride: true,
} as const

/** 프로필 행이 아직 없는 사용자도 화면이 떠야 한다 — Prisma 기본값과 같은 값으로 채운다. */
export const DEFAULT_PROFILE: ProfileRow = {
  heightCm: null,
  sex: null,
  birthDate: null,
  activityLevel: DEFAULT_ACTIVITY_LEVEL,
  goal: 'KEEP',
  calorieOverride: null,
}

/**
 * 그 날짜에 적용할 체중 — **그 날짜 이전(당일 포함)의 최신 기록**(§7-7).
 *
 * 그런 기록이 하나도 없으면(오늘 처음 재고 과거 달력을 보는 경우) **가장 이른 기록**으로
 * 대신한다. 설계안은 이 경우를 정하지 않았는데, 비워 두면 가입 이전 날짜가 전부
 * `incomplete` 이 되어 달력의 링이 죽는다. 지어낸 수치가 아니라 실제로 잰 체중이므로
 * 값 자체는 사실이다. → Leader 확인 요망.
 */
export async function resolveWeightForDate(userId: string, date: string): Promise<number | null> {
  const onOrBefore = await prisma.bodyLog.findFirst({
    where: { userId, date: { lte: toDbDate(date) } },
    orderBy: { date: 'desc' },
    select: { weightKg: true },
  })
  if (onOrBefore) return onOrBefore.weightKg
  const earliest = await prisma.bodyLog.findFirst({
    where: { userId },
    orderBy: { date: 'asc' },
    select: { weightKg: true },
  })
  return earliest?.weightKg ?? null
}

export function buildTarget(
  date: string,
  profile: ProfileRow | null,
  weightKg: number | null,
): TargetDto {
  const p = profile ?? DEFAULT_PROFILE
  return computeTarget({
    date,
    sex: p.sex,
    heightCm: p.heightCm,
    birthDate: p.birthDate === null ? null : fromDbDate(p.birthDate),
    activityLevel: p.activityLevel,
    goal: p.goal,
    calorieOverride: p.calorieOverride,
    weightKg,
  })
}

/**
 * 그 날짜의 권장 칼로리. 프로필 화면(`GET /api/profile/target`)과 홈·달력이 **같은 함수**를
 * 쓴다 — 공식이 두 곳에 생기면 조용히 갈라진다.
 */
export async function resolveTargetForDate(userId: string, date: string): Promise<TargetDto> {
  const [profile, weightKg] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: PROFILE_SELECT }),
    resolveWeightForDate(userId, date),
  ])
  return buildTarget(date, profile, weightKg)
}

// ── 하루치 묶음 ──────────────────────────────────────────────────────────

export async function getDaySummary(userId: string, date: string): Promise<DaySummaryDto> {
  const dbDate = toDbDate(date)
  const [profile, weightKg, logRows, planRows] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: PROFILE_SELECT }),
    resolveWeightForDate(userId, date),
    prisma.mealLog.findMany({ where: { userId, date: dbDate }, select: MEAL_LOG_SELECT }),
    prisma.mealPlan.findMany({ where: { userId, date: dbDate }, select: MEAL_PLAN_SELECT }),
  ])

  const logs = (logRows as MealLogRow[])
    .map(toMealLogDto)
    .sort(bySlotThen((a, b) => a.loggedAt.localeCompare(b.loggedAt)))
  const plans = (planRows as MealPlanRow[])
    .map(toMealPlanDto)
    .sort(bySlotThen((a, b) => a.order - b.order || a.id.localeCompare(b.id)))

  const target = buildTarget(date, profile, weightKg)
  const eaten = sumMacros(logs)
  // 먹은 계획의 칼로리는 이미 `eaten` 안에 있다(체크 시 MealLog 가 생기므로).
  // 여기서 또 더하면 같은 끼니를 두 번 세게 된다.
  const plannedCalories = plans
    .filter((plan) => !plan.eaten)
    .reduce((sum, plan) => sum + (plan.calories ?? 0), 0)

  return {
    date,
    target,
    eaten,
    plannedCalories,
    remaining: target.target - eaten.calories,
    logs,
    plans,
  }
}

// ── 기록·계획 변경 ───────────────────────────────────────────────────────
//
// 라우트가 아니라 여기 두는 이유: 아래 두 함수가 지키는 불변식
// (`plan.eaten === true` ⇔ `mealPlanId = plan.id` 인 `MealLog` 가 **정확히 하나**)은
// 세 경로(계획 토글·기록 삭제·기록의 먹음 해제)가 **함께** 지켜야 성립한다.
// HTTP 컨텍스트 없이 호출·검증할 수 있어야 왕복·멱등을 테스트로 고정할 수 있다.

/** 계획에 이름이 없고 레시피도 없을 때 기록에 남길 이름. */
export const FALLBACK_LOG_NAME = '계획한 끼니'

type RecipeSeed = {
  title: string
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
} | null

/**
 * 계획 → 기록으로 옮길 값.
 *
 * 계획이 자체 칼로리를 들고 있고 그 값이 레시피와 다르면 **탄단지를 비율로 늘려 잡지
 * 않는다** — 모르는 값을 지어내는 대신 0으로 두고 사용자가 기록 수정 시트(S11c)에서
 * 채운다(구현 인계 3번 "모르면 지어내지 않는다").
 */
export function buildLogSeed(
  plan: { customName: string | null; calories: number | null },
  recipe: RecipeSeed,
): { name: string; calories: number; carbG: number; proteinG: number; fatG: number } {
  const name = plan.customName ?? recipe?.title ?? FALLBACK_LOG_NAME
  if (plan.calories === null) {
    return {
      name,
      calories: recipe?.calories ?? 0,
      carbG: recipe?.carbG ?? 0,
      proteinG: recipe?.proteinG ?? 0,
      fatG: recipe?.fatG ?? 0,
    }
  }
  const sameAsRecipe = recipe !== null && recipe.calories === plan.calories
  return {
    name,
    calories: plan.calories,
    carbG: sameAsRecipe ? (recipe.carbG ?? 0) : 0,
    proteinG: sameAsRecipe ? (recipe.proteinG ?? 0) : 0,
    fatG: sameAsRecipe ? (recipe.fatG ?? 0) : 0,
  }
}

/**
 * 기록 삭제 — 그 기록을 낳은 계획의 체크도 함께 푼다.
 *
 * 불변식이 깨지면 체크는 켜져 있는데 합계에는 안 잡히는 상태가 되고, 다시 켜도
 * 이미 `eaten=true` 라 아무 일도 일어나지 않는다. 남의 기록이면 `null`(라우트가 404).
 */
export async function deleteMealLog(
  userId: string,
  logId: string,
): Promise<{ date: string } | null> {
  const result = await prisma.$transaction(async (tx) => {
    const log = await tx.mealLog.findFirst({
      where: { id: logId, userId },
      select: { id: true, date: true, mealPlanId: true, photoPath: true },
    })
    if (!log) return null
    await tx.mealLog.delete({ where: { id: log.id } })
    if (log.mealPlanId !== null) {
      await tx.mealPlan.updateMany({ where: { id: log.mealPlanId, userId }, data: { eaten: false } })
    }
    return { date: fromDbDate(log.date), photoPath: log.photoPath }
  })
  if (result === null) return null

  // **사진도 함께 지운다** — `deleteRecipe` 가 영상·썸네일에 대해 하는 것과 같은 이유다:
  // 행만 지우면 **아무도 참조하지 않는 파일이 디스크에만 쌓인다**(사진 한 장이 최대 12MB).
  // 2026-09-13 실측으로 확인한 구멍이다 — 기록을 지웠는데 파일은 그대로 남아 있었다.
  //
  // ⚠️ **트랜잭션 밖에서** 지운다. 안에서 지우면 뒤늦은 롤백에 파일만 사라져 되돌릴 수 없다.
  // ⚠️ **다른 기록이 같은 사진을 쓰면 건드리지 않는다.** 같은 추정에서 두 번 저장하면
  //    두 기록이 한 파일을 가리킬 수 있고, 그때 지우면 **남은 기록의 사진이 깨진다.**
  if (result.photoPath !== null) {
    const stillUsed = await prisma.mealLog.count({ where: { userId, photoPath: result.photoPath } })
    if (stillUsed === 0) await removeStoredFiles([result.photoPath])
  }
  return { date: result.date }
}

export interface MealPlanPatch {
  slot?: MealSlot
  customName?: string | null
  calories?: number | null
  order?: number
}

/**
 * 계획 수정 + **먹음 토글**(§7-5).
 *
 * - 켜기: `eaten:false → true` **조건부 UPDATE 한 방**으로 전이를 선점한 요청만 기록을
 *   만든다. "조회해 보고 없으면 만든다"로 나누면 동시 요청 두 개가 각각 0건을 보고
 *   기록을 둘 만든다(REPEATABLE READ 스냅샷은 다른 트랜잭션의 INSERT 를 안 보여준다).
 *   이미 켜져 있으면 아무것도 만들지 않는다 — **두 번 켜도 기록은 하나**다.
 * - 끄기: 그 계획에서 만들어진 기록만(`mealPlanId`) 지운다. 사용자가 직접 남긴 기록은
 *   `mealPlanId` 가 없으므로 영향받지 않는다.
 *
 * 소유자가 아니면 `null` — 라우트가 404 로 바꿔 존재 자체를 흘리지 않는다.
 */
export async function updateMealPlan(
  userId: string,
  planId: string,
  patch: MealPlanPatch,
  eaten?: boolean,
): Promise<{ plan: MealPlanDto; date: string } | null> {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.mealPlan.findFirst({
      where: { id: planId, userId },
      select: {
        ...MEAL_PLAN_SELECT,
        recipe: { select: { title: true, calories: true, carbG: true, proteinG: true, fatG: true } },
      },
    })
    if (!plan) return null

    if (Object.keys(patch).length > 0) {
      const updated = await tx.mealPlan.updateMany({ where: { id: planId, userId }, data: patch })
      if (updated.count === 0) return null
    }

    if (eaten === true) {
      const claimed = await tx.mealPlan.updateMany({
        where: { id: planId, userId, eaten: false },
        data: { eaten: true },
      })
      if (claimed.count === 1) {
        // 전이를 선점했다는 것은 직전 상태가 `eaten:false` 였다는 뜻이고, 그때는 이
        // 계획의 기록이 없어야 한다. deleteMany 는 불변식이 깨졌을 때를 위한 정리다.
        await tx.mealLog.deleteMany({ where: { userId, mealPlanId: planId } })
        await tx.mealLog.create({
          data: {
            userId,
            date: plan.date,
            slot: patch.slot ?? plan.slot,
            source: 'PLAN',
            recipeId: plan.recipeId,
            mealPlanId: plan.id,
            ...buildLogSeed(
              {
                customName: patch.customName !== undefined ? patch.customName : plan.customName,
                calories: patch.calories !== undefined ? patch.calories : plan.calories,
              },
              plan.recipe,
            ),
          },
        })
      }
    } else if (eaten === false) {
      await tx.mealPlan.updateMany({ where: { id: planId, userId }, data: { eaten: false } })
      await tx.mealLog.deleteMany({ where: { userId, mealPlanId: planId } })
    }

    const row = await tx.mealPlan.findFirst({
      where: { id: planId, userId },
      select: MEAL_PLAN_SELECT,
    })
    if (!row) return null
    return { plan: toMealPlanDto(row), date: fromDbDate(plan.date) }
  })
}
