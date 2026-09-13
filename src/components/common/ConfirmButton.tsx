'use client'

/**
 * 두 번 눌러야 실행되는 버튼 (설계안 §7-5 · §11 "되돌릴 수 없는 동작은 두 번 묻는다").
 *
 * 삭제는 되돌릴 수 없는 데다 버튼 자리가 엄지 닿는 오른쪽이다. 첫 탭에 문구가
 * `정말 지울까요?` 로 바뀌고 4초 안에 다시 눌러야 실행된다. **시트를 다시 열면 초기
 * 상태**여야 하므로 `resetKey` 가 바뀌면 무장을 푼다.
 */
import { useEffect, useRef, useState } from 'react'

const ARM_MS = 4000

export default function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  onArm,
  disabled = false,
  resetKey,
  className = '',
  ariaLabel,
}: {
  label: string
  confirmLabel: string
  onConfirm: () => void
  /** 첫 탭(무장) 시 안내를 띄우고 싶을 때 */
  onArm?: () => void
  disabled?: boolean
  /** 값이 바뀌면 무장 해제 — 시트를 다시 열었을 때 초기 상태로 */
  resetKey?: string | number
  className?: string
  /** `label` 이 `✕` 같은 기호일 때 스크린리더가 읽을 이름. 기호 버튼에는 반드시 준다. */
  ariaLabel?: string
}) {
  const [armed, setArmed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const disarm = () => {
    setArmed(false)
    if (timer.current) clearTimeout(timer.current)
  }

  useEffect(() => {
    disarm()
    // resetKey 가 바뀌면(다른 기록을 열면) 무장을 푼다.

  }, [resetKey])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={() => {
        if (!armed) {
          setArmed(true)
          onArm?.()
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(() => setArmed(false), ARM_MS)
          return
        }
        disarm()
        onConfirm()
      }}
      className={className}
    >
      {armed ? confirmLabel : label}
    </button>
  )
}
