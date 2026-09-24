/**
 * 오늘 섭취/권장 칼로리 링 (데모 S1).
 *
 * 값은 전부 서버가 준 `DaySummaryDto` 그대로다 — 화면에서 기록을 다시 더하지 않는다.
 * 권장을 넘기면 링 색이 경고로 바뀌고, 옆 라벨이 "남은 칼로리"에서 "초과"로 전환된다.
 */
import { fmtNum } from '@/components/common/format'

/**
 * 반지름 56 → **64**(task-017). 옆에 있던 "남은 칼로리/초과" 큰 숫자를 탄단지 막대로
 * 바꾸면서 칼로리 숫자가 이 링 안으로 들어왔다 — 링이 그대로면 카드에서 가장 중요한
 * 숫자가 가장 작아진다. `SIZE`·`STROKE` 는 반지름에 비례해 함께 키운다.
 */
const R = 64
const STROKE = 14
const SIZE = 150
const CENTER = SIZE / 2
const CIRC = 2 * Math.PI * R

export default function CalorieRing({ eaten, target }: { eaten: number; target: number }) {
  const over = target > 0 && eaten > target
  const ratio = target > 0 ? Math.min(eaten / target, 1) : 0

  return (
    <div
      className="relative h-[150px] w-[150px] flex-none"
      role="img"
      aria-label={`오늘 섭취 ${fmtNum(eaten)} / 권장 ${target > 0 ? fmtNum(target) : '—'} kcal`}
    >
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx={CENTER} cy={CENTER} r={R} fill="none" stroke="var(--surface2)" strokeWidth={STROKE} />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={R}
          fill="none"
          stroke={over ? 'var(--warn)' : 'var(--accent)'}
          strokeWidth={STROKE}
          // 0 일 때 둥근 끝을 쓰면 stroke 굵기만 한 점이 링 꼭대기에 남아 "뭔가 있다"로 읽힌다.
          strokeLinecap={ratio > 0 ? 'round' : 'butt'}
          strokeDasharray={`${ratio * CIRC} ${CIRC}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-[36px] font-medium leading-none tabular-nums">{fmtNum(eaten)}</div>
        <div className="mt-1 text-xs text-ink3">/ {target > 0 ? fmtNum(target) : '—'} kcal</div>
      </div>
    </div>
  )
}
