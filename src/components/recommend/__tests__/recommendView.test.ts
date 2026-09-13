/**
 * 추천 화면 표시 규칙 회귀 테스트 — task-010 완료 기준 4.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 칼로리만 **연산자가 따라간다**(`1200kcal 이상`= gte, 나머지는 lte)
 *  ② 조건 요약은 **실제로 뽑힌 장수**를 적는다
 *  ③ 기간은 **14일로 잘리고**, 종료일이 시작일보다 이르면 같은 날로 수렴한다
 *  ④ 프리셋 `이번 주`는 **그 주 월요일**부터다
 *  ⑤ 저장 payload 에서 **비운 칸은 빠지고**, 레시피에 연결된 칸은 `customName` 을 보내지 않는다
 *  ⑥ 하루 평균은 **아는 값만** 더한다(모르는 칸을 0 으로 세면 평균이 조용히 낮아진다)
 *  ⑦ 임박 재고가 **항상 앞**이고 기한 없는 것이 맨 뒤다
 *  ⑧ 칩은 넘칠 때만 `+N` 으로 접힌다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_TODAY_FILTERS,
  calorieConditionOf,
  cardCountOf,
  cardCostText,
  chipWidth,
  clampPlanRange,
  condLabel,
  cookTimeMaxOf,
  deckCardChips,
  eachDate,
  fitChips,
  isDateInput,
  isSoon,
  mondayOf,
  orderSlots,
  planAverageCalories,
  planRangeLabel,
  presetRange,
  raidCardChips,
  raidCountLabel,
  setPlanCell,
  sortRaidItems,
  toBulkInput,
  toTodayInput,
  type PlanDay,
  type RaidPickItem,
  type TodayFilters,
} from '../recommendView'
import type { RecommendCardDto } from '../../../types/api'

const f = (patch: Partial<TodayFilters> = {}): TodayFilters => ({ ...DEFAULT_TODAY_FILTERS, ...patch })

// ── 조건 입력 ────────────────────────────────────────────────────────────────

test('칼로리 — `1200kcal 이상`만 gte 이고 나머지는 lte, 전체는 null', () => {
  assert.equal(calorieConditionOf(f({ kcalChip: 'ALL' })), null)
  assert.deepEqual(calorieConditionOf(f({ kcalChip: '600' })), { op: 'lte', v: 600 })
  assert.deepEqual(calorieConditionOf(f({ kcalChip: '900' })), { op: 'lte', v: 900 })
  assert.deepEqual(calorieConditionOf(f({ kcalChip: '1200+' })), { op: 'gte', v: 1200 })
  assert.deepEqual(calorieConditionOf(f({ kcalChip: 'custom', kcalCustom: 750 })), {
    op: 'lte',
    v: 750,
  })
})

test('직접 입력이 비어 있거나 범위 밖이면 조용히 기본값·경계로 수렴한다', () => {
  // 입력칸을 지우는 중에는 NaN 이다 — 그대로 서버에 보내면 400 이 난다.
  assert.deepEqual(calorieConditionOf(f({ kcalChip: 'custom', kcalCustom: Number.NaN })), {
    op: 'lte',
    v: 750,
  })
  assert.equal(cookTimeMaxOf(f({ timeChip: 'custom', timeCustom: 9999 })), 240)
  assert.equal(cookTimeMaxOf(f({ timeChip: 'custom', timeCustom: 0 })), 1)
  assert.equal(cardCountOf(f({ countChip: 'custom', countCustom: 99 })), 12)
  assert.equal(cardCountOf(f({ countChip: 'custom', countCustom: Number.NaN })), 4)
  assert.equal(cookTimeMaxOf(f({ timeChip: 'ALL' })), null)
})

test('toTodayInput — 계약 그대로 나가고 exclude 는 복사본이다', () => {
  const seen = ['두부김치']
  const input = toTodayInput(f({ cuisine: '한식', timeChip: '30', difficulty: 'EASY' }), seen)
  assert.deepEqual(input, {
    cuisine: '한식',
    cookTimeMaxMin: 30,
    difficulty: 'EASY',
    calorie: null,
    preferInventory: true,
    budgetUnder10k: false,
    count: 3,
    exclude: ['두부김치'],
  })
  seen.push('김치찌개')
  assert.deepEqual(input.exclude, ['두부김치'], '원본을 밀어 넣어도 이미 만든 입력은 안 바뀐다')
})

test('condLabel — 켜진 조건만 적고 **실제로 뽑힌 장수**를 쓴다', () => {
  assert.equal(condLabel(f(), 3), '전체 · 냉장고 우선 · 3장')
  assert.equal(
    condLabel(
      f({ cuisine: '한식', timeChip: '15', difficulty: 'HARD', kcalChip: '1200+', budgetUnder10k: true }),
      5,
    ),
    '한식 · 15분 이내 · 복잡 · 1,200kcal 이상 · 냉장고 우선 · 1만원 이하 · 5장',
  )
  // 요청 5장인데 3장만 왔으면 **3장**이라고 적는다
  assert.equal(condLabel(f({ countChip: '5', preferInventory: false }), 3), '전체 · 3장')
})

// ── 카드 표기 ────────────────────────────────────────────────────────────────

function card(patch: Partial<RecommendCardDto> = {}): RecommendCardDto {
  return {
    id: 'c1',
    name: '두부김치',
    cuisine: '한식',
    difficulty: 'EASY',
    cookTimeMin: 15,
    calories: 420,
    summary: '한 줄 소개',
    ingredients: [
      { name: '두부', amount: '1모', owned: true },
      { name: '신김치', amount: '200g', owned: true },
      { name: '대파', amount: null, owned: true },
      { name: '돼지고기', amount: '100g', owned: false },
    ],
    steps: ['하나', '둘'],
    estimatedCost: 4200,
    ownedCount: 3,
    missingCount: 1,
    expiringUsed: [],
    ...patch,
  }
}

test('재료비를 모르면 숫자를 쓰지 않는다 — `0원` 은 "공짜"로 읽힌다', () => {
  assert.equal(cardCostText(null), '재료비 모름')
  assert.equal(cardCostText(9000), '약 9,000원')
  assert.equal(cardCostText(0), '약 0원')
})

test('덱 카드 칩 — 보유는 최대 3개, 부족은 전부 accent', () => {
  const chips = deckCardChips(card())
  assert.deepEqual(chips, [
    { label: '두부', accent: false },
    { label: '신김치', accent: false },
    { label: '대파', accent: false },
    { label: '돼지고기 부족', accent: true },
  ])
})

test('냉장고 털기 칩 — 임박 재료만 `임박` 이 붙고 accent 다', () => {
  const chips = raidCardChips(card({ expiringUsed: ['신김치'] }))
  assert.deepEqual(
    chips.map((c) => c.label),
    ['두부', '신김치 임박', '대파', '돼지고기'],
  )
  assert.deepEqual(
    chips.map((c) => c.accent),
    [false, true, false, false],
  )
})

// ── 칩 접기 ──────────────────────────────────────────────────────────────────

test('fitChips — 안 넘치면 `+N` 을 붙이지 않는다', () => {
  const r = fitChips(['두부', '김치'], 208, 1)
  assert.deepEqual(r, { shown: 2, hidden: 0 })
})

test('fitChips — 넘치면 접고, 접힌 수만큼 `+N` 자리를 비워 둔다', () => {
  const labels = ['두부', '신김치', '대파', '돼지고기 부족', '고추장 부족', '참기름 부족']
  const r = fitChips(labels, 208, 1)
  assert.ok(r.hidden > 0, '208px 한 줄에 6개가 다 들어갈 리 없다')
  assert.equal(r.shown + r.hidden, labels.length)
  // 보이는 칩 + `+N` 칩이 실제로 한 줄에 들어가야 한다
  const widths = labels.slice(0, r.shown).map((l) => chipWidth(l))
  const total =
    widths.reduce((a, b) => a + b, 0) + chipWidth(`+${r.hidden}`) + 6 * widths.length
  assert.ok(total <= 208, `접고도 넘치면 안 된다 (${total}px)`)
})

test('fitChips — 두 줄이면 더 많이 들어간다', () => {
  const labels = ['두부', '신김치', '대파', '돼지고기', '고추장', '참기름']
  const one = fitChips(labels, 296, 1)
  const two = fitChips(labels, 296, 2)
  assert.ok(two.shown >= one.shown)
})

test('fitChips — 빈 목록은 접을 것이 없다', () => {
  assert.deepEqual(fitChips([], 208, 1), { shown: 0, hidden: 0 })
})

// ── 냉장고 털기 선택 ─────────────────────────────────────────────────────────

function item(patch: Partial<RaidPickItem> & { id: string; name: string }): RaidPickItem {
  return { quantity: 1, unit: '개', dday: null, ...patch }
}

test('재고 정렬 — 임박이 앞, 기한 없는 것이 맨 뒤, 같으면 이름순', () => {
  const items = [
    item({ id: 'a', name: '양파', dday: null }),
    item({ id: 'b', name: '두부', dday: 1 }),
    item({ id: 'c', name: '계란', dday: null }),
    item({ id: 'd', name: '우유', dday: -1 }),
    item({ id: 'e', name: '가지', dday: 1 }),
  ]
  assert.deepEqual(
    sortRaidItems(items).map((i) => i.id),
    ['d', 'e', 'b', 'c', 'a'],
  )
})

test('임박 판정은 D-3 이내이고 **이미 지난 것도 포함**한다', () => {
  assert.equal(isSoon({ dday: 3 }), true)
  assert.equal(isSoon({ dday: 0 }), true)
  assert.equal(isSoon({ dday: -2 }), true)
  assert.equal(isSoon({ dday: 4 }), false)
  assert.equal(isSoon({ dday: null }), false)
})

test('카운트 줄은 **전체 기준**이다(접혀 있어도 숫자는 전부를 센다)', () => {
  const items = [
    item({ id: 'a', name: '양파' }),
    item({ id: 'b', name: '두부', dday: 1 }),
    item({ id: 'c', name: '계란' }),
  ]
  assert.equal(raidCountLabel(items, new Set(['a', 'b', 'c'])), '3개 선택 · 임박 1개 포함')
  assert.equal(raidCountLabel(items, new Set(['a'])), '1개 선택 · 임박 0개 포함')
  assert.equal(raidCountLabel(items, new Set()), '재료를 하나 이상 고르세요')
})

// ── 계획표 기간 ──────────────────────────────────────────────────────────────

test('`이번 주`는 그 주 **월요일**부터 7일, `다음 주`는 그 다음 월요일부터다', () => {
  // 2026-09-10 은 목요일 → 그 주 월요일은 09-07
  assert.equal(mondayOf('2026-09-10'), '2026-09-07')
  // 일요일도 **그 주**의 월요일로 간다(일요일을 주의 시작으로 보지 않는다)
  assert.equal(mondayOf('2026-09-13'), '2026-09-07')
  assert.equal(mondayOf('2026-09-07'), '2026-09-07')

  assert.deepEqual(presetRange('this', '2026-09-10'), { from: '2026-09-07', to: '2026-09-13' })
  assert.deepEqual(presetRange('next', '2026-09-10'), { from: '2026-09-14', to: '2026-09-20' })
  assert.deepEqual(presetRange('7', '2026-09-10'), { from: '2026-09-10', to: '2026-09-16' })
  assert.deepEqual(presetRange('14', '2026-09-10'), { from: '2026-09-10', to: '2026-09-23' })
})

test('기간은 14일로 잘리고, 종료일이 이르면 시작일로 수렴한다', () => {
  assert.deepEqual(clampPlanRange('2026-09-10', '2026-09-16'), {
    from: '2026-09-10',
    to: '2026-09-16',
    days: 7,
    clamped: false,
  })
  assert.deepEqual(clampPlanRange('2026-09-10', '2026-09-23'), {
    from: '2026-09-10',
    to: '2026-09-23',
    days: 14,
    clamped: false,
  })
  assert.deepEqual(clampPlanRange('2026-09-10', '2026-09-24'), {
    from: '2026-09-10',
    to: '2026-09-23',
    days: 14,
    clamped: true,
  })
  assert.deepEqual(clampPlanRange('2026-09-10', '2026-09-01'), {
    from: '2026-09-10',
    to: '2026-09-10',
    days: 1,
    clamped: false,
  })
})

test('기간 라벨·날짜 목록 — 표의 행은 이 목록이 정한다', () => {
  assert.equal(
    planRangeLabel('2026-09-07', '2026-09-20', ['BREAKFAST', 'LUNCH', 'DINNER']),
    '9/7 – 9/20 · 14일 · 아침·점심·저녁',
  )
  assert.deepEqual(eachDate('2026-09-29', '2026-10-02'), [
    '2026-09-29',
    '2026-09-30',
    '2026-10-01',
    '2026-10-02',
  ])
  assert.equal(eachDate('2026-09-07', '2026-09-20').length, 14)
})

test('끼니는 고른 순서와 무관하게 **항상 아침→점심→저녁→간식**이다', () => {
  assert.deepEqual(orderSlots(new Set(['SNACK', 'BREAKFAST', 'DINNER'])), [
    'BREAKFAST',
    'DINNER',
    'SNACK',
  ])
})

test('isDateInput — 존재하지 않는 날짜와 빈 값을 거른다', () => {
  assert.equal(isDateInput('2026-09-10'), true)
  assert.equal(isDateInput('2026-02-31'), false)
  assert.equal(isDateInput(''), false)
  assert.equal(isDateInput('2026-9-10'), false)
})

// ── 계획표 초안 ──────────────────────────────────────────────────────────────

const days: PlanDay[] = [
  {
    date: '2026-09-10',
    cells: [
      { slot: 'BREAKFAST', name: '토스트', calories: 320, recipeId: null },
      { slot: 'DINNER', name: '두부김치', calories: 420, recipeId: 'r1' },
    ],
  },
  {
    date: '2026-09-11',
    cells: [{ slot: 'BREAKFAST', name: '오트밀', calories: null, recipeId: null }],
  },
]

test('셀 갈아 끼우기는 `days` 를 **통째로 새로** 만든다(원본 불변)', () => {
  const next = setPlanCell(days, '2026-09-10', 'BREAKFAST', {
    slot: 'BREAKFAST',
    name: '그릭요거트',
    calories: 380,
    recipeId: null,
  })
  assert.notEqual(next, days)
  assert.equal(days[0].cells.find((c) => c.slot === 'BREAKFAST')?.name, '토스트', '원본은 그대로')
  assert.equal(next[0].cells.find((c) => c.slot === 'BREAKFAST')?.name, '그릭요거트')
  assert.equal(next[1], days[1], '건드리지 않은 날은 같은 객체를 그대로 쓴다')
})

test('셀 비우기 — 그 칸만 사라지고 나머지는 남는다', () => {
  const next = setPlanCell(days, '2026-09-10', 'DINNER', null)
  assert.equal(next[0].cells.length, 1)
  assert.equal(next[0].cells[0].slot, 'BREAKFAST')
})

test('하루 평균은 **아는 값만** 더한다', () => {
  // (320 + 420) / 2일 = 370. `오트밀`(모름)을 0 으로 세지 않는다.
  assert.equal(planAverageCalories(days), 370)
  assert.equal(planAverageCalories([]), null)
  assert.equal(
    planAverageCalories([{ date: '2026-09-10', cells: [{ slot: 'LUNCH', name: '?', calories: null, recipeId: null }] }]),
    null,
  )
})

test('저장 payload — 비운 칸은 빠지고, 레시피에 연결된 칸은 customName 을 안 보낸다', () => {
  const input = toBulkInput({ from: '2026-09-10', to: '2026-09-11' }, ['BREAKFAST', 'DINNER'], days)
  assert.equal(input.startDate, '2026-09-10')
  assert.equal(input.endDate, '2026-09-11')
  assert.deepEqual(input.slots, ['BREAKFAST', 'DINNER'])
  assert.deepEqual(input.cells, [
    { date: '2026-09-10', slot: 'BREAKFAST', recipeId: null, customName: '토스트', calories: 320 },
    { date: '2026-09-10', slot: 'DINNER', recipeId: 'r1', customName: null, calories: 420 },
    { date: '2026-09-11', slot: 'BREAKFAST', recipeId: null, customName: '오트밀', calories: null },
  ])
  // 11일 저녁은 비어 있으므로 payload 에 없다 — 지우는 일은 서버의 "구간 × 끼니 삭제"가 한다
  assert.ok(!input.cells.some((c) => c.date === '2026-09-11' && c.slot === 'DINNER'))
})

test('저장 payload — 고르지 않은 끼니는 초안에 있어도 보내지 않는다', () => {
  const input = toBulkInput({ from: '2026-09-10', to: '2026-09-11' }, ['BREAKFAST'], days)
  assert.equal(input.cells.length, 2)
  assert.ok(input.cells.every((c) => c.slot === 'BREAKFAST'))
})

test('저장 payload — 이름이 공백뿐인 칸은 빠진다(빈 칸과 같다)', () => {
  const blank: PlanDay[] = [
    { date: '2026-09-10', cells: [{ slot: 'LUNCH', name: '   ', calories: 500, recipeId: null }] },
  ]
  assert.equal(toBulkInput({ from: '2026-09-10', to: '2026-09-10' }, ['LUNCH'], blank).cells.length, 0)
})

test('저장 payload — 14일 × 4끼니가 서버 상한(60칸)을 넘지 않는다', () => {
  const dates = eachDate('2026-09-01', '2026-09-14')
  const slots = orderSlots(new Set(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']))
  const full: PlanDay[] = dates.map((date) => ({
    date,
    cells: slots.map((slot) => ({ slot, name: '한끼', calories: 500, recipeId: null })),
  }))
  const input = toBulkInput({ from: dates[0], to: dates[dates.length - 1] }, slots, full)
  assert.equal(input.cells.length, 56)
  assert.ok(input.cells.length <= 60, '`BULK_CELLS_MAX` 를 넘으면 서버가 400 을 낸다')
})
