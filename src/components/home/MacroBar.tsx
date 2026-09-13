/**
 * 탄단지 막대 + 범례 (데모 S1).
 *
 * **비율은 그램이 아니라 열량 기여로 나눈다**(탄·단 4kcal/g, 지 9kcal/g) — 그램으로
 * 나누면 지방이 실제 기여보다 작게 보인다(설계안 §7-5).
 * 막대 옆 숫자는 그램이고, 숫자 옆에는 단위를 붙인다.
 */
import type { Macros } from '@/types/api'

const KCAL_PER_G = { carb: 4, protein: 4, fat: 9 }

export default function MacroBar({ macros }: { macros: Macros }) {
  const kc = macros.carbG * KCAL_PER_G.carb
  const kp = macros.proteinG * KCAL_PER_G.protein
  const kf = macros.fatG * KCAL_PER_G.fat
  const total = kc + kp + kf || 1

  const parts = [
    { key: 'carb', label: '탄', color: 'var(--carb)', width: (kc / total) * 100, g: macros.carbG },
    { key: 'protein', label: '단', color: 'var(--protein)', width: (kp / total) * 100, g: macros.proteinG },
    { key: 'fat', label: '지', color: 'var(--fat)', width: (kf / total) * 100, g: macros.fatG },
  ]

  return (
    <div className="min-w-0">
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-[5px] bg-surface2" aria-hidden="true">
        {parts.map((p) => (
          <i key={p.key} className="block h-full" style={{ width: `${p.width}%`, background: p.color }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink2">
        {parts.map((p) => (
          <span key={p.key} className="whitespace-nowrap">
            <b
              className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]"
              style={{ background: p.color }}
              aria-hidden="true"
            />
            {p.label} <span className="tabular-nums">{Math.round(p.g)}</span>g
          </span>
        ))}
      </div>
    </div>
  )
}
