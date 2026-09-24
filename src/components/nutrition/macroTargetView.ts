/**
 * 탄단지 목표 대비 표기의 **표시 규칙** — 순수 함수만 둔다(task-017, 시안 A).
 *
 * 컴포넌트에서 떼어 낸 이유는 프로젝트의 다른 `*View.ts` 와 같다: "눈으로 보면 그럴듯한"
 * 것들만 여기 있다 —
 *   · 채움 비율을 **1 로 캡**하는가(초과분이 막대 밖으로 새지 않는가)
 *   · 델타 숫자가 **화면에 보이는 반올림 값**과 일치하는가(`236 / 245` 옆에 `▼ 9.4g` 금지)
 *   · 목표를 모를 때(`targetG = 0`) **판정을 지어내지 않는가**
 *
 * 판정(`gramVerdict`)과 경계(80%·110%)는 `lib/analysis/kdri.ts` 한 곳에서 온다 — 달력
 * 점과 같은 기준선이다. 기호(▼●▲)는 분석 화면과 같은 `VERDICT_SYMBOL` 을 그대로 쓴다.
 */
import { VERDICT_CLASS, VERDICT_SYMBOL } from '@/components/analysis/analysisView'
import { gramVerdict } from '@/lib/analysis/kdri'
import type { MacroGramTargets } from '@/lib/nutrition/target'
import type { MacroVerdict, Macros } from '@/types/api'

export type MacroKey = 'carb' | 'protein' | 'fat'

/**
 * 판정 낱말. 분석 화면의 `MACRO_VERDICT_LABEL`(`약간 낮음`/`약간 높음`)과 **다른 말을 쓴다** —
 * 저쪽은 KDRI **비율** 판정이라 단정을 피하는 표현이고, 이쪽은 목표 그램과의 **차이**라
 * 달력 배지(`부족`/`적정`/`초과`)와 같은 말이어야 한 화면 안에서 어긋나지 않는다.
 */
export const GRAM_VERDICT_LABEL: Record<MacroVerdict, string> = {
  LOW: '부족',
  OK: '적정',
  HIGH: '초과',
}

export interface MacroRowStyle {
  key: MacroKey
  /** 전체형 라벨 */
  label: string
  /** 압축형(홈) 한 글자 라벨 — `MacroBar` 가 쓰던 표기를 그대로 잇는다 */
  short: string
  dot: string
  track: string
  fillClass: string
}

export const MACRO_ROWS: readonly MacroRowStyle[] = [
  {
    key: 'carb',
    label: '탄수화물',
    short: '탄',
    dot: 'bg-carb',
    track: 'bg-carb-soft',
    fillClass: 'bg-carb',
  },
  {
    key: 'protein',
    label: '단백질',
    short: '단',
    dot: 'bg-protein',
    track: 'bg-protein-soft',
    fillClass: 'bg-protein',
  },
  { key: 'fat', label: '지방', short: '지', dot: 'bg-fat', track: 'bg-fat-soft', fillClass: 'bg-fat' },
] as const

export interface MacroTargetRow extends MacroRowStyle {
  /** 반올림한 실제 섭취량(g). **목표만 모드**(프로필)에서는 null */
  actualG: number | null
  /** 반올림한 목표(g). 권장 칼로리를 모르면 0 */
  targetG: number
  /** 목표를 알고 있는가 — false 면 막대를 채우지도, 판정하지도 않는다 */
  hasTarget: boolean
  /** 0~1. **1 로 캡**한다(`CalorieRing` 과 같은 관례) */
  fill: number
  verdict: MacroVerdict
  /** 초과라서 막대 색을 `--warn` 으로 바꿔야 하는가 */
  over: boolean
  /**
   * 압축형(홈)에서 숫자 앞에 붙는 **기호 한 글자**. 적정이거나 판정할 수 없으면 빈 문자열.
   *
   * 압축형에는 델타 문구가 들어갈 폭이 없는데, **막대 색만으로는 초과를 알 수 없다** —
   * 초과색 `--warn`(#C98A12)과 탄수화물색 `--carb`(#C97B1E)이 눈으로 거의 같은 호박색이라
   * "지방이 초과"인 줄이 "탄수화물이 정상"인 줄과 구분되지 않았다(2026-09-22 스크린샷 실측).
   * 기호 한 글자면 8~10px 이라 360px 에서도 들어간다.
   */
  symbol: string
  /** `● 적정` · `▼ 21g 부족` · `▲ 15g 초과`. 판정할 수 없으면 빈 문자열 */
  delta: string
  /** 색·기호가 사라져도 읽히는 문장(가이드 §4) */
  ariaLabel: string
}

function deltaText(verdict: MacroVerdict, actualG: number, targetG: number): string {
  if (verdict === 'LOW') return `${VERDICT_SYMBOL.LOW} ${targetG - actualG}g 부족`
  if (verdict === 'HIGH') return `${VERDICT_SYMBOL.HIGH} ${actualG - targetG}g 초과`
  // 적정일 때 델타 숫자를 붙이지 않는다 — `MacroSection` 과 같은 판단이다.
  return `${VERDICT_SYMBOL.OK} ${GRAM_VERDICT_LABEL.OK}`
}

function ariaText(
  label: string,
  actualG: number | null,
  targetG: number,
  hasTarget: boolean,
  verdict: MacroVerdict,
): string {
  const target = hasTarget ? `${targetG}그램` : '아직 알 수 없음'
  if (actualG === null) return `${label} 목표 ${target}`
  const head = `${label} ${actualG}그램, 목표 ${target}`
  if (!hasTarget) return head
  if (verdict === 'LOW') return `${head}, ${targetG - actualG}그램 부족`
  if (verdict === 'HIGH') return `${head}, ${actualG - targetG}그램 초과`
  return `${head}, ${GRAM_VERDICT_LABEL.OK}`
}

/**
 * 한 줄분 표시값. `actual` 이 없으면 **목표만** 모드다(프로필 — 그날 실제가 없다).
 *
 * 판정은 **원본 값**으로, 델타 숫자는 **화면에 찍히는 반올림 값**으로 낸다. 둘을 섞으면
 * `236 / 245g` 옆에 `▼ 9.4g` 같은 줄이 생겨 사용자가 직접 빼 본 값과 어긋난다.
 */
export function macroTargetRows(
  target: MacroGramTargets,
  actual?: Pick<Macros, 'carbG' | 'proteinG' | 'fatG'> | null,
): MacroTargetRow[] {
  const rawTarget: Record<MacroKey, number> = {
    carb: target.carbTargetG,
    protein: target.proteinTargetG,
    fat: target.fatTargetG,
  }
  const rawActual: Record<MacroKey, number> | null =
    actual === undefined || actual === null
      ? null
      : { carb: actual.carbG, protein: actual.proteinG, fat: actual.fatG }

  return MACRO_ROWS.map((row) => {
    const t = rawTarget[row.key]
    const hasTarget = t > 0
    const targetG = Math.round(t)

    if (rawActual === null) {
      return {
        ...row,
        actualG: null,
        targetG,
        hasTarget,
        fill: 0,
        verdict: 'OK' as MacroVerdict,
        over: false,
        symbol: '',
        delta: '',
        ariaLabel: ariaText(row.label, null, targetG, hasTarget, 'OK'),
      }
    }

    const a = rawActual[row.key]
    const actualG = Math.round(a)
    const verdict = gramVerdict(a, t)
    return {
      ...row,
      actualG,
      targetG,
      hasTarget,
      fill: hasTarget ? Math.min(a / t, 1) : 0,
      verdict,
      over: hasTarget && verdict === 'HIGH',
      // 적정에는 안 붙인다 — 세 줄 다 기호가 달리면 눈에 띄어야 할 한 줄이 묻힌다.
      symbol: hasTarget && verdict !== 'OK' ? VERDICT_SYMBOL[verdict] : '',
      delta: hasTarget ? deltaText(verdict, actualG, targetG) : '',
      ariaLabel: ariaText(row.label, actualG, targetG, hasTarget, verdict),
    }
  })
}

/** 권장 칼로리를 모르면(프로필 미완성) 세 목표가 다 0 이다 — 그때는 아예 그리지 않는다. */
export function hasAnyTarget(target: MacroGramTargets): boolean {
  return target.carbTargetG > 0 || target.proteinTargetG > 0 || target.fatTargetG > 0
}

/** 델타 줄 색 — 분석 화면의 판정 색(`VERDICT_CLASS`)을 그대로 쓴다. */
export const DELTA_CLASS: Record<MacroVerdict, string> = {
  LOW: `${VERDICT_CLASS.LOW} font-semibold`,
  OK: 'text-ink3',
  HIGH: `${VERDICT_CLASS.HIGH} font-semibold`,
}
