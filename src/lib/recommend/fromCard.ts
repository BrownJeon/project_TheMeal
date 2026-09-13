/**
 * 추천 카드 → `Recipe` 저장(설계안 §7-4-5 ④, `POST /api/recipes/from-card`).
 *
 * ── 카드는 클라이언트가 보낸 값이다 ─────────────────────────────────────────
 * 우리 LLM 이 만들었지만 **화면을 왕복해서 돌아온다** — 그 사이 무엇이든 될 수 있다.
 * 그래서 저장 직전에 다시 검증하고(`parseCardInput`), 프롬프트에는 `sealUntrusted` 로
 * 봉인해 넣는다. "우리가 방금 준 값"이라는 이유로 검증을 건너뛰면 그게 곧 구멍이다.
 *
 * ── 분류 4종은 **카드 값이 이긴다** ────────────────────────────────────────
 * 사용자는 `15분 · 초간단 · 520kcal` 을 보고 그 카드를 골랐다. 전체 레시피를 만들면서
 * 모델이 `40분`으로 바꿔 버리면 고른 이유가 사라진다. 그래서 cuisine·difficulty·
 * cookTimeMin·calories 는 모델 출력을 버리고 카드 값을 쓰고, 그 네 개에 `aiFilled` 배지를
 * 달아 사용자가 저장 후 고칠 수 있게 한다(Phase 3 이 쓰는 그 배지).
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { Difficulty, RecipeDetailDto } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import {
  RECIPE_DRAFT_SCHEMA,
  recipeDraftExtraCheck,
} from '@/lib/ai/prompts/recipeFromMedia'
import { buildRecipeFromCardMessages } from '@/lib/ai/prompts/recipeFromCard'
import { normalizeDraft } from '@/lib/ingest/analyze'
import { createRecipeFromDraft } from '@/lib/recipes/service'
import { cleanDisplayName, normalizeIngredientName } from '@/lib/recipes/normalize'
import { AI_FILLED_FIELDS, COOK_TIME_MAX, TITLE_MAX } from '@/lib/recipes/dto'
import {
  DEFAULT_CUISINE,
  DEFAULT_DIFFICULTY,
  isCuisine,
  isDifficulty,
} from '@/lib/recipes/taxonomy'
import { MAX_CALORIES } from '@/lib/nutrition/macros'
import { CARD_INGREDIENTS_MAX, CARD_STEPS_MAX, CARD_SUMMARY_MAX } from '@/lib/ai/prompts/recommendCards'
import { deadlineBudget } from '@/lib/recommend/http'

/** 검증을 통과한 카드. 화면 DTO 와 달리 **서버가 믿는 값**이다. */
export interface TrustedCard {
  name: string
  cuisine: string
  difficulty: Difficulty
  cookTimeMin: number | null
  calories: number | null
  summary: string
  /** `닭가슴살 200g` 처럼 프롬프트에 그대로 들어가는 줄. */
  ingredientLines: string[]
  stepLines: string[]
}

function posInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n <= 0) return null
  return Math.min(n, max)
}

function line(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, max)
}

/**
 * `{ card }` 본문 검증.
 *
 * 이름과 재료가 없으면 400 이다 — 그 둘이 없는 카드로 만든 레시피는 제목만 있는 빈 껍데기고,
 * 사용자는 목록에서 그것을 보고 무엇인지 알 수 없다.
 */
export function parseCardInput(body: Record<string, unknown>): TrustedCard {
  const raw = body.card
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InvalidInputError('card 는 객체여야 합니다')
  }
  const card = raw as Record<string, unknown>

  const name = line(card.name, TITLE_MAX)
  if (name === null) throw new InvalidInputError('카드에 요리 이름이 없습니다')

  const ingredientLines: string[] = []
  if (Array.isArray(card.ingredients)) {
    for (const entry of card.ingredients) {
      if (entry === null || typeof entry !== 'object') continue
      const ing = entry as Record<string, unknown>
      const ingName = cleanDisplayName(ing.name)
      if (ingName.length === 0) continue
      const amount = line(ing.amount, 30)
      ingredientLines.push(amount === null ? ingName : `${ingName} ${amount}`)
      if (ingredientLines.length >= CARD_INGREDIENTS_MAX) break
    }
  }
  if (ingredientLines.length === 0) throw new InvalidInputError('카드에 재료가 없습니다')

  const stepLines: string[] = []
  if (Array.isArray(card.steps)) {
    for (const entry of card.steps) {
      const step = line(entry, 500)
      if (step === null) continue
      stepLines.push(step)
      if (stepLines.length >= CARD_STEPS_MAX) break
    }
  }

  return {
    name,
    cuisine: isCuisine(card.cuisine) ? card.cuisine : DEFAULT_CUISINE,
    difficulty: isDifficulty(card.difficulty) ? card.difficulty : DEFAULT_DIFFICULTY,
    cookTimeMin: posInt(card.cookTimeMin, COOK_TIME_MAX),
    calories: posInt(card.calories, MAX_CALORIES),
    summary: line(card.summary, CARD_SUMMARY_MAX) ?? '',
    ingredientLines,
    stepLines,
  }
}

/**
 * 카드 → 전체 레시피 → 저장.
 *
 * `sourceType` 은 `AI` 다(클라이언트가 고르지 못한다 — 직접 쓴 레시피에 'Instagram' 배지가
 * 붙는 사고를 막는 `POST /api/recipes` 와 같은 규칙). 영상·썸네일이 없으므로 파일 경로는
 * 전부 null 이고, 영양 수치는 LLM 추정이라 `nutritionEstimated` 는 기본값(true)을 쓴다.
 */
export async function createRecipeFromCard(userId: string, card: TrustedCard): Promise<RecipeDetailDto> {
  const { data } = await runJsonAnalysis<unknown>({
    messages: buildRecipeFromCardMessages(card),
    schema: RECIPE_DRAFT_SCHEMA,
    extraCheck: recipeDraftExtraCheck,
    // 추천과 같은 데드라인을 쓴다 — 등록도 사용자가 화면에서 기다리는 동기 경로다.
    resolveTimeoutMs: deadlineBudget(),
  })

  const draft = normalizeDraft(data)
  const n = draft.nutritionPerServing

  return createRecipeFromDraft(userId, {
    sourceType: 'AI',
    sourceUrl: null,
    platform: null,
    videoPath: null,
    thumbPath: null,
    // 제목은 **카드 이름**이다. 모델이 다듬은 제목을 쓰면 덱에서 고른 카드와 목록에 뜨는
    // 이름이 달라져, 사용자는 방금 등록한 레시피를 못 찾는다.
    title: card.name,
    servings: draft.servings,
    // ── 분류 4종: 카드 값이 이긴다(모듈 헤더 참고) ──
    cookTimeMin: card.cookTimeMin,
    difficulty: card.difficulty,
    cuisine: card.cuisine,
    calories: card.calories,
    method: draft.method,
    tags: draft.tags,
    carbG: n?.carbG ?? null,
    proteinG: n?.proteinG ?? null,
    fatG: n?.fatG ?? null,
    summary: draft.summary ?? (card.summary === '' ? null : card.summary),
    steps: draft.steps.map((s, i) => ({
      order: i,
      text: s.text,
      durationMin: s.durationMin,
      // 영상이 없다 — 구간 표시는 의미가 없다.
      atSec: null,
    })),
    ingredients: draft.ingredients.map((item, i) => ({
      order: i,
      name: item.name,
      // 보유/부족 매칭 키(§7-3). 직접 입력·URL 인제스트와 **같은 함수**를 써야 같은 재고에 걸린다.
      normalizedName: normalizeIngredientName(item.name),
      amount: item.amount,
      unit: item.unit,
      note: item.note,
      optional: false,
    })),
    // 값이 있는 분류 필드에만 배지를 단다 — 빈칸에 "AI가 채운 값"이 붙으면 거짓말이 된다.
    // 목록(`AI_FILLED_FIELDS`)을 여기 손으로 적지 않는다: 두 벌이 되면 배지가 갈라진다.
    aiFilled: AI_FILLED_FIELDS.filter((field) => {
      const value =
        field === 'cuisine' ? card.cuisine : field === 'difficulty' ? card.difficulty : card[field]
      return value !== null && value !== undefined
    }),
  })
}
