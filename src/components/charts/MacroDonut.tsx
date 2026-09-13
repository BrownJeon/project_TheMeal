'use client'

/**
 * 탄단지 도넛 (데모 1254~1261행). **표시 전용**이다.
 *
 * `aria-hidden` 인 이유: 옆 범례가 같은 내용을 글자로 말한다(색 · 기호 · 이름 · % · 판정).
 * 도넛까지 읽히면 스크린리더가 같은 숫자를 두 번 낭독한다.
 *
 * 색은 전부 토큰(`--carb`·`--protein`·`--fat`)이다 — 하드코딩하면 다크모드에서 깨진다.
 */
const R = 46
const C = 2 * Math.PI * R
/** 세그먼트 사이 3px 틈 — 색이 구분되지 않아도 **경계는 보인다.** */
const GAP = 3

export default function MacroDonut({
  carbPct,
  proteinPct,
  fatPct,
  days,
  meals,
}: {
  carbPct: number
  proteinPct: number
  fatPct: number
  /** 가운데 큰 글자 — 기록이 있는 날 수 */
  days: number
  /** 가운데 작은 글자 — 기간 내 기록(끼니) 수 */
  meals: number
}) {
  const segments: { pct: number; color: string }[] = [
    { pct: carbPct, color: 'var(--carb)' },
    { pct: proteinPct, color: 'var(--protein)' },
    { pct: fatPct, color: 'var(--fat)' },
  ]

  let offset = 0
  return (
    <svg viewBox="0 0 120 120" width={120} height={120} className="block flex-none" aria-hidden="true">
      {segments.map((s, i) => {
        const len = Math.max(0, (C * s.pct) / 100 - GAP)
        const dashOffset = -offset
        offset += (C * s.pct) / 100
        return (
          <circle
            key={i}
            cx={60}
            cy={60}
            r={R}
            fill="none"
            stroke={s.color}
            strokeWidth={16}
            strokeDasharray={`${len} ${C - len}`}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 60 60)"
          />
        )
      })}
      <text x={60} y={57} textAnchor="middle" fontSize={18} fontWeight={500} fill="var(--ink)">
        {days}일
      </text>
      <text x={60} y={73} textAnchor="middle" fontSize={10} fill="var(--ink3)">
        {meals}끼
      </text>
    </svg>
  )
}
