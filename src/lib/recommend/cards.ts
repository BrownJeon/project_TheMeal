/**
 * 추천 카드 정규화·판정 — **라우트가 아니라 여기**(task-010 작업 분담).
 *
 * 세 가지를 한다.
 *  ① LLM 응답(형식만 맞는 값) → 저장 가능한 모양으로 정규화. ajv 는 "형식이 맞다"만
 *     보장한다. 공백뿐인 재료명·중복 요리·목록 밖 단위는 전부 스키마를 통과한다.
 *  ② **보유/부족을 결정적으로 판정**(§7-4 (3), Leader 판단 ②). `lib/recipes/match.ts` 로
 *     다시 센다 — 모델이 "있다"고 말해도 믿지 않는다. 데모·상세·장보기가 같은 함수를 쓰므로
 *     화면마다 배지가 달라지지 않는다.
 *  ③ 조건 **재검사**. 프롬프트에 조건을 적어도 모델은 어긴다(`30분 이내`에 45분짜리를 낸다).
 *     걸러진 만큼 `short` 로 알린다 — 장수를 채우려고 조건 밖 카드를 남기지 않는다.
 *
 * 순수 함수만 둔다(DB 조회도 LLM 호출도 하지 않는다) — 그래야 "지어낸 재료가 섞이면 카드가
 * 0개"를 테스트로 고정할 수 있다. DB·LLM 조립은 `lib/recommend/service.ts` 가 한다.
 *
 * ⚠️ **서버 전용 모듈.** 함수는 순수하지만 재료비 계산(`inventory/cost.ts`)을 거치면서
 *    `@/lib/db` 가 딸려 온다 — 클라이언트 컴포넌트에서 import 하면 PrismaClient 가 브라우저
 *    번들에 들어가려다 빌드가 깨진다. **화면은 `@/types/api` 의 DTO 만 쓴다.**
 */
import { randomBytes } from 'node:crypto'

import type {
  CalorieCondition,
  Cuisine,
  Difficulty,
  RecommendCardDto,
  RecommendIngredientDto,
  RecommendTodayInput,
} from '@/types/api'
import {
  CARD_INGREDIENTS_MAX,
  CARD_STEPS_MAX,
  CARD_SUMMARY_MAX,
  RECOMMEND_COUNT_MAX,
  RECOMMEND_COUNT_MIN,
} from '@/lib/ai/prompts/recommendCards'
import { InvalidInputError } from '@/lib/dates'
import { computeRecipeCost } from '@/lib/inventory/cost'
import {
  matchInventoryRow,
  type InventoryIndex,
} from '@/lib/recipes/match'
import { cleanDisplayName, normalizeIngredientName } from '@/lib/recipes/normalize'
import { AMOUNT_MAX, COOK_TIME_MAX, STEP_TEXT_MAX, TITLE_MAX } from '@/lib/recipes/dto'
import {
  DEFAULT_CUISINE,
  DEFAULT_DIFFICULTY,
  isCuisine,
  isDifficulty,
  isKnownUnit,
} from '@/lib/recipes/taxonomy'
import { MAX_CALORIES } from '@/lib/nutrition/macros'

/** '임박'의 기준(§7-4-2 ④ "D-3 이내"). 냉장고 화면의 임박 칩과 같은 수여야 한다. */
export const EXPIRING_DDAY_MAX = 3

/** `budgetUnder10k` 의 기준(§7-4-5 ① "1만원 이하"). */
export const BUDGET_LIMIT_WON = 10_000

// ── 정규화 ───────────────────────────────────────────────────────────────────

export interface DishIngredient {
  name: string
  normalizedName: string
  amount: number | null
  unit: string | null
}

/** ajv 를 통과한 응답 한 요리 → 판정 가능한 모양. 화면 DTO 가 아니다(재고 대조 전이다). */
export interface NormalizedDish {
  name: string
  cuisine: Cuisine
  difficulty: Difficulty
  cookTimeMin: number | null
  calories: number | null
  summary: string
  ingredients: DishIngredient[]
  steps: string[]
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (trimmed.length === 0) return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

/** **0 과 음수는 "모름"이다** — 0분 조리·0kcal 은 값이 아니라 결측이다(`ingest/analyze` 와 같은 규칙). */
function posInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n <= 0) return null
  return Math.min(n, max)
}

function posNum(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return Math.min(Math.round(value * 1000) / 1000, max)
}

/**
 * `200g` · `2큰술` — 화면이 그대로 찍는 문자열.
 *
 * 수량 없이 단위만 있으면 `null` 이다(`g` 만 적힌 칸은 아무 뜻도 없다). 반대로 단위 없이
 * 수량만 있으면 숫자만 보여 준다(`3` = 세 개라고 읽힌다).
 */
export function formatAmount(amount: number | null, unit: string | null): string | null {
  if (amount === null) return null
  const n = Number(amount.toFixed(2))
  return unit === null ? String(n) : `${n}${unit}`
}

function normalizeDishIngredients(value: unknown): DishIngredient[] {
  if (!Array.isArray(value)) return []
  const out: DishIngredient[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (raw === null || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const name = cleanDisplayName(item.name)
    if (name.length === 0) continue
    const key = normalizeIngredientName(name)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    const rawUnit = text(item.unit, 10)
    out.push({
      name,
      normalizedName: key,
      amount: posNum(item.amount, AMOUNT_MAX),
      // **목록 밖 단위는 버린다.** `스푼` 을 그대로 두면 그 카드만 조용히 재료비에서 빠진다
      // (`ingest/analyze.normalizeIngredients` 와 같은 판단).
      unit: rawUnit !== null && isKnownUnit(rawUnit) ? rawUnit : null,
    })
    if (out.length >= CARD_INGREDIENTS_MAX) break
  }
  return out
}

function normalizeSteps(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const raw of value) {
    const line = text(raw, STEP_TEXT_MAX)
    if (line === null) continue
    out.push(line)
    if (out.length >= CARD_STEPS_MAX) break
  }
  return out
}

/**
 * `{ dishes: [...] }` → 정규화된 요리 목록.
 *
 * **재료가 없는 요리는 버린다** — 보유/부족을 셀 수 없어 카드의 절반이 빈칸이 되고,
 * 냉장고 털기에서는 아예 판정 대상이 아니다.
 * **같은 이름의 요리는 조용히 접는다**(덱에 같은 카드가 두 번 나오는 것을 재시도로 고칠
 * 값어치는 없다 — `recommendCardsExtraCheck` 주석 참고).
 */
export function normalizeDishes(raw: unknown, limit: number = RECOMMEND_COUNT_MAX): NormalizedDish[] {
  const dishes = (raw as { dishes?: unknown } | null)?.dishes
  if (!Array.isArray(dishes)) return []

  const out: NormalizedDish[] = []
  const seen = new Set<string>()
  for (const entry of dishes) {
    if (entry === null || typeof entry !== 'object') continue
    const dish = entry as Record<string, unknown>
    const name = text(dish.name, TITLE_MAX)
    if (name === null) continue
    const key = normalizeIngredientName(name)
    if (key === '' || seen.has(key)) continue

    const ingredients = normalizeDishIngredients(dish.ingredients)
    if (ingredients.length === 0) continue

    seen.add(key)
    out.push({
      name,
      cuisine: isCuisine(dish.cuisine) ? dish.cuisine : DEFAULT_CUISINE,
      difficulty: isDifficulty(dish.difficulty) ? dish.difficulty : DEFAULT_DIFFICULTY,
      cookTimeMin: posInt(dish.cookTimeMin, COOK_TIME_MAX),
      calories: posInt(dish.calories, MAX_CALORIES),
      summary: text(dish.summary, CARD_SUMMARY_MAX) ?? '',
      ingredients,
      steps: normalizeSteps(dish.steps),
    })
    if (out.length >= limit) break
  }
  return out
}

// ── 카드 조립 ────────────────────────────────────────────────────────────────

export interface CardContext {
  /** 사용자의 **전체** 재고 인덱스. 보유/부족과 재료비를 여기서 센다. */
  index: InventoryIndex
  /** 재고 행 id → 남은 일수. 냉장고 털기만 채워 보낸다(그 밖에는 `expiringUsed` 가 빈 배열). */
  ddayByRowId?: ReadonlyMap<string, number | null>
  /** 테스트에서 id 를 고정하기 위한 훅. 운영 경로는 쓰지 않는다. */
  newId?: () => string
}

function defaultId(): string {
  return randomBytes(8).toString('hex')
}

/**
 * 요리 하나 → 화면 카드.
 *
 * `owned` 는 **여기서 다시 센다.** 모델이 뭐라고 했든 상관없다 — 재고 인덱스에 걸리면
 * 보유, 아니면 부족이다. `estimatedCost` 는 `inventory/cost.ts` 가 "아는 만큼만" 낸 값이라
 * 하나라도 모르면 부분값이고, 아무것도 모르면 `null` 이다(`0` 은 "공짜"로 읽힌다).
 */
export function toRecommendCard(dish: NormalizedDish, ctx: CardContext): RecommendCardDto {
  const ingredients: RecommendIngredientDto[] = []
  const expiringUsed: string[] = []
  let ownedCount = 0

  for (const ing of dish.ingredients) {
    const row = matchInventoryRow(ctx.index, ing.normalizedName)
    const owned = row !== null
    if (owned) ownedCount += 1
    if (owned && ctx.ddayByRowId !== undefined && row.id !== undefined) {
      const dday = ctx.ddayByRowId.get(row.id)
      if (dday !== undefined && dday !== null && dday <= EXPIRING_DDAY_MAX && !expiringUsed.includes(row.name)) {
        expiringUsed.push(row.name)
      }
    }
    ingredients.push({ name: ing.name, amount: formatAmount(ing.amount, ing.unit), owned })
  }

  const cost = computeRecipeCost(ctx.index, dish.ingredients)
  return {
    id: (ctx.newId ?? defaultId)(),
    name: dish.name,
    cuisine: dish.cuisine,
    difficulty: dish.difficulty,
    cookTimeMin: dish.cookTimeMin,
    calories: dish.calories,
    summary: dish.summary,
    ingredients,
    steps: dish.steps,
    estimatedCost: cost.total,
    ownedCount,
    missingCount: ingredients.length - ownedCount,
    expiringUsed,
  }
}

// ── '오늘 뭐먹지' 조건 재검사 ────────────────────────────────────────────────

/**
 * 조건 하나라도 어기면 버린다.
 *
 * **모르는 값(null)은 조건을 걸었을 때 탈락**이다. `30분 이내`를 고른 사용자에게 조리
 * 시간을 모르는 카드를 보여 주는 것은 "모르면서 짧다고 하는" 것이다(`inventory/cost.ts`
 * 의 `1만원 이하` 규칙과 같은 판단). 조건을 안 걸었으면 null 도 통과한다.
 */
export function matchesTodayConditions(card: RecommendCardDto, input: RecommendTodayInput): boolean {
  if (input.cuisine !== 'ALL' && card.cuisine !== input.cuisine) return false
  if (input.difficulty !== 'ALL' && card.difficulty !== input.difficulty) return false
  if (input.cookTimeMaxMin !== null) {
    if (card.cookTimeMin === null || card.cookTimeMin > input.cookTimeMaxMin) return false
  }
  if (input.calorie !== null && !matchesCalorie(card.calories, input.calorie)) return false
  if (input.budgetUnder10k) {
    if (card.estimatedCost === null || card.estimatedCost > BUDGET_LIMIT_WON) return false
  }
  return true
}

function matchesCalorie(calories: number | null, cond: CalorieCondition): boolean {
  if (calories === null) return false
  return cond.op === 'lte' ? calories <= cond.v : calories >= cond.v
}

/**
 * '다시 추천' 제외. 프롬프트로도 막지만 모델은 **자주 무시한다** — 같은 카드가 다시
 * 나오면 사용자에게는 '다시 추천' 버튼이 고장 난 것으로 보인다.
 */
export function excludeByName(cards: readonly RecommendCardDto[], excludeNames: readonly string[]): RecommendCardDto[] {
  if (excludeNames.length === 0) return [...cards]
  const blocked = new Set(excludeNames.map((n) => normalizeIngredientName(n)).filter((n) => n !== ''))
  if (blocked.size === 0) return [...cards]
  return cards.filter((c) => !blocked.has(normalizeIngredientName(c.name)))
}

/**
 * 정렬. `preferInventory` 는 **필터가 아니라 정렬**이다(§7-4 (2)) — 부족한 재료가 있는
 * 요리도 나오되 재고를 많이 쓰는 것이 앞에 선다.
 *
 * 조리 시간이 `null` 인 카드는 **뒤로** 보낸다(MySQL 의 NULL-first 문제를 여기서 겪지
 * 않도록 메모리에서 정렬한다 — `inventory/dto.sortInventory` 와 같은 이유).
 */
export function sortTodayCards(cards: readonly RecommendCardDto[], preferInventory: boolean): RecommendCardDto[] {
  const rows = [...cards]
  rows.sort((a, b) => {
    if (preferInventory && b.ownedCount !== a.ownedCount) return b.ownedCount - a.ownedCount
    return byCookTime(a.cookTimeMin, b.cookTimeMin)
  })
  return rows
}

export function byCookTime(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

// ── 입력 검증 ────────────────────────────────────────────────────────────────

/** '다시 추천' 제외 목록 상한. 끝없이 쌓이면 프롬프트가 조건보다 길어진다. */
export const EXCLUDE_MAX = 60

/**
 * `POST /api/recommend/today` 본문 → 조건.
 *
 * **모르는 값을 기본값으로 얼버무리지 않는다** — `cuisine` 이 빠졌으면 `'ALL'` 이지만,
 * `cuisine: '이탈리안'` 처럼 목록 밖 값이 오면 400 이다. 조용히 `'ALL'` 로 바꾸면 사용자는
 * 자기가 고른 조건이 무시된 줄 모른 채 엉뚱한 카드를 받는다.
 */
export function parseTodayInput(body: Record<string, unknown>): RecommendTodayInput {
  const cuisine = body.cuisine
  if (cuisine !== undefined && cuisine !== null && cuisine !== 'ALL' && !isCuisine(cuisine)) {
    throw new InvalidInputError('cuisine 값이 올바르지 않습니다')
  }
  const difficulty = body.difficulty
  if (difficulty !== undefined && difficulty !== null && difficulty !== 'ALL' && !isDifficulty(difficulty)) {
    throw new InvalidInputError('difficulty 값이 올바르지 않습니다')
  }

  let cookTimeMaxMin: number | null = null
  if (body.cookTimeMaxMin !== undefined && body.cookTimeMaxMin !== null) {
    const n = body.cookTimeMaxMin
    if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > COOK_TIME_MAX) {
      throw new InvalidInputError(`cookTimeMaxMin 은 1 이상 ${COOK_TIME_MAX} 이하의 정수여야 합니다`)
    }
    cookTimeMaxMin = n
  }

  let calorie: CalorieCondition | null = null
  if (body.calorie !== undefined && body.calorie !== null) {
    const raw = body.calorie
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvalidInputError('calorie 는 { op, v } 객체여야 합니다')
    }
    const c = raw as Record<string, unknown>
    if (c.op !== 'lte' && c.op !== 'gte') {
      throw new InvalidInputError("calorie.op 는 'lte' 또는 'gte' 여야 합니다")
    }
    if (typeof c.v !== 'number' || !Number.isFinite(c.v) || c.v <= 0 || c.v > MAX_CALORIES) {
      throw new InvalidInputError(`calorie.v 는 1 이상 ${MAX_CALORIES} 이하여야 합니다`)
    }
    calorie = { op: c.op, v: Math.round(c.v) }
  }

  const count = body.count
  if (typeof count !== 'number' || !Number.isInteger(count) || count < RECOMMEND_COUNT_MIN || count > RECOMMEND_COUNT_MAX) {
    throw new InvalidInputError(`count 는 ${RECOMMEND_COUNT_MIN} 이상 ${RECOMMEND_COUNT_MAX} 이하의 정수여야 합니다`)
  }

  const excludeRaw = body.exclude
  if (excludeRaw !== undefined && excludeRaw !== null && !Array.isArray(excludeRaw)) {
    throw new InvalidInputError('exclude 는 배열이어야 합니다')
  }
  const exclude: string[] = []
  for (const raw of (excludeRaw ?? []) as unknown[]) {
    const name = cleanDisplayName(raw)
    if (name.length > 0 && !exclude.includes(name)) exclude.push(name)
    if (exclude.length >= EXCLUDE_MAX) break
  }

  return {
    cuisine: cuisine === undefined || cuisine === null ? 'ALL' : (cuisine as Cuisine | 'ALL'),
    cookTimeMaxMin,
    difficulty: difficulty === undefined || difficulty === null ? 'ALL' : (difficulty as Difficulty | 'ALL'),
    calorie,
    preferInventory: body.preferInventory === true,
    budgetUnder10k: body.budgetUnder10k === true,
    count,
    exclude,
  }
}
