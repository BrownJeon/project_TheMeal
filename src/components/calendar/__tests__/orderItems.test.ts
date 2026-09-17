/**
 * 배달 주문내역 항목의 값 규칙 회귀 테스트 (task-013 · 계약 `OrderScreenshotReadDto`).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 읽은 결과는 **숫자가 없다** — `perUnit` 은 전부 0 이고 그건 "0kcal"이 아니라 "아직 안 찾음"이다
 *  ② 기준 단위는 `인분`, 양은 **주문 수량**이다(주문내역에 적힌 유일한 숫자)
 *  ③ 서버가 12개에서 자르지만 화면도 자른다 — 계약을 두 번 믿지 않는다
 *  ④ 🔴 검색 결과는 **주문 수량만큼 곱한다** — `콜라 ×2` 가 한 캔으로 줄면 아무도 눈치채지 못한다
 *  ⑤ 사용자가 영양을 직접 채우면 `못 찾음` 안내가 사라지고, 돋보기로 다시 찾으면 `found` 가 된다
 *  ⑥ 요약은 **한 줄**이다(실패 12건에 토스트 12개를 띄우지 않기 위한 장치)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ORDER_FILL_NOTE,
  ORDER_ITEM_UNIT,
  fillProgressLabel,
  fillSummaryMessage,
  isUnfilled,
  itemsFromOrder,
  statusAfterChange,
  unfilledWarning,
  withOrderLookup,
} from '../orderItems'
import {
  PHOTO_ITEMS_MAX,
  itemMacros,
  sourceLabelOf,
  sumItems,
  withAmount,
  withLookup,
  withMacro,
  withName,
} from '../photoItems'
import type { NutritionLookupDto } from '../../../types/api'

const lookup = (over: Partial<NutritionLookupDto> = {}): NutritionLookupDto => ({
  name: '콜라',
  amount: 1,
  unit: '개',
  calories: 100,
  carbG: 27,
  proteinG: 0,
  fatG: 0,
  source: 'example.com',
  cached: false,
  ...over,
})

// ── ① · ② 읽은 결과 → 편집 항목 ────────────────────────────────────────────

test('읽은 메뉴는 이름·수량만 들고, 영양은 비어 있다', () => {
  const seed = itemsFromOrder([
    { name: '후라이드 치킨', quantity: 1 },
    { name: '콜라 500ml', quantity: 2 },
  ])

  assert.equal(seed.items.length, 2)
  assert.equal(seed.items[0].name, '후라이드 치킨')
  assert.equal(seed.items[0].unit, ORDER_ITEM_UNIT, '기준 단위는 인분이다')
  assert.equal(seed.items[1].amount, 2, '양은 주문 수량이다')
  for (const it of seed.items) {
    assert.deepEqual(it.perUnit, { calories: 0, carbG: 0, proteinG: 0, fatG: 0 })
    assert.equal(it.source, null, '출처가 없다 — 아직 아무 데서도 안 가져왔다')
  }
  // 합계도 0 이다. **그 0 이 "안 찾음"이라는 것은 값이 아니라 상태가 말한다.**
  assert.equal(sumItems(seed.items).calories, 0)
  assert.deepEqual(Object.values(seed.status), ['pending', 'pending'])
  assert.deepEqual(
    Object.values(seed.quantities),
    [1, 2],
    '수량은 항목이 아니라 별도 지도에 남는다(저장되지 않는 값)',
  )
})

test('이상한 수량은 1 로 접고, 12개를 넘기지 않는다', () => {
  const seed = itemsFromOrder([
    { name: '0개', quantity: 0 },
    { name: '소수', quantity: 2.7 },
  ])
  assert.equal(seed.items[0].amount, 1)
  assert.equal(seed.items[1].amount, 2, '정수로 내린다')

  const many = itemsFromOrder(
    Array.from({ length: PHOTO_ITEMS_MAX + 3 }, (_, i) => ({ name: `메뉴${i}`, quantity: 1 })),
  )
  assert.equal(many.items.length, PHOTO_ITEMS_MAX, '넘겨 보내면 저장이 400 으로 튕긴다')
  assert.equal(Object.keys(many.quantities).length, PHOTO_ITEMS_MAX)
})

// ── ④ 검색 결과 × 주문 수량 ─────────────────────────────────────────────────

test('검색 결과는 주문 수량만큼 곱해진다 — 콜라 2개는 200kcal 다', () => {
  const seed = itemsFromOrder([{ name: '콜라', quantity: 2 }])
  const filled = withOrderLookup(seed.items[0], lookup(), 2)

  assert.equal(filled.unit, '개', '검색 응답의 기준 단위를 따른다')
  assert.equal(filled.amount, 2)
  assert.equal(itemMacros(filled).calories, 200)
  assert.equal(itemMacros(filled).carbG, 54)
  assert.equal(sourceLabelOf(filled), '웹검색 · example.com', '출처는 반드시 보인다')
})

test('수량 1 이면 사진 탭과 완전히 같은 값이 된다', () => {
  const seed = itemsFromOrder([{ name: '치킨', quantity: 1 }])
  const dto = lookup({ name: '치킨', amount: 100, unit: 'g', calories: 250, carbG: 10, proteinG: 20, fatG: 15 })
  const viaOrder = withOrderLookup(seed.items[0], dto, 1)
  const viaPhoto = withLookup(seed.items[0], dto)
  assert.deepEqual(itemMacros(viaOrder), itemMacros(viaPhoto))
  assert.equal(viaOrder.amount, viaPhoto.amount)
})

test('곱한 뒤에도 1단위당 기준이 살아 있다 — 양을 고치면 그 기준으로 다시 센다', () => {
  const seed = itemsFromOrder([{ name: '콜라', quantity: 2 }])
  const filled = withOrderLookup(seed.items[0], lookup(), 2)
  // 사용자가 "사실 하나만 먹었다"고 고친다.
  const one = withAmount(filled, 1)
  assert.equal(itemMacros(one).calories, 100)
})

test('100g 기준 응답도 수량만큼 늘어난다', () => {
  const seed = itemsFromOrder([{ name: '떡볶이', quantity: 3 }])
  const filled = withOrderLookup(
    seed.items[0],
    lookup({ amount: 100, unit: 'g', calories: 150, carbG: 30, proteinG: 3, fatG: 2 }),
    3,
  )
  assert.equal(filled.amount, 300)
  assert.equal(itemMacros(filled).calories, 450)
})

// ── ⑤ 상태 이동 ─────────────────────────────────────────────────────────────

test('영양을 직접 채우면 못 찾음 안내가 사라진다', () => {
  const seed = itemsFromOrder([{ name: '제육덮밥', quantity: 1 }])
  const before = seed.items[0]
  const typed = withMacro(before, 'calories', 700)
  assert.equal(statusAfterChange('notfound', before, typed), undefined)
})

test('이름·양만 고치면 상태는 그대로다', () => {
  const seed = itemsFromOrder([{ name: '제육덥밥', quantity: 1 }])
  const before = seed.items[0]
  assert.equal(statusAfterChange('notfound', before, withName(before, '제육덮밥')), 'notfound')
  assert.equal(statusAfterChange('canceled', before, withAmount(before, 2)), 'canceled')
})

test('돋보기로 다시 찾아 채우면 found 가 된다', () => {
  const seed = itemsFromOrder([{ name: '제육덮밥', quantity: 1 }])
  const before = seed.items[0]
  const filled = withOrderLookup(before, lookup({ name: '제육덮밥' }), 1)
  assert.equal(statusAfterChange('notfound', before, filled), 'found')
  assert.equal(statusAfterChange('canceled', before, filled), 'found')
})

test('찾는 중에는 상태를 건드리지 않는다 — 그 결과가 정한다', () => {
  const seed = itemsFromOrder([{ name: '김밥', quantity: 1 }])
  const before = seed.items[0]
  assert.equal(statusAfterChange('searching', before, withMacro(before, 'calories', 300)), 'searching')
})

test('값이 없다는 뜻인 상태만 경고에 센다', () => {
  assert.equal(isUnfilled('pending'), true)
  assert.equal(isUnfilled('searching'), true)
  assert.equal(isUnfilled('notfound'), true)
  assert.equal(isUnfilled('failed'), true)
  assert.equal(isUnfilled('canceled'), true)
  assert.equal(isUnfilled('found'), false, '채운 항목은 경고 대상이 아니다')
  assert.equal(isUnfilled(undefined), false, '직접 입력한 항목도 아니다')
})

test('found 만 출처 자리를 비워 준다 — 나머지는 할 일을 말한다', () => {
  assert.equal(ORDER_FILL_NOTE.found, null)
  for (const key of ['pending', 'searching', 'notfound', 'failed', 'canceled'] as const) {
    assert.ok((ORDER_FILL_NOTE[key] ?? '').length > 0, `${key} 는 문구가 있어야 한다`)
  }
})

// ── ⑥ 진행·요약 문구 ────────────────────────────────────────────────────────

test('진행 문구는 몇 개 중 몇 번째인지 말한다', () => {
  assert.equal(fillProgressLabel(2, 3, '치킨'), '3개 중 2번째 찾는 중 · 치킨')
})

test('요약은 한 줄이고 실패 종류를 구분한다', () => {
  // 사진 항목에는 `mismatch` 가 나올 일이 없다(단위를 그대로 받아 쓴다) — 0 으로 고정한다.
  assert.equal(fillSummaryMessage({ found: 3, notfound: 0, failed: 0, skipped: 0, mismatch: 0 }), '3개 중 3개를 채웠어요')
  assert.equal(
    fillSummaryMessage({ found: 1, notfound: 1, failed: 1, skipped: 2, mismatch: 0 }),
    '5개 중 1개를 채웠어요 · 못 찾음 1개 · 실패 1개 · 건너뜀 2개',
  )
  assert.equal(fillSummaryMessage({ found: 0, notfound: 0, failed: 0, skipped: 0, mismatch: 0 }), '영양을 찾을 항목이 없어요')
})

test('값 없는 항목이 없으면 경고하지 않는다', () => {
  assert.equal(unfilledWarning(0), null)
  assert.equal(unfilledWarning(-1), null)
  assert.match(unfilledWarning(2) ?? '', /2개/)
})
