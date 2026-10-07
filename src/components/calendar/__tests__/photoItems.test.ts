/**
 * 사진 추정 항목의 값 규칙 회귀 테스트 (설계안 §7-5 · 가이드 §8-4 · 데모 1890~2008행).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 표시값 = `round(perUnit × amount)` — **양을 바꾸면 네 수치가 함께** 바뀐다
 *  ② 값을 직접 고치면 그 값이 **새 기준**이 된다 — 그 뒤 양을 바꿔도 AI 원값으로 안 돌아간다
 *  ③ 단위 변경 3규칙 — **총 영양값은 어느 경우에도 변하지 않는다**(400인분 사고 재현 금지)
 *  ④ 영양 검색 결과는 `amount` 기준값 → 1단위당으로 환산해 담는다
 *  ⑤ 합계는 **항목별 표시값의 합** — 화면의 네 칸을 손으로 더한 값과 어긋나면 안 된다
 *  ⑥ 이름이 빈 항목은 저장에서 빠지고, 기록 이름은 `김치찌개 외 2` 꼴이며 100자를 넘지 않는다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MEAL_NAME_MAX,
  baseAmountFor,
  changeUnit,
  emptyItem,
  itemFromMacros,
  itemMacros,
  itemValue,
  itemsFromEstimate,
  mealNameOf,
  namedItems,
  sourceLabelOf,
  sumItems,
  toMealItems,
  withAmount,
  withLookup,
  withMacro,
  withName,
  type PhotoEditItem,
} from '../photoItems'
import type { NutritionLookupDto } from '../../../types/api'

const item = (over: Partial<PhotoEditItem> = {}): PhotoEditItem => ({
  ...emptyItem(),
  name: '현미밥',
  unit: 'g',
  amount: 180,
  perUnit: { calories: 1.5, carbG: 0.3222, proteinG: 0.0278, fatG: 0.0111 },
  ...over,
})

// ── ① 표시값과 양 연동 ───────────────────────────────────────────────────────

test('표시값 = round(perUnit × amount)', () => {
  const it = item()
  assert.equal(itemValue(it, 'calories'), 270)
  assert.deepEqual(itemMacros(it), { calories: 270, carbG: 58, proteinG: 5, fatG: 2 })
})

test('양을 바꾸면 네 수치가 함께 바뀐다', () => {
  const before = itemMacros(item())
  const after = itemMacros(withAmount(item(), 360))
  assert.equal(after.calories, before.calories * 2)
  assert.equal(after.carbG, 116)
  assert.equal(after.proteinG, 10)
})

test('양을 비우면(0) 표시값이 0 이지만 perUnit 은 살아 있다 — 다시 채우면 되돌아온다', () => {
  const zero = withAmount(item(), 0)
  assert.equal(itemValue(zero, 'calories'), 0)
  assert.equal(itemValue(withAmount(zero, 180), 'calories'), 270)
})

test('양 변경은 rev 를 올리지 않는다 — 타이핑 중인 양 칸을 되돌려 쓰면 안 된다', () => {
  assert.equal(withAmount(item(), 200).rev, item().rev)
})

// ── ② 직접 고친 값이 새 기준 ─────────────────────────────────────────────────

test('칼로리를 직접 고치면 그 값이 새 기준이 된다 — 그 뒤 양을 바꿔도 AI 원값으로 안 돌아간다', () => {
  const fixed = withMacro(item(), 'calories', 360) // 180g 에 360kcal 로 고쳤다
  assert.equal(itemValue(fixed, 'calories'), 360)
  // 2배로 늘리면 720 — AI 가 준 1.5kcal/g(=540) 이 아니다
  assert.equal(itemValue(withAmount(fixed, 360), 'calories'), 720)
})

test('직접 고친 값은 반올림 왕복이 어긋나지 않는다', () => {
  for (const [amount, value] of [
    [3, 1],
    [7, 1],
    [3, 2],
    [180, 271],
    [210, 313],
  ] as const) {
    const edited = withMacro(item({ amount }), 'carbG', value)
    assert.equal(itemValue(edited, 'carbG'), value, `${value} @ ${amount}`)
  }
})

test('양이 0 일 때 값을 고치면 그 값 자체가 1단위당 값이 된다(0 으로 나누지 않는다)', () => {
  const edited = withMacro(item({ amount: 0 }), 'calories', 500)
  assert.equal(edited.perUnit.calories, 500)
  assert.ok(Number.isFinite(edited.perUnit.calories))
})

test('음수·NaN 은 0 으로 접는다', () => {
  assert.equal(withMacro(item(), 'calories', -5).perUnit.calories, 0)
  assert.equal(withAmount(item(), Number.NaN).amount, 0)
})

// ── ③ 단위 변경 3규칙 — 총량 보존 ────────────────────────────────────────────

test('① 질량 → 개수 계열: 총량을 유지하고 기준 양을 1 로 다시 잡는다 (400인분 사고 방지)', () => {
  const stew = item({ name: '김치찌개', unit: 'g', amount: 400, perUnit: { calories: 0.495, carbG: 0.03, proteinG: 0.038, fatG: 0.03 } })
  const before = itemMacros(stew)
  const { item: next, crossed } = changeUnit(stew, '인분')
  assert.equal(crossed, true)
  assert.equal(next.unit, '인분')
  assert.equal(next.amount, 1) // 400인분이 되지 않는다
  assert.deepEqual(itemMacros(next), before)
})

test('① 개수 → g: 기준 양이 100 이다 (1g = 540kcal 이 되지 않는다)', () => {
  const bowl = item({ unit: '인분', amount: 1, perUnit: { calories: 540, carbG: 80, proteinG: 20, fatG: 15 } })
  const { item: next, crossed } = changeUnit(bowl, 'g')
  assert.equal(crossed, true)
  assert.equal(next.amount, 100)
  assert.equal(next.perUnit.calories, 5.4)
  assert.deepEqual(itemMacros(next), itemMacros(bowl))
})

test('② g ↔ kg 는 실제로 환산한다 — 180g → 0.18kg, 총량 그대로', () => {
  const before = itemMacros(item())
  const { item: kg, crossed } = changeUnit(item(), 'kg')
  assert.equal(crossed, false)
  assert.equal(kg.amount, 0.18)
  assert.deepEqual(itemMacros(kg), before)
  // 되돌아오면 원래 양이다
  const { item: back } = changeUnit(kg, 'g')
  assert.equal(back.amount, 180)
  assert.deepEqual(itemMacros(back), before)
})

test('② ml ↔ L 도 같다', () => {
  const soup = item({ unit: 'ml', amount: 500, perUnit: { calories: 0.4, carbG: 0.02, proteinG: 0.03, fatG: 0.01 } })
  const { item: liter } = changeUnit(soup, 'L')
  assert.equal(liter.amount, 0.5)
  assert.deepEqual(itemMacros(liter), itemMacros(soup))
})

test('③ 같은 개수 계열끼리는 이름만 바뀐다 — 양·총량 그대로', () => {
  const piece = item({ unit: '조각', amount: 2, perUnit: { calories: 60, carbG: 0.5, proteinG: 4, fatG: 4.5 } })
  const { item: next, crossed } = changeUnit(piece, '인분')
  assert.equal(crossed, false)
  assert.equal(next.amount, 2)
  assert.deepEqual(itemMacros(next), itemMacros(piece))
})

test('g ↔ ml 은 같은 계열이고 배수가 1 이라 그대로 둔다', () => {
  const { item: next, crossed } = changeUnit(item(), 'ml')
  assert.equal(crossed, false)
  assert.equal(next.amount, 180)
  assert.deepEqual(itemMacros(next), itemMacros(item()))
})

test('같은 단위를 다시 고르면 아무 일도 없다(rev 도 안 오른다)', () => {
  const { item: next, crossed } = changeUnit(item(), 'g')
  assert.equal(crossed, false)
  assert.equal(next.rev, item().rev)
})

test('단위 변경은 rev 를 올린다 — 입력 칸이 새 값으로 다시 그려져야 한다', () => {
  assert.equal(changeUnit(item(), '인분').item.rev, item().rev + 1)
})

test('기준 양 표: g·ml 은 100, 나머지는 1', () => {
  assert.equal(baseAmountFor('g'), 100)
  assert.equal(baseAmountFor('ml'), 100)
  assert.equal(baseAmountFor('kg'), 1)
  assert.equal(baseAmountFor('L'), 1)
  assert.equal(baseAmountFor('인분'), 1)
})

// ── ④ 영양 검색 결과 ─────────────────────────────────────────────────────────

const hit: NutritionLookupDto = {
  name: '김치찌개',
  amount: 400,
  unit: 'g',
  calories: 243,
  carbG: 11.9,
  proteinG: 15.1,
  fatG: 11.9,
  source: '필라이즈',
  cached: false,
}

test('검색 결과는 amount 기준값 → 1단위당으로 환산해 담고 표시값은 그 기준량 그대로다', () => {
  const next = withLookup(item(), hit)
  assert.equal(next.unit, 'g')
  assert.equal(next.amount, 400)
  assert.equal(itemValue(next, 'calories'), 243)
  assert.equal(itemValue(next, 'carbG'), 12)
  assert.equal(next.perUnit.calories, 0.6075)
})

test('검색해도 사용자가 친 이름은 그대로 둔다 — 무엇을 고쳤는지 알 수 있어야 한다', () => {
  const typed = withName(item(), '집된장찌개')
  assert.equal(withLookup(typed, hit).name, '집된장찌개')
})

test('출처는 캐시 여부를 구분해 보여 준다 · 없으면 null', () => {
  assert.equal(sourceLabelOf(withLookup(item(), hit)), '웹검색 · 필라이즈')
  assert.equal(sourceLabelOf(withLookup(item(), { ...hit, cached: true })), '저장된 값 · 필라이즈')
  assert.equal(sourceLabelOf(item()), null)
})

test('검색 결과의 amount 가 0 이어도 나눗셈이 터지지 않는다', () => {
  const next = withLookup(item(), { ...hit, amount: 0 })
  assert.equal(next.amount, 1)
  assert.ok(Number.isFinite(next.perUnit.calories))
})

test('검색 후 양을 바꾸면 검색값 기준으로 다시 곱한다', () => {
  const next = withAmount(withLookup(item(), hit), 200)
  assert.equal(itemValue(next, 'calories'), 122) // 243 의 절반
})

// ── ⑤ 합계 ───────────────────────────────────────────────────────────────────

test('합계는 항목별 표시값의 합 — 화면의 칸을 손으로 더한 값과 같다', () => {
  const list = [
    item({ unit: '인분', amount: 1, perUnit: { calories: 640, carbG: 48, proteinG: 34, fatG: 31 } }),
    item(),
    item({ unit: '조각', amount: 2, perUnit: { calories: 60, carbG: 0.5, proteinG: 4, fatG: 4.5 } }),
  ]
  assert.deepEqual(sumItems(list), { calories: 1030, carbG: 107, proteinG: 47, fatG: 42 })
})

test('빈 목록의 합계는 0', () => {
  assert.deepEqual(sumItems([]), { calories: 0, carbG: 0, proteinG: 0, fatG: 0 })
})

// ── ⑥ 저장 변환 ──────────────────────────────────────────────────────────────

test('추정 응답 → 편집 항목: 값은 그대로, id 는 서로 다르다', () => {
  const made = itemsFromEstimate([
    { name: '쌀밥', amount: 210, unit: 'g', perUnit: { calories: 1.4762, carbG: 0.3524, proteinG: 0.0257, fatG: 0.0029 } },
    { name: '계란말이', amount: 2, unit: '조각', perUnit: { calories: 60, carbG: 0.5, proteinG: 4, fatG: 4.5 } },
  ])
  assert.equal(made.length, 2)
  assert.notEqual(made[0].id, made[1].id)
  assert.equal(itemValue(made[0], 'calories'), 310)
})

test('이름이 빈 항목은 저장에서 빠진다 — 합계에는 들어간다', () => {
  const list = [item(), item({ name: '   ', perUnit: { calories: 10, carbG: 0, proteinG: 0, fatG: 0 } })]
  assert.equal(namedItems(list).length, 1)
  assert.equal(sumItems(list).calories, 270 + 1800)
})

test('저장 변환은 이름을 다듬고 perUnit 을 소수 4자리로 넘긴다', () => {
  const [out] = toMealItems([withName(item(), '  현미밥  ')])
  assert.equal(out.name, '현미밥')
  assert.equal(out.amount, 180)
  assert.equal(out.unit, 'g')
  assert.deepEqual(out.perUnit, { calories: 1.5, carbG: 0.3222, proteinG: 0.0278, fatG: 0.0111 })
})

test('기록 이름 — 한 개면 그대로, 여럿이면 `첫 이름 외 N`', () => {
  assert.equal(mealNameOf([item({ name: '김치찌개' })]), '김치찌개')
  assert.equal(
    mealNameOf([item({ name: '김치찌개' }), item({ name: '현미밥' }), item({ name: '계란말이' })]),
    '김치찌개 외 2',
  )
  assert.equal(mealNameOf([]), '')
  // 이름 없는 항목은 세지 않는다
  assert.equal(mealNameOf([item({ name: '김치찌개' }), item({ name: '' })]), '김치찌개')
})

test('기록 이름은 서버 상한(100자)을 넘지 않는다 — 꼬리말 자리를 먼저 비운다', () => {
  const long = 'ㄱ'.repeat(150)
  const one = mealNameOf([item({ name: long })])
  assert.equal(one.length, MEAL_NAME_MAX)
  const many = mealNameOf([item({ name: long }), item({ name: '밥' }), item({ name: '국' })])
  assert.ok(many.length <= MEAL_NAME_MAX, `${many.length}`)
  assert.ok(many.endsWith(' 외 2'))
})

// ── ⑦ 직접 입력·기록 수정 폼 — 현재 값을 `1 인분` 기준 항목으로 ─────────────────────────

test('itemFromMacros — 현재 네 값을 그대로 보존한다(열기만 하고 저장해도 값이 안 바뀐다)', () => {
  const m = { calories: 520, carbG: 60, proteinG: 20, fatG: 18 }
  const it = itemFromMacros(m)
  assert.deepEqual(itemMacros(it), m)
  assert.equal(it.amount, 1)
  assert.equal(it.unit, '인분')
  assert.equal(it.source, null)
})

test('itemFromMacros — 빈 값(null·undefined)·음수·NaN 은 0 으로 둔다', () => {
  const it = itemFromMacros({ calories: null, carbG: undefined, proteinG: -5, fatG: Number.NaN })
  assert.deepEqual(itemMacros(it), { calories: 0, carbG: 0, proteinG: 0, fatG: 0 })
})

test('itemFromMacros — 양을 바꾸면 네 값이 함께 곱해진다(수정 시트에서 2인분으로 고치기)', () => {
  const it = withAmount(itemFromMacros({ calories: 300, carbG: 40, proteinG: 10, fatG: 8 }), 2)
  assert.deepEqual(itemMacros(it), { calories: 600, carbG: 80, proteinG: 20, fatG: 16 })
})

test('직접 입력 흐름 — 검색(100g 기준) 뒤 양을 250g 으로 바꾸면 2.5배가 된다', () => {
  const blank = itemFromMacros({})
  const dto: NutritionLookupDto = {
    name: '현미밥',
    amount: 100,
    unit: 'g',
    calories: 130,
    carbG: 28,
    proteinG: 2.7,
    fatG: 1,
    source: '식품안전나라',
    cached: false,
  }
  const found = withLookup(blank, dto)
  assert.equal(found.unit, 'g')
  assert.equal(found.amount, 100)
  assert.equal(itemMacros(found).calories, 130)
  assert.equal(itemMacros(withAmount(found, 250)).calories, 325)
})

test('직접 입력 흐름 — 검색 뒤 g→kg 는 실제 환산이라 총량이 그대로다', () => {
  const dto: NutritionLookupDto = {
    name: '현미밥',
    amount: 200,
    unit: 'g',
    calories: 260,
    carbG: 56,
    proteinG: 5,
    fatG: 2,
    source: 'x',
    cached: true,
  }
  const { item: kg, crossed } = changeUnit(withLookup(itemFromMacros({}), dto), 'kg')
  assert.equal(crossed, false)
  assert.equal(kg.amount, 0.2)
  assert.equal(itemMacros(kg).calories, 260)
})
