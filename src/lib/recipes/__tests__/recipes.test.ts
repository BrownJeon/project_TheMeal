/**
 * 레시피 도메인 회귀 테스트.
 *
 * 순수 함수(분류 상수·정규화·매칭·쿼리 파싱)는 언제나 돌고, DB가 필요한 부분은
 * `DATABASE_URL` 이 있을 때만 돈다. 실행:
 *   cd ~/.node-local/themeal && set -a && . <NFS>/.env && set +a \
 *     && NODE_PATH=$PWD/node_modules TSX_TSCONFIG_PATH=<tsconfig> \
 *        node --import tsx --test <NFS>/src/lib/recipes/__tests__/recipes.test.ts
 *
 * 고정하는 계약:
 * 1. **분류 낱말은 한 벌이다** — 필터 칩이 보내는 값은 전부 API 가 받아들인다.
 *    (이게 깨지면 등록한 레시피가 어떤 조건으로도 안 걸린다 — §7-1(4)의 실패 모드.)
 * 2. **보유/부족은 파생값이다** — 재고가 바뀌면 같은 레시피의 판정이 저절로 따라온다.
 *    재고가 비어 있으면 전부 `부족` 이고, 거짓 `보유` 는 만들지 않는다.
 * 3. 별점은 0~5 의 0.5 배수이며 `rating` 과 `ratedAt` 은 항상 함께 움직인다.
 * 4. 검색어의 LIKE 메타문자(`%`·`_`)는 와일드카드가 아니라 글자다.
 * 5. **남의 레시피는 없는 것처럼 보인다**(`null` → 라우트 404).
 */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'

import { prisma } from '@/lib/db'
import { InvalidInputError, toDbDate } from '@/lib/dates'
import { parseRating } from '@/lib/meals/day'
import {
  CUISINES,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  RECIPE_FILTER_CHIPS,
  UNITS,
  calorieBucketLabel,
  cookTimeBucketLabel,
  difficultyFrom,
  isCuisine,
  recommendMatchParts,
} from '@/lib/recipes/taxonomy'
import { cleanDisplayName, normalizeIngredientName } from '@/lib/recipes/normalize'
import { buildInventoryIndex, matchNormalized, EMPTY_INVENTORY_INDEX } from '@/lib/recipes/match'
import { parseRecipeBody, parseSteps, parseTags, readSteps, readTags } from '@/lib/recipes/dto'
import {
  buildRecipeOrderBy,
  buildRecipeWhere,
  escapeLikePattern,
  listRecipes,
  parseListQuery,
} from '@/lib/recipes/query'
import {
  createRecipe,
  deleteRecipe,
  getRecipeDetail,
  setRecipeFavorite,
  setRecipeRating,
  updateRecipe,
} from '@/lib/recipes/service'

const DB = process.env.DATABASE_URL ? false : 'DATABASE_URL 미설정 — DB 테스트 건너뜀'

let userId = ''
let strangerId = ''

async function purge(id: string) {
  if (id === '') return
  await prisma.mealLog.deleteMany({ where: { userId: id } })
  await prisma.recipeIngredient.deleteMany({ where: { recipe: { userId: id } } })
  await prisma.recipe.deleteMany({ where: { userId: id } })
  await prisma.inventoryItem.deleteMany({ where: { userId: id } })
  await prisma.user.deleteMany({ where: { id } })
}

before(async () => {
  if (DB !== false) return
  const stamp = Date.now()
  const owner = await prisma.user.create({
    data: {
      email: `dev2api-recipes-owner-${stamp}@example.invalid`,
      provider: 'dev2api-test',
      oauthId: `dev2api-owner-${stamp}`,
    },
  })
  const stranger = await prisma.user.create({
    data: {
      email: `dev2api-recipes-other-${stamp}@example.invalid`,
      provider: 'dev2api-test',
      oauthId: `dev2api-other-${stamp}`,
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

// ── 1. 분류 상수 ────────────────────────────────────────────────────────

test('난이도는 라벨 ↔ enum 왕복이 손실 없이 된다', () => {
  for (const { value, label } of DIFFICULTIES) {
    assert.equal(DIFFICULTY_LABEL[value], label)
    assert.equal(difficultyFrom(label), value)
    assert.equal(difficultyFrom(value), value)
  }
  assert.equal(difficultyFrom('이탈리안'), null)
  assert.equal(difficultyFrom(undefined), null)
})

test('나라 목록은 설계안 §7-1(4) 의 6개 그대로다', () => {
  assert.deepEqual([...CUISINES], ['한식', '일식', '양식', '중식', '동남아', '기타'])
  assert.ok(isCuisine('동남아'))
  assert.ok(!isCuisine('이탈리안'))
})

test('단위 목록은 냉장고와 공유하는 17종이다', () => {
  assert.equal(UNITS.length, 17)
  for (const u of ['개', 'g', 'kg', 'ml', 'L', '큰술', '작은술']) {
    assert.ok((UNITS as readonly string[]).includes(u), `${u} 가 빠졌다`)
  }
})

/**
 * **가장 중요한 테스트**. 칩이 보내는 값을 API 가 못 읽으면 그 칩은 눌러도 아무 일이
 * 없거나 400 이 된다 — 낱말 목록이 두 벌로 갈라졌을 때 나타나는 정확히 그 증상이다.
 */
test('필터 칩이 보내는 쿼리는 전부 API 가 그대로 받아들인다', () => {
  for (const chip of RECIPE_FILTER_CHIPS) {
    const params = new URLSearchParams(chip.query)
    const parsed = parseListQuery(params)
    const where = buildRecipeWhere('u1', parsed)
    assert.equal(where.userId, 'u1')
    if (Object.keys(chip.query).length > 0) {
      assert.ok(Object.keys(where).length > 1, `${chip.key} 칩이 아무 조건도 만들지 않는다`)
    }
  }
})

test('구간 라벨은 숫자와 필터 조건을 이어 준다', () => {
  assert.equal(cookTimeBucketLabel(12), '15분 이내')
  assert.equal(cookTimeBucketLabel(15), '15분 이내')
  assert.equal(cookTimeBucketLabel(16), '30분 이내')
  assert.equal(cookTimeBucketLabel(90), '90분')
  assert.equal(cookTimeBucketLabel(null), null)
  assert.equal(calorieBucketLabel(640), '900kcal 이하')
  assert.equal(calorieBucketLabel(1300), '1200kcal 이상')
  // 모르는 값은 문구에서 빠진다 — 지어내지 않는다.
  assert.deepEqual(recommendMatchParts({ cuisine: '한식', difficulty: 'EASY', cookTimeMin: null, calories: null }), [
    '한식',
    '초간단',
  ])
})

// ── 2. 재료명 정규화 ────────────────────────────────────────────────────

test('재료명 정규화 — 괄호·공백·구분기호를 지우고 대소문자를 통일한다', () => {
  assert.equal(normalizeIngredientName('다진 마늘'), '다진마늘')
  assert.equal(normalizeIngredientName('다진마늘'), '다진마늘')
  assert.equal(normalizeIngredientName('다진-마늘'), '다진마늘')
  assert.equal(normalizeIngredientName('연어 (생물)'), '연어')
  assert.equal(normalizeIngredientName('Olive Oil'), 'oliveoil')
  assert.equal(normalizeIngredientName('　파슬리　'), '파슬리')
  // 조합형/완성형이 섞여도 같은 키가 나온다(입력기에 따라 갈린다).
  assert.equal(normalizeIngredientName('두부'.normalize('NFD')), normalizeIngredientName('두부'))
  assert.equal(normalizeIngredientName('(생략)'), '')
  assert.equal(normalizeIngredientName(null), '')
  assert.equal(cleanDisplayName('  다진   마늘 '), '다진 마늘')
})

// ── 3. 재고 매칭 (파생값) ───────────────────────────────────────────────

test('재고가 비어 있으면 전부 부족이다 — 그게 정상이다', () => {
  assert.equal(matchNormalized(EMPTY_INVENTORY_INDEX, '두부'), null)
  assert.equal(matchNormalized(buildInventoryIndex([]), '돼지고기'), null)
})

test('재고 매칭은 양방향 부분 일치이고, 가장 구체적인 재고가 걸린다', () => {
  const index = buildInventoryIndex([
    { name: '돼지고기', normalizedName: '돼지고기', quantity: 300 },
    { name: '찌개용 두부', normalizedName: '찌개용두부', quantity: 1 },
    { name: '다진 마늘', normalizedName: '다진마늘', quantity: 2 },
  ])
  // 레시피가 더 구체적 — `돼지고기앞다리살` 은 재고 `돼지고기` 로 만들 수 있다
  assert.equal(matchNormalized(index, '돼지고기앞다리살'), '돼지고기')
  // 재고가 더 구체적 — `두부` 는 재고 `찌개용 두부` 로 만들 수 있다
  assert.equal(matchNormalized(index, '두부'), '찌개용 두부')
  assert.equal(matchNormalized(index, '다진마늘'), '다진 마늘')
  assert.equal(matchNormalized(index, '연어'), null)
  assert.equal(matchNormalized(index, ''), null)
})

test('거짓 보유를 만들지 않는다 — 한 글자는 완전히 같을 때만 인정한다', () => {
  const index = buildInventoryIndex([{ name: '물', normalizedName: '물', quantity: 1 }])
  assert.equal(matchNormalized(index, '물엿'), null)
  assert.equal(matchNormalized(index, '물냉면'), null)
  assert.equal(matchNormalized(index, '물'), '물')
})

test('수량이 0 이하인 재고는 보유로 세지 않는다', () => {
  const index = buildInventoryIndex([
    { name: '두부', normalizedName: '두부', quantity: 0 },
    { name: '대파', normalizedName: '대파', quantity: -1 },
    { name: '계란', normalizedName: '계란', quantity: 6 },
  ])
  assert.equal(matchNormalized(index, '두부'), null)
  assert.equal(matchNormalized(index, '대파'), null)
  assert.equal(matchNormalized(index, '계란'), '계란')
})

// ── 4. 별점 검증 ────────────────────────────────────────────────────────

test('별점은 0~5 의 0.5 배수이고 null 은 평가 없음이다', () => {
  for (const ok of [0, 0.5, 2.5, 4.5, 5]) assert.equal(parseRating(ok), ok)
  assert.equal(parseRating(null), null)
  for (const bad of [0.3, 4.7, -0.5, 5.5, 6, '4.5', NaN]) {
    assert.throws(() => parseRating(bad), InvalidInputError, `${String(bad)} 가 통과했다`)
  }
})

// ── 5. 검색·필터 조합 ───────────────────────────────────────────────────

test('LIKE 메타문자는 와일드카드가 아니라 글자로 escape 된다', () => {
  assert.equal(escapeLikePattern('100%'), '100\\%')
  assert.equal(escapeLikePattern('a_b'), 'a\\_b')
  assert.equal(escapeLikePattern('c:\\temp'), 'c:\\\\temp')
  assert.equal(escapeLikePattern('김치찌개'), '김치찌개')
})

test('검색어는 제목·재료명(표시/정규화)·태그를 함께 본다', () => {
  const where = buildRecipeWhere('u1', parseListQuery(new URLSearchParams({ q: '다진 마늘' })))
  const or = where.OR as Record<string, unknown>[]
  assert.equal(or.length, 4)
  assert.ok(or.some((c) => 'title' in c))
  assert.ok(or.some((c) => 'tags' in c))
  const ingredientClauses = or.filter((c) => 'ingredients' in c)
  assert.equal(ingredientClauses.length, 2, '표시 이름과 정규화 이름을 둘 다 봐야 한다')
})

test('빈 검색어는 조건을 만들지 않는다 — LIKE %% 로 전건을 훑지 않는다', () => {
  for (const q of ['', '   ']) {
    const where = buildRecipeWhere('u1', parseListQuery(new URLSearchParams({ q })))
    assert.equal(where.OR, undefined)
    assert.deepEqual(Object.keys(where), ['userId'])
  }
})

test('필터 조합은 AND 로 쌓인다', () => {
  const params = new URLSearchParams({
    q: '김치',
    cuisine: '한식',
    difficulty: '초간단',
    maxCookTimeMin: '15',
    maxCalories: '500',
    minRating: '4.5',
    favorite: '1',
    hasVideo: '1',
    sort: 'rating',
  })
  const parsed = parseListQuery(params)
  const where = buildRecipeWhere('u1', parsed)
  assert.equal(where.cuisine, '한식')
  assert.equal(where.difficulty, 'EASY')
  assert.deepEqual(where.cookTimeMin, { lte: 15 })
  assert.deepEqual(where.calories, { lte: 500 })
  assert.deepEqual(where.rating, { gte: 4.5 })
  assert.equal(where.favorite, true)
  assert.deepEqual(where.videoPath, { not: null })
  assert.deepEqual(buildRecipeOrderBy(parsed.sort), [
    { rating: 'desc' },
    { createdAt: 'desc' },
    { id: 'desc' },
  ])
})

test('정렬은 항상 id 로 끝난다 — 동점에서 커서 페이징이 흔들리지 않게', () => {
  for (const sort of ['recent', 'rating', 'time'] as const) {
    const order = buildRecipeOrderBy(sort)
    assert.deepEqual(order[order.length - 1], { id: 'desc' })
  }
})

test('잘못된 쿼리 파라미터는 400 으로 막는다', () => {
  const bad: Record<string, string>[] = [
    { cuisine: '이탈리안' },
    { difficulty: '아주쉬움' },
    { sort: 'price' },
    { limit: '0' },
    { limit: '500' },
    { minRating: '9' },
    { favorite: '네' },
    { maxCookTimeMin: '-1' },
    { cursor: "'; DROP TABLE Recipe; --" },
    { q: 'ㄱ'.repeat(101) },
  ]
  for (const params of bad) {
    assert.throws(
      () => parseListQuery(new URLSearchParams(params)),
      InvalidInputError,
      `${JSON.stringify(params)} 가 통과했다`,
    )
  }
})

// ── 6. 입력 파싱 ────────────────────────────────────────────────────────

test('조리 단계의 번호는 배열 순서로 다시 매긴다', () => {
  const steps = parseSteps([
    { order: 7, text: '재료를 썬다' },
    '물을 붓는다',
    { order: 7, text: '  ' },
    { order: 1, text: '끓인다', durationMin: 12, atSec: 65 },
  ])
  assert.deepEqual(
    steps.map((s) => [s.order, s.text]),
    [
      [0, '재료를 썬다'],
      [1, '물을 붓는다'],
      [2, '끓인다'],
    ],
  )
  assert.equal(steps[2].durationMin, 12)
  assert.equal(steps[2].atSec, 65)
})

test('빈 재료 줄은 버리고, 정규화 이름을 함께 만든다', () => {
  const { ingredients } = parseRecipeBody(
    {
      title: '김치찌개',
      ingredients: [
        { name: '돼지고기 (앞다리살)', amount: 300, unit: 'g' },
        { name: '   ' },
        { name: '다진 마늘', amount: 1, unit: '큰술', optional: true },
      ],
    },
    'create',
  )
  assert.equal(ingredients?.length, 2)
  assert.deepEqual(
    ingredients?.map((i) => [i.order, i.name, i.normalizedName]),
    [
      [0, '돼지고기 (앞다리살)', '돼지고기'],
      [1, '다진 마늘', '다진마늘'],
    ],
  )
  assert.equal(ingredients?.[1].optional, true)
})

test('목록에 없는 나라는 저장 전에 막는다 — 등록해도 안 걸리는 레시피를 만들지 않는다', () => {
  assert.throws(() => parseRecipeBody({ title: 'x', cuisine: '이탈리안' }, 'create'), InvalidInputError)
  assert.equal(parseRecipeBody({ title: 'x', cuisine: '전체' }, 'create').scalars.cuisine, null)
  assert.equal(parseRecipeBody({ title: 'x', cuisine: '중식' }, 'create').scalars.cuisine, '중식')
})

test('직접 입력의 영양값은 추정이 아니다', () => {
  assert.equal(parseRecipeBody({ title: 'x' }, 'create').scalars.nutritionEstimated, false)
  assert.equal(
    parseRecipeBody({ title: 'x', nutritionEstimated: true }, 'create').scalars.nutritionEstimated,
    true,
  )
})

test('patch 는 보낸 키만 담는다 — 안 보낸 필드를 기본값으로 덮지 않는다', () => {
  const { scalars, ingredients } = parseRecipeBody({ title: '새 제목' }, 'patch')
  assert.deepEqual(Object.keys(scalars), ['title'])
  assert.equal(ingredients, undefined)
})

test('태그·단계는 저장된 모양을 믿지 않고 읽는다', () => {
  assert.deepEqual(readTags(['한식', '', 42, ' 매운맛 ']), ['한식', '매운맛'])
  assert.deepEqual(readTags(null), [])
  assert.deepEqual(readTags('한식'), [])
  assert.deepEqual(
    readSteps(['썬다', { text: '끓인다' }, { text: '' }, null]).map((s) => [s.order, s.text]),
    [
      [0, '썬다'],
      [1, '끓인다'],
    ],
  )
  assert.deepEqual(parseTags(['#한식', '한식', '매운맛']), ['한식', '매운맛'])
})

// ── 7. DB — 소유자 검사 ─────────────────────────────────────────────────

test('남의 레시피는 없는 것처럼 보인다', { skip: DB }, async () => {
  const mine = await createRecipe(userId, { title: '내 레시피', cookTimeMin: 10, calories: 300 })

  assert.equal(await getRecipeDetail(strangerId, mine.id), null)
  assert.equal(await updateRecipe(strangerId, mine.id, { title: '가로채기' }), null)
  assert.equal(await setRecipeRating(strangerId, mine.id, 5), null)
  assert.equal(await setRecipeFavorite(strangerId, mine.id, true), null)
  assert.equal(await deleteRecipe(strangerId, mine.id), false)

  // 남이 건드리려 한 뒤에도 원본은 그대로다
  const after = await getRecipeDetail(userId, mine.id)
  assert.equal(after?.title, '내 레시피')
  assert.equal(after?.rating, null)
  assert.equal(after?.favorite, false)

  // 없는 id 도 같은 답(존재 여부를 구분해 주지 않는다)
  assert.equal(await getRecipeDetail(userId, 'no-such-recipe'), null)
  await deleteRecipe(userId, mine.id)
})

test('남의 레시피는 목록·커서에도 새어 나오지 않는다', { skip: DB }, async () => {
  const mine = await createRecipe(userId, { title: '내 김치찌개', cookTimeMin: 10, calories: 300 })
  const theirs = await createRecipe(strangerId, { title: '남의 김치찌개', cookTimeMin: 10, calories: 300 })

  const list = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '김치찌개' })))
  assert.deepEqual(
    list.items.map((r) => r.id),
    [mine.id],
  )
  assert.equal(list.total, 1)

  await assert.rejects(
    () => listRecipes(userId, parseListQuery(new URLSearchParams({ cursor: theirs.id }))),
    InvalidInputError,
  )

  await deleteRecipe(userId, mine.id)
  await deleteRecipe(strangerId, theirs.id)
})

// ── 8. DB — 보유/부족은 파생값 ──────────────────────────────────────────

test('보유/부족은 저장값이 아니다 — 재고가 바뀌면 같은 레시피의 판정이 따라온다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '두부 김치',
    cookTimeMin: 10,
    calories: 300,
    ingredients: [{ name: '두부', amount: 1, unit: '모' }, { name: '신김치', amount: 0.25, unit: '포기' }],
  })

  // 재고가 비어 있으면 전부 부족
  const before = await getRecipeDetail(userId, recipe.id)
  assert.deepEqual(before?.ingredients.map((i) => i.owned), [false, false])
  assert.equal(before?.ownedCount, 0)
  assert.equal(before?.ingredientCount, 2)

  const item = await prisma.inventoryItem.create({
    data: { userId, name: '찌개용 두부', normalizedName: '찌개용두부', quantity: 1, unit: '모' },
  })

  // **레시피는 손대지 않았는데** 판정이 바뀐다 — 저장 플래그였다면 안 바뀐다
  const afterAdd = await getRecipeDetail(userId, recipe.id)
  assert.deepEqual(afterAdd?.ingredients.map((i) => i.owned), [true, false])
  assert.equal(afterAdd?.ingredients[0].matchedName, '찌개용 두부')
  assert.equal(afterAdd?.ownedCount, 1)

  // 목록 쪽 집계도 같은 값에서 파생된다
  const list = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '두부 김치' })))
  assert.equal(list.items[0].ownedCount, 1)
  assert.equal(list.items[0].ingredientCount, 2)

  await prisma.inventoryItem.delete({ where: { id: item.id } })
  const afterRemove = await getRecipeDetail(userId, recipe.id)
  assert.deepEqual(afterRemove?.ingredients.map((i) => i.owned), [false, false])

  await deleteRecipe(userId, recipe.id)
})

// ── 9. DB — 검색 ────────────────────────────────────────────────────────

test('검색은 제목·재료명·태그에 걸리고, %·_ 는 글자로 취급된다', { skip: DB }, async () => {
  const kimchi = await createRecipe(userId, {
    title: '돼지고기 김치찌개',
    cookTimeMin: 10,
    calories: 300,
    tags: ['한식', '찌개'],
    ingredients: [{ name: '돼지고기 앞다리살', amount: 300, unit: 'g' }],
  })
  const milk = await createRecipe(userId, { title: '100% 우유 라떼', tags: ['음료'], cookTimeMin: 10, calories: 300 })
  const salad = await createRecipe(userId, { title: '닭가슴살 샐러드', cookTimeMin: 10, calories: 300 })

  const byTitle = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '김치' })))
  assert.deepEqual(byTitle.items.map((r) => r.id), [kimchi.id])

  // 저장은 '돼지고기 앞다리살'(공백 있음), 검색은 '돼지고기앞다리살'(공백 없음)
  const byIngredient = await listRecipes(
    userId,
    parseListQuery(new URLSearchParams({ q: '돼지고기앞다리살' })),
  )
  assert.deepEqual(byIngredient.items.map((r) => r.id), [kimchi.id])

  const byTag = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '음료' })))
  assert.deepEqual(byTag.items.map((r) => r.id), [milk.id])

  // 이게 핵심: `%` 가 와일드카드였다면 세 건이 전부 걸린다
  const meta = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '%' })))
  assert.deepEqual(meta.items.map((r) => r.id), [milk.id])
  assert.equal(meta.total, 1)

  const underscore = await listRecipes(userId, parseListQuery(new URLSearchParams({ q: '_' })))
  assert.equal(underscore.total, 0)

  for (const id of [kimchi.id, milk.id, salad.id]) await deleteRecipe(userId, id)
})

test('커서 페이징은 같은 행을 두 번 주지 않는다', { skip: DB }, async () => {
  const made: string[] = []
  for (let i = 0; i < 5; i += 1) {
    const r = await createRecipe(userId, { title: `페이징 테스트 ${i}`, cookTimeMin: 10, calories: 300 })
    made.push(r.id)
  }

  const seen: string[] = []
  let cursor: string | null = null
  for (let page = 0; page < 5; page += 1) {
    const params = new URLSearchParams({ q: '페이징 테스트', limit: '2' })
    if (cursor !== null) params.set('cursor', cursor)
    const result = await listRecipes(userId, parseListQuery(params))
    assert.equal(result.total, 5)
    seen.push(...result.items.map((r) => r.id))
    cursor = result.nextCursor
    if (cursor === null) break
  }
  assert.equal(seen.length, 5)
  assert.equal(new Set(seen).size, 5)
  assert.equal(cursor, null)

  for (const id of made) await deleteRecipe(userId, id)
})

// ── 10. DB — 별점·즐겨찾기·수정·삭제 ────────────────────────────────────

test('별점과 ratedAt 은 함께 움직이고, 지우기는 둘 다 비운다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, { title: '별점 대상', cookTimeMin: 10, calories: 300 })
  assert.equal(recipe.rating, null)
  assert.equal(recipe.ratedAt, null)

  const rated = await setRecipeRating(userId, recipe.id, 4.5)
  assert.equal(rated?.rating, 4.5)
  assert.ok(rated?.ratedAt !== null, 'ratedAt 이 비어 있다')

  const cleared = await setRecipeRating(userId, recipe.id, null)
  assert.equal(cleared?.rating, null)
  assert.equal(cleared?.ratedAt, null)

  await assert.rejects(() => setRecipeRating(userId, recipe.id, 4.3), InvalidInputError)
  await assert.rejects(() => setRecipeFavorite(userId, recipe.id, 'yes'), InvalidInputError)

  const faved = await setRecipeFavorite(userId, recipe.id, true)
  assert.equal(faved?.favorite, true)
  // 같은 상태를 두 번 보내도 결과는 같다(토글이 아니다)
  assert.equal((await setRecipeFavorite(userId, recipe.id, true))?.favorite, true)

  await deleteRecipe(userId, recipe.id)
})

test('재료만 바꿔도 404 가 되지 않고, 보낸 재료로 통째 교체된다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '교체 대상',
    cookTimeMin: 10,
    calories: 300,
    ingredients: [{ name: '두부' }, { name: '대파' }],
  })
  const patched = await updateRecipe(userId, recipe.id, {
    ingredients: [{ name: '계란', amount: 2, unit: '개' }],
  })
  assert.equal(patched?.title, '교체 대상', '스칼라를 안 보냈다고 404 가 되면 안 된다')
  assert.deepEqual(patched?.ingredients.map((i) => i.name), ['계란'])

  const rows = await prisma.recipeIngredient.count({ where: { recipeId: recipe.id } })
  assert.equal(rows, 1, '지운 재료 행이 남아 있다')

  await deleteRecipe(userId, recipe.id)
})

test('레시피를 지우면 재료는 사라지고 먹은 기록은 남는다', { skip: DB }, async () => {
  const recipe = await createRecipe(userId, {
    title: '삭제 대상',
    cookTimeMin: 10,
    calories: 640,
    ingredients: [{ name: '두부' }],
  })
  const log = await prisma.mealLog.create({
    data: {
      userId,
      date: toDbDate('2026-09-12'),
      slot: 'DINNER',
      name: '삭제 대상',
      source: 'RECIPE',
      recipeId: recipe.id,
      calories: 640,
    },
  })

  assert.equal(await deleteRecipe(userId, recipe.id), true)
  assert.equal(await prisma.recipeIngredient.count({ where: { recipeId: recipe.id } }), 0)

  const kept = await prisma.mealLog.findUnique({ where: { id: log.id } })
  assert.ok(kept, '레시피를 지웠다고 먹은 기록이 사라지면 안 된다')
  assert.equal(kept?.recipeId, null)
  assert.equal(kept?.calories, 640)

  await prisma.mealLog.delete({ where: { id: log.id } })
})

/**
 * REV-003 Medium-5 로 규칙이 바뀌었다: **직접 입력은 조리시간·칼로리가 없으면 저장되지
 * 않는다**(§7-1(4)). 둘이 비면 '오늘 뭐먹지' 어떤 조건으로도 안 걸리는 죽은 레시피가
 * 되기 때문이다. 예전엔 제목만으로도 저장됐고 이 테스트 이름도 그랬다.
 *
 * URL·바코드 경로는 반대다 — `createRecipeFromDraft` 는 둘이 없어도 저장한다.
 * AI 가 숫자 하나를 못 뽑았다는 이유로 3분 걸린 분석 전체를 버릴 수는 없다.
 */
test('직접 입력은 시간·칼로리가 필수고, 나머지 분류는 기본값이 들어간다', { skip: DB }, async () => {
  await assert.rejects(() => createRecipe(userId, { title: '제목만' }), InvalidInputError)
  await assert.rejects(
    () => createRecipe(userId, { title: '시간만', cookTimeMin: 10 }),
    InvalidInputError,
  )

  const recipe = await createRecipe(userId, { title: '제목만', cookTimeMin: 10, calories: 300 })
  assert.equal(recipe.sourceType, 'MANUAL')
  assert.equal(recipe.difficulty, 'NORMAL')
  assert.equal(recipe.servings, 1)
  assert.equal(recipe.cuisine, null)
  assert.deepEqual(recipe.tags, [])
  assert.deepEqual(recipe.steps, [])
  assert.deepEqual(recipe.ingredients, [])
  // 직접 입력은 AI 가 채운 것이 없으므로 배지도 없다.
  assert.deepEqual(recipe.aiFilled, [])
  await assert.rejects(
    () => createRecipe(userId, { title: '   ', cookTimeMin: 10, calories: 300 }),
    InvalidInputError,
  )
  await deleteRecipe(userId, recipe.id)
})
