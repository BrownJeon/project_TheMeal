/**
 * 추천 3종의 조립 — DB 읽기 + LLM 호출 + 순수 판정 함수 호출(설계안 §7-4).
 *
 * ── 잡이 아니라 **동기 호출**이다(Leader 판단 ①) ────────────────────────────
 * URL 인제스트(1~3분)와 달리 추천은 10~40초라 사용자가 화면에서 기다리는 편이 자연스럽다.
 * 대신 **라우트가 60초를 넘기면 안 된다** — 넘기면 사용자는 우리 안내 대신 nginx 504 를 본다.
 * 그래서 `RECOMMEND_DEADLINE_MS` 라는 **전체 데드라인**을 잡고 시도마다 남은 시간만 준다.
 * `runJsonAnalysis` 의 재시도(1회)가 예산을 두 배로 쓰는 것을 막는 유일한 장치다 —
 * 시도별로 상한을 따로 주면 최악의 경우 2배가 된다.
 *
 * ── 이 모듈이 하지 않는 것 ──────────────────────────────────────────────────
 * 필터링·정렬·검증은 전부 `cards.ts`·`fridge.ts`·`plan.ts` 의 **순수 함수**다. 여기는
 * "무엇을 읽어 어떤 순서로 넘기는가"만 안다 — 그래야 판정을 LLM 없이 테스트할 수 있다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type {
  RecommendCardsDto,
  RecommendFridgeDto,
  RecommendPlanDto,
  RecommendTodayInput,
} from '@/types/api'
import { prisma } from '@/lib/db'
import { fromDbDate } from '@/lib/dates'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import type { LlmMessage } from '@/lib/ai/llmClient'
import { RecommendError, deadlineBudget } from '@/lib/recommend/http'
import {
  RECOMMEND_CARDS_SCHEMA,
  buildRecommendFridgeMessages,
  buildRecommendTodayMessages,
  recommendCardsExtraCheck,
  type FridgeStockLine,
} from '@/lib/ai/prompts/recommendCards'
import {
  MEAL_PLAN_SCHEMA,
  buildMealPlanMessages,
  mealPlanExtraCheck,
} from '@/lib/ai/prompts/mealPlan'
import { dDayOf, today } from '@/lib/inventory/dto'
import { loadInventoryIndex } from '@/lib/recipes/match'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { resolveTargetForDate } from '@/lib/meals/day'
import {
  excludeByName,
  matchesTodayConditions,
  normalizeDishes,
  sortTodayCards,
  toRecommendCard,
} from '@/lib/recommend/cards'
import {
  buildDdayMap,
  buildStockIndex,
  sortFridgeCards,
  verifyDishesAgainstStock,
  type FridgeStockItem,
} from '@/lib/recommend/fridge'
import { clampPlanRange, normalizePlanDraft, parseSlots } from '@/lib/recommend/plan'

/**
 * 냉장고 털기에 요청하는 카드 수.
 *
 * 처음 값은 8 이었고 근거는 *"2차 검증에서 상당수가 버려지므로 넉넉히 부른다"* 였다.
 * **재 보니 그 전제가 틀렸다**(2026-09-13, 재고 5~6종):
 *   · 8장을 요청해도 모델이 실제로 준 것은 **1~3장**이다 — 재료가 몇 개뿐이면 만들 수 있는
 *     요리도 몇 개뿐이라, 숫자를 키워도 없는 요리가 생기지 않는다.
 *   · 그런데 **버려진 카드는 0장**이었다 — 목록 밖 재료를 지어내지 않았다. 즉 넉넉히 부를
 *     이유였던 '버려질 몫'이 실제로는 없었다.
 *
 * 그래서 실제로 나오는 만큼만 부른다. 모자라면 `short:true` 로 사용자에게 말한다 —
 * 없는 요리를 기다리게 하는 것보다 낫다.
 *
 * ⚠️ 처음에 이 값을 줄인 이유로 *"요청 수가 많아 504 가 났다"* 고 적었는데 **그건 오진이었다.**
 * 진짜 원인은 **모델 콜드 스타트**(아래 `http.ts` 주석 참조)였다. 5 로 두는 근거는 위의
 * "8을 불러도 1~3장만 오고 버려지는 것은 0장" 실측 하나뿐이다.
 */
export const FRIDGE_REQUEST_COUNT = 5

/** 프롬프트에 싣는 재고 이름 수 상한. 냉장고가 아무리 커도 예산이 폭주하지 않게 자른다. */
const INVENTORY_HINT_MAX = 80

/** 계획표 프롬프트에 싣는 보유 레시피 제목 수(이름 연결용 사전은 더 넓게 본다). */
const RECIPE_HINT_MAX = 40
const RECIPE_MATCH_MAX = 300

async function runCards(messages: LlmMessage[]): Promise<unknown> {
  const { data } = await runJsonAnalysis<unknown>({
    messages,
    schema: RECOMMEND_CARDS_SCHEMA,
    extraCheck: recommendCardsExtraCheck,
    resolveTimeoutMs: deadlineBudget(),
  })
  return data
}

// ── ① 오늘 뭐먹지 ────────────────────────────────────────────────────────────

export interface RecommendResult<T> {
  data: T
  /** 봉투(`{success,data,message}`)의 `message` — 화면이 그대로 띄운다. 없으면 null. */
  message: string | null
}

export async function recommendToday(
  userId: string,
  input: RecommendTodayInput,
): Promise<RecommendResult<RecommendCardsDto>> {
  const index = await loadInventoryIndex(userId)

  const inventoryNames: string[] = []
  if (input.preferInventory) {
    for (const entry of index.entries) {
      if (!inventoryNames.includes(entry.name)) inventoryNames.push(entry.name)
      if (inventoryNames.length >= INVENTORY_HINT_MAX) break
    }
  }

  const raw = await runCards(
    buildRecommendTodayMessages({
      conditions: {
        cuisine: input.cuisine,
        cookTimeMaxMin: input.cookTimeMaxMin,
        difficulty: input.difficulty,
        calorie: input.calorie,
        preferInventory: input.preferInventory,
        budgetUnder10k: input.budgetUnder10k,
        count: input.count,
      },
      inventoryNames,
      excludeNames: input.exclude,
    }),
  )

  const dishes = normalizeDishes(raw)
  const all = dishes.map((dish) => toRecommendCard(dish, { index }))
  const kept = excludeByName(all, input.exclude).filter((card) => matchesTodayConditions(card, input))
  const cards = sortTodayCards(kept, input.preferInventory).slice(0, input.count)

  if (cards.length < all.length) {
    console.warn(
      `[recommend/today] 조건 재검사에서 ${all.length - cards.length}개 제외(요청 ${input.count}, 남은 ${cards.length})`,
    )
  }

  const short = cards.length < input.count
  return {
    data: { cards, requested: input.count, short },
    message: short ? shortMessage(cards.length, input) : null,
  }
}

/** 왜 적게 나왔는지 한 줄로. 숫자만 주면 사용자는 자기가 뭘 고쳐야 하는지 모른다. */
function shortMessage(found: number, input: RecommendTodayInput): string {
  if (found === 0 && input.budgetUnder10k) {
    return '조건에 맞는 요리를 찾지 못했습니다. 재료비를 알 수 없는 요리는 예산 조건에서 제외되니, 냉장고에 재료 단가를 넣거나 예산 조건을 꺼 보세요.'
  }
  if (found === 0) return '조건에 맞는 요리를 찾지 못했습니다. 조건을 넓혀 다시 시도해 주세요.'
  return `조건에 맞는 요리가 ${found}개뿐입니다. 조건을 넓히거나 '다시 추천'을 눌러 보세요.`
}

// ── ② 냉장고 털기 ────────────────────────────────────────────────────────────

const FRIDGE_STOCK_SELECT = {
  id: true,
  name: true,
  normalizedName: true,
  quantity: true,
  unit: true,
  expiresAt: true,
  unitPrice: true,
} as const

/** 고른 재고를 읽는다. **소유자 조건은 쿼리 안에** 있다 — 남의 재고는 애초에 안 나온다. */
async function loadSelectedStock(userId: string, itemIds: readonly string[]): Promise<FridgeStockItem[]> {
  const rows = await prisma.inventoryItem.findMany({
    where: { userId, id: { in: [...itemIds] } },
    select: FRIDGE_STOCK_SELECT,
  })
  const todayDate = today()
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    normalizedName: row.normalizedName,
    quantity: row.quantity,
    unit: row.unit,
    // Prisma `Decimal` → number. 그대로 두면 곱셈이 `[object Object]` 로 흘러간다.
    unitPrice: row.unitPrice === null ? null : Number(row.unitPrice),
    dday: dDayOf(row.expiresAt === null ? null : fromDbDate(row.expiresAt), todayDate),
  }))
}

export async function recommendFridge(
  userId: string,
  itemIds: readonly string[],
): Promise<RecommendResult<RecommendFridgeDto>> {
  const stock = await loadSelectedStock(userId, itemIds)
  if (stock.length === 0) {
    throw new RecommendError(404, '고른 재료를 찾을 수 없습니다. 냉장고 화면을 새로고침해 주세요.')
  }

  const lines: FridgeStockLine[] = stock.map((it) => ({
    name: it.name,
    amount: `${Number(it.quantity.toFixed(2))}${it.unit}`,
    dday: it.dday,
  }))

  const raw = await runCards(buildRecommendFridgeMessages({ stock: lines, count: FRIDGE_REQUEST_COUNT }))

  // **2차 검증**(§7-4-2 ③) — 고른 재고 밖 재료가 하나라도 있으면 그 요리를 통째로 버린다.
  const allowed = buildStockIndex(stock)
  const { kept, dropped, rejections } = verifyDishesAgainstStock(normalizeDishes(raw), allowed)
  if (dropped > 0) {
    console.warn(
      `[recommend/fridge] 재고 밖 재료로 ${dropped}개 제외 — ` +
        rejections.map((r) => `${r.name}(${r.missing.join(',')})`).join(' / '),
    )
  }

  const ddayByRowId = buildDdayMap(stock)
  const cards = sortFridgeCards(kept.map((dish) => toRecommendCard(dish, { index: allowed, ddayByRowId })))

  return {
    data: {
      cards,
      requested: FRIDGE_REQUEST_COUNT,
      short: cards.length < FRIDGE_REQUEST_COUNT,
      dropped,
    },
    message: fridgeMessage(cards.length, dropped),
  }
}

function fridgeMessage(found: number, dropped: number): string | null {
  if (found === 0) {
    return dropped > 0
      ? `지금 재고만으로 만들 수 있는 요리를 찾지 못했습니다(${dropped}개는 없는 재료를 써서 제외했습니다).`
      : '지금 재고만으로 만들 수 있는 요리를 찾지 못했습니다. 재료를 더 고르거나 장을 본 뒤 다시 시도해 주세요.'
  }
  return dropped > 0 ? `${dropped}개는 재고에 없는 재료를 써서 제외했습니다.` : null
}

// ── ③ 식단 계획표 ────────────────────────────────────────────────────────────

/**
 * 계획표 **초안**. **DB 를 한 줄도 쓰지 않는다**(Leader 판단 ⑤) — 사용자가 셀을 고친 뒤
 * `POST /api/meals/plans/bulk` 를 눌러야 `MealPlan` 이 된다.
 */
export async function recommendPlan(
  userId: string,
  body: { startDate: unknown; endDate: unknown; slots: unknown },
): Promise<RecommendResult<RecommendPlanDto>> {
  const range = clampPlanRange(body.startDate, body.endDate)
  const slots = parseSlots(body.slots)

  const [target, recipes] = await Promise.all([
    resolveTargetForDate(userId, range.startDate),
    prisma.recipe.findMany({
      where: { userId },
      select: { id: true, title: true },
      orderBy: { createdAt: 'desc' },
      take: RECIPE_MATCH_MAX,
    }),
  ])

  const recipeIdByTitle = new Map<string, string>()
  for (const r of recipes) {
    const key = normalizeIngredientName(r.title)
    // 같은 제목이 둘이면 **최근 것**을 쓴다(`orderBy` 가 내림차순이므로 먼저 온 것).
    if (key !== '' && !recipeIdByTitle.has(key)) recipeIdByTitle.set(key, r.id)
  }

  const targetCalories = target.incomplete ? null : target.target

  const { data: raw } = await runJsonAnalysis<unknown>({
    messages: buildMealPlanMessages({
      dayCount: range.dayCount,
      slots,
      targetCalories,
      recipeTitles: recipes.slice(0, RECIPE_HINT_MAX).map((r) => r.title),
    }),
    schema: MEAL_PLAN_SCHEMA,
    extraCheck: mealPlanExtraCheck,
    resolveTimeoutMs: deadlineBudget(),
  })

  const dto = normalizePlanDraft(raw, { range, slots, recipeIdByTitle, targetCalories })
  const filled = dto.days.reduce((n, d) => n + d.cells.length, 0)
  const wanted = range.dayCount * slots.length

  const notes: string[] = []
  if (range.clamped) notes.push(`기간이 최대 ${range.dayCount}일로 조정됐습니다.`)
  if (filled < wanted) notes.push(`${wanted - filled}칸은 채우지 못했습니다 — 직접 채워 주세요.`)

  return { data: dto, message: notes.length > 0 ? notes.join(' ') : null }
}
