'use client'

/**
 * 체크 표시 (설계안 §7-5 · §11).
 *
 * 진짜 `<input type=checkbox>` 가 아니라 `role="checkbox"` 스팬인 이유는 데모의 모양
 * (24px 라운드 박스 + 체크마크)을 그대로 쓰기 위해서다. 그래서 **두 가지를 이 컴포넌트가
 * 직접 책임진다** — 다른 곳에서 매번 기억하지 않도록 구현을 여기 하나로 모은다.
 *
 *  ① **키보드**: `role="checkbox"` 는 진짜 input 이 아니라 스페이스·엔터가 안 먹는다.
 *     여기서 키다운을 클릭으로 넘긴다(데모는 document 전역 리스너로 처리했는데,
 *     React 에서는 컴포넌트가 하나뿐이므로 같은 효과를 더 안전하게 얻는다).
 *  ② **히트영역**: 한 줄에 두 동작(체크=토글 / 나머지=수정 시트)이 있을 때 24px 짜리
 *     체크박스는 손가락이 빗나가 수정 시트가 열린다. **보이는 크기는 그대로 두고**
 *     `::before` 로 히트영역만 44px 로 넓히고, 클릭이 줄로 올라가지 않게 멈춘다.
 */
type Props = {
  checked: boolean
  onToggle: () => void
  /** 스크린리더용 이름. 라벨 텍스트가 옆에 있으면 생략 가능. */
  label?: string
  disabled?: boolean
  /** 줄 전체가 다른 동작을 가진 자리 — 히트영역 44px + 이벤트 전파 차단 */
  inRow?: boolean
}

export default function Check({ checked, onToggle, label, disabled = false, inRow = false }: Props) {
  function activate(e: React.SyntheticEvent) {
    e.stopPropagation()
    if (disabled) return
    onToggle()
  }

  return (
    <span
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onClick={activate}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          activate(e)
        }
      }}
      className={`relative grid h-6 w-6 flex-none place-items-center rounded-[7px] border-[1.5px] ${
        checked ? 'border-good bg-good' : 'border-line bg-surface'
      } ${disabled ? 'opacity-40' : 'cursor-pointer'} ${
        inRow ? "before:absolute before:-inset-2.5 before:rounded-xl before:content-['']" : ''
      }`}
    >
      {checked ? (
        <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d="M2.5 7.5l3 3 6-6.5"
            fill="none"
            stroke="#fff"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </span>
  )
}
