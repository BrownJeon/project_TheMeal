/**
 * 체중 추이 스파크라인 (데모 S13).
 *
 * 기록이 0~1건이면 선이 성립하지 않으므로 **그리지 않고 그렇다고 적는다** — 없는 추세를
 * 평평한 선으로 보여 주면 "변화가 없다"로 읽힌다.
 */
import type { BodyLogDto } from '@/types/api'

const W = 340
const H = 64
const PAD_L = 8
const PAD_R = 44

export default function WeightSpark({ logs }: { logs: BodyLogDto[] }) {
  if (logs.length < 2) {
    return (
      <div className="py-4 text-center text-[13px] text-ink3">
        {logs.length === 0
          ? '체중 기록이 없습니다 — 저장하면 오늘 날짜로 기록됩니다'
          : '기록이 하나뿐이라 추이를 그릴 수 없습니다'}
      </div>
    )
  }

  const values = logs.map((l) => l.weightKg)
  const min = Math.min(...values)
  const max = Math.max(...values)
  // 전부 같은 값이면 0 으로 나누게 된다 — 위아래로 0.5kg 씩 벌려 가운데 선으로 그린다.
  const lo = min === max ? min - 0.5 : min
  const hi = min === max ? max + 0.5 : max

  const x = (i: number) => PAD_L + ((W - PAD_L - PAD_R) * i) / (values.length - 1)
  const y = (v: number) => 8 + (H - 16) * (1 - (v - lo) / (hi - lo))

  const d = 'M' + values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' L')
  const last = values[values.length - 1]
  const first = values[0]

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-16 w-full"
      role="img"
      aria-label={`체중 추이 ${first}에서 ${last}kg`}
    >
      <path
        d={`${d} L${x(values.length - 1).toFixed(1)} ${H - 4} L${PAD_L} ${H - 4} Z`}
        fill="var(--protein)"
        opacity="0.12"
      />
      <path d={d} fill="none" stroke="var(--protein)" strokeWidth="2" />
      <circle cx={x(values.length - 1)} cy={y(last)} r="4" fill="var(--protein)" />
      <text x={x(values.length - 1) + 8} y={y(last) + 4} fontSize="11" fill="var(--ink2)">
        {last}
      </text>
      <text x={PAD_L} y={y(first) - 6} fontSize="11" fill="var(--ink2)">
        {first}
      </text>
    </svg>
  )
}
