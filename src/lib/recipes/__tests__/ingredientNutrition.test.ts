/**
 * 재료 영양 합산 회귀 테스트 (task-014).
 *
 * **왜 테스트로 고정하나**: 이 산술의 오류는 눈으로 안 잡힌다. 총량과 1인분을 섞으면
 * 숫자가 "그럴듯하게" 나오고, 부분합은 실제보다 낮은 값이 목록·추천·분석·리포트까지
 * 조용히 흘러간다. 저장된 뒤에는 어느 기준이었는지 알 방법이 없어 되돌릴 수 없다.
 *
 * 고정하는 계약:
 * 1. **합산은 총량, 저장은 1인분** — `perServing = total ÷ servings` (판단 ①).
 * 2. **`perUnit` 은 1단위당이다** — 양을 바꾸면 곱한 결과가 따라온다 (판단 ②).
 * 3. **부분합은 부분합이라고 말한다** — 몇 개 중 몇 개를 셌는지가 응답에 있다 (판단 ③).
 * 4. **영양 없는 재료는 0 을 보태지 않는다** — 합계에서 아예 빠진다.
 * 5. **영양이 하나도 없으면 레시피 영양칸을 건드리지 않는다** — 손으로 넣은 값이 0 으로
 *    덮이면 안 된다.
 * 6. `perUnit` 네 칸은 **함께 차거나 함께 빈다** — 부분 입력은 400 이다.
 *
 * 실행:
 *   cd ~/.node-local/themeal && node --import tsx --test \
 *     <NFS>/src/lib/recipes/__tests__/ingredientNutrition.test.ts
 */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'

import type { Macros } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { parseIngredients, parseRecipeBody } from '@/lib/recipes/dto'
import { summarizeIngredientNutrition, servingsOf } from '@/lib/recipes/nutrition'
import {
  applyIngredientNutrition,
  createRecipe,
  getRecipeDetail,
  parseApplyIngredientNutrition,
  updateRecipe,
} from '@/lib/recipes/service'
import type { RecipeScalars } from '@/lib/recipes/dto'
import { declaredTooLarge, sniffVideoExt } from '@/lib/recipes/media'

/** `양파 1g당` 처럼 쓰기 쉽게 — 테스트가 읽히는 것이 목적이다. */
function per(calories: number, carbG = 0, proteinG = 0, fatG = 0): Macros {
  return { calories, carbG, proteinG, fatG }
}

// ── 1. 총량과 1인분 ─────────────────────────────────────────────────────

test('합산은 총량이고 저장은 1인분 — perServing = total ÷ servings', () => {
  // 양파 200g(1g당 0.4kcal) + 돼지고기 300g(1g당 2.4kcal) = 80 + 720 = 800kcal (총량)
  const rows = [
    { amount: 200, perUnit: per(0.4, 0.09) },
    { amount: 300, perUnit: per(2.4, 0, 0.17) },
  ]

  const one = summarizeIngredientNutrition(rows, 1)
  assert.equal(one.total.calories, 800)
  assert.equal(one.perServing.calories, 800, '1인분이면 총량과 같다')

  const four = summarizeIngredientNutrition(rows, 4)
  assert.equal(four.total.calories, 800, '분량을 바꿔도 **총량은 그대로**다')
  assert.equal(four.perServing.calories, 200, '1인분만 줄어든다')
  assert.equal(four.servings, 4)
})

test('분량을 바꿔도 총량은 안 바뀐다 — 두 기준을 섞으면 값이 배수로 틀어진다', () => {
  const rows = [{ amount: 100, perUnit: per(3) }]
  const totals = [1, 2, 3, 6].map((n) => summarizeIngredientNutrition(rows, n))
  for (const s of totals) assert.equal(s.total.calories, 300)
  assert.deepEqual(
    totals.map((s) => s.perServing.calories),
    [300, 150, 100, 50],
  )
})

test('분량이 비었거나 0 이하면 1인분으로 본다 — 저장 경로(servings ?? 1)와 같은 규칙', () => {
  assert.equal(servingsOf(null), 1)
  assert.equal(servingsOf(undefined), 1)
  assert.equal(servingsOf(0), 1)
  assert.equal(servingsOf(-3), 1)
  assert.equal(servingsOf(2.4), 2, '정수로 접는다')

  const rows = [{ amount: 10, perUnit: per(10) }]
  assert.equal(summarizeIngredientNutrition(rows, 0).perServing.calories, 100, '0 으로 나누지 않는다')
  assert.equal(
    Number.isFinite(summarizeIngredientNutrition(rows, 0).perServing.calories),
    true,
    'Infinity 가 저장 경로로 흘러가면 안 된다',
  )
})

// ── 2. perUnit 은 1단위당 ───────────────────────────────────────────────

test('perUnit 은 1단위당이다 — 양을 바꾸면 곱한 결과가 따라온다', () => {
  const perUnit = per(0.4, 0.09, 0.011, 0.001)
  const at200 = summarizeIngredientNutrition([{ amount: 200, perUnit }], 1)
  const at300 = summarizeIngredientNutrition([{ amount: 300, perUnit }], 1)

  assert.equal(at200.total.calories, 80)
  assert.equal(at300.total.calories, 120)
  // 총량만 저장했다면 200 → 300 으로 고칠 때 무엇을 곱할지 알 수 없다. 그것이
  // `perUnit` 을 저장하는 이유다(판단 ②).
  assert.equal(at300.total.calories / at200.total.calories, 1.5)
})

test('아주 작은 1단위당 값도 곱하면 살아난다 — 소수 4자리를 지키는 이유', () => {
  // 밥 1g당 탄수화물 0.3524g × 210g = 74.004g. 1자리로 접었으면(0.4) 84g 이 된다.
  const s = summarizeIngredientNutrition([{ amount: 210, perUnit: per(1.43, 0.3524) }], 1)
  assert.equal(s.total.carbG, 74)
})

// ── 3·4. 부분합과 영양 없는 재료 ────────────────────────────────────────

test('영양 없는 재료는 0 을 보태지 않고 합계에서 빠진다', () => {
  const s = summarizeIngredientNutrition(
    [
      { amount: 200, perUnit: per(0.4) },
      { amount: 100, perUnit: null }, // 아직 안 찾음
      { amount: 50, perUnit: per(2) },
    ],
    1,
  )
  assert.equal(s.total.calories, 80 + 100)
  assert.equal(s.countedCount, 2)
  assert.equal(s.ingredientCount, 3)
  assert.equal(s.missingNutrition, 1)
  assert.equal(s.partial, true, '3개 중 2개면 부분합이다')
})

test('영양은 있는데 수량이 없으면 1 로 지어내지 않는다', () => {
  // `소금 약간` — 곱할 것이 없다.
  const s = summarizeIngredientNutrition(
    [
      { amount: null, perUnit: per(0) },
      { amount: 0, perUnit: per(100) },
      { amount: 100, perUnit: per(1) },
    ],
    1,
  )
  assert.equal(s.total.calories, 100, '수량 없는 줄은 합계에 못 들어간다')
  assert.equal(s.missingAmount, 2)
  assert.equal(s.countedCount, 1)
})

test('전부 찾았으면 partial 이 아니고, 하나도 못 찾았으면 countedCount 가 0 이다', () => {
  const all = summarizeIngredientNutrition(
    [
      { amount: 1, perUnit: per(10) },
      { amount: 2, perUnit: per(20) },
    ],
    1,
  )
  assert.equal(all.partial, false)
  assert.equal(all.total.calories, 50)

  const none = summarizeIngredientNutrition([{ amount: 1, perUnit: null }], 1)
  assert.equal(none.countedCount, 0)
  assert.equal(none.partial, false, '하나도 못 셌으면 "부분"이 아니라 "없음"이다')
  assert.deepEqual(none.total, { calories: 0, carbG: 0, proteinG: 0, fatG: 0 })

  const empty = summarizeIngredientNutrition([], 4)
  assert.equal(empty.ingredientCount, 0)
  assert.equal(empty.countedCount, 0)
  assert.equal(empty.partial, false)
})

test('반올림은 마지막에 한 번만 — 재료마다 접으면 오차가 쌓인다', () => {
  // 0.04kcal 짜리 10줄. 줄마다 반올림했다면 0, 통째로 더하면 0.4 → 0 (칼로리는 정수)
  // 그램은 소수 1자리라 차이가 드러난다: 0.04 × 10 = 0.4
  const rows = Array.from({ length: 10 }, () => ({ amount: 1, perUnit: per(0, 0.04) }))
  assert.equal(summarizeIngredientNutrition(rows, 1).total.carbG, 0.4)
})

// ── 5. 레시피 영양칸에 넣기 ─────────────────────────────────────────────

test('applyIngredientNutrition 은 1인분을 쓴다 — 총량이 아니다', () => {
  const scalars: Partial<RecipeScalars> = {}
  const summary = applyIngredientNutrition(
    scalars,
    [
      { amount: 200, perUnit: per(0.4, 0.09) },
      { amount: 300, perUnit: per(2.4, 0, 0.17) },
    ],
    4,
  )
  assert.equal(summary.total.calories, 800)
  assert.equal(scalars.calories, 200, '저장되는 것은 1인분이다')
  assert.equal(scalars.nutritionEstimated, true, '웹검색 결과도 추정값이다(판단 ⑥)')
})

test('영양이 하나도 없으면 레시피 영양칸을 건드리지 않는다', () => {
  // 사용자가 손으로 넣은 값이 0 으로 덮이면 안 된다.
  const scalars: Partial<RecipeScalars> = { calories: 520, carbG: 40, nutritionEstimated: false }
  const summary = applyIngredientNutrition(scalars, [{ amount: 100, perUnit: null }], 1)

  assert.equal(summary.countedCount, 0)
  assert.equal(scalars.calories, 520, '손으로 넣은 값이 살아 있어야 한다')
  assert.equal(scalars.carbG, 40)
  assert.equal(scalars.nutritionEstimated, false, '배지도 건드리지 않는다')
})

test('부분합이라도 사용자가 눌렀으면 넣는다 — 다만 몇 개인지 함께 돌려준다', () => {
  const scalars: Partial<RecipeScalars> = { calories: 999 }
  const summary = applyIngredientNutrition(
    scalars,
    [
      { amount: 100, perUnit: per(1) },
      { amount: 100, perUnit: null },
      { amount: 100, perUnit: null },
    ],
    1,
  )
  assert.equal(scalars.calories, 100)
  assert.equal(summary.partial, true)
  assert.equal(summary.countedCount, 1)
  assert.equal(summary.ingredientCount, 3, '화면이 `1/3개 기준` 을 적을 수 있어야 한다')
})

test('합계가 상한을 넘으면 조용히 자르지 않고 던진다', () => {
  const scalars: Partial<RecipeScalars> = {}
  assert.throws(
    () => applyIngredientNutrition(scalars, [{ amount: 100_000, perUnit: per(10) }], 1),
    InvalidInputError,
  )
  assert.equal(scalars.calories, undefined, '던졌으면 아무것도 안 바뀐 상태여야 한다')
})

test('applyIngredientNutrition 플래그는 boolean 만 받는다', () => {
  assert.equal(parseApplyIngredientNutrition({}), false, '기본은 끔')
  assert.equal(parseApplyIngredientNutrition({ applyIngredientNutrition: null }), false)
  assert.equal(parseApplyIngredientNutrition({ applyIngredientNutrition: true }), true)
  assert.throws(
    () => parseApplyIngredientNutrition({ applyIngredientNutrition: 'yes' }),
    InvalidInputError,
    '문자열 "false" 가 참으로 읽히는 사고를 막는다',
  )
})

// ── 6. 입력 검증 ────────────────────────────────────────────────────────

test('perUnit 네 칸은 함께 차거나 함께 빈다', () => {
  const ok = parseIngredients([
    { name: '양파', amount: 200, unit: 'g', perUnit: per(0.4, 0.09, 0.011, 0.001) },
  ])
  assert.deepEqual(ok[0].perUnit, { calories: 0.4, carbG: 0.09, proteinG: 0.011, fatG: 0.001 })

  // 칼로리만 보내면 400 — 그 재료가 "찾음"으로 세어지면서 탄단지에 0 을 보태면
  // 합계가 조용히 낮아진다.
  assert.throws(
    () => parseIngredients([{ name: '양파', amount: 200, perUnit: { calories: 40 } }]),
    InvalidInputError,
  )
  assert.throws(
    () => parseIngredients([{ name: '양파', perUnit: { calories: 1, carbG: 1, proteinG: 1 } }]),
    InvalidInputError,
  )
})

test('perUnit 없이 보낸 재료는 영양 없음으로 저장된다 — 기존 레시피의 정상 상태다', () => {
  const rows = parseIngredients([{ name: '소금', amount: 1, unit: '작은술' }])
  assert.equal(rows[0].perUnit, null)
  assert.equal(rows[0].nutritionSource, null)
})

test('영양 없는 재료에 출처만 남지 않는다', () => {
  const rows = parseIngredients([{ name: '소금', nutritionSource: '식품안전나라' }])
  assert.equal(rows[0].perUnit, null)
  assert.equal(rows[0].nutritionSource, null, '값이 없는데 출처만 있으면 화면이 그릴 수 없다')
})

test('출처는 §8-1 계약이라 그대로 실려 간다 — 길면 400', () => {
  const rows = parseIngredients([
    { name: '양파', amount: 200, perUnit: per(0.4), nutritionSource: '식품안전나라' },
  ])
  assert.equal(rows[0].nutritionSource, '식품안전나라')

  assert.throws(
    () =>
      parseIngredients([
        { name: '양파', amount: 200, perUnit: per(0.4), nutritionSource: 'x'.repeat(81) },
      ]),
    InvalidInputError,
    'DB VARCHAR 에서 500 이 나기 전에 400 으로 막는다',
  )
})

test('perUnit 은 소수 4자리로 접는다 — 1자리로 접으면 곱할 때 10% 넘게 틀어진다', () => {
  const rows = parseIngredients([{ name: '밥', amount: 210, perUnit: per(1.43, 0.35243333) }])
  assert.equal(rows[0].perUnit?.carbG, 0.3524)
})

test('음수 영양은 받지 않는다', () => {
  assert.throws(
    () => parseIngredients([{ name: '양파', amount: 1, perUnit: per(-1) }]),
    InvalidInputError,
  )
})

test('parseRecipeBody 는 재료의 perUnit 을 그대로 통과시킨다 — 바코드·직접입력이 같은 길이다', () => {
  const { ingredients } = parseRecipeBody(
    {
      title: '김치찌개',
      ingredients: [
        { name: '돼지고기', amount: 300, unit: 'g', perUnit: per(2.4), nutritionSource: 'openfoodfacts' },
        { name: '김치', amount: 200, unit: 'g' },
      ],
    },
    'create',
  )
  assert.equal(ingredients?.length, 2)
  assert.equal(ingredients?.[0].perUnit?.calories, 2.4)
  assert.equal(ingredients?.[0].nutritionSource, 'openfoodfacts')
  assert.equal(ingredients?.[1].perUnit, null)
})

// ── 7. DB 왕복 ──────────────────────────────────────────────────────────
//
// 순수 함수 테스트가 산술을 고정하고, 여기서는 **그 값이 실제로 저장되고 다시 읽히는지**를
// 본다. 특히 `PATCH` 에서 재료를 안 보냈을 때 **저장된 재료**로 계산하는 경로는 DB 없이
// 확인할 수 없다 — 그 경로가 빠지면 "분량만 고쳤는데 칼로리가 0 이 되는" 결함이 된다.

const DB = process.env.DATABASE_URL ? false : 'DATABASE_URL 미설정 — DB 테스트 건너뜀'

let userId = ''
let strangerId = ''

/**
 * 테스트 사용자를 지운다.
 *
 * **DB 행만 지우면 안 된다** — 이 파일은 실제로 `DATA_ROOT` 에 파일을 쓴다. cascade 는
 * 행만 지우므로(`lib/storage/removeStored.ts` 머리말) 테스트를 돌릴 때마다
 * `users/<테스트id>/thumbs/*.png` 가 남아 개인 NAS 에 쌓인다. 실제로 두 번 돌린 뒤
 * 디렉터리 두 개가 남은 것을 확인하고 여기에 정리를 넣었다.
 *
 * `removeDirIfInside` 는 `DATA_ROOT` 밖과 루트 자체를 거부한다 — 테스트가 엉뚱한 곳을
 * 지우는 사고를 구조적으로 막는다.
 */
async function purge(id: string) {
  if (id === '') return
  await prisma.recipeIngredient.deleteMany({ where: { recipe: { userId: id } } })
  await prisma.recipe.deleteMany({ where: { userId: id } })
  await prisma.user.deleteMany({ where: { id } })

  if (!process.env.DATA_ROOT) return
  const { removeDirIfInside } = await import('@/lib/ingest/paths')
  const { getDataRoot } = await import('@/lib/ai/visionClient')
  const path = await import('node:path')
  await removeDirIfInside(path.join(getDataRoot(), 'users', id))
}

before(async () => {
  if (DB !== false) return
  const stamp = Date.now()
  const owner = await prisma.user.create({
    data: {
      email: `dev-ingnutri-owner-${stamp}@example.invalid`,
      provider: 'dev-ingnutri-test',
      oauthId: `dev-ingnutri-owner-${stamp}`,
    },
  })
  const stranger = await prisma.user.create({
    data: {
      email: `dev-ingnutri-other-${stamp}@example.invalid`,
      provider: 'dev-ingnutri-test',
      oauthId: `dev-ingnutri-other-${stamp}`,
    },
  })
  userId = owner.id
  strangerId = stranger.id
})

after(async () => {
  await purge(userId)
  await purge(strangerId)
  await prisma.$disconnect()
})

test('재료의 1단위당 영양과 출처가 그대로 왕복한다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '왕복 테스트',
    cookTimeMin: 20,
    calories: 300,
    servings: 2,
    ingredients: [
      { name: '양파', amount: 200, unit: 'g', perUnit: per(0.4, 0.09), nutritionSource: '식품안전나라' },
      { name: '소금', amount: 1, unit: '작은술' },
    ],
  })

  const [onion, salt] = recipe.ingredients
  assert.deepEqual(onion.perUnit, { calories: 0.4, carbG: 0.09, proteinG: 0, fatG: 0 })
  assert.equal(onion.nutritionSource, '식품안전나라', '§8-1 — 출처는 반드시 화면까지 간다')
  assert.equal(salt.perUnit, null, '안 찾은 재료는 null 이고 그게 정상이다')
  assert.equal(salt.nutritionSource, null)
})

test('상세 응답의 nutritionSummary 는 총량과 1인분을 나란히 담는다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '합계 카드',
    cookTimeMin: 20,
    calories: 999,
    servings: 4,
    ingredients: [
      { name: '양파', amount: 200, unit: 'g', perUnit: per(0.4) },
      { name: '돼지고기', amount: 300, unit: 'g', perUnit: per(2.4) },
      { name: '소금', amount: 1, unit: '작은술' },
    ],
  })

  const s = recipe.nutritionSummary
  assert.equal(s.total.calories, 800, '총량')
  assert.equal(s.perServing.calories, 200, '1인분')
  assert.equal(s.servings, 4)
  assert.equal(s.countedCount, 2)
  assert.equal(s.ingredientCount, 3)
  assert.equal(s.partial, true)
  // 사용자가 넣은 999 는 **덮이지 않았다** — 넣기를 안 눌렀기 때문이다(판단 ③).
  assert.equal(recipe.calories, 999)
})

test('applyIngredientNutrition 없이 저장하면 영양칸이 조용히 덮이지 않는다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '자동 덮어쓰기 금지',
    cookTimeMin: 20,
    calories: 520,
    carbG: 40,
    ingredients: [{ name: '밥', amount: 210, unit: 'g', perUnit: per(1.43, 0.3524) }],
  })
  assert.equal(recipe.calories, 520)
  assert.equal(recipe.carbG, 40)
  assert.equal(recipe.nutritionEstimated, false, '직접 입력은 추정이 아니다')
})

test('applyIngredientNutrition 은 화면이 보낸 합계가 아니라 재료에서 다시 계산한다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '서버가 권위다',
    cookTimeMin: 20,
    // 화면이 엉뚱한 합계를 보내도(여기서는 **총량 800 을 1인분 칸에 잘못 넣은** 흔한 실수)
    // 무시되고 서버 계산값이 이긴다.
    //
    // ⚠️ 다만 **범위 검증은 그대로 탄다** — 상한(20,000kcal)을 넘는 값은 덮어쓰기 전에
    // 400 이다. 어차피 덮일 값이라고 범위 밖 입력을 통과시키면, 화면의 버그가 어느
    // 요청에서는 조용히 넘어가고 어느 요청에서는 막히는 상태가 된다.
    calories: 800,
    carbG: 1,
    ingredients: [
      { name: '양파', amount: 200, unit: 'g', perUnit: per(0.4, 0.09) },
      { name: '돼지고기', amount: 300, unit: 'g', perUnit: per(2.4, 0, 0.17) },
    ],
    servings: 4,
    applyIngredientNutrition: true,
  })

  assert.equal(recipe.calories, 200, '800kcal(총량) ÷ 4인분')
  assert.equal(recipe.carbG, 4.5, '18g ÷ 4인분')
  assert.equal(recipe.nutritionEstimated, true, '웹검색 결과도 추정값이다(판단 ⑥)')
})

test('PATCH 가 재료를 안 보내면 **저장된 재료**로 다시 계산한다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '분량만 고치기',
    cookTimeMin: 20,
    calories: 300,
    servings: 2,
    ingredients: [{ name: '돼지고기', amount: 400, unit: 'g', perUnit: per(2.4) }],
  })
  assert.equal(recipe.nutritionSummary.total.calories, 960)

  // 분량만 4인분으로 바꾸고 `영양칸에 넣기`. 재료는 안 보낸다.
  const patched = await updateRecipe(userId, recipe.id, {
    servings: 4,
    applyIngredientNutrition: true,
  })
  assert.equal(patched?.calories, 240, '960 ÷ 4 — 저장된 재료를 읽어 계산해야 나오는 값')
  assert.equal(patched?.nutritionSummary.total.calories, 960, '총량은 분량과 무관하다')
  assert.equal(patched?.ingredients.length, 1, '재료를 안 보냈으니 지워지면 안 된다')
})

test('PATCH 가 재료를 보내면 **보낸 재료**로 계산한다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '재료 교체',
    cookTimeMin: 20,
    calories: 300,
    servings: 1,
    ingredients: [{ name: '돼지고기', amount: 400, unit: 'g', perUnit: per(2.4) }],
  })

  const patched = await updateRecipe(userId, recipe.id, {
    ingredients: [{ name: '두부', amount: 300, unit: 'g', perUnit: per(0.8) }],
    applyIngredientNutrition: true,
  })
  assert.equal(patched?.calories, 240, '옛 재료(960)가 아니라 새 재료(240)')
  assert.equal(patched?.ingredients[0].name, '두부')
})

test('재료 영양이 하나도 없으면 PATCH 도 영양칸을 건드리지 않는다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '영양 없는 재료뿐',
    cookTimeMin: 20,
    calories: 450,
    ingredients: [{ name: '소금', amount: 1, unit: '작은술' }],
  })

  const patched = await updateRecipe(userId, recipe.id, { applyIngredientNutrition: true })
  assert.equal(patched?.calories, 450, '손으로 넣은 값이 0 으로 덮이면 안 된다')
  assert.equal(patched?.nutritionEstimated, false)
})

test('남의 레시피는 없는 것처럼 보인다 — 재료 영양이 붙어도 같다', { skip: DB }, async () => {
  const theirs = await createRecipe(strangerId, {
    title: '남의 레시피',
    cookTimeMin: 10,
    calories: 300,
    ingredients: [{ name: '양파', amount: 200, unit: 'g', perUnit: per(0.4) }],
  })

  assert.equal(await getRecipeDetail(userId, theirs.id), null)
  assert.equal(await updateRecipe(userId, theirs.id, { applyIngredientNutrition: true }), null)

  // 남이 부른 요청이 실제로 아무것도 못 바꿨는지 확인한다.
  const still = await getRecipeDetail(strangerId, theirs.id)
  assert.equal(still?.calories, 300)
})

// ── 8. 미디어 업로드 판정 ───────────────────────────────────────────────
//
// 형식은 **선언(`file.type`·확장자)이 아니라 앞머리 바이트로** 판정한다. 저장된 파일은
// 나중에 이 서버가 내보내므로(`serveStoredFile`), 이미지·영상이 아닌 것을 그 자리에
// 두면 안 된다(`saveAvatar`·`savePhoto` 와 같은 근거).

function bytes(...v: number[]): Uint8Array {
  return new Uint8Array(v)
}
/** `ftyp` + 브랜드 4글자 짜리 ISO-BMFF 앞머리. */
function ftyp(brand: string): Uint8Array {
  const head = new Uint8Array(16)
  head.set([0x00, 0x00, 0x00, 0x18], 0) // box size
  head.set([0x66, 0x74, 0x79, 0x70], 4) // 'ftyp'
  for (let i = 0; i < 4; i += 1) head[8 + i] = brand.charCodeAt(i)
  return head
}

test('영상 형식은 앞머리 바이트로 판정한다', () => {
  assert.equal(sniffVideoExt(ftyp('isom')), '.mp4')
  assert.equal(sniffVideoExt(ftyp('mp42')), '.mp4')
  assert.equal(sniffVideoExt(ftyp('avc1')), '.mp4')
  // EBML — WebM
  assert.equal(sniffVideoExt(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00)), '.webm')
})

test('QuickTime 은 거절한다 — 받아 두고 안 열리는 것보다 낫다', () => {
  // `serveStoredFile` 의 MIME 표에 `.mov` 가 없다. `video/mp4` 로 내보내면 브라우저가
  // 못 여는 경우가 있어, 업로드할 때 말해 주는 편이 낫다.
  assert.equal(sniffVideoExt(ftyp('qt  ')), null)
})

test('영상이 아닌 것은 확장자가 무엇이든 거절한다', () => {
  // PNG 를 `.mp4` 로 이름만 바꿔 보낸 경우
  assert.equal(sniffVideoExt(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), null)
  // HTML
  assert.equal(sniffVideoExt(new TextEncoder().encode('<!doctype html><script>')), null)
  assert.equal(sniffVideoExt(bytes()), null, '빈 파일')
  assert.equal(sniffVideoExt(bytes(0x66, 0x74, 0x79, 0x70)), null, 'ftyp 가 0번지에 있으면 아니다')
})

test('Content-Length 로 미리 자른다 — 헤더가 없으면 통과시키고 실제 바이트로 다시 센다', () => {
  const withLen = (n: string | null) =>
    new Request('http://x/y', {
      method: 'POST',
      body: 'x',
      headers: n === null ? {} : { 'content-length': n },
    })

  assert.equal(declaredTooLarge(withLen('100'), 50), true)
  assert.equal(declaredTooLarge(withLen('50'), 50), false, '같은 크기는 통과')
  assert.equal(declaredTooLarge(withLen(null), 50), false, '헤더가 없으면 막지 않는다')
  assert.equal(declaredTooLarge(withLen('nonsense'), 50), false, '못 읽는 값으로 막지 않는다')
})

// ── 9. 미디어 저장 왕복 (DATA_ROOT 필요) ────────────────────────────────
//
// 라우트는 얇다(인증 → `formData()` → 서비스 → 오류 매핑, `api/profile/avatar` 와 같은 모양).
// **실제로 위험한 것은 서비스 쪽**이라 그쪽을 직접 부른다: 경계 밖으로 못 쓰는지, 남의
// 레시피를 못 건드리는지, 교체할 때 옛 파일이 정말 지워지는지.

const MEDIA_DB = DB !== false ? DB : process.env.DATA_ROOT ? false : 'DATA_ROOT 미설정 — 건너뜀'

/** 최소한의 유효 PNG 앞머리 + 꼬리. 내용은 안 보고 **앞머리로만** 판정한다. */
function pngFile(name = 'a.png'): File {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  return new File([new Uint8Array([...head, ...new Array(64).fill(0x00)])], name, { type: 'image/png' })
}

test('사진을 올리면 DATA_ROOT 안에 저장되고 상세에 뜬다', { skip: MEDIA_DB }, async () => {
  const { setRecipePhoto } = await import('@/lib/recipes/media')
  const { resolveInsideDataRoot } = await import('@/lib/ai/visionClient')
  const fsp = await import('node:fs/promises')

  const recipe = await createRecipe(userId, { title: '사진 붙이기', cookTimeMin: 10, calories: 300 })
  assert.equal(recipe.hasThumb, false)

  const after1 = await setRecipePhoto(userId, recipe.id, pngFile())
  assert.equal(after1?.hasThumb, true, '상세가 곧바로 사진 있음으로 바뀐다')

  const row = await prisma.recipe.findUnique({ where: { id: recipe.id }, select: { thumbPath: true } })
  const stored = row?.thumbPath ?? ''
  // **상대 경로로 저장한다** — DATA_ROOT 가 바뀌면 절대 경로는 전부 무효가 된다.
  assert.equal(stored.startsWith('/'), false, `상대 경로여야 한다: ${stored}`)
  assert.match(stored, /^users\/[^/]+\/thumbs\/recipe-[0-9a-f]{16}\.png$/, '파일명은 서버가 만든다')

  const abs = resolveInsideDataRoot(stored, { mustExist: true })
  assert.equal((await fsp.stat(abs)).isFile(), true)
})

test('사진을 바꾸면 옛 파일이 지워진다 — 참조 없는 파일이 디스크에 쌓이면 안 된다', { skip: MEDIA_DB }, async () => {
  const { setRecipePhoto } = await import('@/lib/recipes/media')
  const { DataPathError, resolveInsideDataRoot } = await import('@/lib/ai/visionClient')

  const recipe = await createRecipe(userId, { title: '사진 교체', cookTimeMin: 10, calories: 300 })
  await setRecipePhoto(userId, recipe.id, pngFile())
  const first =
    (await prisma.recipe.findUnique({ where: { id: recipe.id }, select: { thumbPath: true } }))
      ?.thumbPath ?? ''

  await setRecipePhoto(userId, recipe.id, pngFile())
  const second =
    (await prisma.recipe.findUnique({ where: { id: recipe.id }, select: { thumbPath: true } }))
      ?.thumbPath ?? ''

  // 난수 이름이라 주소가 달라진다 — 같은 이름으로 덮어쓰면 캐시가 한 시간 동안 옛 사진을 준다.
  assert.notEqual(first, second)
  // 파일이 없으면 `resolveInsideDataRoot({mustExist:true})` 가 `DataPathError` 를 던진다.
  assert.throws(
    () => resolveInsideDataRoot(first, { mustExist: true }),
    DataPathError,
    '옛 파일은 사라져 있어야 한다',
  )
})

test('사진을 지우면 파일도 사라진다 — 없어도 두 번 눌러 성공한다', { skip: MEDIA_DB }, async () => {
  const { clearRecipePhoto, setRecipePhoto } = await import('@/lib/recipes/media')
  const { DataPathError, resolveInsideDataRoot } = await import('@/lib/ai/visionClient')

  const recipe = await createRecipe(userId, { title: '사진 삭제', cookTimeMin: 10, calories: 300 })
  await setRecipePhoto(userId, recipe.id, pngFile())
  const stored =
    (await prisma.recipe.findUnique({ where: { id: recipe.id }, select: { thumbPath: true } }))
      ?.thumbPath ?? ''

  const cleared = await clearRecipePhoto(userId, recipe.id)
  assert.equal(cleared?.hasThumb, false)
  assert.throws(() => resolveInsideDataRoot(stored, { mustExist: true }), DataPathError)

  const again = await clearRecipePhoto(userId, recipe.id)
  assert.equal(again?.hasThumb, false, '멱등 — 없어도 성공이다')
})

test('남의 레시피에는 파일을 못 붙인다 — 디스크도 건드리지 않는다', { skip: MEDIA_DB }, async () => {
  const { clearRecipePhoto, setRecipePhoto } = await import('@/lib/recipes/media')

  const theirs = await createRecipe(strangerId, { title: '남의 것', cookTimeMin: 10, calories: 300 })
  assert.equal(await setRecipePhoto(userId, theirs.id, pngFile()), null, 'null → 라우트 404')
  assert.equal(await clearRecipePhoto(userId, theirs.id), null)
  assert.equal(await setRecipePhoto(userId, 'nope-does-not-exist', pngFile()), null)

  const still = await prisma.recipe.findUnique({ where: { id: theirs.id }, select: { thumbPath: true } })
  assert.equal(still?.thumbPath, null, '남이 부른 요청이 아무것도 못 바꿔야 한다')
})

test('이미지가 아닌 것은 확장자가 무엇이든 거절한다', { skip: MEDIA_DB }, async () => {
  const { setRecipePhoto } = await import('@/lib/recipes/media')

  const recipe = await createRecipe(userId, { title: '위장 파일', cookTimeMin: 10, calories: 300 })
  // `image/png` 라고 **말하는** HTML. 선언이 아니라 앞머리 바이트로 판정한다.
  const fake = new File([new TextEncoder().encode('<!doctype html><script>alert(1)</script>')], 'x.png', {
    type: 'image/png',
  })
  await assert.rejects(() => setRecipePhoto(userId, recipe.id, fake), InvalidInputError)

  const row = await prisma.recipe.findUnique({ where: { id: recipe.id }, select: { thumbPath: true } })
  assert.equal(row?.thumbPath, null, '거절했으면 경로가 남으면 안 된다')
})

test('빈 파일은 거절한다', { skip: MEDIA_DB }, async () => {
  const { setRecipePhoto } = await import('@/lib/recipes/media')
  const recipe = await createRecipe(userId, { title: '빈 파일', cookTimeMin: 10, calories: 300 })
  await assert.rejects(
    () => setRecipePhoto(userId, recipe.id, new File([], 'e.png', { type: 'image/png' })),
    InvalidInputError,
  )
})
