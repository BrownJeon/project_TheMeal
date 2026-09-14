/**
 * Prisma 행 ↔ 레시피 DTO, 그리고 입력 검증.
 *
 * 한 파일에 양방향을 두는 이유: 어느 필드가 어떤 범위를 갖는지 한 곳에서 보여야
 * 읽는 쪽과 쓰는 쪽이 갈라지지 않는다(Phase 1 에서 응답 모양이 세 곳 어긋난 교훈).
 *
 * `owned`·`matchedName`·`ownedCount` 는 **여기서 만들지 않는다** — 재고 인덱스를 받아
 * `match.ts` 가 그때그때 센다. 저장 컬럼에 넣지 마라(§7-3).
 */
import type {
  Difficulty,
  Macros,
  RecipeDetailDto,
  RecipeSource,
  RecipeStepDto,
  RecipeSummaryDto,
} from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { MAX_CALORIES, MAX_MACRO_GRAM } from '@/lib/nutrition/macros'
import { summarizeIngredientNutrition } from '@/lib/recipes/nutrition'
import {
  DEFAULT_DIFFICULTY,
  difficultyFrom,
  isCuisine,
  type Cuisine,
} from '@/lib/recipes/taxonomy'
import {
  INGREDIENT_NAME_MAX,
  cleanDisplayName,
  normalizeIngredientName,
} from '@/lib/recipes/normalize'
import {
  annotateIngredients,
  countOwned,
  type IngredientRow,
  type InventoryIndex,
} from '@/lib/recipes/match'

// ── 길이·범위 한계 ──────────────────────────────────────────────────────
// 영양학적 기준이 아니라 오타(`25` 를 `2500` 으로)가 화면·통계를 망가뜨리는 것을 막는 선이다.

export const TITLE_MAX = 200
export const SUMMARY_MAX = 2_000
export const METHOD_MAX = 30
export const TAG_MAX = 30
export const TAGS_MAX_COUNT = 20
export const STEP_TEXT_MAX = 500
export const STEPS_MAX_COUNT = 50
export const INGREDIENTS_MAX_COUNT = 100
export const INGREDIENT_NOTE_MAX = 100
export const UNIT_MAX = 10
export const SERVINGS_MAX = 99
export const COOK_TIME_MAX = 1440
export const AMOUNT_MAX = 100_000
export const STEP_DURATION_MAX = 1440
export const STEP_AT_SEC_MAX = 86_400
/**
 * 재료 영양 출처(§8-1). `NutritionCache.source` 를 자르는 길이와 **같은 80자**다 —
 * 검색 결과를 그대로 재료에 옮겨 담는 경로라 두 숫자가 갈라지면 옮기다 400 이 난다.
 * DB 컬럼은 `VarChar(120)` 으로 더 넓다(좁으면 검증 통과분이 500 이 된다).
 */
export const NUTRITION_SOURCE_MAX = 80
/**
 * **1단위당** 영양의 소수 자릿수. 4자리인 이유는 값이 아주 작을 수 있기 때문이다
 * (밥 1g당 탄수화물 0.3524g). 1자리로 접으면 210g 을 곱하는 순간 10% 넘게 틀어진다
 * (`lib/analysis/photo.ts` 의 `round4` 와 같은 근거).
 */
export const PER_UNIT_DIGITS = 4

// ── 행 → DTO ────────────────────────────────────────────────────────────

/**
 * 목록 한 장에 필요한 최소 컬럼 + **재료의 정규화 이름만**.
 *
 * 재료 전체를 끌고 오지 않는 이유: 목록은 `재료 3/7` 배지만 그리면 되는데 N건의 재료
 * 행을 통째로 실으면 응답이 쓸데없이 커진다. 이 중첩 select 는 Prisma 가
 * `WHERE recipeId IN (...)` **한 방**으로 읽는다 — 레시피 수만큼 쿼리가 늘지 않는다.
 */
export const RECIPE_SUMMARY_SELECT = {
  id: true,
  title: true,
  sourceType: true,
  platform: true,
  thumbPath: true,
  videoPath: true,
  servings: true,
  cookTimeMin: true,
  difficulty: true,
  cuisine: true,
  calories: true,
  nutritionEstimated: true,
  favorite: true,
  rating: true,
  createdAt: true,
  // 사진·영상을 갈아 끼워도 `recipeThumbUrl` 의 주소는 그대로다. 목록도 캐시(`max-age=3600`)를
  // 깨야 하므로 `?v=` 에 실을 값이 필요하다 — **상세만 갖고 있어서 목록이 옛 그림을 계속
  // 보여 주던 자리다**(화면 담당 보고, 2026-09-14).
  updatedAt: true,
  ingredients: { select: { normalizedName: true } },
} as const

export const RECIPE_DETAIL_SELECT = {
  ...RECIPE_SUMMARY_SELECT,
  sourceUrl: true,
  aiFilled: true,
  method: true,
  tags: true,
  carbG: true,
  proteinG: true,
  fatG: true,
  summary: true,
  steps: true,
  ratedAt: true,
  // 사진·영상을 갈아 끼워도 `recipeThumbUrl` 의 주소는 그대로다. 캐시(`max-age=3600`)를
  // 깨려면 화면이 `?v=` 에 실을 값이 필요하다(계약의 `RecipeDetailDto.updatedAt`).
  updatedAt: true,
  ingredients: {
    select: {
      id: true,
      order: true,
      name: true,
      normalizedName: true,
      amount: true,
      unit: true,
      note: true,
      optional: true,
      // **1단위당** 영양(task-014). 목록(`RECIPE_SUMMARY_SELECT`)에는 넣지 않는다 —
      // 목록은 `재료 3/7` 배지만 그리므로 레시피 수만큼 영양 칸을 실어 나를 이유가 없다.
      perUnitCalories: true,
      perUnitCarbG: true,
      perUnitProteinG: true,
      perUnitFatG: true,
      nutritionSource: true,
    },
  },
} as const

/**
 * 계약(`RecipeSummaryDto`) + `hasVideo`.
 *
 * 피드·타일의 재생 배지는 "영상이 있나"만 알면 되는데 계약에는 그 필드가 없다.
 * 파일 경로(`videoPath`)를 목록 응답에 실으면 `DATA_ROOT` 안의 배치가 밖으로 새므로
 * 불리언으로만 알린다. → 계약 보강 보고 항목.
 */
export type RecipeSummary = RecipeSummaryDto & { hasVideo: boolean }

interface SummaryRow {
  id: string
  title: string
  sourceType: RecipeSource
  platform: string | null
  thumbPath: string | null
  videoPath: string | null
  servings: number
  cookTimeMin: number | null
  difficulty: Difficulty
  cuisine: string | null
  calories: number | null
  nutritionEstimated: boolean
  favorite: boolean
  rating: number | null
  createdAt: Date
  /** 목록 썸네일의 `?v=` 용 — 없으면 사진을 바꿔도 캐시된 옛 그림이 남는다. */
  updatedAt: Date
  ingredients: { normalizedName: string }[]
}

interface DetailRow extends Omit<SummaryRow, 'ingredients'> {
  sourceUrl: string | null
  aiFilled: unknown
  method: string | null
  tags: unknown
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  summary: string | null
  steps: unknown
  ratedAt: Date | null
  ingredients: IngredientRow[]
}

export function toRecipeSummary(row: SummaryRow, index: InventoryIndex): RecipeSummary {
  return {
    id: row.id,
    title: row.title,
    sourceType: row.sourceType,
    platform: row.platform,
    hasThumb: row.thumbPath !== null,
    // 목록 썸네일의 캐시를 깬다 — 없으면 사진을 바꿔도 목록이 옛 그림을 계속 보여 준다
    // (상세는 이미 `updatedAt` 으로 깨고 있었고 목록만 빠져 있었다).
    thumbVersion: row.updatedAt.toISOString(),
    servings: row.servings,
    cookTimeMin: row.cookTimeMin,
    difficulty: row.difficulty,
    cuisine: row.cuisine,
    calories: row.calories,
    nutritionEstimated: row.nutritionEstimated,
    favorite: row.favorite,
    rating: row.rating,
    ownedCount: countOwned(index, row.ingredients),
    ingredientCount: row.ingredients.length,
    createdAt: row.createdAt.toISOString(),
    hasVideo: row.videoPath !== null,
  }
}

export function toRecipeDetail(row: DetailRow, index: InventoryIndex): RecipeDetailDto {
  const ingredients = annotateIngredients(index, row.ingredients)
  return {
    id: row.id,
    title: row.title,
    sourceType: row.sourceType,
    platform: row.platform,
    hasThumb: row.thumbPath !== null,
    servings: row.servings,
    cookTimeMin: row.cookTimeMin,
    difficulty: row.difficulty,
    cuisine: row.cuisine,
    calories: row.calories,
    nutritionEstimated: row.nutritionEstimated,
    favorite: row.favorite,
    rating: row.rating,
    ownedCount: ingredients.filter((i) => i.owned).length,
    ingredientCount: ingredients.length,
    createdAt: row.createdAt.toISOString(),
    hasVideo: row.videoPath !== null,
    sourceUrl: row.sourceUrl,
    method: row.method,
    tags: readTags(row.tags),
    carbG: row.carbG,
    proteinG: row.proteinG,
    fatG: row.fatG,
    summary: row.summary,
    steps: readSteps(row.steps),
    ingredients,
    ratedAt: row.ratedAt === null ? null : row.ratedAt.toISOString(),
    aiFilled: readAiFilled(row.aiFilled),
    // **저장된 1인분 값(위 `calories` 등)과 다를 수 있고 그게 정상이다.** 저장값은 사용자가
    // 넣었거나 AI 가 찍은 값이고, 이쪽은 지금 재료에서 파생한 값이다. 서버가 계산해 내려
    // 보내는 이유는 화면이 따로 더하면 두 합계가 갈라지기 때문이다(계약 주석 참고).
    nutritionSummary: summarizeIngredientNutrition(ingredients, row.servings),
    thumbVersion: row.updatedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

// ── AI 초기값 배지(§7-1(4)) ─────────────────────────────────────────────

/**
 * **AI 가 채울 수 있는 필드 목록** — 추천 '오늘 뭐먹지?'의 조건 네 가지다.
 *
 * 왜 이 넷뿐인가: 배지의 목적은 "이 값은 AI 가 찍은 것이니 확인하라"인데, 확인이 **의미
 * 있는 곳은 추천 조건에 쓰이는 값**이다(§7-1(4) 표). 영양 수치는 이미 `nutritionEstimated`
 * 배지가 따로 담당하므로 여기에 또 넣으면 같은 값에 배지가 두 개 붙는다.
 *
 * 화면은 이 목록을 직접 알 필요가 없다 — `RecipeDetailDto.aiFilled` 에 담겨 내려간다.
 */
export const AI_FILLED_FIELDS = ['cuisine', 'difficulty', 'cookTimeMin', 'calories'] as const
export type AiFilledField = (typeof AI_FILLED_FIELDS)[number]

/**
 * DB 의 `aiFilled` JSON 을 읽는다. **저장된 모양을 믿지 않는다** — 목록에 없는 이름이
 * 섞여 들어오면 화면이 존재하지 않는 필드에 배지를 붙이려다 어긋난다. 직접 입력
 * 레시피는 `null`/`[]` 이므로 항상 빈 배열이 된다.
 */
export function readAiFilled(value: unknown): AiFilledField[] {
  if (!Array.isArray(value)) return []
  const known = new Set<string>(AI_FILLED_FIELDS)
  const out: AiFilledField[] = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    if (!known.has(raw)) continue
    if (!out.includes(raw as AiFilledField)) out.push(raw as AiFilledField)
  }
  return out
}

/**
 * DB 의 `tags` JSON 을 읽는다. **저장된 모양을 믿지 않는다** — Phase 3 의 AI 파이프라인이
 * 같은 컬럼에 쓸 예정이고, 한 번이라도 다른 모양이 들어오면 상세 화면 전체가 500 이 된다.
 */
export function readTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
}

export function readSteps(value: unknown): RecipeStepDto[] {
  if (!Array.isArray(value)) return []
  const out: RecipeStepDto[] = []
  for (const raw of value) {
    if (typeof raw === 'string') {
      if (raw.trim().length > 0) out.push({ order: out.length, text: raw.trim() })
      continue
    }
    if (raw === null || typeof raw !== 'object') continue
    const step = raw as Record<string, unknown>
    const text = typeof step.text === 'string' ? step.text.trim() : ''
    if (text.length === 0) continue
    out.push({
      order: out.length,
      text,
      durationMin: typeof step.durationMin === 'number' ? step.durationMin : null,
      atSec: typeof step.atSec === 'number' ? step.atSec : null,
    })
  }
  return out
}

// ── 입력 검증 ───────────────────────────────────────────────────────────

function parseTitle(value: unknown): string {
  if (typeof value !== 'string') throw new InvalidInputError('title 은 문자열이어야 합니다')
  const trimmed = value.trim()
  if (trimmed.length === 0) throw new InvalidInputError('제목을 입력하세요')
  if (trimmed.length > TITLE_MAX) throw new InvalidInputError(`title 은 ${TITLE_MAX}자 이하여야 합니다`)
  return trimmed
}

function parseNullableText(value: unknown, field: string, max: number): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidInputError(`${field} 는 문자열이거나 null 이어야 합니다`)
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > max) throw new InvalidInputError(`${field} 는 ${max}자 이하여야 합니다`)
  return trimmed
}

function parseNullableInt(value: unknown, field: string, max: number): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자이거나 null 이어야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > max) throw new InvalidInputError(`${field} 는 ${max} 이하여야 합니다`)
  return Math.round(value)
}

function parseNullableFloat(value: unknown, field: string, max: number, digits: number): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자이거나 null 이어야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > max) throw new InvalidInputError(`${field} 는 ${max} 이하여야 합니다`)
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function parseServings(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError('servings 는 숫자여야 합니다')
  }
  const rounded = Math.round(value)
  if (rounded < 1 || rounded > SERVINGS_MAX) {
    throw new InvalidInputError(`servings 는 1~${SERVINGS_MAX} 이어야 합니다`)
  }
  return rounded
}

function parseCuisine(value: unknown): Cuisine | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidInputError('cuisine 은 문자열이거나 null 이어야 합니다')
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed === '전체') return null
  if (!isCuisine(trimmed)) {
    // 목록이 두 벌이면 등록한 레시피가 어떤 필터로도 안 걸린다(§7-1(4)) — 조용히
    // 통과시키지 않고 여기서 막는다.
    throw new InvalidInputError('cuisine 값이 올바르지 않습니다')
  }
  return trimmed
}

function parseDifficultyInput(value: unknown): Difficulty {
  const parsed = difficultyFrom(value)
  if (parsed === null) throw new InvalidInputError('difficulty 값이 올바르지 않습니다')
  return parsed
}

export function parseTags(value: unknown): string[] {
  if (value === null) return []
  if (!Array.isArray(value)) throw new InvalidInputError('tags 는 문자열 배열이어야 합니다')
  if (value.length > TAGS_MAX_COUNT) {
    throw new InvalidInputError(`tags 는 ${TAGS_MAX_COUNT}개 이하여야 합니다`)
  }
  const out: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string') throw new InvalidInputError('tags 는 문자열 배열이어야 합니다')
    const trimmed = raw.trim().replace(/^#/, '').trim()
    if (trimmed.length === 0) continue
    if (trimmed.length > TAG_MAX) throw new InvalidInputError(`태그는 ${TAG_MAX}자 이하여야 합니다`)
    if (!out.includes(trimmed)) out.push(trimmed)
  }
  return out
}

/**
 * 조리 단계. **`order` 는 배열 순서로 다시 매긴다** — 클라이언트가 보낸 번호를 믿으면
 * 중복(1,1,2)이나 구멍(1,3)이 그대로 저장되고 상세 화면의 번호가 어긋난다.
 */
export function parseSteps(value: unknown): RecipeStepDto[] {
  if (value === null) return []
  if (!Array.isArray(value)) throw new InvalidInputError('steps 는 배열이어야 합니다')
  if (value.length > STEPS_MAX_COUNT) {
    throw new InvalidInputError(`조리 단계는 ${STEPS_MAX_COUNT}개 이하여야 합니다`)
  }
  const out: RecipeStepDto[] = []
  for (const raw of value) {
    const step: Record<string, unknown> =
      typeof raw === 'string' ? { text: raw } : raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    if (typeof step.text !== 'string') throw new InvalidInputError('조리 단계의 text 는 문자열이어야 합니다')
    const text = step.text.trim()
    if (text.length === 0) continue
    if (text.length > STEP_TEXT_MAX) {
      throw new InvalidInputError(`조리 단계는 ${STEP_TEXT_MAX}자 이하여야 합니다`)
    }
    out.push({
      order: out.length,
      text,
      durationMin:
        step.durationMin === undefined ? null : parseNullableInt(step.durationMin, 'durationMin', STEP_DURATION_MAX),
      atSec: step.atSec === undefined ? null : parseNullableInt(step.atSec, 'atSec', STEP_AT_SEC_MAX),
    })
  }
  return out
}

export interface ParsedIngredient {
  order: number
  name: string
  normalizedName: string
  amount: number | null
  unit: string | null
  note: string | null
  optional: boolean
  /**
   * **1단위당** 값(총량 아님). 안 찾았으면 null — 네 칸은 함께 차거나 함께 빈다.
   *
   * **선택 필드다.** `parseIngredients` 는 항상 채우지만, URL 인제스트(`lib/ingest/runner.ts`)
   * 처럼 AI 초안에서 직접 이 모양을 만드는 호출부는 영양을 모른다 — 그쪽이 없는 칸을
   * 억지로 적게 만들면 "모른다"를 `null` 로 적는 줄만 늘어난다.
   */
  perUnit?: Macros | null
  /** `perUnit` 의 출처(§8-1). `perUnit` 이 없으면 항상 null. */
  nutritionSource?: string | null
}

/**
 * 재료 한 줄의 **1단위당 영양**.
 *
 * **네 칸이 다 있어야 한다.** 하나라도 빠뜨리고 0 으로 채우면 그 재료가 합계에서 "찾음"으로
 * 세어지면서 탄단지에 조용히 0 을 보탠다 — 합계는 낮아지는데 화면의 `6/10개 기준` 은
 * 그대로라 어디서 틀어졌는지 알 수 없다. 그래서 부분 입력은 400 이다.
 *
 * 상한은 레시피 영양칸과 같은 값을 쓰지만 **여기는 1단위당**이다. `1통` 처럼 단위가 클 때
 * 한 줄이 상한 가까이 갈 수 있으므로 상한 자체를 좁히지 않는다 — 합계가 넘치는지는
 * 저장 직전에 따로 본다(`service.ts`).
 */
function parsePerUnit(value: unknown): Macros | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidInputError('perUnit 은 객체여야 합니다')
  }
  const raw = value as Record<string, unknown>
  const read = (key: keyof Macros, max: number): number => {
    const n = raw[key]
    if (n === undefined || n === null) {
      throw new InvalidInputError(
        `perUnit 은 calories·carbG·proteinG·fatG 를 모두 담아야 합니다(빠진 값: ${key})`,
      )
    }
    const parsed = parseNullableFloat(n, `perUnit.${key}`, max, PER_UNIT_DIGITS)
    // `parseNullableFloat` 는 `null` 입력만 null 을 돌려주는데 위에서 이미 걸렀다.
    return parsed as number
  }
  return {
    calories: read('calories', MAX_CALORIES),
    carbG: read('carbG', MAX_MACRO_GRAM),
    proteinG: read('proteinG', MAX_MACRO_GRAM),
    fatG: read('fatG', MAX_MACRO_GRAM),
  }
}

/**
 * 재료 목록.
 *
 * 단위는 **자유 문자열로 받는다.** 화면은 `taxonomy.UNITS` 만 고르게 하지만, Phase 3 의
 * AI 분석은 목록에 없는 단위('스푼'·'쪽')를 내놓을 수 있는데 그걸 400 으로 막으면
 * 분석이 통째로 실패한다. 대신 길이를 제한하고, 재고 매칭은 단위가 아니라
 * **정규화된 이름**으로 하므로 낯선 단위가 매칭을 깨뜨리지는 않는다.
 */
export function parseIngredients(value: unknown): ParsedIngredient[] {
  if (value === null) return []
  if (!Array.isArray(value)) throw new InvalidInputError('ingredients 는 배열이어야 합니다')
  if (value.length > INGREDIENTS_MAX_COUNT) {
    throw new InvalidInputError(`재료는 ${INGREDIENTS_MAX_COUNT}개 이하여야 합니다`)
  }
  const out: ParsedIngredient[] = []
  for (const raw of value) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvalidInputError('재료는 객체여야 합니다')
    }
    const item = raw as Record<string, unknown>
    if (typeof item.name !== 'string') throw new InvalidInputError('재료 이름은 문자열이어야 합니다')
    const name = cleanDisplayName(item.name)
    // 이름이 빈 줄은 **버린다**. 등록 폼이 빈 입력칸을 몇 개 띄워 두는 구조라
    // 400 으로 막으면 사용자가 빈 줄을 지우는 법을 찾아야 한다.
    if (name.length === 0) continue
    if (name.length > INGREDIENT_NAME_MAX) {
      throw new InvalidInputError(`재료 이름은 ${INGREDIENT_NAME_MAX}자 이하여야 합니다`)
    }
    const perUnit = parsePerUnit(item.perUnit)
    out.push({
      order: out.length,
      name,
      normalizedName: normalizeIngredientName(name),
      amount: item.amount === undefined ? null : parseNullableFloat(item.amount, 'amount', AMOUNT_MAX, 3),
      unit: item.unit === undefined ? null : parseNullableText(item.unit, 'unit', UNIT_MAX),
      note: item.note === undefined ? null : parseNullableText(item.note, 'note', INGREDIENT_NOTE_MAX),
      optional: item.optional === true,
      perUnit,
      // 영양 없는 재료에 출처만 남으면 화면이 "출처는 있는데 값이 없는 줄"을 그리게 된다.
      nutritionSource:
        perUnit === null
          ? null
          : item.nutritionSource === undefined
            ? null
            : parseNullableText(item.nutritionSource, 'nutritionSource', NUTRITION_SOURCE_MAX),
    })
  }
  return out
}

/** `Recipe` 테이블에 그대로 쓰는 스칼라 묶음. */
export interface RecipeScalars {
  title: string
  servings: number
  cookTimeMin: number | null
  difficulty: Difficulty
  cuisine: string | null
  method: string | null
  tags: string[]
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  nutritionEstimated: boolean
  summary: string | null
  steps: RecipeStepDto[]
}

export interface ParsedRecipeWrite {
  scalars: Partial<RecipeScalars>
  ingredients: ParsedIngredient[] | undefined
}

/**
 * 본문 → 저장 가능한 값.
 *
 * `mode:'create'` 는 빠진 필드를 기본값으로 채우고, `mode:'patch'` 는 **보낸 키만** 담는다.
 * `ingredients` 가 `undefined` 면 "손대지 않음", 배열이면 **통째로 교체**다 — 부분 갱신을
 * 지원하면 순서·삭제를 클라이언트와 서버가 나눠 갖게 되고 그 둘은 어긋난다.
 */
export function parseRecipeBody(body: Record<string, unknown>, mode: 'create' | 'patch'): ParsedRecipeWrite {
  const scalars: Partial<RecipeScalars> = {}
  const has = (key: string) => body[key] !== undefined

  if (mode === 'create' || has('title')) scalars.title = parseTitle(body.title)

  if (has('servings')) scalars.servings = parseServings(body.servings)
  else if (mode === 'create') scalars.servings = 1

  if (has('cookTimeMin')) scalars.cookTimeMin = parseNullableInt(body.cookTimeMin, 'cookTimeMin', COOK_TIME_MAX)
  else if (mode === 'create') scalars.cookTimeMin = null

  if (has('difficulty')) scalars.difficulty = parseDifficultyInput(body.difficulty)
  else if (mode === 'create') scalars.difficulty = DEFAULT_DIFFICULTY

  if (has('cuisine')) scalars.cuisine = parseCuisine(body.cuisine)
  else if (mode === 'create') scalars.cuisine = null

  if (has('method')) scalars.method = parseNullableText(body.method, 'method', METHOD_MAX)
  else if (mode === 'create') scalars.method = null

  if (has('tags')) scalars.tags = parseTags(body.tags)
  else if (mode === 'create') scalars.tags = []

  if (has('calories')) scalars.calories = parseNullableInt(body.calories, 'calories', MAX_CALORIES)
  else if (mode === 'create') scalars.calories = null

  if (has('carbG')) scalars.carbG = parseNullableFloat(body.carbG, 'carbG', MAX_MACRO_GRAM, 1)
  else if (mode === 'create') scalars.carbG = null

  if (has('proteinG')) scalars.proteinG = parseNullableFloat(body.proteinG, 'proteinG', MAX_MACRO_GRAM, 1)
  else if (mode === 'create') scalars.proteinG = null

  if (has('fatG')) scalars.fatG = parseNullableFloat(body.fatG, 'fatG', MAX_MACRO_GRAM, 1)
  else if (mode === 'create') scalars.fatG = null

  if (has('nutritionEstimated')) {
    if (typeof body.nutritionEstimated !== 'boolean') {
      throw new InvalidInputError('nutritionEstimated 는 true/false 여야 합니다')
    }
    scalars.nutritionEstimated = body.nutritionEstimated
  } else if (mode === 'create') {
    // 직접 입력은 사용자가 적은 값이므로 **추정이 아니다**. Prisma 기본값은 `true` 지만
    // 그 기본값은 URL·AI 경로(Phase 3)를 위한 것이라 여기서 뒤집는다 — 사용자가 손으로
    // 넣은 칼로리에 '추정' 배지가 붙으면 무엇이 추정인지 구분이 사라진다.
    scalars.nutritionEstimated = false
  }

  if (has('summary')) scalars.summary = parseNullableText(body.summary, 'summary', SUMMARY_MAX)
  else if (mode === 'create') scalars.summary = null

  if (has('steps')) scalars.steps = parseSteps(body.steps)
  else if (mode === 'create') scalars.steps = []

  const ingredients = has('ingredients')
    ? parseIngredients(body.ingredients)
    : mode === 'create'
      ? []
      : undefined

  return { scalars, ingredients }
}

/** 본문이 JSON 객체인지 확인하고 꺼낸다 — 라우트 4곳이 같은 검사를 쓴다. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = await request.json()
  } catch {
    throw new InvalidInputError('JSON 본문을 읽을 수 없습니다')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidInputError('본문은 JSON 객체여야 합니다')
  }
  return parsed as Record<string, unknown>
}
