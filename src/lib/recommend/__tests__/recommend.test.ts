/**
 * 추천 카드 회귀 테스트 (Phase 5) — **LLM 없이 돈다.**
 *
 * 실행(미러에서. NFS 는 noexec 이다):
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/recommend/__tests__/recommend.test.ts
 *
 * 고정하는 계약 — 전부 **깨져도 화면은 멀쩡해 보이는** 종류다:
 *
 * 1. **냉장고 털기의 2차 검증**(Phase 5 완료 기준). LLM 이 고른 재고 밖 재료를 지어내면
 *    그 요리를 **통째로** 버린다. 지어낸 재료가 섞인 가짜 응답을 넣으면 카드가 **0개**다.
 *    이게 깨지면 사용자는 요리를 시작한 뒤에야 재료가 없다는 것을 안다.
 * 2. **보유/부족은 LLM 이 아니라 `match.ts` 가 판정한다.** 모델이 "있다"고 우겨도
 *    재고에 없으면 부족이다.
 * 3. **조건 재검사** — 프롬프트에 `30분 이내`를 적어도 모델은 45분짜리를 낸다. 서버가
 *    거른다. 그리고 **모르는 값(null)은 조건을 걸었을 때 탈락**이다(모르면서 짧다고 하지 않는다).
 * 4. **정규화** — 목록 밖 단위·중복 요리·재료 없는 요리는 저장 전에 정리된다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import type { RecommendTodayInput } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { buildInventoryIndex, EMPTY_INVENTORY_INDEX } from '@/lib/recipes/match'
import {
  excludeByName,
  formatAmount,
  matchesTodayConditions,
  normalizeDishes,
  parseTodayInput,
  sortTodayCards,
  toRecommendCard,
  type NormalizedDish,
} from '@/lib/recommend/cards'
import {
  buildDdayMap,
  buildStockIndex,
  parseFridgeItemIds,
  sortFridgeCards,
  verifyDishesAgainstStock,
  type FridgeStockItem,
} from '@/lib/recommend/fridge'

// ── 고정 자료 ────────────────────────────────────────────────────────────────

const STOCK: FridgeStockItem[] = [
  { id: 'i1', name: '두부', normalizedName: '두부', quantity: 1, unit: '모', unitPrice: 2000, dday: 2 },
  { id: 'i2', name: '김치', normalizedName: '김치', quantity: 300, unit: 'g', unitPrice: 10, dday: 20 },
  { id: 'i3', name: '대파', normalizedName: '대파', quantity: 2, unit: '대', unitPrice: 500, dday: null },
]

/** 재고 안에서만 만든 요리 — 2차 검증을 통과해야 한다. */
const CLEAN_DISH: NormalizedDish = {
  name: '두부김치',
  cuisine: '한식',
  difficulty: 'EASY',
  cookTimeMin: 15,
  calories: 420,
  summary: '고소한 두부에 볶은 김치를 곁들인다',
  ingredients: [
    { name: '두부', normalizedName: '두부', amount: 1, unit: '모' },
    { name: '김치', normalizedName: '김치', amount: 200, unit: 'g' },
  ],
  steps: ['두부를 데친다', '김치를 볶는다', '함께 담는다'],
}

/** 목록에 없는 `돼지고기` 를 지어낸 요리 — **버려져야 한다.** */
const FABRICATED_DISH: NormalizedDish = {
  ...CLEAN_DISH,
  name: '김치찌개',
  ingredients: [
    { name: '김치', normalizedName: '김치', amount: 200, unit: 'g' },
    { name: '돼지고기', normalizedName: '돼지고기', amount: 150, unit: 'g' },
  ],
}

function todayInput(patch: Partial<RecommendTodayInput> = {}): RecommendTodayInput {
  return {
    cuisine: 'ALL',
    cookTimeMaxMin: null,
    difficulty: 'ALL',
    calorie: null,
    preferInventory: false,
    budgetUnder10k: false,
    count: 3,
    exclude: [],
    ...patch,
  }
}

let idSeq = 0
const fixedId = () => `card-${++idSeq}`

// ── ① 냉장고 털기 2차 검증 (Phase 5 완료 기준) ──────────────────────────────

test('냉장고 털기: 재고 밖 재료를 지어내면 그 요리를 통째로 버린다 — 카드 0개', () => {
  const allowed = buildStockIndex(STOCK)
  const { kept, dropped, rejections } = verifyDishesAgainstStock([FABRICATED_DISH], allowed)

  assert.equal(kept.length, 0, '지어낸 재료가 섞였는데 요리가 살아남았다')
  assert.equal(dropped, 1)
  assert.deepEqual(rejections, [{ name: '김치찌개', missing: ['돼지고기'] }])

  // 카드까지 이어서 확인 — 버려진 요리는 화면에 한 장도 안 나간다.
  const cards = kept.map((dish) => toRecommendCard(dish, { index: allowed, newId: fixedId }))
  assert.equal(cards.length, 0)
})

test('냉장고 털기: 지어낸 재료가 하나만 섞여도 멀쩡한 재료까지 함께 버린다(부분 통과 없음)', () => {
  const allowed = buildStockIndex(STOCK)
  const { kept, dropped } = verifyDishesAgainstStock([CLEAN_DISH, FABRICATED_DISH], allowed)
  assert.deepEqual(kept.map((d) => d.name), ['두부김치'])
  assert.equal(dropped, 1)
})

test('냉장고 털기: 재고가 비면 전부 버린다(있다고 말하는 쪽이 거짓말이다)', () => {
  const { kept, dropped } = verifyDishesAgainstStock([CLEAN_DISH], EMPTY_INVENTORY_INDEX)
  assert.equal(kept.length, 0)
  assert.equal(dropped, 1)
})

test('냉장고 털기: 부분 일치는 `match.ts` 규칙을 그대로 따른다(찌개용두부 ← 두부)', () => {
  const allowed = buildStockIndex([
    { ...STOCK[0], id: 'x1', name: '찌개용 두부', normalizedName: '찌개용두부' },
    STOCK[1],
  ])
  const { kept } = verifyDishesAgainstStock([CLEAN_DISH], allowed)
  assert.equal(kept.length, 1, '레시피 `두부` 는 재고 `찌개용두부` 로 만들 수 있어야 한다')
})

test('냉장고 털기 카드: 임박(D-3 이내) 재료를 쓰면 expiringUsed 에 담기고 부족이 0이다', () => {
  const allowed = buildStockIndex(STOCK)
  const card = toRecommendCard(CLEAN_DISH, {
    index: allowed,
    ddayByRowId: buildDdayMap(STOCK),
    newId: fixedId,
  })
  assert.deepEqual(card.expiringUsed, ['두부'], 'D-2 인 두부만 임박이다(김치는 D-20)')
  assert.equal(card.missingCount, 0)
  assert.equal(card.ownedCount, 2)
  // 두부 1모 2,000원 + 김치 200g × 10원/g = 4,000원
  assert.equal(card.estimatedCost, 4000)
})

test('냉장고 털기 정렬: 임박 재료를 많이 쓰는 순 → 조리 시간 짧은 순', () => {
  const base = { id: 'x', name: 'x', cuisine: '한식' as const, difficulty: 'EASY' as const, calories: null, summary: '', ingredients: [], steps: [], estimatedCost: null, ownedCount: 0, missingCount: 0 }
  const sorted = sortFridgeCards([
    { ...base, id: 'a', name: '임박0-10분', cookTimeMin: 10, expiringUsed: [] },
    { ...base, id: 'b', name: '임박2-40분', cookTimeMin: 40, expiringUsed: ['두부', '우유'] },
    { ...base, id: 'c', name: '임박1-5분', cookTimeMin: 5, expiringUsed: ['두부'] },
    { ...base, id: 'd', name: '임박0-시간모름', cookTimeMin: null, expiringUsed: [] },
  ])
  assert.deepEqual(sorted.map((c) => c.id), ['b', 'c', 'a', 'd'], '조리 시간을 모르는 카드는 맨 뒤다')
})

test('parseFridgeItemIds: 빈 배열은 400 이고 중복은 접는다', () => {
  assert.throws(() => parseFridgeItemIds([]), InvalidInputError)
  assert.throws(() => parseFridgeItemIds('i1'), InvalidInputError)
  assert.throws(() => parseFridgeItemIds(['i1', 2]), InvalidInputError)
  assert.deepEqual(parseFridgeItemIds(['i1', 'i2', 'i1']), ['i1', 'i2'])
})

// ── ② 보유/부족은 코드가 판정한다 ───────────────────────────────────────────

test('카드: owned 는 LLM 의 말이 아니라 재고 인덱스로 다시 센다', () => {
  const index = buildInventoryIndex([
    { id: 'i1', name: '두부', normalizedName: '두부', quantity: 1, unit: '모', unitPrice: null },
  ])
  const card = toRecommendCard(FABRICATED_DISH, { index, newId: fixedId })
  assert.deepEqual(
    card.ingredients.map((i) => [i.name, i.owned]),
    [['김치', false], ['돼지고기', false]],
    '재고에 없는 재료는 모델이 뭐라 하든 부족이다',
  )
  assert.equal(card.ownedCount, 0)
  assert.equal(card.missingCount, 2)
  // 가격을 아는 재료가 하나도 없으면 **`0` 이 아니라 `null`** 이다(0원은 "공짜"로 읽힌다).
  assert.equal(card.estimatedCost, null)
})

test('formatAmount: 수량 없는 단위는 null, 단위 없는 수량은 숫자만', () => {
  assert.equal(formatAmount(200, 'g'), '200g')
  assert.equal(formatAmount(1.5, '큰술'), '1.5큰술')
  assert.equal(formatAmount(3, null), '3')
  assert.equal(formatAmount(null, 'g'), null)
  assert.equal(formatAmount(null, null), null)
})

// ── ③ 정규화 ────────────────────────────────────────────────────────────────

test('normalizeDishes: 이름 없음·재료 없음·중복 요리를 버리고 목록 밖 단위를 떨군다', () => {
  const dishes = normalizeDishes({
    dishes: [
      { name: '  ', ingredients: [{ name: '두부' }] },
      { name: '두부조림', ingredients: [] },
      {
        name: '두부김치',
        cuisine: '이탈리안',
        difficulty: '쉬움',
        cookTimeMin: 0,
        calories: -5,
        summary: '한 줄',
        ingredients: [
          { name: '두부', amount: 1, unit: '스푼' },
          { name: ' 두부 ', amount: 2, unit: '모' },
        ],
        steps: ['a', '', 'b'],
      },
      { name: '두부 김치', ingredients: [{ name: '두부' }] },
    ],
  })

  assert.equal(dishes.length, 1, '빈 이름·빈 재료·중복 이름(두부김치 = 두부 김치)은 버린다')
  const dish = dishes[0]
  assert.equal(dish.cuisine, '한식', '목록 밖 나라는 기본값으로 접는다(카드는 나라가 반드시 있다)')
  assert.equal(dish.difficulty, 'NORMAL')
  assert.equal(dish.cookTimeMin, null, '0분은 값이 아니라 결측이다')
  assert.equal(dish.calories, null)
  assert.equal(dish.ingredients.length, 1, '같은 재료를 두 번 적은 것은 접는다')
  assert.equal(dish.ingredients[0].unit, null, '`스푼` 은 허용 단위가 아니다 — 버린다')
  assert.deepEqual(dish.steps, ['a', 'b'])
})

test('normalizeDishes: 응답이 배열이 아니거나 비면 빈 목록(예외를 던지지 않는다)', () => {
  assert.deepEqual(normalizeDishes(null), [])
  assert.deepEqual(normalizeDishes({ dishes: 'x' }), [])
  assert.deepEqual(normalizeDishes({ dishes: [] }), [])
})

// ── ④ '오늘 뭐먹지' 조건 재검사 ─────────────────────────────────────────────

function cardWith(patch: Partial<ReturnType<typeof toRecommendCard>>) {
  const base = toRecommendCard(CLEAN_DISH, { index: EMPTY_INVENTORY_INDEX, newId: fixedId })
  return { ...base, ...patch }
}

test('조건 재검사: 조리 시간을 초과하거나 **모르는** 카드는 버린다', () => {
  const input = todayInput({ cookTimeMaxMin: 30 })
  assert.equal(matchesTodayConditions(cardWith({ cookTimeMin: 20 }), input), true)
  assert.equal(matchesTodayConditions(cardWith({ cookTimeMin: 45 }), input), false)
  assert.equal(
    matchesTodayConditions(cardWith({ cookTimeMin: null }), input),
    false,
    '모르면서 짧다고 하지 않는다',
  )
  // 조건을 안 걸었으면 모르는 값도 통과한다.
  assert.equal(matchesTodayConditions(cardWith({ cookTimeMin: null }), todayInput()), true)
})

test('조건 재검사: 칼로리는 연산자 방향을 그대로 따른다(1200 이상만 반대다)', () => {
  assert.equal(
    matchesTodayConditions(cardWith({ calories: 550 }), todayInput({ calorie: { op: 'lte', v: 600 } })),
    true,
  )
  assert.equal(
    matchesTodayConditions(cardWith({ calories: 700 }), todayInput({ calorie: { op: 'lte', v: 600 } })),
    false,
  )
  assert.equal(
    matchesTodayConditions(cardWith({ calories: 1400 }), todayInput({ calorie: { op: 'gte', v: 1200 } })),
    true,
  )
  assert.equal(
    matchesTodayConditions(cardWith({ calories: 900 }), todayInput({ calorie: { op: 'gte', v: 1200 } })),
    false,
  )
})

test('조건 재검사: 재료비를 모르면 `1만원 이하` 에서 제외된다(모르면서 싸다고 하지 않는다)', () => {
  const input = todayInput({ budgetUnder10k: true })
  assert.equal(matchesTodayConditions(cardWith({ estimatedCost: 4000 }), input), true)
  assert.equal(matchesTodayConditions(cardWith({ estimatedCost: 12000 }), input), false)
  assert.equal(matchesTodayConditions(cardWith({ estimatedCost: null }), input), false)
})

test('조건 재검사: 나라·난이도는 정확히 일치해야 한다', () => {
  assert.equal(matchesTodayConditions(cardWith({}), todayInput({ cuisine: '일식' })), false)
  assert.equal(matchesTodayConditions(cardWith({}), todayInput({ cuisine: '한식' })), true)
  assert.equal(matchesTodayConditions(cardWith({}), todayInput({ difficulty: 'HARD' })), false)
  assert.equal(matchesTodayConditions(cardWith({}), todayInput({ difficulty: 'EASY' })), true)
})

test("excludeByName: '다시 추천' 은 표기가 달라도 같은 요리를 다시 내지 않는다", () => {
  const cards = [cardWith({ name: '두부 김치' }), cardWith({ name: '된장찌개' })]
  const kept = excludeByName(cards, ['두부김치'])
  assert.deepEqual(kept.map((c) => c.name), ['된장찌개'])
})

test('sortTodayCards: 냉장고 우선은 **정렬**이지 필터가 아니다', () => {
  const cards = [
    cardWith({ name: 'A', ownedCount: 0, cookTimeMin: 10 }),
    cardWith({ name: 'B', ownedCount: 2, cookTimeMin: 40 }),
  ]
  assert.deepEqual(sortTodayCards(cards, true).map((c) => c.name), ['B', 'A'])
  assert.deepEqual(sortTodayCards(cards, false).map((c) => c.name), ['A', 'B'])
  assert.equal(sortTodayCards(cards, true).length, 2, '부족한 재료가 있어도 버리지 않는다')
})

// ── ⑤ 입력 검증 ─────────────────────────────────────────────────────────────

test('parseTodayInput: 목록 밖 조건은 조용히 무시하지 않고 400 이다', () => {
  assert.throws(() => parseTodayInput({ cuisine: '이탈리안', count: 3 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ difficulty: 'INSANE', count: 3 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 0 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 13 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 3.5 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 3, cookTimeMaxMin: 0 }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 3, calorie: { op: 'eq', v: 600 } }), InvalidInputError)
  assert.throws(() => parseTodayInput({ count: 3, calorie: { op: 'lte', v: 0 } }), InvalidInputError)
})

test('parseTodayInput: 빠진 조건은 전체(ALL)이고 exclude 는 중복을 접는다', () => {
  const input = parseTodayInput({ count: 5, exclude: ['된장찌개', '된장찌개', '', 7] })
  assert.equal(input.cuisine, 'ALL')
  assert.equal(input.difficulty, 'ALL')
  assert.equal(input.cookTimeMaxMin, null)
  assert.equal(input.calorie, null)
  assert.equal(input.preferInventory, false)
  assert.equal(input.budgetUnder10k, false)
  assert.deepEqual(input.exclude, ['된장찌개'])
})
