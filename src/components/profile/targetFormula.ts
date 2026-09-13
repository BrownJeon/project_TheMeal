/**
 * 권장 칼로리 **미리보기** 계산 (설계안 §7-7, Mifflin-St Jeor).
 *
 * ⚠ 여기는 화면용 미리보기다. **저장된 값의 출처는 언제나 서버**(`GET /api/profile/target`)이고,
 * 저장이 끝나면 화면은 서버가 준 `TargetDto` 로 되돌아간다.
 *
 * 그런데도 같은 공식을 한 번 더 적는 이유: 설계안이 "체중·나이·활동량·목표를 바꾸면
 * 권장 칼로리와 계산 근거가 **즉시** 다시 계산돼 보인다"를 요구하는데, 저장 전 상태를
 * 물어볼 엔드포인트가 없다. 대신 **두 곳이 갈라지지 않도록** 공식을 이 파일 하나에 가두고
 * 서버(`src/lib/nutrition/target.ts`)와 같은 상수를 쓴다. 값이 어긋나면 저장 직후 화면이
 * 서버 값으로 바뀌므로 사용자에게는 저장 시점에 드러난다.
 *
 * 공식: BMR = 10W + 6.25H − 5A + (남 +5 / 여 −161)
 *       권장 = max(1200, round10(BMR × 활동계수 + 목표보정))
 */
import type { Goal, Sex } from '@/types/api'

/**
 * 활동계수. **낱말 목록은 한 곳에서만** — 화면과 저장값이 따로 목록을 들면 조용히 갈라진다.
 *
 * 설계안 §7-7 과 데모는 네 단계다. `src/types/api.ts` 의 `activityLevel` 주석은 다섯 단계
 * ('매우 많음' 포함)로 적혀 있어 Leader 에게 확인을 요청해 둔 상태이고, 서버가 모르는 값을
 * 보내는 쪽이 더 위험하므로 화면은 **네 단계만** 제공한다.
 */
export const ALL_ACTIVITY_LEVELS = [
  { level: 1, factor: 1.2, label: '거의 없음' },
  { level: 2, factor: 1.375, label: '가벼움' },
  { level: 3, factor: 1.55, label: '보통' },
  { level: 4, factor: 1.725, label: '많음' },
  { level: 5, factor: 1.9, label: '매우 많음' },
] as const

/** 화면에 내놓는 단계 — 데모·§7-7 과 같은 네 개. 5단계는 서버 값이 그럴 때만 드러낸다. */
export const ACTIVITY_LEVELS = ALL_ACTIVITY_LEVELS.slice(0, 4)

export const MIN_TARGET = 1200

export const GOAL_ADJUST: Record<Goal, number> = { LOSE: -300, KEEP: 0, GAIN: 300 }
export const GOAL_LABEL: Record<Goal, string> = {
  LOSE: '감량 −300',
  KEEP: '유지',
  GAIN: '증량 +300',
}

export function activityFactor(level: number): number {
  const found = ALL_ACTIVITY_LEVELS.find((a) => a.level === level)
  if (found) return found.factor
  // 범위 밖 값이 와도 계산이 멈추지 않게 가장 가까운 단계로 수렴시킨다
  // (서버 `src/lib/nutrition/target.ts` 는 기본값 2로 떨어뜨린다 — 여기서 다르게 보이면
  //  저장 직후 서버 값으로 교체되므로 사용자에게 드러난다).
  const clamped = Math.min(Math.max(Math.round(level), 1), ALL_ACTIVITY_LEVELS.length)
  return ALL_ACTIVITY_LEVELS[clamped - 1].factor
}

export interface TargetPreviewInput {
  weightKg: number | null
  heightCm: number | null
  age: number | null
  sex: Sex | null
  activityLevel: number
  goal: Goal
  calorieOverride: number | null
}

export interface TargetPreview {
  bmr: number
  activityFactor: number
  goalAdjust: number
  target: number
  /** 체중·키·나이·성별 중 하나라도 없어 계산이 불가능한 상태 */
  incomplete: boolean
  overridden: boolean
  /** 하한 1,200 에 걸려 공식값보다 올라간 상태 — 화면이 경고색으로 알린다 */
  clampedToMinimum: boolean
}

export function previewTarget(input: TargetPreviewInput): TargetPreview {
  const { weightKg, heightCm, age, sex, activityLevel, goal, calorieOverride } = input
  const factor = activityFactor(activityLevel)
  const adjust = GOAL_ADJUST[goal]

  const incomplete =
    weightKg === null || weightKg <= 0 || heightCm === null || heightCm <= 0 || age === null || sex === null

  if (incomplete) {
    return {
      bmr: 0,
      activityFactor: factor,
      goalAdjust: adjust,
      target: calorieOverride ?? 0,
      incomplete: calorieOverride === null,
      overridden: calorieOverride !== null,
      clampedToMinimum: false,
    }
  }

  const bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'MALE' ? 5 : -161)
  const raw = bmr * factor + adjust
  const target = Math.max(MIN_TARGET, Math.round(raw / 10) * 10)

  return {
    bmr: Math.round(bmr),
    activityFactor: factor,
    goalAdjust: adjust,
    target: calorieOverride ?? target,
    incomplete: false,
    overridden: calorieOverride !== null,
    clampedToMinimum: calorieOverride === null && raw < MIN_TARGET,
  }
}
