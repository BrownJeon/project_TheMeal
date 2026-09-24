'use client'

/**
 * 탄단지 목표 대비 **진행률 막대** — 전체형(프로필·달력). 시안 A, task-017.
 *
 * 칼로리 링이 쓰던 규칙("권장만큼 흐리게 깔고 실제만큼 진하게 채운다")을 탄단지 셋에
 * 그대로 옮겼다. 항목당 3줄이다: 라벨+숫자 → 막대 → 델타.
 *
 * **색만으로 말하지 않는다**(가이드 §4): 색 점 · 기호(▼●▲) · 글자(`부족`/`적정`/`초과`)
 * 세 겹으로 인코딩하고 줄마다 문장형 `aria-label` 을 건다.
 *
 * `actual` 이 없으면 **목표만** 보여준다 — 프로필에는 비교할 그날 실제가 없다. 이때
 * 막대는 트랙만 남고 숫자는 `목표 245g` 형태가 된다.
 */
import { DELTA_CLASS, macroTargetRows } from './macroTargetView'
import type { MacroGramTargets } from '@/lib/nutrition/target'
import type { Macros } from '@/types/api'

export default function MacroTargetBars({
  target,
  actual,
  className = '',
}: {
  target: MacroGramTargets
  /** 없으면 목표만 보여주는 모드(프로필) */
  actual?: Pick<Macros, 'carbG' | 'proteinG' | 'fatG'> | null
  className?: string
}) {
  const rows = macroTargetRows(target, actual)

  return (
    <ul className={`flex min-w-0 flex-col gap-3 ${className}`}>
      {rows.map((row) => (
        <li key={row.key} className="min-w-0" aria-label={row.ariaLabel}>
          <div className="flex min-w-0 items-center gap-1.5">
            <b className={`h-[9px] w-[9px] flex-none rounded-[3px] ${row.dot}`} aria-hidden="true" />
            <span className="min-w-0 truncate text-[12.5px]">{row.label}</span>
            <span className="ml-auto flex-none whitespace-nowrap text-xs text-ink2">
              {row.actualG === null ? (
                <>
                  목표 <b className="font-semibold tabular-nums text-ink">{row.hasTarget ? row.targetG : '—'}</b>
                  g
                </>
              ) : (
                <>
                  <b className="font-semibold tabular-nums text-ink">{row.actualG}</b> /{' '}
                  <span className="tabular-nums">{row.hasTarget ? row.targetG : '—'}</span>g
                </>
              )}
            </span>
          </div>
          <div
            className={`mt-1.5 h-[9px] overflow-hidden rounded-[5px] ${row.track}`}
            aria-hidden="true"
          >
            {row.actualG === null || !row.hasTarget ? null : (
              <i
                className={`block h-full rounded-[5px] ${row.over ? 'bg-warn' : row.fillClass}`}
                style={{ width: `${row.fill * 100}%` }}
              />
            )}
          </div>
          {row.delta === '' ? null : (
            <div aria-hidden="true" className={`mt-[3px] text-[10.5px] ${DELTA_CLASS[row.verdict]}`}>
              {row.delta}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
