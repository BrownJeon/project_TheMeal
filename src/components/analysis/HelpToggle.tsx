'use client'

/**
 * `?` 도움말 토글 — **보이는 건 18px, 눌리는 건 44px**(데모 CSS 87행과 같은 수법).
 *
 * `::before` 로 히트영역만 넓힌다(`18 + 13*2 = 44`) — 레이아웃을 건드리지 않는다.
 *
 * ⚠️ **한 줄에 두 동작이면 작은 쪽이 먼저 가로챈다.** 이 44px 오버레이가 오른쪽으로 13px
 * 뻗으므로 `?` 와 다른 누를 수 있는 요소 사이는 **14px 이상** 띄운다. 지금은 사이에
 * 비대화형 `Badge` 가 있어 충돌하지 않는다 — 배지를 빼는 변경이 생기면 다시 재라.
 */
export default function HelpToggle({
  open,
  controls,
  label,
  onToggle,
}: {
  open: boolean
  /** 펼쳐지는 설명 상자의 id */
  controls: string
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      title={label}
      className="relative ml-1 inline-grid h-[18px] w-[18px] place-items-center rounded-full border-[1.3px] border-line align-middle text-[11px] leading-none text-ink3 before:absolute before:-inset-[13px] before:content-[''] aria-expanded:border-ink aria-expanded:bg-ink aria-expanded:text-surface"
    >
      ?
    </button>
  )
}
