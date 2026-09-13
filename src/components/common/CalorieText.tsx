/**
 * 줄 끝의 칼로리 표기 — **홈과 달력이 같은 규칙을 쓴다**(설계안 §7-5).
 *
 * ① 안 먹은 끼니도 칼로리를 보여준다. `—` 로 비워 두면 오늘 얼마나 더 먹을 수 있는지
 *    가늠할 수 없다.
 * ② 다만 머리말 합계는 **먹은 것만** 세므로 `예정 380 kcal` 로 한 단어 구분한다 —
 *    숫자만 있으면 합계가 틀린 것처럼 읽힌다.
 * ③ 수치 옆에는 항상 단위(`kcal`).
 */
import { fmtNum } from './format'

export default function CalorieText({ calories, eaten }: { calories: number; eaten: boolean }) {
  return (
    <span className="flex-none whitespace-nowrap text-xs tabular-nums text-ink3">
      {eaten ? null : <span className="text-[11px]">예정 </span>}
      {fmtNum(calories)} kcal
    </span>
  )
}
