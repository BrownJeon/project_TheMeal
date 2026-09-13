/**
 * 탄단지·칼로리 합산과 입력 검증 — **합계를 내는 곳은 여기 하나뿐**이다.
 *
 * 홈과 달력이 각자 더하면 같은 날이 화면마다 다르게 보인다(데모에서 홈 910kcal /
 * 달력 1,240kcal 로 실제 발생). 화면은 더하지 않고 서버가 낸 값을 그대로 쓴다.
 */
import type { Macros } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'

export const EMPTY_MACROS: Macros = { calories: 0, carbG: 0, proteinG: 0, fatG: 0 }

/** 열량 기여 계수 — 매크로 막대는 그램이 아니라 이 열량으로 나눈다(§7-5). */
export const KCAL_PER_GRAM = { carb: 4, protein: 4, fat: 9 } as const

/**
 * 한 끼/하루의 상한. 오타(`2500` 을 `25000` 으로)로 그날 통계 전체가 무의미해지는 것을
 * 막는 선이지 영양학적 기준이 아니다.
 */
export const MAX_CALORIES = 20_000
export const MAX_MACRO_GRAM = 5_000

/** 그램은 소수 1자리까지만 — 부동소수 누적 오차(0.30000000000000004)를 응답에 싣지 않는다. */
function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export function roundMacros(macros: Macros): Macros {
  return {
    calories: Math.round(macros.calories),
    carbG: round1(macros.carbG),
    proteinG: round1(macros.proteinG),
    fatG: round1(macros.fatG),
  }
}

export function sumMacros(items: readonly Macros[]): Macros {
  const total = items.reduce<Macros>(
    (acc, item) => ({
      calories: acc.calories + item.calories,
      carbG: acc.carbG + item.carbG,
      proteinG: acc.proteinG + item.proteinG,
      fatG: acc.fatG + item.fatG,
    }),
    { ...EMPTY_MACROS },
  )
  return roundMacros(total)
}

/** 탄단지가 만들어 내는 열량 합(= 칼로리 필드와 다를 수 있다 — 추정값이므로). */
export function macroCalories(macros: Macros): number {
  return Math.round(
    macros.carbG * KCAL_PER_GRAM.carb +
      macros.proteinG * KCAL_PER_GRAM.protein +
      macros.fatG * KCAL_PER_GRAM.fat,
  )
}

/** 열량 기여 비율(합 1). 전부 0이면 0을 돌려준다 — 0으로 나누지 않는다. */
export function macroShare(macros: Macros): { carb: number; protein: number; fat: number } {
  const carb = macros.carbG * KCAL_PER_GRAM.carb
  const protein = macros.proteinG * KCAL_PER_GRAM.protein
  const fat = macros.fatG * KCAL_PER_GRAM.fat
  const total = carb + protein + fat
  if (total <= 0) return { carb: 0, protein: 0, fat: 0 }
  return { carb: carb / total, protein: protein / total, fat: fat / total }
}

function parseNonNegativeNumber(value: unknown, field: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자여야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > max) throw new InvalidInputError(`${field} 는 ${max} 이하여야 합니다`)
  return value
}

/** 칼로리는 정수로 저장한다(Prisma `Int`). 소수가 오면 반올림한다. */
export function parseCalories(value: unknown, field = 'calories'): number {
  return Math.round(parseNonNegativeNumber(value, field, MAX_CALORIES))
}

export function parseMacroGram(value: unknown, field: string): number {
  return round1(parseNonNegativeNumber(value, field, MAX_MACRO_GRAM))
}

/**
 * body 에서 칼로리·탄단지를 읽는다. **키가 없으면 그 항목은 손대지 않는다**(부분 수정용).
 * `null` 도 "안 보냄"과 같게 취급한다 — 영양값에 "비움"이라는 상태는 없고 0이 그 자리다.
 */
export function parseMacrosPatch(body: Record<string, unknown>): Partial<Macros> {
  const patch: Partial<Macros> = {}
  if (body.calories !== undefined && body.calories !== null) {
    patch.calories = parseCalories(body.calories)
  }
  if (body.carbG !== undefined && body.carbG !== null) patch.carbG = parseMacroGram(body.carbG, 'carbG')
  if (body.proteinG !== undefined && body.proteinG !== null) {
    patch.proteinG = parseMacroGram(body.proteinG, 'proteinG')
  }
  if (body.fatG !== undefined && body.fatG !== null) patch.fatG = parseMacroGram(body.fatG, 'fatG')
  return patch
}

/** 생성용 — 빠진 항목은 0. */
export function parseMacrosInput(body: Record<string, unknown>): Macros {
  return { ...EMPTY_MACROS, ...parseMacrosPatch(body) }
}
