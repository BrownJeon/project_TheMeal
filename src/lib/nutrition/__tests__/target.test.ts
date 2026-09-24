/**
 * 권장 칼로리(Mifflin-St Jeor)와 입력 검증 회귀 테스트.
 *
 * 고정하는 계약:
 * 1. 공식·반올림·하한이 **데모 `calcTarget()` 과 자릿수까지 같다**. 데모가 화면 합의
 *    기준이므로 여기서 갈리면 같은 입력에 두 값이 나온다.
 * 2. 근거(`bmr`·`activityFactor`·`goalAdjust`)를 반드시 함께 준다 — 화면이 공식을
 *    다시 구현하지 않게 하기 위한 계약이다(§7-7).
 * 3. 음수·범위 밖 입력은 저장 전에 막는다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { InvalidInputError } from '@/lib/dates'
import { KDRI_MACRO_RANGE } from '@/types/api'
import {
  ACTIVITY_FACTORS,
  GOAL_ADJUST,
  MIN_TARGET_CALORIES,
  computeTarget,
  macroGramTargets,
  mifflinStJeor,
  parseActivityLevel,
  parseBirthDate,
  parseCalorieOverride,
  parseGoal,
  parseHeightCm,
  parseSex,
  parseWeightKg,
} from '@/lib/nutrition/target'
import {
  MAX_CALORIES,
  macroCalories,
  macroShare,
  parseCalories,
  parseMacroGram,
  parseMacrosPatch,
  sumMacros,
} from '@/lib/nutrition/macros'

const BASE = {
  date: '2026-09-11',
  heightCm: 175,
  birthDate: '1990-09-11', // 2026-09-11 기준 만 36세
  activityLevel: 2,
  goal: 'KEEP' as const,
  calorieOverride: null,
  weightKg: 70,
}

test('BMR 공식 — 남 +5 / 여 −161', () => {
  // 10*70 + 6.25*175 − 5*36 + 5 = 700 + 1093.75 − 180 + 5 = 1618.75
  assert.equal(mifflinStJeor({ weightKg: 70, heightCm: 175, age: 36, sex: 'MALE' }), 1618.75)
  // 여성은 166 낮다
  assert.equal(mifflinStJeor({ weightKg: 70, heightCm: 175, age: 36, sex: 'FEMALE' }), 1452.75)
})

test('권장 칼로리 = round10(BMR × 활동계수 + 목표보정), 근거를 함께 준다', () => {
  const male = computeTarget({ ...BASE, sex: 'MALE' })
  // 1618.75 × 1.375 = 2225.78… → 2230
  assert.equal(male.target, 2230)
  assert.equal(male.bmr, 1619) // 표시용 반올림
  assert.equal(male.activityFactor, 1.375)
  assert.equal(male.goalAdjust, 0)
  assert.equal(male.incomplete, false)
  assert.equal(male.overridden, false)
  assert.equal(male.date, '2026-09-11')

  const female = computeTarget({ ...BASE, sex: 'FEMALE' })
  // 1452.75 × 1.375 = 1997.53… → 2000
  assert.equal(female.target, 2000)
  assert.equal(female.bmr, 1453)
})

test('활동계수 5단계와 목표 보정이 결과에 그대로 반영된다', () => {
  for (const level of [1, 2, 3, 4, 5]) {
    const dto = computeTarget({ ...BASE, sex: 'MALE', activityLevel: level })
    assert.equal(dto.activityFactor, ACTIVITY_FACTORS[level])
    assert.equal(dto.target, Math.max(MIN_TARGET_CALORIES, Math.round((1618.75 * ACTIVITY_FACTORS[level]) / 10) * 10))
  }
  const lose = computeTarget({ ...BASE, sex: 'MALE', goal: 'LOSE' })
  const keep = computeTarget({ ...BASE, sex: 'MALE', goal: 'KEEP' })
  const gain = computeTarget({ ...BASE, sex: 'MALE', goal: 'GAIN' })
  assert.equal(lose.goalAdjust, GOAL_ADJUST.LOSE)
  assert.equal(gain.goalAdjust, GOAL_ADJUST.GAIN)
  assert.equal(keep.target - lose.target, 300)
  assert.equal(gain.target - keep.target, 300)
})

test('하한 1200 — 계산값이 그 아래여도 내려가지 않는다', () => {
  const tiny = computeTarget({
    ...BASE,
    sex: 'FEMALE',
    weightKg: 35,
    heightCm: 140,
    birthDate: '1940-01-01',
    activityLevel: 1,
    goal: 'LOSE',
  })
  assert.equal(tiny.target, MIN_TARGET_CALORIES)
  // 근거는 여전히 진짜 계산값이어야 한다 — 하한 때문에 근거까지 뭉개면 화면이 설명을 못 한다
  assert.ok(tiny.bmr > 0 && tiny.bmr * tiny.activityFactor + tiny.goalAdjust < MIN_TARGET_CALORIES)
})

test('값이 모자라면 지어내지 않고 incomplete 로 알린다', () => {
  for (const missing of [
    { weightKg: null },
    { heightCm: null },
    { sex: null },
    { birthDate: null },
  ]) {
    const dto = computeTarget({ ...BASE, sex: 'MALE', ...missing })
    assert.equal(dto.incomplete, true, `${JSON.stringify(missing)} 는 incomplete 여야 한다`)
    assert.equal(dto.target, 0)
    assert.equal(dto.bmr, 0)
    // 활동계수·목표 보정은 프로필만으로 알 수 있으므로 그대로 준다
    assert.equal(dto.activityFactor, 1.375)
  }
})

test('calorieOverride 는 계산을 덮지만 근거는 남긴다', () => {
  const dto = computeTarget({ ...BASE, sex: 'MALE', calorieOverride: 1800 })
  assert.equal(dto.target, 1800)
  assert.equal(dto.overridden, true)
  assert.equal(dto.incomplete, false)
  assert.equal(dto.bmr, 1619)
  // 프로필이 비어 있어도 고정값이 있으면 계산 가능 상태다
  const bare = computeTarget({ ...BASE, sex: null, weightKg: null, calorieOverride: 1500 })
  assert.equal(bare.target, 1500)
  assert.equal(bare.incomplete, false)
})

test('날짜가 바뀌면 나이가 바뀌어 권장 칼로리도 바뀐다', () => {
  const before = computeTarget({ ...BASE, sex: 'MALE', date: '2026-09-10' }) // 만 35세
  const after = computeTarget({ ...BASE, sex: 'MALE', date: '2026-09-11' }) // 만 36세
  assert.ok(before.bmr > after.bmr, '나이가 늘면 BMR 은 줄어야 한다')
  assert.equal(before.bmr - after.bmr, 5)
})

// ── 탄단지 목표 그램 (task-017) ────────────────────────────────────────

test('목표 그램 — 승인된 목업의 기준선(1,630kcal → 탄 245 · 단 55 · 지 48)과 같다', () => {
  // 목업(https://claude.ai/artifact/97GPB4gwTk8ZM3rS6t1RxK)의 예시 데이터와 **자릿수까지**
  // 같아야 한다. 목업이 화면 합의 기준이므로 여기서 갈리면 같은 권장값에 두 목표가 나온다.
  assert.deepEqual(macroGramTargets(1630), {
    carbTargetG: 245, // 1630 × 60% / 4 = 244.5 → 245
    proteinTargetG: 55, // 1630 × 13.5% / 4 = 55.0125 → 55
    fatTargetG: 48, // 1630 × 26.5% / 9 = 47.99… → 48
  })
})

test('목표 그램의 비율은 KDRI 범위에서 나온다 — 지방이 나머지를 받는다', () => {
  // 중앙값을 하드코딩하지 않았는지 확인한다: 탄 60% · 단 13.5% · 지 100−60−13.5 = 26.5%.
  const carbPct = (KDRI_MACRO_RANGE.carb[0] + KDRI_MACRO_RANGE.carb[1]) / 2
  const proteinPct = (KDRI_MACRO_RANGE.protein[0] + KDRI_MACRO_RANGE.protein[1]) / 2
  const fatPct = 100 - carbPct - proteinPct
  const kcal = 2000
  assert.deepEqual(macroGramTargets(kcal), {
    carbTargetG: Math.round((kcal * carbPct) / 100 / 4),
    proteinTargetG: Math.round((kcal * proteinPct) / 100 / 4),
    fatTargetG: Math.round((kcal * fatPct) / 100 / 9),
  })
  // 지방에 나머지를 몰아 주므로 세 목표의 열량 합이 권장 칼로리에 (반올림 오차 내로) 닿는다.
  const g = macroGramTargets(kcal)
  const kcalFromGrams = g.carbTargetG * 4 + g.proteinTargetG * 4 + g.fatTargetG * 9
  assert.ok(Math.abs(kcalFromGrams - kcal) <= 10, `${kcalFromGrams} 는 ${kcal} 에 닿아야 한다`)
})

test('권장 칼로리를 모르면 목표 그램도 지어내지 않는다', () => {
  const zero = { carbTargetG: 0, proteinTargetG: 0, fatTargetG: 0 }
  assert.deepEqual(macroGramTargets(0), zero)
  assert.deepEqual(macroGramTargets(-100), zero)
  assert.deepEqual(macroGramTargets(Number.NaN), zero)
})

test('computeTarget 은 세 경로(계산·고정값·incomplete) 모두에서 목표 그램을 함께 준다', () => {
  const normal = computeTarget({ ...BASE, sex: 'MALE' }) // 2,230kcal
  assert.deepEqual(
    {
      carbTargetG: normal.carbTargetG,
      proteinTargetG: normal.proteinTargetG,
      fatTargetG: normal.fatTargetG,
    },
    macroGramTargets(normal.target),
  )
  assert.equal(normal.carbTargetG, 335) // 2230 × 60% / 4 = 334.5 → 335

  // 수동 고정값도 **그 값 기준**으로 환산한다 — 계산값 기준으로 내면 화면의 kcal 과 g 이 어긋난다
  const fixed = computeTarget({ ...BASE, sex: 'MALE', calorieOverride: 1630 })
  assert.equal(fixed.target, 1630)
  assert.equal(fixed.carbTargetG, 245)
  assert.equal(fixed.proteinTargetG, 55)
  assert.equal(fixed.fatTargetG, 48)

  // incomplete 면 셋 다 0 — 화면은 `목표 —` 로 그린다
  const incomplete = computeTarget({ ...BASE, sex: null, weightKg: null })
  assert.equal(incomplete.incomplete, true)
  assert.equal(incomplete.carbTargetG, 0)
  assert.equal(incomplete.proteinTargetG, 0)
  assert.equal(incomplete.fatTargetG, 0)
})

test('프로필 입력 검증 — 범위 밖·형식 위반은 InvalidInputError', () => {
  assert.equal(parseHeightCm(175), 175)
  assert.throws(() => parseHeightCm(-1), InvalidInputError)
  assert.throws(() => parseHeightCm(400), InvalidInputError)
  assert.throws(() => parseHeightCm('175'), InvalidInputError)
  assert.throws(() => parseWeightKg(0), InvalidInputError)
  assert.throws(() => parseWeightKg(Number.NaN), InvalidInputError)
  assert.equal(parseActivityLevel(3), 3)
  assert.throws(() => parseActivityLevel(0), InvalidInputError)
  assert.throws(() => parseActivityLevel(6), InvalidInputError)
  assert.throws(() => parseActivityLevel(2.5), InvalidInputError)
  assert.equal(parseGoal('LOSE'), 'LOSE')
  assert.throws(() => parseGoal('DIET'), InvalidInputError)
  assert.equal(parseSex('FEMALE'), 'FEMALE')
  assert.throws(() => parseSex('F'), InvalidInputError)
  assert.equal(parseCalorieOverride(1800), 1800)
  assert.throws(() => parseCalorieOverride(100), InvalidInputError)
  assert.throws(() => parseCalorieOverride(99_999), InvalidInputError)
  assert.equal(parseBirthDate('1990-09-11', '2026-09-11'), '1990-09-11')
  assert.throws(() => parseBirthDate('2027-01-01', '2026-09-11'), InvalidInputError) // 미래
  assert.throws(() => parseBirthDate('1899-12-31', '2026-09-11'), InvalidInputError)
})

test('영양소 입력 검증 — 음수 금지, 상한, 부분 수정은 보낸 키만', () => {
  assert.equal(parseCalories(420.4), 420)
  assert.throws(() => parseCalories(-1), InvalidInputError)
  assert.throws(() => parseCalories(MAX_CALORIES + 1), InvalidInputError)
  assert.throws(() => parseMacroGram(-0.1, 'carbG'), InvalidInputError)
  assert.deepEqual(parseMacrosPatch({ calories: 300 }), { calories: 300 })
  assert.deepEqual(parseMacrosPatch({}), {})
  assert.deepEqual(parseMacrosPatch({ carbG: 12.34, fatG: 0 }), { carbG: 12.3, fatG: 0 })
})

test('합산은 부동소수 오차를 응답에 싣지 않는다', () => {
  const total = sumMacros([
    { calories: 300, carbG: 0.1, proteinG: 0.2, fatG: 0 },
    { calories: 220, carbG: 0.2, proteinG: 0.1, fatG: 0 },
  ])
  assert.deepEqual(total, { calories: 520, carbG: 0.3, proteinG: 0.3, fatG: 0 })
})

test('매크로 비율은 그램이 아니라 열량 기여로 나눈다', () => {
  const macros = { calories: 0, carbG: 10, proteinG: 10, fatG: 10 }
  assert.equal(macroCalories(macros), 170) // 40 + 40 + 90
  const share = macroShare(macros)
  assert.equal(Math.round(share.fat * 1000), Math.round((90 / 170) * 1000))
  assert.equal(Math.round((share.carb + share.protein + share.fat) * 1000), 1000)
  // 전부 0이면 0으로 나누지 않는다
  assert.deepEqual(macroShare({ calories: 0, carbG: 0, proteinG: 0, fatG: 0 }), {
    carb: 0,
    protein: 0,
    fat: 0,
  })
})
