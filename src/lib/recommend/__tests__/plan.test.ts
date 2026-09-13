/**
 * 식단 계획표 회귀 테스트 (Phase 5) — **LLM·DB 없이 돈다.**
 *
 * 실행:
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/recommend/__tests__/plan.test.ts
 *
 * 고정하는 계약:
 * 1. **기간은 서버가 14일로 자른다.** 클라이언트 값을 믿지 않는다(§7-4 (4)).
 * 2. **표에 구멍을 내지 않는다** — 모델이 빠뜨린 날도 빈 줄로 반드시 낸다.
 *    반대로 요청하지 않은 끼니·범위 밖 날짜·중복 칸은 조용히 버린다(표 한 칸 때문에
 *    30초짜리 호출을 다시 돌 값어치가 없다).
 * 3. **저장 입력은 반대로 엄격하다** — 범위 밖 셀은 조용히 버리지 않고 400 이다.
 *    저장은 사용자가 명시적으로 누른 행위라, 일부만 저장되고 아무 말이 없으면
 *    "저장했는데 사라진 칸"이 된다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { InvalidInputError } from '@/lib/dates'
import {
  BULK_CELLS_MAX,
  PLAN_MAX_DAYS,
  clampPlanRange,
  normalizePlanDraft,
  parseBulkCells,
  parseSlots,
} from '@/lib/recommend/plan'

// ── ① 기간 클램프 ───────────────────────────────────────────────────────────

test('clampPlanRange: 14일을 넘기면 종료일을 자르고 잘랐다는 사실을 알린다', () => {
  const long = clampPlanRange('2026-09-01', '2026-12-31')
  assert.equal(long.startDate, '2026-09-01')
  assert.equal(long.endDate, '2026-09-14', `시작일 포함 ${PLAN_MAX_DAYS}일`)
  assert.equal(long.dayCount, 14)
  assert.equal(long.clamped, true)

  const short = clampPlanRange('2026-09-01', '2026-09-07')
  assert.equal(short.endDate, '2026-09-07')
  assert.equal(short.dayCount, 7)
  assert.equal(short.clamped, false)

  const one = clampPlanRange('2026-09-01', '2026-09-01')
  assert.equal(one.dayCount, 1)
})

test('clampPlanRange: 시작일이 종료일보다 늦거나 형식이 틀리면 400', () => {
  assert.throws(() => clampPlanRange('2026-09-10', '2026-09-01'), InvalidInputError)
  assert.throws(() => clampPlanRange('2026-02-30', '2026-03-01'), InvalidInputError)
  assert.throws(() => clampPlanRange('20260901', '2026-09-02'), InvalidInputError)
  assert.throws(() => clampPlanRange(null, '2026-09-02'), InvalidInputError)
})

test('parseSlots: 빈 배열은 400, 중복은 접고, 끼니 순서로 정렬한다', () => {
  assert.throws(() => parseSlots([]), InvalidInputError)
  assert.throws(() => parseSlots(null), InvalidInputError)
  assert.throws(() => parseSlots(['BRUNCH']), InvalidInputError)
  assert.deepEqual(parseSlots(['DINNER', 'BREAKFAST', 'DINNER']), ['BREAKFAST', 'DINNER'])
})

// ── ② 초안 정규화 ───────────────────────────────────────────────────────────

const RANGE = clampPlanRange('2026-09-01', '2026-09-03')
const CTX = {
  range: RANGE,
  slots: ['BREAKFAST', 'DINNER'] as const,
  recipeIdByTitle: new Map([['된장찌개', 'r-1']]),
  targetCalories: 2100,
}

test('normalizePlanDraft: 모델이 빠뜨린 날도 빈 줄로 반드시 낸다(표에 구멍을 내지 않는다)', () => {
  const dto = normalizePlanDraft(
    { days: [{ dayIndex: 1, cells: [{ slot: 'BREAKFAST', name: '토스트', calories: 320 }] }] },
    { ...CTX, slots: [...CTX.slots] },
  )
  assert.deepEqual(dto.days.map((d) => d.date), ['2026-09-01', '2026-09-02', '2026-09-03'])
  assert.equal(dto.days[1].cells.length, 0)
  assert.equal(dto.days[2].cells.length, 0)
  assert.equal(dto.targetCalories, 2100)
  assert.equal(dto.startDate, '2026-09-01')
  assert.equal(dto.endDate, '2026-09-03')
  assert.equal(dto.clamped, false)
})

test('normalizePlanDraft: 요청하지 않은 끼니·범위 밖 날짜·중복 칸은 조용히 버린다', () => {
  const dto = normalizePlanDraft(
    {
      days: [
        {
          dayIndex: 1,
          cells: [
            { slot: 'LUNCH', name: '냉면', calories: 500 }, // 요청하지 않은 끼니
            { slot: 'DINNER', name: '된장찌개', calories: 480 },
            { slot: 'DINNER', name: '나중에 온 중복', calories: 100 },
            { slot: 'BREAKFAST', name: '   ', calories: 200 }, // 이름 없음
          ],
        },
        { dayIndex: 9, cells: [{ slot: 'DINNER', name: '범위 밖', calories: 100 }] },
      ],
    },
    { ...CTX, slots: [...CTX.slots] },
  )

  assert.deepEqual(dto.days[0].cells, [
    { slot: 'DINNER', name: '된장찌개', calories: 480, recipeId: 'r-1' },
  ])
  assert.equal(dto.days.length, 3, '범위 밖 dayIndex 가 날짜 수를 늘리지 않는다')
})

test('normalizePlanDraft: 이름이 맞는 기존 레시피에 연결한다(표기 차이는 정규화로 흡수)', () => {
  const dto = normalizePlanDraft(
    { days: [{ dayIndex: 2, cells: [{ slot: 'DINNER', name: ' 된장 찌개 ', calories: null }] }] },
    { ...CTX, slots: [...CTX.slots] },
  )
  assert.equal(dto.days[1].cells[0].recipeId, 'r-1')
  assert.equal(dto.days[1].cells[0].calories, null)
})

test('normalizePlanDraft: 셀은 끼니 순서로 정렬된다(아침 → 저녁)', () => {
  const dto = normalizePlanDraft(
    {
      days: [
        {
          dayIndex: 1,
          cells: [
            { slot: 'DINNER', name: '저녁', calories: 600 },
            { slot: 'BREAKFAST', name: '아침', calories: 300 },
          ],
        },
      ],
    },
    { ...CTX, slots: [...CTX.slots] },
  )
  assert.deepEqual(dto.days[0].cells.map((c) => c.slot), ['BREAKFAST', 'DINNER'])
})

test('normalizePlanDraft: 응답이 깨져도 빈 표를 낸다(예외를 던지지 않는다)', () => {
  const dto = normalizePlanDraft({ days: 'nope' }, { ...CTX, slots: [...CTX.slots] })
  assert.equal(dto.days.length, 3)
  assert.equal(dto.days.every((d) => d.cells.length === 0), true)
})

// ── ③ 일괄 저장 입력 ────────────────────────────────────────────────────────

const BULK_CTX = { range: RANGE, slots: ['BREAKFAST', 'DINNER'] as const }

test('parseBulkCells: 정상 셀을 그대로 통과시킨다', () => {
  const cells = parseBulkCells(
    [
      { date: '2026-09-01', slot: 'BREAKFAST', customName: '토스트', calories: 320 },
      { date: '2026-09-03', slot: 'DINNER', recipeId: 'r-1' },
    ],
    { ...BULK_CTX, slots: [...BULK_CTX.slots] },
  )
  assert.deepEqual(cells, [
    { date: '2026-09-01', slot: 'BREAKFAST', recipeId: null, customName: '토스트', calories: 320 },
    { date: '2026-09-03', slot: 'DINNER', recipeId: 'r-1', customName: null, calories: null },
  ])
})

test('parseBulkCells: 범위 밖 날짜·선택하지 않은 끼니는 **조용히 버리지 않고 400** 이다', () => {
  const ctx = { ...BULK_CTX, slots: [...BULK_CTX.slots] }
  assert.throws(
    () => parseBulkCells([{ date: '2026-09-09', slot: 'DINNER', customName: 'x' }], ctx),
    InvalidInputError,
  )
  assert.throws(
    () => parseBulkCells([{ date: '2026-09-01', slot: 'LUNCH', customName: 'x' }], ctx),
    InvalidInputError,
  )
})

test('parseBulkCells: 이름도 레시피도 없는 칸은 400(무엇을 먹는지 알 수 없다)', () => {
  const ctx = { ...BULK_CTX, slots: [...BULK_CTX.slots] }
  assert.throws(() => parseBulkCells([{ date: '2026-09-01', slot: 'DINNER' }], ctx), InvalidInputError)
  assert.throws(
    () => parseBulkCells([{ date: '2026-09-01', slot: 'DINNER', customName: '  ' }], ctx),
    InvalidInputError,
  )
})

test('parseBulkCells: 배열이 아니거나 상한을 넘기면 400', () => {
  const ctx = { ...BULK_CTX, slots: [...BULK_CTX.slots] }
  assert.throws(() => parseBulkCells('x', ctx), InvalidInputError)
  const tooMany = Array.from({ length: BULK_CELLS_MAX + 1 }, () => ({
    date: '2026-09-01',
    slot: 'DINNER',
    customName: 'x',
  }))
  assert.throws(() => parseBulkCells(tooMany, ctx), InvalidInputError)
})
