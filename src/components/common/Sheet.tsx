'use client'

/**
 * 하단 시트(데모의 `.sheet` / `.panel`).
 *
 * - 닫기는 **우측 상단 `✕`**(44px 타겟) + 배경 탭 + Esc. 하단에 취소를 같이 두면
 *   버튼이 셋이 되어 각각이 좁아진다(설계안 §7-5).
 * - 시트가 열려 있는 동안 뒤 화면은 스크롤되지 않는다 — 화면당 세로 스크롤 1곳 원칙.
 * - 열릴 때 패널로 포커스를 옮기고 닫을 때 되돌린다(키보드·스크린리더).
 */
import { useEffect, useId, useRef } from 'react'

export default function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const titleId = useId()

  // `onClose` 는 부모가 렌더마다 새 함수로 넘기기 쉽다(입력 state 를 가진 폼 시트의 `guardedClose` 등).
  // 효과 의존성에 넣으면 **글자 하나 칠 때마다** 아래 효과가 정리·재실행되어 `panel.focus()` 가
  // 입력창의 포커스를 빼앗고 터치 키보드가 내려간다(2026-10-07 레시피 등록 직접 입력 사용자 보고).
  // 그래서 최신 값만 ref 로 읽고, 열림·닫힘 효과는 `open` 에만 의존시킨다.
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    restoreRef.current = document.activeElement as HTMLElement | null
    panelRef.current?.focus()

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      restoreRef.current?.focus?.()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-[rgba(20,24,22,.45)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[88dvh] min-w-0 overflow-y-auto rounded-t-[22px] bg-surface px-4 pb-7 pt-2 outline-none"
        style={{ paddingBottom: 'calc(28px + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto mb-3 mt-1 h-1 w-10 rounded-sm bg-line" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="text-[17px] font-semibold">
              {title}
            </h3>
            {subtitle ? <div className="mb-0.5 text-xs text-ink2">{subtitle}</div> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="-mr-1.5 -mt-1 grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
