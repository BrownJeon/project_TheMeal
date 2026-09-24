/**
 * 권장 칼로리 — Mifflin-St Jeor (§7-7).
 *
 * **근거(bmr·activityFactor·goalAdjust)까지 함께 돌려준다.** 화면은 "기초대사 × 활동계수
 * ± 목표"를 그대로 보여주는데, 서버가 최종값만 주면 화면이 공식을 다시 구현해야 하고
 * 그 순간 공식이 두 곳으로 갈라진다.
 *
 * 계산은 데모(`docs/demo/themeal-demo.html` `calcTarget()`)와 **자릿수까지 같다** —
 * 곱셈에는 반올림하지 않은 BMR 을 쓰고, 화면에 보여줄 `bmr` 만 정수로 반올림한다.
 * 데모가 화면 합의 기준이므로 여기서 임의로 바꾸면 같은 입력에 두 값이 나온다.
 */
import type { Goal, Sex, TargetDto } from '@/types/api'
import { KDRI_MACRO_RANGE } from '@/types/api'
import { KCAL_PER_GRAM } from '@/lib/nutrition/macros'
import { InvalidInputError, ageOn, assertDateString } from '@/lib/dates'

/**
 * 활동계수. 설계안 §7-7·데모는 1~4(거의 없음·가벼움·보통·많음)만 적고 있으나
 * 계약(`ProfileDto.activityLevel`)과 Prisma 주석은 1~5 다 — 5는 Mifflin 통용값 1.9 로 둔다.
 * → Leader 확인 요망(설계안·데모에는 5단계 칩이 없다).
 */
export const ACTIVITY_FACTORS: Readonly<Record<number, number>> = {
  1: 1.2,
  2: 1.375,
  3: 1.55,
  4: 1.725,
  5: 1.9,
}
export const MIN_ACTIVITY_LEVEL = 1
export const MAX_ACTIVITY_LEVEL = 5
export const DEFAULT_ACTIVITY_LEVEL = 2

export const GOAL_ADJUST: Readonly<Record<Goal, number>> = { LOSE: -300, KEEP: 0, GAIN: 300 }
export const GOALS: readonly Goal[] = ['LOSE', 'KEEP', 'GAIN']
export const SEXES: readonly Sex[] = ['MALE', 'FEMALE']

/** 하한. 이 아래로는 계산값이 나와도 내려가지 않는다(§7-7). */
export const MIN_TARGET_CALORIES = 1200

/** 수동 고정값의 허용 범위 — 오타로 그날 기준이 통째로 망가지는 것만 막는 선. */
export const CALORIE_OVERRIDE_MIN = 800
export const CALORIE_OVERRIDE_MAX = 6000

export const HEIGHT_CM_MIN = 50
export const HEIGHT_CM_MAX = 300
export const WEIGHT_KG_MIN = 20
export const WEIGHT_KG_MAX = 500
export const BODY_FAT_PCT_MIN = 0
export const BODY_FAT_PCT_MAX = 80
export const BIRTH_YEAR_MIN = 1900

export interface TargetInput {
  /** 기준 날짜 — 나이와 "그 날짜 이전 최신 체중"이 이 날짜에 매인다. */
  date: string
  sex: Sex | null
  heightCm: number | null
  birthDate: string | null
  activityLevel: number
  goal: Goal
  calorieOverride: number | null
  weightKg: number | null
}

export function activityFactor(level: number): number {
  return ACTIVITY_FACTORS[level] ?? ACTIVITY_FACTORS[DEFAULT_ACTIVITY_LEVEL]
}

export function goalAdjust(goal: Goal): number {
  return GOAL_ADJUST[goal] ?? 0
}

/** Mifflin-St Jeor BMR. 남 `10W+6.25H−5A+5`, 여 `−161`. */
export function mifflinStJeor(input: {
  weightKg: number
  heightCm: number
  age: number
  sex: Sex
}): number {
  return (
    10 * input.weightKg +
    6.25 * input.heightCm -
    5 * input.age +
    (input.sex === 'MALE' ? 5 : -161)
  )
}

// ── 탄단지 목표 그램 ────────────────────────────────────────────────────

export interface MacroGramTargets {
  carbTargetG: number
  proteinTargetG: number
  fatTargetG: number
}

const ZERO_GRAM_TARGETS: MacroGramTargets = { carbTargetG: 0, proteinTargetG: 0, fatTargetG: 0 }

/** 범위 중앙값. **하드코딩하지 않는다** — `KDRI_MACRO_RANGE` 가 바뀌면 목표도 따라 움직여야 한다. */
const midpoint = (range: readonly [number, number]): number => (range[0] + range[1]) / 2

/**
 * 권장 칼로리 → 탄단지 목표 그램(task-017).
 *
 * 비율은 KDRI 에너지적정비율(`KDRI_MACRO_RANGE`)의 **중앙값**이다 — 탄 (55+65)/2 = 60%,
 * 단 (7+20)/2 = 13.5%, 지방은 **나머지**(26.5%). 지방을 제 중앙값(22.5%)으로 두면 셋의
 * 합이 96% 가 되어 목표 그램만으로는 권장 칼로리에 닿지 못한다 — `macroPercents()` 가
 * 지방에 나머지를 몰아 주는 것과 같은 규칙이다.
 *
 * 화면과 서버가 **같은 함수**를 본다: 서버는 `computeTarget()` 안에서, 프로필 화면은
 * 저장 전 미리보기(`TargetPreview`)에서 이 함수를 그대로 부른다.
 */
export function macroGramTargets(targetCalories: number): MacroGramTargets {
  if (!Number.isFinite(targetCalories) || targetCalories <= 0) return { ...ZERO_GRAM_TARGETS }

  const carbPct = midpoint(KDRI_MACRO_RANGE.carb)
  const proteinPct = midpoint(KDRI_MACRO_RANGE.protein)
  const fatPct = 100 - carbPct - proteinPct

  return {
    carbTargetG: Math.round((targetCalories * carbPct) / 100 / KCAL_PER_GRAM.carb),
    proteinTargetG: Math.round((targetCalories * proteinPct) / 100 / KCAL_PER_GRAM.protein),
    fatTargetG: Math.round((targetCalories * fatPct) / 100 / KCAL_PER_GRAM.fat),
  }
}

export function computeTarget(input: TargetInput): TargetDto {
  const date = assertDateString(input.date)
  const factor = activityFactor(input.activityLevel)
  const adjust = goalAdjust(input.goal)

  const age = input.birthDate === null ? null : ageOn(input.birthDate, date)
  const computable =
    input.weightKg !== null &&
    input.heightCm !== null &&
    input.sex !== null &&
    age !== null &&
    age >= 0

  const rawBmr = computable
    ? mifflinStJeor({
        weightKg: input.weightKg as number,
        heightCm: input.heightCm as number,
        age: age as number,
        sex: input.sex as Sex,
      })
    : 0

  if (input.calorieOverride !== null) {
    // 수동 고정값이 있으면 근거는 참고로만 남기고 그 값을 그대로 쓴다.
    return {
      date,
      target: input.calorieOverride,
      bmr: Math.round(rawBmr),
      activityFactor: factor,
      goalAdjust: adjust,
      incomplete: false,
      overridden: true,
      ...macroGramTargets(input.calorieOverride),
    }
  }

  if (!computable) {
    // 값을 지어내지 않는다 — 화면이 `incomplete` 를 보고 안내를 띄운다.
    return {
      date,
      target: 0,
      bmr: 0,
      activityFactor: factor,
      goalAdjust: adjust,
      incomplete: true,
      overridden: false,
      ...ZERO_GRAM_TARGETS,
    }
  }

  const target = Math.max(MIN_TARGET_CALORIES, Math.round((rawBmr * factor + adjust) / 10) * 10)
  return {
    date,
    target,
    bmr: Math.round(rawBmr),
    activityFactor: factor,
    goalAdjust: adjust,
    incomplete: false,
    overridden: false,
    ...macroGramTargets(target),
  }
}

// ── 입력 검증 ────────────────────────────────────────────────────────────

function parseBounded(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자여야 합니다`)
  }
  if (value < min || value > max) {
    throw new InvalidInputError(`${field} 는 ${min} 이상 ${max} 이하여야 합니다`)
  }
  return value
}

export function parseHeightCm(value: unknown): number {
  return parseBounded(value, 'heightCm', HEIGHT_CM_MIN, HEIGHT_CM_MAX)
}

export function parseWeightKg(value: unknown): number {
  return parseBounded(value, 'weightKg', WEIGHT_KG_MIN, WEIGHT_KG_MAX)
}

export function parseBodyFatPct(value: unknown): number {
  return parseBounded(value, 'bodyFatPct', BODY_FAT_PCT_MIN, BODY_FAT_PCT_MAX)
}

export function parseCalorieOverride(value: unknown): number {
  return Math.round(
    parseBounded(value, 'calorieOverride', CALORIE_OVERRIDE_MIN, CALORIE_OVERRIDE_MAX),
  )
}

export function parseActivityLevel(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new InvalidInputError('activityLevel 은 정수여야 합니다')
  }
  if (value < MIN_ACTIVITY_LEVEL || value > MAX_ACTIVITY_LEVEL) {
    throw new InvalidInputError(
      `activityLevel 은 ${MIN_ACTIVITY_LEVEL}~${MAX_ACTIVITY_LEVEL} 이어야 합니다`,
    )
  }
  return value
}

export function parseGoal(value: unknown): Goal {
  if (typeof value !== 'string' || !GOALS.includes(value as Goal)) {
    throw new InvalidInputError(`goal 은 ${GOALS.join('·')} 중 하나여야 합니다`)
  }
  return value as Goal
}

export function parseSex(value: unknown): Sex {
  if (typeof value !== 'string' || !SEXES.includes(value as Sex)) {
    throw new InvalidInputError(`sex 는 ${SEXES.join('·')} 중 하나여야 합니다`)
  }
  return value as Sex
}

/** 생년월일 — 미래 날짜와 1900년 이전을 막는다(나이가 음수가 되면 BMR 이 무의미해진다). */
export function parseBirthDate(value: unknown, today: string): string {
  const birth = assertDateString(value, 'birthDate')
  if (Number(birth.slice(0, 4)) < BIRTH_YEAR_MIN) {
    throw new InvalidInputError(`birthDate 는 ${BIRTH_YEAR_MIN}년 이후여야 합니다`)
  }
  if (birth > today) throw new InvalidInputError('birthDate 는 미래일 수 없습니다')
  return birth
}
