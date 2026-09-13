/**
 * 오늘 섭취/권장 칼로리 링 (데모 S1).
 *
 * 값은 전부 서버가 준 `DaySummaryDto` 그대로다 — 화면에서 기록을 다시 더하지 않는다.
 * 권장을 넘기면 링 색이 경고로 바뀌고, 옆 라벨이 "남은 칼로리"에서 "초과"로 전환된다.
 */
import { fmtNum } from '@/components/common/format'

const R = 56
const CIRC = 2 * Math.PI * R

export default function CalorieRing({ eaten, target }: { eaten: number; target: number }) {
  const over = target > 0 && eaten > target
  const ratio = target > 0 ? Math.min(eaten / target, 1) : 0

  return (
    <div
      className="relative h-[132px] w-[132px] flex-none"
      role="img"
      aria-label={`오늘 섭취 ${fmtNum(eaten)} / 권장 ${target > 0 ? fmtNum(target) : '—'} kcal`}
    >
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="66" cy="66" r={R} fill="none" stroke="var(--surface2)" strokeWidth="12" />
        <circle
          cx="66"
          cy="66"
          r={R}
          fill="none"
          stroke={over ? 'var(--warn)' : 'var(--accent)'}
          strokeWidth="12"
          // 0 일 때 둥근 끝을 쓰면 12px 짜리 점이 링 꼭대기에 남아 "뭔가 있다"로 읽힌다.
          strokeLinecap={ratio > 0 ? 'round' : 'butt'}
          strokeDasharray={`${ratio * CIRC} ${CIRC}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-[32px] font-medium leading-none tabular-nums">{fmtNum(eaten)}</div>
        <div className="mt-[3px] text-[11px] text-ink3">
          / {target > 0 ? fmtNum(target) : '—'} kcal
        </div>
      </div>
    </div>
  )
}
