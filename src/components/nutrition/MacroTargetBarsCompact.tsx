'use client'

/**
 * 탄단지 목표 대비 진행률 — **압축형**(홈, 칼로리 링 옆). 시안 A, task-017.
 *
 * 전체형(`MacroTargetBars`)과 **같은 파생값**(`macroTargetRows`)을 본다 — 홈과 달력이
 * 각자 계산하면 같은 날의 부족·초과가 두 화면에서 갈라진다.
 *
 * 한 줄에 점 · 한 글자 라벨(탄/단/지) · 짧은 막대 · 판정 기호 · `실제/목표` 숫자를 둔다.
 * 델타 **문구**는 넣지 않는다 — 링 옆 좁은 폭(360px 기기에서 ≈138px)에 두 줄이 안 들어간다.
 * 줄 전체 `aria-label` 에 부족·초과가 문장으로 들어 있어 화면낭독기에는 그대로 전달된다.
 *
 * ── 기호 한 글자를 넣은 이유 (2026-09-22) ─────────────────────────────
 * 처음에는 **막대 색만으로** 초과를 말하게 두고 기호는 `aria-label` 에만 뒀다. 그런데
 * 360px 스크린샷을 재 보니 **초과색 `--warn`(#C98A12)과 탄수화물색 `--carb`(#C97B1E)이
 * 눈으로 거의 같은 호박색**이라, "지방이 초과"인 줄이 "탄수화물이 정상"인 줄과 구분되지
 * 않았다 — 오히려 탄수화물이 이상한 것처럼 읽혔다. 색은 앱 전역 토큰이라 못 바꾸므로
 * **기호를 화면에도 올린다**(가이드 §4 "색으로만 말하지 않는다"의 원래 요구이기도 하다).
 */
import { DELTA_CLASS, macroTargetRows } from './macroTargetView'
import type { MacroGramTargets } from '@/lib/nutrition/target'
import type { Macros } from '@/types/api'

export default function MacroTargetBarsCompact({
  target,
  actual,
  className = '',
}: {
  target: MacroGramTargets
  actual: Pick<Macros, 'carbG' | 'proteinG' | 'fatG'>
  className?: string
}) {
  const rows = macroTargetRows(target, actual)

  return (
    <ul className={`flex min-w-0 flex-1 flex-col gap-[9px] ${className}`}>
      {rows.map((row) => (
        <li key={row.key} className="flex min-w-0 items-center gap-1.5" aria-label={row.ariaLabel}>
          <b className={`h-2 w-2 flex-none rounded-[2px] ${row.dot}`} aria-hidden="true" />
          <span className="flex-none text-xs text-ink2">{row.short}</span>
          <span
            className={`h-2 min-w-[20px] flex-1 overflow-hidden rounded-[5px] ${row.track}`}
            aria-hidden="true"
          >
            {row.hasTarget ? (
              <i
                className={`block h-full rounded-[5px] ${row.over ? 'bg-warn' : row.fillClass}`}
                style={{ width: `${row.fill * 100}%` }}
              />
            ) : null}
          </span>
          <span className="flex-none whitespace-nowrap text-[11.5px] tabular-nums text-ink2">
            {row.symbol === '' ? null : (
              // `aria-hidden` — 줄 전체 `aria-label` 이 이미 "21그램 부족"까지 말한다.
              <b className={`mr-[3px] ${DELTA_CLASS[row.verdict]}`} aria-hidden="true">
                {row.symbol}
              </b>
            )}
            <b className="font-semibold text-ink">{row.actualG}</b>/{row.hasTarget ? row.targetG : '—'}g
          </span>
        </li>
      ))}
    </ul>
  )
}
