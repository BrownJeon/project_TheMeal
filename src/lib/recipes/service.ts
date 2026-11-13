/**
 * 레시피 단건 읽기·쓰기 — 라우트가 아니라 여기에 둔다.
 *
 * 이유: **소유자 검사와 "없으면 404"** 는 다섯 경로(상세·수정·삭제·별점·즐겨찾기)가
 * 똑같이 지켜야 하는 규칙이다. 라우트마다 적으면 언젠가 한 곳이 빠지고, 그 한 곳이
 * 남의 레시피를 보여 준다. 여기 함수들은 **남의 것/없는 것 모두 `null`** 을 돌려주고
 * 라우트는 그것을 404 로 바꾼다 — 403 과 404 를 나누면 존재 여부가 드러난다.
 *
 * HTTP 없이 호출·검증할 수 있어야 소유자 검사를 테스트로 고정할 수 있다.
 *
 * (파일 목록에 없던 모듈이다 — 라우트 5개가 같은 트랜잭션 절차를 공유해야 해서 뺐다.
 *  Leader 보고 항목.)
 */
import { setTimeout as sleep } from 'node:timers/promises'

import { Prisma } from '@prisma/client'
import type { Macros, RecipeDetailDto, RecipeNutritionSummaryDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { MAX_CALORIES, MAX_MACRO_GRAM } from '@/lib/nutrition/macros'
import { summarizeIngredientNutrition, type IngredientNutritionRow } from '@/lib/recipes/nutrition'
import { removeStoredFiles } from '@/lib/storage/removeStored'
import { InvalidInputError } from '@/lib/dates'
// 별점 0.5 배수 규칙의 구현은 이것 **하나뿐**이다(§7-1(5)). 레시피 쪽에 같은 검사를
// 다시 쓰면 두 규칙이 갈라져 상세에서는 되고 끼니 평가에서는 안 되는 상태가 된다.
import { parseRating } from '@/lib/meals/day'
import {
  AI_FILLED_FIELDS,
  RECIPE_DETAIL_SELECT,
  parseRecipeBody,
  readAiFilled,
  toRecipeDetail,
  type AiFilledField,
  type ParsedIngredient,
  type RecipeScalars,
} from '@/lib/recipes/dto'
import { loadInventoryIndex, matchInventoryRow } from '@/lib/recipes/match'
import { inheritIngredientNutrition } from '@/lib/recipes/inherit'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
// 공유 산출물 정리(Phase 7). 이 방향만 있다 — `lib/share/*` 는 레시피 서비스를 부르지 않는다.
import { recipeShareAssetPaths } from '@/lib/share/service'

/** `steps`·`tags` 는 Json 컬럼이다. Prisma 입력 타입으로 넘기기 위한 좁은 캐스팅. */
function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue
}

/**
 * 레시피 저장 트랜잭션의 **상한을 명시한다**(task-021 수정 1).
 *
 * ── 왜 명시하나 ───────────────────────────────────────────────────────────────
 * 옵션을 생략하면 Prisma 기본값(`maxWait` 2s · `timeout` **5s**)이 적용된다. 2026-11-11
 * 운영에서 그 5s 가 터져(`P2028: timeout 5000ms, 5403ms passed`) **커밋은 반영됐는데
 * 클라이언트는 실패로 본** 상태가 됐고, 그 오판이 사용자 영상·썸네일 삭제와 이틀치 분석
 * 차단으로 이어졌다. 기본값은 "NAS 디스크가 몇 초 멈출 수 있다"는 이 환경의 사실과 맞지 않다.
 *
 * ── 숫자 근거(2026-11-13 실측, NAS MariaDB 192.168.219.154) ──────────────────
 *   `SELECT 1` 왕복               p50 3.6ms · p90 6.7ms · p99 11ms   (n=50)
 *   BEGIN + 2 문장 + COMMIT       p50 17.1ms · p90 28.9ms · p99 45.7ms (n=30)
 *   `recipe.findFirst`(인덱스)     p50 4.2ms · p99 17.5ms             (n=20)
 * 이 트랜잭션 안은 **INSERT 2건**(Recipe 1 + RecipeIngredient createMany 1)뿐이라 정상
 * 구간은 20~50ms 다. 즉 **5s 는 정상치의 100배인데도 터졌다** — 평시 여유가 아니라
 * **NAS I/O 가 수 초 멈추는 꼬리**를 덮어야 한다는 뜻이다.
 *
 * `timeout` 20s: 실측 p99(45.7ms)의 약 400배이고, 실제로 관측된 정지(5.4s)의 약 4배다.
 * **상한을 무한정 늘리는 것은 답이 아니다** — 트랜잭션은 그 시간만큼 연결을 물고 있고,
 * 20s 를 넘겼다면 그 저장은 기다려서 될 일이 아니라 수정 2(결과 재확인)가 받아야 할 상황이다.
 * nginx `proxy_read_timeout` 기본값 60s 안에도 들어간다.
 *
 * `maxWait` 10s: 연결을 **얻기까지** 기다리는 시간이다. 앞선 요청이 꼬리 구간에 걸려
 * 풀을 물고 있을 때 기본 2s 는 저장을 시작도 못 하게 만든다(P2024). 인제스트는 이미
 * 90~160초를 쓴 뒤라 여기서 10s 를 더 기다리는 비용은 사실상 없다.
 */
export const RECIPE_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const

function toRecipeData(scalars: Partial<RecipeScalars>): Prisma.RecipeUpdateInput {
  const data: Prisma.RecipeUpdateInput = {}
  if (scalars.title !== undefined) data.title = scalars.title
  if (scalars.servings !== undefined) data.servings = scalars.servings
  if (scalars.cookTimeMin !== undefined) data.cookTimeMin = scalars.cookTimeMin
  if (scalars.difficulty !== undefined) data.difficulty = scalars.difficulty
  if (scalars.cuisine !== undefined) data.cuisine = scalars.cuisine
  if (scalars.method !== undefined) data.method = scalars.method
  if (scalars.tags !== undefined) data.tags = asJson(scalars.tags)
  if (scalars.calories !== undefined) data.calories = scalars.calories
  if (scalars.carbG !== undefined) data.carbG = scalars.carbG
  if (scalars.proteinG !== undefined) data.proteinG = scalars.proteinG
  if (scalars.fatG !== undefined) data.fatG = scalars.fatG
  if (scalars.nutritionEstimated !== undefined) data.nutritionEstimated = scalars.nutritionEstimated
  if (scalars.summary !== undefined) data.summary = scalars.summary
  if (scalars.steps !== undefined) data.steps = asJson(scalars.steps)
  return data
}

function ingredientRows(recipeId: string, ingredients: readonly ParsedIngredient[]) {
  return ingredients.map((item) => ({
    recipeId,
    order: item.order,
    name: item.name,
    normalizedName: item.normalizedName,
    amount: item.amount,
    unit: item.unit,
    note: item.note,
    optional: item.optional,
    // **1단위당** 값이다(총량 아님). 네 칸은 함께 차거나 함께 빈다 — `parsePerUnit` 이
    // 부분 입력을 400 으로 막으므로 여기서 다시 나눠 담지 않는다.
    perUnitCalories: item.perUnit?.calories ?? null,
    perUnitCarbG: item.perUnit?.carbG ?? null,
    perUnitProteinG: item.perUnit?.proteinG ?? null,
    perUnitFatG: item.perUnit?.fatG ?? null,
    nutritionSource: item.perUnit ? (item.nutritionSource ?? null) : null,
  }))
}

// ── 재료 합계 → 레시피 영양칸 (task-014) ────────────────────────────────
//
// **결정은 사용자가, 산술은 서버가.** 화면은 `영양칸에 넣기` 를 눌렀다는 사실만 보내고
// (`applyIngredientNutrition`), 합계는 **이 요청의 재료에서 서버가 다시 계산한다.**
// 화면이 보낸 `calories` 를 그대로 저장하면 화면의 산술 버그가 곧 DB 가 된다
// (Phase 6 에서 클라이언트 합계를 그대로 저장한 것이 reviewer HIGH 로 잡혔고, 그 교훈의
//  결과가 `meals/day.ts` 의 `macrosFromItems` 다 — 여기서도 같은 규칙을 지킨다).

// ── 냉장고 → 재료 영양 물려받기 (task-015 판단 ⑤) ───────────────────────
//
// **비어 있는 줄만** 채운다. 이미 값이 있으면 손대지 않는다 — 사용자가 손으로 고친 값이
// 저장할 때마다 조용히 바뀌면 안 된다. 규칙과 환산은 `lib/recipes/inherit.ts`(순수)에 있고
// 여기서는 **재고를 한 번 읽어** 그 함수에 넘기는 일만 한다.
//
// 저장 경로 세 곳(직접 입력·수정·AI 초안)이 전부 이 함수를 지난다. 한 곳만 빠뜨리면
// "등록할 때는 채워지는데 수정하면 비는" 종류의 어긋남이 생긴다.

/**
 * 재고를 읽어 빈 재료 영양을 채운다. **트랜잭션 밖에서** 부른다 — 조회 한 번을 트랜잭션
 * 안에 넣으면 NAS DB 가 느릴 때 Prisma 의 5초 상한을 그만큼 더 빨리 태운다.
 *
 * 채울 것이 없으면 **재고를 읽지도 않는다**(모든 줄에 이미 영양이 있는 흔한 경우).
 */
async function withInventoryNutrition(
  userId: string,
  ingredients: ParsedIngredient[] | undefined,
  /**
   * **이미 저장돼 있던 재료 이름**(정규화). 수정 경로만 넘긴다.
   *
   * ── 🔴 "비어 있음"에는 두 가지가 있다 (Leader, 2026-09-14) ─────────────────
   * 판단 ⑤ 는 *"비어 있을 때만 채운다"* 인데, 그것만으로는 **사용자가 일부러 비운 것**과
   * **아직 안 채운 것**이 구별되지 않는다. 소금·물처럼 세고 싶지 않은 재료를 비워 두면
   * 저장할 때마다 냉장고 값이 다시 들어오고, 사용자는 지우고 저장하고 지우기를 반복하게
   * 된다 — **이길 수 없는 싸움**이다. 판단 ⑤ 의 글자는 지켰지만 뜻("사용자가 손으로 고친
   * 값이 조용히 바뀌면 안 된다")을 어긴다.
   *
   * 그래서 **새로 생긴 줄만** 채운다. 이미 있던 이름이면 비어 있어도 손대지 않는다.
   * "등록할 때 거들어 준다"는 목적은 그대로 살아 있다.
   */
  keepEmptyFor?: ReadonlySet<string>,
): Promise<ParsedIngredient[] | undefined> {
  if (ingredients === undefined || ingredients.length === 0) return ingredients
  if (ingredients.every((item) => item.perUnit !== undefined && item.perUnit !== null)) return ingredients

  const index = await loadInventoryIndex(userId)
  if (index.entries.length === 0) return ingredients
  return inheritIngredientNutrition(ingredients, (key) => {
    const normalized = normalizeIngredientName(key)
    // 예전에도 있던 줄인데 지금 비어 있다 → **사용자가 비운 것**이다. 채우지 않는다.
    if (keepEmptyFor?.has(normalized) === true) return null
    return matchInventoryRow(index, normalized)?.nutrition ?? null
  }).ingredients
}

/** 합산에 필요한 두 칸만 뽑는다 — 합계를 내는 쪽은 이름·단위를 볼 이유가 없다. */
function toNutritionRows(ingredients: readonly ParsedIngredient[]): IngredientNutritionRow[] {
  return ingredients.map((item) => ({ amount: item.amount, perUnit: item.perUnit ?? null }))
}

/**
 * 저장된 네 칸 → `Macros | null`. **하나라도 비면 통째로 null** 이다(`match.readPerUnit` 과
 * 같은 규칙) — 빈 칸을 0 으로 채우면 그 재료가 "찾음"으로 세어지면서 탄단지에 0 을 보탠다.
 */
function readStoredPerUnit(row: {
  perUnitCalories: number | null
  perUnitCarbG: number | null
  perUnitProteinG: number | null
  perUnitFatG: number | null
}): Macros | null {
  const { perUnitCalories, perUnitCarbG, perUnitProteinG, perUnitFatG } = row
  if (
    perUnitCalories === null ||
    perUnitCarbG === null ||
    perUnitProteinG === null ||
    perUnitFatG === null
  ) {
    return null
  }
  return {
    calories: perUnitCalories,
    carbG: perUnitCarbG,
    proteinG: perUnitProteinG,
    fatG: perUnitFatG,
  }
}

export function parseApplyIngredientNutrition(body: Record<string, unknown>): boolean {
  const raw = body.applyIngredientNutrition
  if (raw === undefined || raw === null) return false
  if (typeof raw !== 'boolean') {
    throw new InvalidInputError('applyIngredientNutrition 은 true/false 여야 합니다')
  }
  return raw
}

/**
 * 재료 합계(1인분)를 저장 스칼라에 **덮어쓴다.** 아무것도 못 셌으면 손대지 않는다.
 *
 * - 저장되는 것은 **1인분**(`perServing`)이다. 총량을 넣으면 분량을 바꿀 때 값이 배수로
 *   틀어지고, 저장된 뒤에는 어느 기준이었는지 알 방법이 없다(판단 ①).
 * - **영양이 있는 재료가 하나도 없으면 아무것도 하지 않는다**(판단: 사용자가 손으로 넣은
 *   값이 0 으로 덮이면 안 된다). 400 도 아니다 — 같은 요청의 다른 수정까지 버려진다.
 * - `nutritionEstimated` 는 **항상 true** 다(판단 ⑥). 웹검색 결과도 추정값이고, 출처가
 *   붙는다고 정확해지지 않는다.
 *
 * 상한을 넘으면 **던진다.** 조용히 잘라 저장하면 사용자는 자기가 넣은 값과 다른 숫자가
 * 저장된 것을 알 수 없다 — 누른 사람이 있으니 400 이 되돌아갈 자리가 있다.
 */
export function applyIngredientNutrition(
  scalars: Partial<RecipeScalars>,
  rows: readonly IngredientNutritionRow[],
  servings: number | null | undefined,
): RecipeNutritionSummaryDto {
  const summary = summarizeIngredientNutrition(rows, servings)
  if (summary.countedCount === 0) return summary

  const { calories, carbG, proteinG, fatG } = summary.perServing
  if (calories > MAX_CALORIES) {
    throw new InvalidInputError(
      `재료 합계의 1인분 칼로리(${calories}kcal)가 상한 ${MAX_CALORIES}kcal 을 넘습니다 — 재료 수량을 확인하세요`,
    )
  }
  for (const [field, value] of [
    ['탄수화물', carbG],
    ['단백질', proteinG],
    ['지방', fatG],
  ] as const) {
    if (value > MAX_MACRO_GRAM) {
      throw new InvalidInputError(
        `재료 합계의 1인분 ${field}(${value}g)이(가) 상한 ${MAX_MACRO_GRAM}g 을 넘습니다 — 재료 수량을 확인하세요`,
      )
    }
  }

  scalars.calories = calories
  scalars.carbG = carbG
  scalars.proteinG = proteinG
  scalars.fatG = fatG
  scalars.nutritionEstimated = true
  return summary
}

/** 상세 한 건. 남의 것/없는 것은 `null`. */
export async function getRecipeDetail(
  userId: string,
  recipeId: string,
): Promise<RecipeDetailDto | null> {
  const [row, inventory] = await Promise.all([
    prisma.recipe.findFirst({ where: { id: recipeId, userId }, select: RECIPE_DETAIL_SELECT }),
    loadInventoryIndex(userId),
  ])
  if (row === null) return null
  return toRecipeDetail(row, inventory)
}

/**
 * 직접 입력 등록(§7-1 "직접 입력").
 *
 * `sourceType` 은 항상 `MANUAL` 이다 — URL·바코드 경로는 Phase 3 에서 서버가 직접
 * 만들고, 클라이언트가 출처를 고를 수 있게 하면 직접 입력한 레시피에 'Instagram'
 * 배지가 붙는다.
 */
export async function createRecipe(
  userId: string,
  body: Record<string, unknown>,
): Promise<RecipeDetailDto> {
  const { scalars, ingredients: parsed } = parseRecipeBody(body, 'create')
  if (scalars.title === undefined) throw new InvalidInputError('제목을 입력하세요')

  // **냉장고 값을 먼저 물려받는다**(판단 ⑤) — 합계를 내기 **전**이어야 한다. 뒤로 미루면
  // 방금 물려받은 재료가 `영양칸에 넣기` 합계에서 빠져, 화면에는 값이 보이는데 레시피
  // 영양칸만 비는 상태가 된다.
  const ingredients = await withInventoryNutrition(userId, parsed)

  // **재료 합계를 먼저 반영한다** — 아래 칼로리 필수 검사보다 앞이어야 한다. 사용자가
  // `영양칸에 넣기` 로 칼로리를 채웠는데 그 값이 아직 스칼라에 없다는 이유로 400 이 나면,
  // 화면에는 숫자가 보이는데 저장만 안 되는 상태가 된다.
  if (parseApplyIngredientNutrition(body)) {
    applyIngredientNutrition(scalars, toNutritionRows(ingredients ?? []), scalars.servings)
  }

  // **조리시간·칼로리는 등록 시 반드시 정해진다**(§7-1(4)). 비워 두면 그 레시피는
  // '오늘 뭐먹지?'의 시간·칼로리 조건 어디에도 걸리지 않아, 등록은 됐는데 추천에는
  // 영원히 안 나오는 레시피가 된다 — 설계안이 명시적으로 경고한 실패 모드다.
  // 화면(RecipeFormSheet)이 이미 막고 있지만 **API 를 직접 부르면 뚫린다**(REV-003 Medium-5).
  if (scalars.cookTimeMin === undefined || scalars.cookTimeMin === null) {
    throw new InvalidInputError('조리 시간을 입력하세요 — 추천 조건(시간)에 걸리려면 필요합니다')
  }
  if (scalars.calories === undefined || scalars.calories === null) {
    throw new InvalidInputError('칼로리를 입력하세요 — 추천 조건(칼로리)에 걸리려면 필요합니다')
  }

  const recipeId = await prisma.$transaction(async (tx) => {
    const created = await tx.recipe.create({
      data: {
        userId,
        sourceType: 'MANUAL',
        title: scalars.title as string,
        servings: scalars.servings ?? 1,
        cookTimeMin: scalars.cookTimeMin ?? null,
        difficulty: scalars.difficulty ?? 'NORMAL',
        cuisine: scalars.cuisine ?? null,
        method: scalars.method ?? null,
        tags: asJson(scalars.tags ?? []),
        calories: scalars.calories ?? null,
        carbG: scalars.carbG ?? null,
        proteinG: scalars.proteinG ?? null,
        fatG: scalars.fatG ?? null,
        nutritionEstimated: scalars.nutritionEstimated ?? false,
        summary: scalars.summary ?? null,
        steps: asJson(scalars.steps ?? []),
        // 직접 입력은 **항상 빈 배열**이다(§7-1(4)) — 사용자가 손으로 넣은 값에
        // 'AI가 채운 값' 배지가 붙으면 배지의 의미가 사라진다.
        aiFilled: asJson([]),
      },
      select: { id: true },
    })
    if (ingredients !== undefined && ingredients.length > 0) {
      await tx.recipeIngredient.createMany({ data: ingredientRows(created.id, ingredients) })
    }
    return created.id
  }, RECIPE_TX_OPTIONS)

  const detail = await getRecipeDetail(userId, recipeId)
  if (detail === null) throw new Error('레시피를 저장한 뒤 다시 읽지 못했습니다')
  return detail
}

// ── AI 초안에서 레시피 만들기 (Phase 3) ─────────────────────────────────

/**
 * URL 인제스트·바코드 등록이 저장할 값. `RecipeInput`(직접 입력)과 달리 **출처 정보를
 * 서버가 정한다** — 클라이언트가 `sourceType` 을 고르게 두면 직접 쓴 레시피에
 * 'Instagram' 배지가 붙는다(같은 이유로 `POST /api/recipes` 는 MANUAL 고정이다).
 */
export interface RecipeDraftSave {
  sourceType: 'URL' | 'AI' | 'BARCODE'
  sourceUrl: string | null
  platform: string | null
  /** `DATA_ROOT` 기준 **상대 경로**. 절대 경로를 저장하면 루트가 바뀔 때 전부 무효가 된다. */
  videoPath: string | null
  thumbPath: string | null
  title: string
  servings: number | null
  cookTimeMin: number | null
  difficulty: RecipeScalars['difficulty'] | null
  cuisine: string | null
  method: string | null
  tags: string[]
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  summary: string | null
  steps: RecipeScalars['steps']
  ingredients: ParsedIngredient[]
  /**
   * 배지를 붙일 필드를 **호출부가 지정**한다. 생략하면 "값이 있는 분류 필드 전부"로 친다
   * (URL 인제스트는 AI 가 다 채웠으니 그게 맞다).
   *
   * 바코드는 다르다 — 조회 결과를 **사용자가 저장 전에 고칠 수 있다**. 고친 값까지
   * "AI가 채운 값"으로 배지를 붙이면 첫 화면부터 거짓말이 된다. 그래서 바코드 경로는
   * 손대지 않은 필드만 여기에 담아 보낸다.
   */
  aiFilled?: AiFilledField[]
  /**
   * 영양 수치가 **추정값인가**. 생략하면 `true`(URL 인제스트는 LLM 추정이다).
   *
   * 바코드는 `false` 다 — 제품 표기 영양성분은 사람이 지어낸 값이 아니라 포장에 인쇄된
   * 값이다. 여기에 '추정' 배지를 달면 배지가 아무 뜻도 없어진다. 대신 **출처**를 보여 준다.
   */
  nutritionEstimated?: boolean
}

// ── 저장이 던졌을 때 "정말 안 생겼나" (task-021 수정 2) ──────────────────────
//
// 2026-11-11 사고의 **직접 원인**이 여기였다. ⑥ 저장의 catch 가 `createRecipeFromDraft` 가
// 던졌다는 사실만으로 "레시피가 안 생겼다"고 단정하고 영상·썸네일을 **무조건** 지웠는데,
// 실제로는 커밋이 반영돼 있었다 → DB 에는 경로가 남고 파일만 사라진 **깨진 레시피**.
//
// ── 설계 판단: 중복을 만들지 않는 것 vs 고아 파일을 남기지 않는 것 ───────────
// 둘 다 지킬 수 없는 지점이 하나 있다 — **확인 자체가 실패할 때**. 그때는 **고아 파일을
// 감수하고 파일을 남긴다.** 비대칭이 분명하기 때문이다:
//   · 고아 파일: 사용자에게 보이지 않고, 최대 30MB 이며, 나중에 쓸어낼 수 있다.
//   · 지워 버린 미디어: **사용자가 바로 본다**(11-11 증상). 되살리려면 원본을 다시 받아야
//     하고, 원본이 내려갔으면 영구 유실이다.
// 중복 레시피는 **구조로** 막는다 — 확인을 `sourceUrl`·제목·시간 창 같은 추측이 아니라
// **INSERT 가 실어 보낸 그 id** 로 하므로, 같은 URL 을 전에 분석한 레시피를 "방금 만든 것"
// 으로 오인할 길이 없다. 전에 만든 레시피는 id 가 다르다.

/**
 * 저장이 던졌는데 **행이 남았을 수 있는** 상태. 이 오류를 받은 호출부는 **미디어 파일을
 * 지우면 안 된다** — 지우면 11-11 사고가 그대로 재현된다.
 */
export class RecipeSaveUnverifiedError extends Error {
  /** 확인하려던 레시피 id. 운영자가 손으로 조회할 수 있게 로그·메시지에 남긴다. */
  readonly recipeId: string | null

  constructor(recipeId: string | null, cause: unknown) {
    super(`레시피 저장 결과를 확인하지 못했습니다(recipeId=${String(recipeId)})`, { cause })
    this.name = 'RecipeSaveUnverifiedError'
    this.recipeId = recipeId
  }
}

/** 저장 실패의 세 갈래. `committed` 만 "그 레시피로 이어도 된다"는 뜻이다. */
export type SaveOutcome = 'rolled-back' | 'committed' | 'unverified'

/**
 * **파일을 되돌려도 되는가**를 정하는 유일한 규칙 — 순수 함수로 꺼내 둔다(DB 없이 테스트).
 *
 * - `attemptedId === null` → INSERT 가 resolve 되기도 전에 깨졌다. 커밋될 행이 없다.
 *   (연결이 죽어 서버가 INSERT 를 실행했더라도 그 트랜잭션은 열린 채 끊겨 롤백된다.)
 * - `exists === true` → **커밋됐다.** 그 레시피로 잇는다(중복을 새로 만들지 않는다).
 * - `exists === false` → 확실히 롤백됐다. 파일을 지워도 된다.
 * - `exists === null` → **모른다.** 지우지 않는다(위 비대칭 판단).
 */
export function classifySaveOutcome(attemptedId: string | null, exists: boolean | null): SaveOutcome {
  if (attemptedId === null) return 'rolled-back'
  if (exists === true) return 'committed'
  if (exists === false) return 'rolled-back'
  return 'unverified'
}

/**
 * 확인 재시도 간격. 저장이 깨진 직후의 연결은 대개 죽어 있고(11-11 은 P1017 이었다),
 * Prisma 는 **다음 쿼리에서** 다시 연결한다 — 즉 한 번 더 물어보는 것만으로 답이 바뀐다.
 * 합계 2s 로 묶는다: 여기서 길게 끌면 실패 기록(수정 3)까지 밀린다.
 */
const EXISTS_CHECK_BACKOFF_MS = [200, 600, 1_200] as const

/**
 * **"없다"는 답은 한 번 더 확인한다**(REV-021A M1).
 *
 * 서버 쪽 COMMIT 이 아직 진행 중일 때 다른 커넥션의 첫 조회가 `false` 를 볼 수 있는지는
 * 증명되지 않았다(InnoDB 는 COMMIT 이 끝난 뒤에만 보이게 하므로 창이 있다면 COMMIT 자체의
 * 길이뿐이다). 다만 **이번 사고의 직접 원인이 바로 이 오판**이라 한 번 더 막을 값이 있다 —
 * 틀리는 쪽의 비용이 비대칭이기 때문이다(사용자 영상 삭제 vs 1초 지연).
 *
 * 재확인은 **한 번만**이고 재시도를 붙이지 않는다. 더 끌면 뒤따르는 실패 기록(2.3s)까지
 * 밀린다. 두 번째가 예외로 깨지면 `null`(= 지우지 않는다)로 떨어지므로 안전한 쪽이다.
 */
const ABSENT_RECHECK_MS = 1_000

/** `null` = **확인 불가**(DB 가 답을 주지 않았다). `false` 와 구별하는 것이 핵심이다. */
async function recipeRowExists(
  userId: string,
  recipeId: string | null,
  backoffMs: readonly number[] = EXISTS_CHECK_BACKOFF_MS,
): Promise<boolean | null> {
  if (recipeId === null) return false
  for (let attempt = 0; ; attempt += 1) {
    try {
      const row = await prisma.recipe.findFirst({ where: { id: recipeId, userId }, select: { id: true } })
      return row !== null
    } catch (e) {
      const waitMs = backoffMs[attempt]
      if (waitMs === undefined) {
        console.error(
          `[recipes] 저장 결과를 ${backoffMs.length + 1}회 확인했지만 실패했습니다(recipeId=${recipeId}) — 미디어를 지우지 않습니다`,
          e,
        )
        return null
      }
      await sleep(waitMs)
    }
  }
}

/** 레시피 존재 조회 한 번. `verifyRecipeCommitted` 가 테스트에서 갈아끼우는 지점이다. */
export type RecipeProbe = (recipeId: string, backoffMs?: readonly number[]) => Promise<boolean | null>

/**
 * 커밋됐는지 확인한다. **두 번 모두 "없다"일 때만 없는 것으로 본다**(M1).
 *
 * `true`(있다)·`null`(모른다)은 그대로 돌려준다 — 둘 다 "파일을 지우지 않는다"로 가므로
 * 재확인할 이유가 없다(그래서 흔한 경로에는 지연이 붙지 않는다).
 *
 * `probe`·`recheckMs` 는 테스트 주입용이다(REV-021A M3) — **재확인을 지워도 테스트가
 * 통과하면 M1 은 아무것도 막지 않는다.** 그래서 호출 횟수까지 테스트가 붙잡는다.
 */
export async function verifyRecipeCommitted(
  userId: string,
  recipeId: string | null,
  probe: RecipeProbe = (id, backoffMs) => recipeRowExists(userId, id, backoffMs),
  recheckMs: number = ABSENT_RECHECK_MS,
): Promise<boolean | null> {
  if (recipeId === null) return false

  const first = await probe(recipeId)
  if (first !== false) return first

  if (recheckMs > 0) await sleep(recheckMs)
  // 재확인은 **재시도 없이 한 번**이다(빈 백오프) — 예외로 깨지면 `null` = 지우지 않는다.
  const second = await probe(recipeId, [])
  if (second === false) return false
  console.warn(
    `[recipes] 첫 조회에서는 없던 레시피가 재확인에서 달라졌습니다(recipeId=${recipeId}, 재확인 결과=${String(second)}) — 미디어를 지우지 않습니다`,
  )
  return second
}

/**
 * 저장 트랜잭션이 던진 뒤의 처리 — **`createRecipeFromDraft` 의 catch 본문 그 자체**다.
 *
 * 함수로 꺼낸 이유(REV-021A M-new): catch 안에 두면 `unverified` 분기를
 * `throw e` 로 바꿔도 어떤 테스트도 걸리지 않았다 — 서비스 쪽 배선이 비어 있었다.
 * 공유 NAS DB 에서 고장을 주입해 검증하는 길도 있지만 그게 가장 위험한 검증이라,
 * 확인 함수를 주입받아 **단위 테스트로** 막는다.
 *
 * 정상 반환 = 커밋됐다(그 레시피로 잇는다). 나머지는 던진다:
 *   `rolled-back` → 원래 오류 그대로(호출부가 파일을 지운다)
 *   `unverified`  → `RecipeSaveUnverifiedError`(호출부가 파일을 **지우지 않는다**)
 */
export async function resolveFailedSave(
  error: unknown,
  attemptedId: string | null,
  verify: (recipeId: string | null) => Promise<boolean | null>,
): Promise<void> {
  const outcome = classifySaveOutcome(attemptedId, await verify(attemptedId))
  if (outcome === 'rolled-back') throw error
  if (outcome === 'unverified') throw new RecipeSaveUnverifiedError(attemptedId, error)
  console.warn(
    `[recipes] 저장 트랜잭션이 실패로 보고됐지만 레시피가 남아 있습니다 — 그 레시피로 잇습니다(recipeId=${String(attemptedId)})`,
    error,
  )
}

/**
 * 저장한 레시피를 다시 읽는다. **읽기가 실패해도 미디어를 지우면 안 된다** — 행은 이미
 * 커밋돼 있다. 예전에는 여기서 평범한 `Error` 를 던져 호출부가 파일을 지웠다(두 번째 구멍).
 */
async function readBackDetail(userId: string, recipeId: string): Promise<RecipeDetailDto> {
  let detail: RecipeDetailDto | null
  try {
    detail = await getRecipeDetail(userId, recipeId)
  } catch (e) {
    throw new RecipeSaveUnverifiedError(recipeId, e)
  }
  if (detail === null) {
    throw new RecipeSaveUnverifiedError(recipeId, new Error('레시피를 저장한 뒤 다시 읽지 못했습니다'))
  }
  return detail
}

/**
 * AI 초안 → `Recipe`.
 *
 * 세 가지가 직접 입력과 다르다:
 *  1. **`nutritionEstimated = true`** — LLM 추정값이므로 상세에 '추정' 배지가 붙는다.
 *  2. **`aiFilled`** 에 AI 가 실제로 채운 분류 필드 이름만 담는다. 못 채운 필드(null)는
 *     넣지 않는다 — 빈칸에 "AI가 채운 값" 배지가 붙으면 거짓말이 된다.
 *  3. **조리시간·칼로리가 없어도 저장한다.** 직접 입력은 둘을 필수로 막지만(§7-1(4)),
 *     여기서 막으면 AI 가 숫자 하나를 못 뽑았다는 이유로 3분 걸린 분석 전체를 버리게 된다.
 *     대신 배지 없이 빈칸으로 남겨 사용자가 채우게 한다.
 */
export async function createRecipeFromDraft(userId: string, draft: RecipeDraftSave): Promise<RecipeDetailDto> {
  const aiFilled: AiFilledField[] =
    draft.aiFilled ?? AI_FILLED_FIELDS.filter((field) => draft[field] !== null && draft[field] !== undefined)

  // URL 인제스트·바코드 초안은 재료 영양이 비어 있다 — 냉장고에 같은 이름이 있으면
  // 그 값을 물려받는다(판단 ⑤). 없으면 예전처럼 빈 채로 저장된다.
  const ingredients = (await withInventoryNutrition(userId, draft.ingredients)) ?? draft.ingredients

  // **던진 id 를 바깥에 적어 둔다**(task-021 수정 2). `tx.recipe.create()` 가 resolve 된 뒤
  // 트랜잭션이 깨지면 그 행이 커밋됐는지 **알 수 없는데**, id 가 없으면 확인할 방법조차 없다.
  // Prisma 는 cuid 를 **클라이언트에서** 만들어 INSERT 에 실어 보내므로 여기서 받을 수 있다.
  let createdId: string | null = null
  let recovered = false

  try {
    await prisma.$transaction(async (tx) => {
      const created = await tx.recipe.create({
        data: {
          userId,
          sourceType: draft.sourceType,
          sourceUrl: draft.sourceUrl,
          platform: draft.platform,
          videoPath: draft.videoPath,
          thumbPath: draft.thumbPath,
          title: draft.title,
          servings: draft.servings ?? 1,
          cookTimeMin: draft.cookTimeMin,
          difficulty: draft.difficulty ?? 'NORMAL',
          cuisine: draft.cuisine,
          method: draft.method,
          tags: asJson(draft.tags),
          calories: draft.calories,
          carbG: draft.carbG,
          proteinG: draft.proteinG,
          fatG: draft.fatG,
          nutritionEstimated: draft.nutritionEstimated ?? true,
          aiFilled: asJson(aiFilled),
          summary: draft.summary,
          steps: asJson(draft.steps),
        },
        select: { id: true },
      })
      createdId = created.id
      if (ingredients.length > 0) {
        await tx.recipeIngredient.createMany({ data: ingredientRows(created.id, ingredients) })
      }
    }, RECIPE_TX_OPTIONS)
  } catch (e) {
    // 던졌다는 사실만으로 "안 생겼다"고 단정하지 않는다 — 11-11 에는 **던졌는데도** 레시피·
    // 재료 12건·조리 8단계가 온전히 남아 있었다.
    await resolveFailedSave(e, createdId, (id) => verifyRecipeCommitted(userId, id))
    recovered = true
  }

  // 트랜잭션이 성공했으면 `createdId` 는 반드시 채워져 있다. 그래도 타입을 좁혀야 하므로
  // 한 번 더 확인한다 — 여기서 null 이면 우리가 모르는 경로가 생긴 것이다.
  if (createdId === null) throw new Error('레시피를 저장했지만 id 를 알 수 없습니다')
  const detail = await readBackDetail(userId, createdId)

  // **불변식 경보**(REV-021A L3). 세 테이블이 모두 InnoDB 이고 Prisma 는 콜백이 끝난
  // 뒤에만 COMMIT 을 보내므로, Recipe INSERT 와 재료 `createMany` 사이에 COMMIT 이 나가는
  // 경로는 없다 — 즉 **이 줄은 발화할 수 없다**(11-11 에 재료 12건이 온전했던 것도 그
  // 결론과 맞는다). 그래서 `error` 가 아니라 `warn` 이다. 발화하면 그 전제가 깨진 것이니
  // 그때는 원자성 가정을 다시 검토해야 한다.
  if (recovered && detail.ingredients.length !== ingredients.length) {
    console.warn(
      `[recipes] 살려 낸 레시피의 재료 수가 다릅니다(recipeId=${createdId}, 기대 ${ingredients.length}건 · 실제 ${detail.ingredients.length}건) — 저장의 원자성 전제가 깨졌다는 뜻이다`,
    )
  }
  return detail
}

/**
 * **고친 필드를 `aiFilled` 에서 뺀다**(§7-1(4)).
 *
 * 배지는 "AI 가 찍은 값이니 확인하라"는 뜻이다. 고쳤는데도 배지가 남으면 "고쳐도 안
 * 없어지는 경고"가 되고, 그런 경고는 아무도 읽지 않게 된다.
 *
 * **같은 값으로 다시 저장한 것은 '고침'이 아니다** — 사용자가 분류 블록을 확인만 하고
 * 저장을 눌러도 값이 그대로면 AI 초기값이라는 사실은 변하지 않는다. 그래서 키가 왔는지가
 * 아니라 **값이 달라졌는지**로 판정한다.
 *
 * 바꿀 필요가 없으면 `null` 을 돌려준다(불필요한 UPDATE 를 만들지 않는다).
 */
function pruneAiFilled(
  current: { aiFilled: unknown; cuisine: string | null; difficulty: string; cookTimeMin: number | null; calories: number | null },
  scalars: Partial<RecipeScalars>,
): AiFilledField[] | null {
  const before = readAiFilled(current.aiFilled)
  if (before.length === 0) return null

  const changed = new Set<AiFilledField>()
  for (const field of AI_FILLED_FIELDS) {
    const next = scalars[field]
    if (next === undefined) continue
    if (next !== current[field]) changed.add(field)
  }
  if (changed.size === 0) return null

  const after = before.filter((f) => !changed.has(f))
  return after.length === before.length ? null : after
}

/**
 * 수정. `ingredients` 를 보내면 **통째로 교체**한다 — 부분 갱신을 지원하면 순서와 삭제를
 * 클라이언트·서버가 나눠 갖게 되고, 그 둘은 언젠가 어긋난다.
 *
 * 존재 확인과 UPDATE 를 **같은 트랜잭션 안에서** 나눈다. 밖에서 나누면 그 사이에 다른
 * 요청이 끼어들 수 있고, `updateMany` 한 방으로만 하면 **바꿀 스칼라가 하나도 없는
 * 요청**(재료만 교체)에서 count 가 0 으로 와 404 가 된다(Phase 1 meals PATCH 에서 실제로
 * 밟은 함정).
 */
export async function updateRecipe(
  userId: string,
  recipeId: string,
  body: Record<string, unknown>,
): Promise<RecipeDetailDto | null> {
  const { scalars, ingredients: parsed } = parseRecipeBody(body, 'patch')
  const apply = parseApplyIngredientNutrition(body)
  // 물려받기는 **새로 생긴 줄만**(판단 ⑤ 보강). 이미 있던 이름은 비어 있어도 그대로 둔다 —
  // 사용자가 일부러 비운 값이 저장할 때마다 되살아나면 안 된다. 트랜잭션 밖에서 먼저 끝낸다.
  const previousNames =
    parsed === undefined
      ? undefined
      : new Set(
          (
            await prisma.recipeIngredient.findMany({
              where: { recipe: { id: recipeId, userId } },
              select: { normalizedName: true },
            })
          ).map((row) => row.normalizedName),
        )
  const ingredients = await withInventoryNutrition(userId, parsed, previousNames)

  // 검증은 트랜잭션 **밖**에서 먼저 끝낸다 — 잘못된 본문 때문에 트랜잭션을 열 이유가 없다.
  const extras: Prisma.RecipeUpdateInput = {}
  const favorite = body.favorite
  if (favorite !== undefined) {
    if (typeof favorite !== 'boolean') {
      throw new InvalidInputError('favorite 는 true/false 여야 합니다')
    }
    extras.favorite = favorite
  }
  // 별점은 전용 경로(`PUT /api/recipes/:id/rating`)가 정식이지만, 상세 화면이 한 번에
  // 저장할 수 있게 여기서도 받는다. **검증·`ratedAt` 갱신은 같은 규칙을 탄다.**
  if (body.rating !== undefined) {
    const rating = parseRating(body.rating)
    extras.rating = rating
    extras.ratedAt = rating === null ? null : new Date()
  }

  const ok = await prisma.$transaction(async (tx) => {
    const found = await tx.recipe.findFirst({
      where: { id: recipeId, userId },
      // aiFilled 를 줄이려면 **바뀌기 전 값**이 필요하다. 같은 트랜잭션 안에서 읽는다 —
      // 밖에서 읽으면 그 사이 다른 요청이 고친 값과 비교하게 된다.
      // `servings` 도 같은 이유로 여기서 읽는다: 분량을 안 보낸 수정에서 **저장된 분량**으로
      // 나눠야 하는데, 밖에서 읽으면 그 사이 바뀐 분량으로 나눌 수 있다.
      select: {
        id: true,
        aiFilled: true,
        cuisine: true,
        difficulty: true,
        cookTimeMin: true,
        calories: true,
        servings: true,
      },
    })
    if (found === null) return false

    if (apply) {
      // **이 요청이 재료를 보냈으면 그것, 아니면 저장된 재료.** 화면이 보낸 합계가 아니라
      // 실제로 저장될(또는 이미 저장된) 재료에서 다시 계산한다.
      const rows =
        ingredients !== undefined
          ? toNutritionRows(ingredients)
          : (
              await tx.recipeIngredient.findMany({
                where: { recipeId },
                select: {
                  amount: true,
                  perUnitCalories: true,
                  perUnitCarbG: true,
                  perUnitProteinG: true,
                  perUnitFatG: true,
                },
              })
            ).map((row) => ({
              amount: row.amount,
              perUnit: readStoredPerUnit(row),
            }))
      applyIngredientNutrition(scalars, rows, scalars.servings ?? found.servings)
    }

    // `applyIngredientNutrition` 이 스칼라를 고친 **뒤에** Prisma 입력을 만든다 —
    // 먼저 만들면 덮어쓴 칼로리가 반영되지 않고, `pruneAiFilled` 도 옛 값을 비교한다.
    const data = { ...toRecipeData(scalars), ...extras }

    const nextAiFilled = pruneAiFilled(found, scalars)
    if (nextAiFilled !== null) data.aiFilled = asJson(nextAiFilled)

    if (Object.keys(data).length > 0) {
      await tx.recipe.update({ where: { id: recipeId }, data })
    }
    if (ingredients !== undefined) {
      await tx.recipeIngredient.deleteMany({ where: { recipeId } })
      if (ingredients.length > 0) {
        await tx.recipeIngredient.createMany({ data: ingredientRows(recipeId, ingredients) })
      }
    }
    return true
  }, RECIPE_TX_OPTIONS)

  return ok ? getRecipeDetail(userId, recipeId) : null
}

/**
 * 삭제.
 *
 * `RecipeIngredient` 는 `onDelete: Cascade` 라 함께 사라지고, `MealLog.recipeId` 는
 * `SetNull` 이라 **먹은 기록은 남는다** — 레시피를 지웠다고 지난 달력이 비면 안 된다.
 * (`MealPlan`·`ShoppingList`·`IngestJob` 도 `SetNull`.)
 *
 * ⚠️ **`SharePost` 는 `SetNull` 이 아니라 `Cascade` 다**(`schema.prisma:468`). 이 주석이
 * 한동안 `SetNull` 이라고 적고 있었는데 스키마와 달랐다 — 즉 공유 기록은 **행째 사라진다.**
 *
 * **영상·썸네일·공유 산출물 파일도 함께 지운다.** cascade 는 행만 지우므로 파일은 그대로
 * 남는다 — URL 로 받은 영상이 한 건에 30MB 고(2026-09-12 실측) 공유 카드는 한 장에 최대
 * 8MB 다. 아무도 참조하지 않는 파일이 디스크에만 쌓인다. 파일 삭제 실패가 레시피 삭제를
 * 되돌리지는 않는다.
 */
export async function deleteRecipe(userId: string, recipeId: string): Promise<boolean> {
  // 지우기 전에 경로를 읽어 둔다 — 지운 뒤에는 어디 있었는지 알 방법이 없다.
  // (`SharePost` 도 마찬가지다: cascade 로 행이 먼저 사라지면 `assetPath` 를 되찾을 수 없다.)
  const row = await prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: { videoPath: true, thumbPath: true },
  })
  const sharePaths = row ? await recipeShareAssetPaths(userId, recipeId) : []

  const removed = await prisma.recipe.deleteMany({ where: { id: recipeId, userId } })
  if (removed.count === 0) return false
  if (row) {
    // 중복을 접는다 — `kind: 'VIDEO'` 공유의 `assetPath` 는 **`videoPath` 와 같은 파일**이다.
    // 그대로 넘기면 두 번째 unlink 가 ENOENT 경고만 남긴다.
    const unique = [...new Set([row.videoPath, row.thumbPath, ...sharePaths])]
    await removeStoredFiles(unique)
  }
  return true
}

/**
 * 별점 저장(§7-1(5)). `null` 은 '지우기' 다.
 *
 * `rating` 을 바꿀 때 **항상 `ratedAt` 을 함께** 쓴다 — 둘이 따로 놀면 "점수는 있는데
 * 언제 준 건지 모르는" 행이 생기고, 최신값 판정(평균이 아니다)의 근거가 사라진다.
 */
export async function setRecipeRating(
  userId: string,
  recipeId: string,
  value: unknown,
): Promise<RecipeDetailDto | null> {
  const rating = parseRating(value)
  const updated = await prisma.recipe.updateMany({
    where: { id: recipeId, userId },
    data: { rating, ratedAt: rating === null ? null : new Date() },
  })
  if (updated.count === 0) return null
  return getRecipeDetail(userId, recipeId)
}

/** 즐겨찾기 토글(§7-1(5)). */
export async function setRecipeFavorite(
  userId: string,
  recipeId: string,
  value: unknown,
): Promise<RecipeDetailDto | null> {
  if (typeof value !== 'boolean') throw new InvalidInputError('favorite 는 true/false 여야 합니다')
  const updated = await prisma.recipe.updateMany({
    where: { id: recipeId, userId },
    data: { favorite: value },
  })
  if (updated.count === 0) return null
  return getRecipeDetail(userId, recipeId)
}
