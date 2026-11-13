/**
 * AI 편집 **서버 경로** — 지시문 → LLM → 연산 → 미리보기(task-019).
 *
 * ## 왜 라우트가 아니라 여기인가
 *
 * `service.ts` 머리말과 같은 이유다: 소유자 검사·"없으면 404"·입력 상한·LLM 계약·냉장고
 * 상속이 한 요청 안에서 **정해진 순서로** 일어나야 하고, 그 순서가 라우트에 인라인으로
 * 있으면 테스트로 고정할 수 없다. 라우트는 HTTP 상태코드만 고른다.
 *
 * (설계안 파일 목록에 없던 모듈이다 — 라우트에 ~150줄의 절차를 넣지 않기 위해 뺐다.
 *  `service.ts` 가 같은 사유로 같은 선택을 한 선례가 있다. **Leader 보고 항목.**)
 *
 * ## 이 모듈이 지키는 것
 *
 * 1. **쓰지 않는다.** 제안만 돌려준다 — 저장은 사용자가 확인한 뒤 기존
 *    `PATCH /api/recipes/:id` 한 번이다.
 * 2. **LLM 이 영양을 내지 않는다.** 스키마에 그 칸이 없고, 영양은
 *    `applyOperations` → `summarizeIngredientNutrition` 이 계산한다.
 * 3. **지어낸 대상은 `unresolved` 로 옮긴다**(조용히 무시하지 않는다).
 * 4. **`previousOperations` 를 다시 검증한다** — 클라이언트가 보낸 값이고, 그 사이 다른
 *    창에서 재료를 지웠을 수도 있다.
 * 5. **새 재료의 영양을 미리 채운다**(A안). 저장 경로(`withInventoryNutrition`)와 **같은
 *    규칙**으로 채워야 미리보기 합계와 저장된 합계가 갈라지지 않는다.
 *
 * ⚠️ 서버 전용 모듈(prisma · LLM).
 */
import type {
  IngredientNutritionDto,
  Macros,
  RecipeAiEditDto,
  RecipeEditOperationDto,
  RecipeEditUnresolvedDto,
} from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import { convertPerUnit, nutritionFromLookup, perUnitWithinLimits } from '@/lib/inventory/nutrition'
import { inheritedSource } from '@/lib/recipes/inherit'
import { loadInventoryIndex, matchInventoryRow, matchNormalized, type InventoryIndex } from '@/lib/recipes/match'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { getRecipeDetail } from '@/lib/recipes/service'
import {
  AI_EDIT_OPERATIONS_MAX,
  AI_EDIT_UNRESOLVED_MAX,
  allFingerprints,
  applyOperations,
  editSourceOf,
  normalizeUnresolved,
  resolveOperations,
  type RawRecipeEditOperation,
  type RecipeEditSource,
} from '@/lib/recipes/aiEdit'
import {
  AI_EDIT_INSTRUCTION_MAX,
  RECIPE_EDIT_SCHEMA,
  buildRecipeEditMessages,
  recipeEditExtraCheck,
} from '@/lib/ai/prompts/recipeEdit'

export interface ParsedAiEditRequest {
  instruction: string
  correction: string | null
  previousOperations: RawRecipeEditOperation[]
}

function parseText(raw: unknown, field: string, required: boolean): string | null {
  if (raw === undefined || raw === null) {
    if (required) throw new InvalidInputError('바꿀 것을 적어 주세요')
    return null
  }
  if (typeof raw !== 'string') throw new InvalidInputError(`${field} 은 문자열이어야 합니다`)
  const trimmed = raw.normalize('NFC').trim()
  if (trimmed === '') {
    if (required) throw new InvalidInputError('바꿀 것을 적어 주세요')
    return null
  }
  if (trimmed.length > AI_EDIT_INSTRUCTION_MAX) {
    // **자른 채로 보내지 않는다** — 뒤가 잘린 지시문으로 레시피를 고치면 사용자는 자기가
    // 말한 것과 다른 제안을 받고도 왜인지 알 수 없다.
    throw new InvalidInputError(
      `${AI_EDIT_INSTRUCTION_MAX}자까지 적을 수 있습니다 — ${trimmed.length - AI_EDIT_INSTRUCTION_MAX}자를 줄여 주세요`,
    )
  }
  return trimmed
}

export function parseAiEditRequest(body: Record<string, unknown>): ParsedAiEditRequest {
  const instruction = parseText(body.instruction, 'instruction', true) as string
  const correction = parseText(body.correction, 'correction', false)
  const raw = body.previousOperations
  if (raw !== undefined && raw !== null && !Array.isArray(raw)) {
    throw new InvalidInputError('previousOperations 는 배열이어야 합니다')
  }
  const previousOperations = Array.isArray(raw)
    ? raw
        .slice(0, AI_EDIT_OPERATIONS_MAX)
        .filter((item): item is RawRecipeEditOperation => item !== null && typeof item === 'object')
    : []
  return { instruction, correction, previousOperations }
}

// ── 새 재료의 영양 (A안) ─────────────────────────────────────────────────────

/**
 * 새로 생기는 재료 줄의 1단위당 영양을 찾는다 — **웹검색은 하지 않는다.**
 *
 * 웹검색은 실측 32.9초/이름이다. "무엇을 바꿀까"를 보려고 재료 3개에 100초를 기다리게 하는
 * 것은 나쁜 거래라, 즉시 알 수 있는 두 곳만 본다(A안 · Leader 확정 ②):
 *   ① **냉장고 재고** — 저장 경로가 쓰는 바로 그 경로(`withInventoryNutrition`).
 *   ② **영양 캐시**(`NutritionCache`) — 전에 누가 찾아 둔 값. 전역 캐시다.
 * 둘 다 없으면 비워 두고 화면이 `영양 미정` 배지와 **돋보기**를 띄운다.
 *
 * 출처 앞머리를 갈라 두는 것이 중요하다 — 냉장고에서 물려받은 값은 `냉장고 · …` 이고
 * (사용자가 손댄 적 없는 값이라 고칠지 판단하는 근거가 특히 중요하다), 캐시 값은 그
 * 출처를 그대로 쓴다(`ingredientNutrition.sourceLabelOf` 가 그 앞머리로 갈래를 가른다).
 */
function convertFor(nutrition: IngredientNutritionDto, unit: string): Macros | null {
  const perUnit = convertPerUnit(nutrition.perUnit, nutrition.basisUnit, unit)
  if (perUnit === null || !perUnitWithinLimits(perUnit)) return null
  return perUnit
}

interface ResolvedNutrition {
  perUnit: Macros
  /** `null` 이면 화면이 `직접 입력` 으로 읽는다(`sourceLabelOf`) — 캐시 행에 출처가 비어
   *  있을 수 있어 그대로 넘긴다. 빈 문자열로 바꾸면 "출처는 있는데 글자가 없는 줄"이 된다. */
  nutritionSource: string | null
}

async function loadNutritionCache(keys: readonly string[]): Promise<Map<string, IngredientNutritionDto>> {
  const out = new Map<string, IngredientNutritionDto>()
  if (keys.length === 0) return out
  const rows = await prisma.nutritionCache.findMany({
    where: { normalizedName: { in: [...new Set(keys)] } },
    select: {
      normalizedName: true,
      name: true,
      amount: true,
      unit: true,
      calories: true,
      carbG: true,
      proteinG: true,
      fatG: true,
      source: true,
    },
  })
  for (const row of rows) {
    const dto = nutritionFromLookup({ ...row, cached: true })
    if (dto !== null) out.set(row.normalizedName, dto)
  }
  return out
}

/**
 * 연산에 `perUnit`·`nutritionSource`·`owned` 를 채운다. **연산 객체를 제자리에서 고친다** —
 * 이 함수가 돌아간 뒤의 목록이 그대로 응답이고 미리보기의 입력이다.
 *
 * 채우는 대상은 두 갈래다:
 *  · `ingredient.add` — 새 줄이다.
 *  · `ingredient.update` 가 **이름을 바꾸는데 그 줄에 영양이 없는** 경우 — 저장 경로에서는
 *    새 `normalizedName` 이라 "새로 생긴 줄"로 취급돼 상속이 걸린다. 미리보기가 그걸
 *    빠뜨리면 **적용 뒤 합계만 늘어난다.**
 *
 * **이미 있던 이름은 비어 있어도 채우지 않는다** — 저장 경로의 `keepEmptyFor` 와 같은 규칙이고
 * 이유도 같다: 사용자가 일부러 비운 값이 저장할 때마다 되살아나면 안 된다(`service.ts` 의
 * `withInventoryNutrition` 머리말).
 */
async function fillNewIngredientNutrition(
  userId: string,
  source: RecipeEditSource,
  operations: readonly RecipeEditOperationDto[],
): Promise<void> {
  interface Target {
    op: RecipeEditOperationDto
    key: string
    unit: string
    /** 영양을 채울 대상인가(`owned` 만 필요한 줄도 있다). */
    wantsNutrition: boolean
  }

  const storedNames = new Set(source.ingredients.map((g) => normalizeIngredientName(g.name)))
  const targets: Target[] = []

  for (const op of operations) {
    if (op.kind === 'ingredient.add') {
      const key = normalizeIngredientName(op.name ?? '')
      if (key === '') continue
      targets.push({
        op,
        key,
        unit: op.unit ?? '',
        // 이미 같은 이름이 레시피에 있으면 저장 경로도 채우지 않는다.
        wantsNutrition: !storedNames.has(key) && (op.unit ?? '') !== '',
      })
      continue
    }
    if (op.kind !== 'ingredient.update' || op.name === null) continue
    const row = source.ingredients.find((g) => g.id === op.targetId)
    if (row === undefined || row.name === op.name) continue
    const key = normalizeIngredientName(op.name)
    if (key === '') continue
    const unit = op.unit ?? row.unit ?? ''
    // **이름이 바뀌면 보유/부족도 새 이름으로 다시 센다**(REV-019-01 Low 9) — 그래서
    // 영양을 채울 수 없는 줄도 대상에 넣는다(그때는 `owned` 만 다시 센다).
    targets.push({
      op,
      key,
      unit,
      // 영양은 **비어 있을 때만** 채운다. 이미 있던 이름이면 비어 있어도 손대지 않는다
      // (저장 경로의 `keepEmptyFor` 와 같은 규칙).
      wantsNutrition: row.perUnit === null && !storedNames.has(key) && unit !== '',
    })
  }

  if (targets.length === 0) return

  // 재고는 `보유`/`부족` 배지에도 필요하므로 **대상이 하나라도 있으면** 읽는다.
  const index: InventoryIndex = await loadInventoryIndex(userId)
  const cacheKeys = targets.filter((t) => t.wantsNutrition).map((t) => t.key)
  const cache = await loadNutritionCache(cacheKeys)

  for (const target of targets) {
    // 새 줄(`add`)과 **이름이 바뀐 줄**(`update`) 둘 다 지금 재고로 다시 센다. 이 함수는
    // 응답을 돌려주기 전에 **모든** 그런 연산을 지나므로, 화면이 `op.owned` 를 그대로 믿어도
    // "안 채워진 false" 를 보유 판정으로 읽는 일이 없다.
    target.op.owned = matchNormalized(index, target.key) !== null
    if (!target.wantsNutrition) continue

    const resolved = resolveOne(index, cache, target.key, target.unit)
    if (resolved === null) continue
    target.op.perUnit = resolved.perUnit
    target.op.nutritionSource = resolved.nutritionSource
  }
}

function resolveOne(
  index: InventoryIndex,
  cache: ReadonlyMap<string, IngredientNutritionDto>,
  key: string,
  unit: string,
): ResolvedNutrition | null {
  const stock = matchInventoryRow(index, key)?.nutrition ?? null
  if (stock !== null) {
    const perUnit = convertFor(stock, unit)
    // 환산이 안 되면 **비워 둔다** — `100g` 기준 값을 `개` 수량에 곱하면 `계란 2개 = 2kcal`
    // 이 된다(`inherit.ts` 규칙 3 과 같은 판단).
    if (perUnit !== null) return { perUnit, nutritionSource: inheritedSource(stock.source) }
  }
  const hit = cache.get(key)
  if (hit !== undefined) {
    const perUnit = convertFor(hit, unit)
    if (perUnit !== null) return { perUnit, nutritionSource: hit.source }
  }
  return null
}

// ── 본 경로 ──────────────────────────────────────────────────────────────────

/**
 * 제안 한 벌을 만든다. **남의 레시피·없는 레시피는 `null`** 이고 라우트가 404 로 바꾼다.
 *
 * `chatFn` 은 테스트 주입용이다 — 이 절차(상한 → 소유자 → 봉인 → 검증 → 상속 → 미리보기)를
 * LLM 없이 고정하지 못하면 회귀를 잡을 방법이 없다.
 */
export async function requestRecipeAiEdit(
  userId: string,
  recipeId: string,
  body: Record<string, unknown>,
  chatFn?: Parameters<typeof runJsonAnalysis>[0]['chatFn'],
): Promise<RecipeAiEditDto | null> {
  const { instruction, correction, previousOperations } = parseAiEditRequest(body)

  const recipe = await getRecipeDetail(userId, recipeId)
  if (recipe === null) return null
  const source = editSourceOf(recipe)

  // 보정이 아니면 직전 제안은 읽지 않는다 — 들고 있는 것은 항상 한 벌이고, 보정 없이 온
  // `previousOperations` 는 프롬프트에 섞일 이유가 없다(멀티턴이 아니다).
  const previous =
    correction === null ? [] : resolveOperations(source, previousOperations).operations

  const { data } = await runJsonAnalysis<{ operations?: unknown; unresolved?: unknown }>({
    messages: buildRecipeEditMessages({
      source,
      instruction,
      correction,
      previousOperations: previous,
    }),
    schema: RECIPE_EDIT_SCHEMA,
    extraCheck: recipeEditExtraCheck,
    chatFn,
  })

  const rawOps = Array.isArray(data.operations)
    ? (data.operations.filter(
        (item): item is RawRecipeEditOperation => item !== null && typeof item === 'object',
      ) as RawRecipeEditOperation[])
    : []
  const { operations, unresolved: dropped } = resolveOperations(source, rawOps)

  // 모델이 적은 `unresolved` 를 먼저 두고 **버려진 연산**을 뒤에 붙인다 — 사용자가 한 말에
  // 대한 설명이 먼저 읽혀야 한다.
  const unresolved: RecipeEditUnresolvedDto[] = [
    ...normalizeUnresolved(data.unresolved),
    ...dropped,
  ].slice(0, AI_EDIT_UNRESOLVED_MAX)

  await fillNewIngredientNutrition(userId, source, operations)

  // **처음 화면은 전부 켜진 상태**다. 그 상태의 값을 서버가 계산해 주고, 그 뒤 체크가
  // 바뀔 때는 화면이 같은 순수 함수를 다시 돌린다.
  const applied = applyOperations(source, operations, new Set(allFingerprints(operations)))

  return {
    operations,
    unresolved,
    preview: {
      nutrition: applied.nutrition,
      servings: applied.servings,
      ingredientCount: applied.ingredients.length,
      stepCount: applied.steps.length,
      missingNutritionCount: applied.ingredients.filter((g) => g.isNew && g.perUnit === null).length,
    },
  }
}
