'use client'

/**
 * 분절 선택(데모의 `.seg`) — 끼니·활동량·목표처럼 **한 줄에 들어가는 소수 선택지**용.
 *
 * 라벨이 길어지는 목록(활동량)에서도 잘리지 않게 각 버튼에 `min-w-0` 을 두고 글자를
 * 줄바꿈 없이 축소한다 — 360px 에서 4칸이 들어가야 한다.
 */
export type SegOption<T extends string | number> = { value: T; label: string }

export default function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
}: {
  options: readonly SegOption<T>[]
  value: T
  onChange: (v: T) => void
  ariaLabel: string
  size?: 'md' | 'sm'
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="flex gap-[3px] rounded-xl bg-surface2 p-[3px]"
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`min-w-0 flex-1 truncate rounded-[9px] px-1 ${
              size === 'sm' ? 'h-8 text-xs' : 'h-9 text-[13.5px]'
            } ${on ? 'bg-surface font-semibold text-ink shadow-sm' : 'font-medium text-ink2'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
