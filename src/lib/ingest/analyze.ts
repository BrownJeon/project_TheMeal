/**
 * ⑤ 분석 — 프레임·캡션·전사를 모델에 넘겨 `RecipeDraft` 를 받는다(설계안 §7-1(1)).
 *
 * 두 경로가 **같은 스키마**를 돌려준다:
 *  - `analyzeMedia`    : 프레임이 있으면 비전(Claude CLI) — `visionClient.analyzeImages`
 *  - `analyzeTextOnly` : 프레임이 없으면 텍스트 LLM(qwen) — `runJsonAnalysis`
 * 둘 다 `extractJson` + ajv + 위반 목록 첨부 **1회 재시도**를 그 안에서 이미 돈다.
 *
 * **정규화(`normalizeDraft`)를 반드시 거친다.** ajv 는 "형식이 맞다"만 보장한다. 공백뿐인
 * 재료명, 0 으로 채운 칼로리, 뒤죽박죽인 step.order 는 전부 스키마를 통과하고 그대로 저장되면
 * 상세 화면에서 이상해진다. 저장 직전의 마지막 관문이 여기다.
 *
 * ⚠️ 서버 전용 모듈(Claude CLI spawn 경로를 탄다).
 */
import type { Difficulty } from '@/types/api'
import { resolveBackgroundLlmTimeoutMs } from '@/lib/ai/llmClient'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import { analyzeImages } from '@/lib/ai/visionClient'
import {
  FRAME_INDEX_MAX,
  RECIPE_DRAFT_SCHEMA,
  buildRecipeFromMediaPrompt,
  recipeDraftExtraCheck,
  type RecipeMediaPromptInput,
} from '@/lib/ai/prompts/recipeFromMedia'
import { buildRecipeFromTextMessages, type RecipeTextPromptInput } from '@/lib/ai/prompts/recipeFromText'
import { cleanDisplayName, INGREDIENT_NAME_MAX } from '@/lib/recipes/normalize'
import {
  AMOUNT_MAX,
  COOK_TIME_MAX,
  INGREDIENTS_MAX_COUNT,
  INGREDIENT_NOTE_MAX,
  METHOD_MAX,
  SERVINGS_MAX,
  STEPS_MAX_COUNT,
  STEP_AT_SEC_MAX,
  STEP_DURATION_MAX,
  STEP_TEXT_MAX,
  SUMMARY_MAX,
  TAGS_MAX_COUNT,
  TAG_MAX,
  TITLE_MAX,
  UNIT_MAX,
} from '@/lib/recipes/dto'
import { isCuisine, isDifficulty, isKnownUnit } from '@/lib/recipes/taxonomy'
import { MAX_CALORIES, MAX_MACRO_GRAM } from '@/lib/nutrition/macros'

/** 설계안 예산: 분석 240초(= `CLAUDE_TIMEOUT_MS` 기본값). */
export const ANALYZE_TIMEOUT_MS = 240_000

export interface DraftIngredient {
  name: string
  amount: number | null
  unit: string | null
  note: string | null
}

export interface DraftStep {
  order: number
  text: string
  durationMin: number | null
  atSec: number | null
}

export interface DraftNutrition {
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
}

export interface RecipeDraft {
  title: string
  summary: string | null
  cuisine: string | null
  method: string | null
  cookTimeMin: number | null
  difficulty: Difficulty | null
  servings: number | null
  ingredients: DraftIngredient[]
  steps: DraftStep[]
  nutritionPerServing: DraftNutrition | null
  nutritionConfidence: 'low' | 'mid' | 'high' | null
  tags: string[]
  /**
   * 썸네일로 쓸 프레임 번호(**1부터**, 비전 프롬프트의 `[이미지 파일]` 목록 번호와 같다).
   *
   * 저장되는 값이 아니라 **어느 파일을 썸네일로 복사할지**만 정한다(`chooseThumbFrame`).
   * 텍스트 전용 경로에서는 볼 이미지가 없으므로 항상 null 이다.
   */
  finishedDishFrame: number | null
}

// ── 정규화 ───────────────────────────────────────────────────────────────────

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (trimmed.length === 0) return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

/** 정수로 조인다. **0 과 음수는 "모름"으로 본다** — 0분 조리·0인분은 값이 아니라 결측이다. */
function posInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n <= 0) return null
  return Math.min(n, max)
}

/** 0 을 허용하는 정수(영상 구간 `atSec`, 소요 0분). */
function nonNegInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n < 0) return null
  return Math.min(n, max)
}

function num(value: unknown, max: number, digits: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < 0) return null
  const factor = 10 ** digits
  return Math.min(Math.round(value * factor) / factor, max)
}

function normalizeIngredients(value: unknown): DraftIngredient[] {
  if (!Array.isArray(value)) return []
  const out: DraftIngredient[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (raw === null || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const name = cleanDisplayName(item.name).slice(0, INGREDIENT_NAME_MAX)
    if (name.length === 0) continue
    // **같은 재료를 두 번 적는 이탈이 흔하다**(캡션과 화면에서 각각 읽어 온다).
    // 중복은 재시도 대상이 아니라 여기서 조용히 접는다 — 사용자에게는 결과만 중요하다.
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    // **목록 밖 단위는 버린다**(스키마 enum 이 이미 막지만 마지막 관문이다).
    // `스푼` 을 그대로 저장하면 그 재료만 재고 대조에서 조용히 빠진다
    // ([[ingest-toolchain-budgets]] 규칙 1). 값을 잃지 않도록 원문은 note 에 남긴다.
    const rawUnit = text(item.unit, UNIT_MAX)
    const knownUnit = rawUnit !== null && isKnownUnit(rawUnit) ? rawUnit : null
    const note = text(item.note, INGREDIENT_NOTE_MAX)
    out.push({
      name,
      amount: num(item.amount, AMOUNT_MAX, 3),
      unit: knownUnit,
      note:
        rawUnit !== null && knownUnit === null
          ? text(note === null ? `단위 ${rawUnit}` : `${note} (단위 ${rawUnit})`, INGREDIENT_NOTE_MAX)
          : note,
    })
    if (out.length >= INGREDIENTS_MAX_COUNT) break
  }
  return out
}

/**
 * 조리 단계. **`order` 는 모델이 준 값을 버리고 배열 순서로 다시 매긴다** — 중복(1,1,2)이나
 * 구멍(1,3)이 그대로 저장되면 상세 화면의 번호가 어긋난다(`dto.parseSteps` 와 같은 판단).
 */
function normalizeSteps(value: unknown): DraftStep[] {
  if (!Array.isArray(value)) return []
  const out: DraftStep[] = []
  for (const raw of value) {
    const step: Record<string, unknown> =
      typeof raw === 'string' ? { text: raw } : raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const body = text(step.text, STEP_TEXT_MAX)
    if (body === null) continue
    out.push({
      order: out.length + 1,
      text: body,
      durationMin: nonNegInt(step.durationMin, STEP_DURATION_MAX),
      atSec: nonNegInt(step.atSec, STEP_AT_SEC_MAX),
    })
    if (out.length >= STEPS_MAX_COUNT) break
  }
  return out
}

function normalizeNutrition(value: unknown): DraftNutrition | null {
  if (value === null || typeof value !== 'object') return null
  const n = value as Record<string, unknown>
  const result: DraftNutrition = {
    calories: posInt(n.calories, MAX_CALORIES),
    carbG: num(n.carbG, MAX_MACRO_GRAM, 1),
    proteinG: num(n.proteinG, MAX_MACRO_GRAM, 1),
    fatG: num(n.fatG, MAX_MACRO_GRAM, 1),
  }
  // 네 값이 전부 없으면 객체 자체가 의미 없다 — null 로 접어 호출부의 분기를 하나 줄인다.
  if (result.calories === null && result.carbG === null && result.proteinG === null && result.fatG === null) {
    return null
  }
  return result
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const raw of value) {
    const tag = text(raw, TAG_MAX)?.replace(/^#/, '').trim()
    if (!tag) continue
    if (!out.includes(tag)) out.push(tag)
    if (out.length >= TAGS_MAX_COUNT) break
  }
  return out
}

/**
 * ajv 를 통과한 응답 → 저장 가능한 초안.
 *
 * `cuisine`·`difficulty` 는 **목록 밖 값을 버린다**(null 로). 스키마 enum 이 이미 막지만,
 * 텍스트 LLM 경로에서 모델이 '이탈리안' 을 밀어 넣고 재시도까지 실패한 경우 저장 단계에서
 * 400 이 되는 대신 조용히 비우는 편이 낫다 — 나라 하나 때문에 레시피 전체를 잃지 않는다.
 */
export function normalizeDraft(raw: unknown): RecipeDraft {
  const data = (raw ?? {}) as Record<string, unknown>
  const title = text(data.title, TITLE_MAX)
  return {
    title: title ?? '제목 없는 레시피',
    summary: text(data.summary, SUMMARY_MAX),
    cuisine: isCuisine(data.cuisine) ? data.cuisine : null,
    method: text(data.method, METHOD_MAX),
    cookTimeMin: posInt(data.cookTimeMin, COOK_TIME_MAX),
    difficulty: isDifficulty(data.difficulty) ? data.difficulty : null,
    servings: posInt(data.servings, SERVINGS_MAX),
    ingredients: normalizeIngredients(data.ingredients),
    steps: normalizeSteps(data.steps),
    nutritionPerServing: normalizeNutrition(data.nutritionPerServing),
    nutritionConfidence:
      data.nutritionConfidence === 'low' || data.nutritionConfidence === 'mid' || data.nutritionConfidence === 'high'
        ? data.nutritionConfidence
        : null,
    tags: normalizeTags(data.tags),
    // 범위를 벗어난 번호는 여기서 버리지 않고 `chooseThumbFrame` 이 폴백한다 —
    // 다만 0·음수는 "모름"이므로(1부터 세는 번호다) `posInt` 로 걸러 둔다.
    finishedDishFrame: posInt(data.finishedDishFrame, FRAME_INDEX_MAX),
  }
}

// ── 호출 ─────────────────────────────────────────────────────────────────────

export interface AnalyzeMediaInput extends RecipeMediaPromptInput {
  /** 프레임 절대 경로(시간 순). **모두 같은 디렉터리여야 한다** — 그 디렉터리가 Read 경계다. */
  framePaths: string[]
}

/**
 * 비전 분석. `visionClient` 가 이미지 경로를 다시 검증하고, 공통 디렉터리를 Claude 의 cwd 로
 * 넘긴다 — **cwd 가 곧 Read 권한 경계**다([[claude-cli-read-scope]]).
 *
 * `priority:'batch'` 인 이유: 인제스트는 백그라운드 잡이다. 사용자가 화면 앞에서 기다리는
 * 사진 칼로리(Phase 6)가 이 뒤에서 굶으면 안 된다.
 */
export async function analyzeMedia(input: AnalyzeMediaInput): Promise<RecipeDraft> {
  const { data } = await analyzeImages<unknown>({
    paths: input.framePaths,
    prompt: buildRecipeFromMediaPrompt(input),
    schema: RECIPE_DRAFT_SCHEMA,
    timeoutMs: ANALYZE_TIMEOUT_MS,
    priority: 'batch',
    extraCheck: recipeDraftExtraCheck,
  })
  return normalizeDraft(data)
}

/**
 * 텍스트 전용 분석(블로그 본문·프레임 없음).
 *
 * 백그라운드 예산(`resolveBackgroundLlmTimeoutMs`)을 명시적으로 넘긴다 — 이 경로만
 * nginx 600초 밖에 있어서 동기 예산을 쓰면 앞선 한 건을 기다리다 그냥 실패한다.
 */
export async function analyzeTextOnly(input: RecipeTextPromptInput): Promise<RecipeDraft> {
  const messages = buildRecipeFromTextMessages(input)
  const { data } = await runJsonAnalysis<unknown>({
    messages,
    schema: RECIPE_DRAFT_SCHEMA,
    extraCheck: recipeDraftExtraCheck,
    resolveTimeoutMs: (msgs) => resolveBackgroundLlmTimeoutMs(msgs.reduce((n, m) => n + m.content.length, 0)),
  })
  return normalizeDraft(data)
}
