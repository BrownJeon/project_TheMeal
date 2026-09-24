/**
 * 하루치 → 끼니 줄 파생 회귀 테스트 — 설계안 §7-5.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 계획과 기록을 `mealPlanId` 로 짝짓는다(짝을 놓치면 같은 끼니가 두 줄로 보인다)
 *  ② 기록이 있으면 먹은 것, 없으면 `예정` — 화면이 이 판정을 따로 하지 않는다
 *  ③ **합계는 여기서 다시 더하지 않는다** — 서버가 준 `eaten`·`remaining` 이 그대로 남는다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSlotGroups, nonEmptyGroups } from '../dayRows'
import type { DaySummaryDto } from '../../../types/api'

const day: DaySummaryDto = {
  date: '2026-09-11',
  target: {
    date: '2026-09-11',
    target: 1900,
    bmr: 1602,
    activityFactor: 1.375,
    goalAdjust: -300,
    incomplete: false,
    overridden: false,
    carbTargetG: 285,
    proteinTargetG: 64,
    fatTargetG: 56,
  },
  eaten: { calories: 940, carbG: 100, proteinG: 50, fatG: 30 },
  plannedCalories: 640,
  remaining: 960,
  logs: [
    {
      id: 'L1',
      date: '2026-09-11',
      slot: 'BREAKFAST',
      name: '그릭요거트 볼',
      source: 'PLAN',
      recipeId: null,
      mealPlanId: 'P1',
      photoPath: null,
    items: null,
      rating: null,
      memo: null,
      loggedAt: '2026-09-11T08:00:00.000Z',
      calories: 380,
      carbG: 42,
      proteinG: 24,
      fatG: 12,
    },
    {
      id: 'L2',
      date: '2026-09-11',
      slot: 'SNACK',
      name: '아메리카노',
      source: 'MANUAL',
      recipeId: null,
      mealPlanId: null,
      photoPath: null,
    items: null,
      rating: null,
      memo: null,
      loggedAt: '2026-09-11T15:00:00.000Z',
      calories: 10,
      carbG: 2,
      proteinG: 0,
      fatG: 0,
    },
  ],
  plans: [
    { id: 'P1', date: '2026-09-11', slot: 'BREAKFAST', recipeId: null, customName: '그릭요거트 볼', calories: 380, eaten: true, order: 0 },
    { id: 'P2', date: '2026-09-11', slot: 'DINNER', recipeId: null, customName: '김치찌개', calories: 640, eaten: false, order: 0 },
  ],
}

test('계획과 기록은 mealPlanId 로 짝지어 한 줄이 된다', () => {
  const groups = buildSlotGroups(day)
  const breakfast = groups.find((g) => g.slot === 'BREAKFAST')!
  assert.equal(breakfast.rows.length, 1)
  assert.equal(breakfast.rows[0].log?.id, 'L1')
  assert.equal(breakfast.rows[0].plan?.id, 'P1')
  assert.equal(breakfast.rows[0].eaten, true)
  assert.equal(breakfast.rows[0].calories, 380)
})

test('기록이 없는 계획은 예정 줄로 남고 계획 칼로리를 보여준다', () => {
  const dinner = buildSlotGroups(day).find((g) => g.slot === 'DINNER')!
  assert.equal(dinner.rows.length, 1)
  assert.equal(dinner.rows[0].log, null)
  assert.equal(dinner.rows[0].eaten, false)
  assert.equal(dinner.rows[0].calories, 640)
  assert.equal(dinner.rows[0].name, '김치찌개')
})

test('계획 없이 남긴 기록도 제 끼니에 들어간다', () => {
  const snack = buildSlotGroups(day).find((g) => g.slot === 'SNACK')!
  assert.equal(snack.rows.length, 1)
  assert.equal(snack.rows[0].plan, null)
  assert.equal(snack.rows[0].eaten, true)
})

test('빈 끼니는 달력에는 남고 홈에서는 빠진다', () => {
  const groups = buildSlotGroups(day)
  assert.equal(groups.length, 4) // 달력은 아침·점심·저녁·간식 네 자리를 모두 그린다
  assert.deepEqual(
    nonEmptyGroups(groups).map((g) => g.slot),
    ['BREAKFAST', 'DINNER', 'SNACK'],
  )
})

test('합계는 서버 값 그대로다 — 줄에서 다시 더하지 않는다', () => {
  const groups = buildSlotGroups(day)
  const eatenSum = groups
    .flatMap((g) => g.rows)
    .filter((r) => r.eaten)
    .reduce((a, r) => a + r.calories, 0)
  // 화면이 더한 값(390)과 서버 합계(940)가 다를 수 있다 — 그래서 화면은 서버 값을 쓴다.
  assert.equal(eatenSum, 390)
  assert.equal(day.eaten.calories, 940)
  assert.equal(day.remaining, 960)
})
