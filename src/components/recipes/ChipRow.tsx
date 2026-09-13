'use client'

/**
 * 가로로 흐르는 **단일 선택** 칩 줄 (데모의 `.chips[data-single]`).
 *
 * 목록 필터와 등록 화면의 분류(나라·난이도)가 같은 조각을 쓴다 — 두 곳이 각자 칩을
 * 그리면 모양과 선택 규칙(라디오/토글)이 조용히 갈라진다.
 *
 * 가로 스크롤은 좌우 패딩을 음수 마진으로 상쇄해 **화면 끝까지** 흘린다. 패딩 안쪽에서
 * 잘리면 실기기에서 "비율이 안 맞아 잘렸다"처럼 보인다(데모 2026-09-10 지적).
 */
export type ChipOption<T extends string> = { value: T; label: string }

export default function ChipRow<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  bleed = true,
}: {
  options: readonly ChipOption<T>[]
  value: T
  onChange: (v: T) => void
  ariaLabel: string
  size?: 'md' | 'sm'
  /** 시트 안처럼 좌우 패딩을 상쇄하면 안 되는 자리에서는 끈다. */
  bleed?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`flex gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
        bleed ? '-mx-4 px-4' : ''
      }`}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`inline-flex flex-none items-center whitespace-nowrap rounded-full border ${
              size === 'sm' ? 'h-[30px] px-2.5 text-xs' : 'h-[34px] px-[13px] text-[13px]'
            } ${on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
