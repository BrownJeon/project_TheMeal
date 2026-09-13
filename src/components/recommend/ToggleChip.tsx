'use client'

/**
 * **복수 선택** 칩 — `ChipRow`(단일 선택 라디오)를 복수선택까지 하도록 고치면 목록 필터가
 * 라디오라는 계약이 깨지므로 따로 둔다(가이드 §3-2).
 *
 * 보이는 높이는 `ChipRow` 와 같은 34px 이고 **히트영역만 세로로 44px** 이다
 * (`Check.tsx` 가 쓰는 것과 같은 처방 — 44px 은 행 높이가 아니라 **눌리는 요소의 높이**다).
 * 가로로 넓히면 6px 간격의 옆 칩과 겹쳐 오히려 엉뚱한 칩이 눌린다.
 */
export default function ToggleChip({
  on,
  onToggle,
  disabled = false,
  children,
}: {
  on: boolean
  onToggle: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-[34px] max-w-full flex-none items-center whitespace-nowrap rounded-full border px-[13px] text-[13px] before:absolute before:inset-x-0 before:-inset-y-[5px] before:content-[''] disabled:opacity-40 ${
        on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'
      }`}
    >
      {children}
    </button>
  )
}
