/**
 * 냉장고 표시 규칙 회귀 테스트 — 설계안 §7-3.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① D-day 색 — 오늘·내일과 **이미 지난 것**은 위험, 3일까지 경고
 *  ② 총액은 **서버가 준 `totalPrice`** 를 그대로 쓴다(화면이 곱하지 않는다)
 *  ③ 기한 없는 재고는 정렬에서 **맨 뒤**(앞에 두면 "임박한 것부터"가 깨진다)
 *  ④ 폐기율 `null` 은 `-` — `0%` 로 쓰면 "안 버렸다"로 읽힌다
 *  ⑤ 재료비는 하나라도 빠지면 **부분값**(`원~`)
 *  ⑥ **임박 = D-3 이내(지난 것 포함)** — 홈 칩 줄과 냉장고 털기 배지가 같은 기준을 쓴다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_INVENTORY_SORT,
  EXPIRING_MAX_DDAY,
  ddayLabel,
  ddayTone,
  expiringBadge,
  expiringItems,
  expiryFromPreset,
  expiryText,
  fmtDayGroup,
  fmtQty,
  fmtTimeKst,
  itemMetaText,
  nutritionMetaText,
  qtyUnit,
  recipeCostText,
  sortItems,
  unitPriceHint,
} from '../fridgeView'
import { formatDiscardRate } from '../../../types/api'
import type { InventoryItemDto, RecipeCostDto } from '../../../types/api'

const TODAY = '2026-09-12'

function item(part: Partial<InventoryItemDto> & { id: string; name: string }): InventoryItemDto {
  return {
    quantity: 1,
    unit: '개',
    location: 'FRIDGE',
    expiresAt: null,
    purchasedAt: null,
    memo: null,
    unitPrice: null,
    totalPrice: null,
    dday: null,
    // 서버는 이 키를 **언제나** 보낸다(값만 null 일 수 있다) — 계약이 선택 필드가 아니다.
    nutrition: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    ...part,
  }
}

test('수량 표기 — 정수는 그대로, 소수는 두 자리까지', () => {
  assert.equal(fmtQty(3), '3')
  assert.equal(fmtQty(0.5), '0.5')
  assert.equal(fmtQty(0.30000000000000004), '0.3')
  assert.equal(qtyUnit(0.25, '포기'), '0.25포기')
})

test('D-day 색 — 오늘·내일과 지난 것은 위험, 3일까지 경고, 기한 없음은 중립', () => {
  assert.equal(ddayTone(-2), 'bad')
  assert.equal(ddayTone(0), 'bad')
  assert.equal(ddayTone(1), 'bad')
  assert.equal(ddayTone(2), 'warn')
  assert.equal(ddayTone(3), 'warn')
  assert.equal(ddayTone(4), 'neutral')
  assert.equal(ddayTone(null), 'neutral')
})

test('D-day 라벨 — 지난 것은 며칠 지났는지 말한다', () => {
  assert.equal(ddayLabel(3), 'D-3')
  assert.equal(ddayLabel(0), 'D-0')
  assert.equal(ddayLabel(-2), 'D+2')
  assert.equal(ddayLabel(null), '—')
})

test('유통기한 문구 — 해가 다르면 연도를 붙인다', () => {
  assert.equal(expiryText('2026-09-17', TODAY), '9/17까지')
  assert.equal(expiryText('2027-01-15', TODAY), '27.1/15까지')
  assert.equal(expiryText('망가진값', TODAY), '')
})

test('행 둘째 줄 — 총액은 서버 값 그대로, 단가를 모르면 아예 안 쓴다', () => {
  const priced = item({
    id: 'i1',
    name: '두부',
    quantity: 2,
    unit: '모',
    unitPrice: 1800,
    totalPrice: 3600,
    expiresAt: '2026-09-17',
  })
  assert.equal(itemMetaText(priced, TODAY), '2모 · 3,600원 · 9/17까지')

  // 단가를 모르면 `totalPrice` 가 null 이다 — 0원으로 적으면 "공짜"로 읽힌다.
  const unpriced = item({ id: 'i2', name: '대파', quantity: 3, unit: '대' })
  assert.equal(itemMetaText(unpriced, TODAY), '3대')
})

test('🔴 재고 행의 칼로리는 **기준과 함께** 적는다 — `350kcal` 만으로는 뜻이 없다', () => {
  // 저장된 값은 `basisUnit` 1개당이다. 행은 기준량을 다시 곱해 라벨의 숫자를 되돌린다.
  const labelled = item({
    id: 'i3',
    name: '두부',
    quantity: 1,
    unit: '모',
    nutrition: {
      perUnit: { calories: 3.5, carbG: 0.6, proteinG: 0.1, fatG: 0.08 },
      basisAmount: 100,
      basisUnit: 'g',
      source: '제품 라벨 · 100g당',
    },
  })
  assert.equal(nutritionMetaText(labelled), '100g 기준 350kcal')
  assert.equal(itemMetaText(labelled, TODAY), '1모 · 100g 기준 350kcal')

  // 1회 제공량 30g 기준이면 **같은 350 이 다른 값**이다 — 기준을 빼면 구분할 수 없다.
  const serving = item({
    id: 'i4',
    name: '시리얼',
    nutrition: {
      perUnit: { calories: 5, carbG: 0.6, proteinG: 0.0667, fatG: 0.2333 },
      basisAmount: 30,
      basisUnit: 'g',
      source: '제품 라벨 · 1회 제공량 30g',
    },
  })
  assert.equal(nutritionMetaText(serving), '30g 기준 150kcal')

  assert.equal(nutritionMetaText(item({ id: 'i5', name: '대파' })), null)
})

test('정렬 — 기한 임박순, 기한 없는 것은 맨 뒤', () => {
  const rows = [
    item({ id: 'a', name: '대파', dday: null }),
    item({ id: 'b', name: '계란', dday: 5 }),
    item({ id: 'c', name: '두부', dday: 0 }),
    item({ id: 'd', name: '우유', dday: 5 }),
  ]
  assert.equal(DEFAULT_INVENTORY_SORT, 'expiry')
  assert.deepEqual(
    sortItems(rows, 'expiry').map((r) => r.id),
    ['c', 'b', 'd', 'a'], // 두부(D-0) → 계란·우유(D-5, 같으면 이름순) → 대파(기한 없음)
  )
  assert.deepEqual(
    sortItems(rows, 'name').map((r) => r.name),
    ['계란', '대파', '두부', '우유'],
  )
})

test('임박(Phase 5) — D-3 이내와 지난 것만, 급한 것부터', () => {
  const rows = [
    item({ id: 'a', name: '대파', dday: null }), // 기한 없음은 임박이 아니다
    item({ id: 'b', name: '계란', dday: 4 }), // 경계 밖(D-4)
    item({ id: 'c', name: '두부', dday: 3 }), // 경계(D-3)
    item({ id: 'd', name: '우유', dday: -1 }), // 이미 지난 것이 가장 급하다
    item({ id: 'e', name: '가지', dday: 1 }),
  ]
  assert.equal(EXPIRING_MAX_DDAY, 3)
  assert.deepEqual(
    expiringItems(rows).map((r) => r.id),
    ['d', 'e', 'c'],
  )
  // 홈은 4칸까지만 보여준다 — 자르는 쪽은 호출부다(규칙은 여기 하나).
  assert.deepEqual(
    expiringItems(rows, 2).map((r) => r.id),
    ['d', 'e'],
  )
})

test('임박 배지 — 가장 급한 것 하나, 없으면 임박 없음', () => {
  assert.deepEqual(expiringBadge([]), { name: null, dday: '', text: '임박 없음', tone: 'neutral' })
  assert.deepEqual(expiringBadge([item({ id: 'a', name: '대파', dday: null })]), {
    name: null,
    dday: '',
    text: '임박 없음',
    tone: 'neutral',
  })
  // 지난 것은 `D+n` 이고 위험색이다. **이름과 D-day 가 따로** 와야 화면이 이름만 줄인다.
  assert.deepEqual(
    expiringBadge([
      item({ id: 'a', name: '두부', dday: 3 }),
      item({ id: 'b', name: '우유', dday: -2 }),
    ]),
    { name: '우유', dday: 'D+2', text: '우유 D+2', tone: 'bad' },
  )
  assert.deepEqual(expiringBadge([item({ id: 'a', name: '두부', dday: 2 })]), {
    name: '두부',
    dday: 'D-2',
    text: '두부 D-2',
    tone: 'warn',
  })
})

test('정렬 — 최근 등록순은 createdAt 내림차순', () => {
  const rows = [
    item({ id: 'old', name: '가', createdAt: '2026-09-01T00:00:00.000Z' }),
    item({ id: 'new', name: '나', createdAt: '2026-09-12T09:00:00.000Z' }),
  ]
  assert.deepEqual(
    sortItems(rows, 'recent').map((r) => r.id),
    ['new', 'old'],
  )
})

test('정렬은 원본 배열을 건드리지 않는다', () => {
  const rows = [item({ id: 'b', name: '나', dday: 5 }), item({ id: 'a', name: '가', dday: 1 })]
  sortItems(rows, 'expiry')
  assert.deepEqual(
    rows.map((r) => r.id),
    ['b', 'a'],
  )
})

test('유통기한 프리셋 — 기한 없음은 빈 값', () => {
  assert.equal(expiryFromPreset(7, TODAY), '2026-09-19')
  assert.equal(expiryFromPreset(30, TODAY), '2026-10-12')
  assert.equal(expiryFromPreset(null, TODAY), '')
})

test('단가 안내 — 수량이 없으면 1로 가정하지 않고 무엇이 빠졌는지 말한다', () => {
  assert.equal(unitPriceHint(3000, 2, '개'), '단가 1,500원 / 개')
  assert.equal(unitPriceHint(3000, null, '개'), '수량을 함께 넣으면 단가가 계산됩니다.')
  assert.equal(unitPriceHint(3000, 0, '개'), '수량을 함께 넣으면 단가가 계산됩니다.')
  assert.match(unitPriceHint(null, 2, '개'), /금액을 넣으면/)
})

test('이력 날짜 그룹 — 오늘이면 표시를 덧붙인다', () => {
  assert.equal(fmtDayGroup('2026-09-12', TODAY), '9월 12일 (토) · 오늘')
  assert.equal(fmtDayGroup('2026-09-11', TODAY), '9월 11일 (금)')
})

test('이력 시각은 KST 로 찍는다 — 기기 시간대를 타면 날짜 그룹과 어긋난다', () => {
  // 2026-09-12T01:20:00Z = KST 10:20
  assert.equal(fmtTimeKst('2026-09-12T01:20:00.000Z'), '10:20')
  assert.equal(fmtTimeKst('망가진값'), '')
})

test('폐기율은 계약의 formatDiscardRate 가 만든다 — 0~1 비율이지 퍼센트가 아니다', () => {
  // 화면이 이 함수를 거치지 않고 값을 그대로 찍으면 32% 가 `0.32%` 로 나간다.
  // 이력 화면(`HistoryScreen`)이 이 함수만 쓰는지가 이 테스트의 요지다.
  assert.equal(formatDiscardRate(null), '-')
  assert.equal(formatDiscardRate(0), '0%')
  assert.equal(formatDiscardRate(0.32), '32%')
  assert.equal(formatDiscardRate(1), '100%')
})

function cost(part: Partial<RecipeCostDto>): RecipeCostDto {
  return {
    total: null,
    countedCount: 0,
    ingredientCount: 0,
    excluded: { noStock: 0, noPrice: 0, unitMismatch: 0 },
    note: '',
    ...part,
  }
}

test('재료비 — 하나라도 빠지면 부분값(`원~`)으로 쓴다', () => {
  assert.deepEqual(recipeCostText(cost({ total: 5100, countedCount: 3, ingredientCount: 7 })), {
    amount: '5,100',
    suffix: '원~',
  })
  assert.deepEqual(recipeCostText(cost({ total: 5100, countedCount: 7, ingredientCount: 7 })), {
    amount: '5,100',
    suffix: '원',
  })
  // 아는 재료가 하나도 없으면 total 이 0 이 아니라 null 이다 — `0원` 은 "공짜"가 된다.
  assert.deepEqual(recipeCostText(cost({ total: null, ingredientCount: 7 })), {
    amount: '—',
    suffix: '',
  })
})
