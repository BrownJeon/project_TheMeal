/**
 * 탄단지 판정 — **코드가 결정적으로 한다**(설계안 §7-6-3 (2), Leader 판단 ③).
 *
 * LLM 에게 숫자 판정을 맡기면 같은 데이터에서 매번 다른 답이 나온다. 범위 비교는
 * 부등호 두 개면 끝나는 일이고, 그 답은 항상 같아야 한다. LLM 은 `nutrientReport` 에서
 * **정성 조언**만 맡는다.
 *
 * 경계값 규약(**테스트로 고정한다**): 범위는 **양 끝 포함**이다. 정확히 55% 는 `OK` 이지
 * `LOW` 가 아니다 — KDRI 의 `55~65%` 는 그 값을 포함하는 구간이고, 경계를 배제하면
 * 딱 맞춘 사용자에게 "부족하다"고 말하게 된다.
 *
 * 순수 함수만 둔다(Prisma import 금지).
 */
import type { MacroVerdict, Macros } from '@/types/api'
import { KDRI_MACRO_RANGE } from '@/types/api'
import { KCAL_PER_GRAM } from '@/lib/nutrition/macros'

export { KDRI_MACRO_RANGE }

/** 범위 **양 끝 포함**. `pct` 는 0~100 퍼센트 값이다(0~1 비율이 아니다). */
export function macroVerdict(pct: number, range: readonly [number, number]): MacroVerdict {
  if (pct < range[0]) return 'LOW'
  if (pct > range[1]) return 'HIGH'
  return 'OK'
}

export interface MacroPercents {
  carbPct: number
  proteinPct: number
  fatPct: number
}

export interface MacroVerdicts {
  carb: MacroVerdict
  protein: MacroVerdict
  fat: MacroVerdict
}

export function macroVerdicts(pct: MacroPercents): MacroVerdicts {
  return {
    carb: macroVerdict(pct.carbPct, KDRI_MACRO_RANGE.carb),
    protein: macroVerdict(pct.proteinPct, KDRI_MACRO_RANGE.protein),
    fat: macroVerdict(pct.fatPct, KDRI_MACRO_RANGE.fat),
  }
}

/**
 * 그램 → **열량 기여 비율(%)**. 그램 비율이 아니다 — 지방은 g당 9kcal 라 그램으로 나누면
 * 지방이 실제보다 낮게 보인다(§7-5 매크로 막대와 같은 규칙).
 *
 * **합이 정확히 100 이 되게** 지방이 나머지를 받는다(데모 `pf=100-pc-pp`). 각자 반올림하면
 * 99% 나 101% 짜리 도넛이 생기고, 화면은 그 1%를 어디에 붙일지 스스로 정하게 된다.
 * 전부 0 이면 셋 다 0 이다 — 데모는 이때 지방을 100 으로 만드는데(`sum||1`), 아무것도
 * 안 먹은 기간이 "지방 100%"로 보이는 것은 명백히 틀렸다.
 */
export function macroPercents(macros: Pick<Macros, 'carbG' | 'proteinG' | 'fatG'>): MacroPercents {
  const carb = macros.carbG * KCAL_PER_GRAM.carb
  const protein = macros.proteinG * KCAL_PER_GRAM.protein
  const fat = macros.fatG * KCAL_PER_GRAM.fat
  const total = carb + protein + fat
  if (total <= 0) return { carbPct: 0, proteinPct: 0, fatPct: 0 }

  const carbPct = Math.round((carb / total) * 100)
  const proteinPct = Math.round((protein / total) * 100)
  return { carbPct, proteinPct, fatPct: 100 - carbPct - proteinPct }
}

// ── 목표 대비 달성 밴드 (칼로리 점 · 탄단지 그램 판정 공용) ─────────────

/**
 * 권장 대비 **달성 밴드**. 데모 `dotClass()` 와 같은 경계이고, 달력 점(`classifyDot`)·
 * 홈/프로필/달력의 탄단지 그램 판정(`gramVerdict`)이 **같은 두 숫자**를 본다 — 기준이
 * 갈라지면 같은 날이 달력에선 '적정', 탄단지 막대에선 '초과'로 보인다.
 *
 * ⚠️ 이 상수의 원래 집은 `lib/meals/month.ts` 였고 거기서 이리로 옮겼다(task-017).
 * `month.ts` 는 Prisma 를 import 하므로 **클라이언트 컴포넌트가 그 파일에서 상수를
 * 가져오면 브라우저 번들에 Prisma 가 끌려 들어온다.** 판정 규칙의 집은 순수 모듈인
 * 이쪽이어야 한다. `month.ts` 는 여기서 가져다 그대로 다시 내보내므로 정의는 하나다.
 */
export const OVER_RATIO = 1.1
export const LOW_RATIO = 0.8

/**
 * 목표 그램 대비 판정(task-017).
 *
 * `targetG <= 0` 이면 **판정을 보류한다**(`OK`) — 프로필이 덜 채워져 목표를 모르는 것이지
 * 적게 먹은 것이 아니다. `classifyDot` 의 `target <= 0 → 'ok'` 와 같은 관례다.
 *
 * 경계는 **양 끝 포함**이다: 정확히 80% 는 `LOW` 가 아니고 정확히 110% 도 `HIGH` 가
 * 아니다(`macroVerdict` 의 범위 규약과 같다).
 */
export function gramVerdict(actualG: number, targetG: number): MacroVerdict {
  if (targetG <= 0) return 'OK'
  const ratio = actualG / targetG
  if (ratio > OVER_RATIO) return 'HIGH'
  if (ratio < LOW_RATIO) return 'LOW'
  return 'OK'
}
