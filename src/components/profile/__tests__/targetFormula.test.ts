/**
 * 권장 칼로리 미리보기 회귀 테스트 — 설계안 §7-7.
 *
 * 실행(러너 미설치 상태에서도 동작 — Node 20 내장 `node:test` + devDependency `tsx`):
 *   cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것 네 가지 — 전부 **틀려도 화면에는 그럴듯한 숫자가 나오는** 종류다.
 *  ① Mifflin-St Jeor 공식과 성별 상수(남 +5 / 여 −161)
 *  ② 10 단위 반올림 · 하한 1,200
 *  ③ 값이 하나라도 없으면 `incomplete` — 0 으로 계산해 버리면 "권장 0kcal"이 나온다
 *  ④ `calorieOverride` 는 계산값을 **덮어쓴다**
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { previewTarget, activityFactor, ACTIVITY_LEVELS, ALL_ACTIVITY_LEVELS } from '../targetFormula'

const base = {
  weightKg: 74.2,
  heightCm: 176,
  age: 49,
  sex: 'MALE' as const,
  activityLevel: 2, // 1.375
  goal: 'LOSE' as const,
  calorieOverride: null,
}

test('Mifflin-St Jeor — 남성 기준 BMR과 권장 칼로리', () => {
  const r = previewTarget(base)
  // 10*74.2 + 6.25*176 − 5*49 + 5 = 742 + 1100 − 245 + 5 = 1602
  assert.equal(r.bmr, 1602)
  assert.equal(r.activityFactor, 1.375)
  assert.equal(r.goalAdjust, -300)
  // 1602 * 1.375 − 300 = 1902.75 → 10 단위 반올림 1900
  assert.equal(r.target, 1900)
  assert.equal(r.incomplete, false)
  assert.equal(r.clampedToMinimum, false)
})

test('여성 상수는 −161 이다', () => {
  const r = previewTarget({ ...base, sex: 'FEMALE' })
  assert.equal(r.bmr, 1602 - 5 - 161)
})

test('목표 보정과 활동계수가 바뀌면 권장도 바뀐다', () => {
  const keep = previewTarget({ ...base, goal: 'KEEP' })
  const gain = previewTarget({ ...base, goal: 'GAIN' })
  assert.equal(keep.goalAdjust, 0)
  assert.equal(gain.goalAdjust, 300)
  assert.ok(gain.target > keep.target && keep.target > previewTarget(base).target)

  const heavy = previewTarget({ ...base, activityLevel: 4 })
  assert.equal(heavy.activityFactor, 1.725)
  assert.ok(heavy.target > previewTarget(base).target)
})

test('하한 1,200 — 계산값이 더 낮으면 하한으로 올리고 그 사실을 표시한다', () => {
  const r = previewTarget({ ...base, weightKg: 35, heightCm: 140, age: 80, activityLevel: 1 })
  assert.equal(r.target, 1200)
  assert.equal(r.clampedToMinimum, true)
})

test('값이 없으면 0 으로 계산하지 않고 incomplete 로 둔다', () => {
  for (const missing of [{ weightKg: null }, { heightCm: null }, { age: null }, { sex: null }]) {
    const r = previewTarget({ ...base, ...missing })
    assert.equal(r.incomplete, true, `${JSON.stringify(missing)} 인데 incomplete 가 아니다`)
    assert.equal(r.target, 0)
  }
})

test('calorieOverride 는 계산값을 덮어쓴다 — 값이 없어도 incomplete 가 아니다', () => {
  const withValues = previewTarget({ ...base, calorieOverride: 2100 })
  assert.equal(withValues.target, 2100)
  assert.equal(withValues.overridden, true)

  const noValues = previewTarget({ ...base, weightKg: null, calorieOverride: 2100 })
  assert.equal(noValues.target, 2100)
  assert.equal(noValues.incomplete, false)
})

test('활동계수는 서버(src/lib/nutrition/target.ts)와 같은 표를 쓴다', () => {
  // 화면 칩은 네 개지만(§7-7·데모) 계약·서버는 1~5 다. 5가 저장돼 있어도 서버와 같은
  // 1.9 로 계산해야 저장 전후로 숫자가 튀지 않는다.
  assert.deepEqual(
    ALL_ACTIVITY_LEVELS.map((a) => a.factor),
    [1.2, 1.375, 1.55, 1.725, 1.9],
  )
  assert.equal(ACTIVITY_LEVELS.length, 4)
  assert.equal(activityFactor(5), 1.9)
  assert.equal(activityFactor(0), 1.2) // 범위 밖은 가장 가까운 단계로
})
