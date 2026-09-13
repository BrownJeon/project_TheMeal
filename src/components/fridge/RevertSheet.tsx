'use client'

/**
 * 폐기 되돌리기 시트 (데모 S6d).
 *
 * **새 유통기한을 반드시 다시 받는다**(계약 `RevertInput` · 설계안 §7-3). 기한을 그대로
 * 두면 `expiresAt` 이 여전히 과거라 **다음에 냉장고를 열 때 또 자동 폐기된다** — 되돌리기가
 * 무한 반복되는 구조적 결함이 된다. 그래서 시트에 왜 다시 묻는지 한 줄을 붙인다:
 * 되돌린다는 것은 "아직 쓸 수 있다"는 판단이고, 그 판단을 데이터로 남기는 일이다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import {
  DEFAULT_EXPIRY_DAYS,
  REVERT_EXPIRY_PRESETS,
  expiryFromPreset,
  expiryText,
  qtyUnit,
} from './fridgeView'
import { revertDiscard } from './inventoryActions'
import { DISCARD_REASON_LABEL, type InventoryEventDto } from '@/types/api'

const presetKey = (days: number | null) => (days === null ? 'none' : String(days))
const CUSTOM = 'custom'

export default function RevertSheet({
  event,
  onClose,
  onDone,
}: {
  event: InventoryEventDto | null
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [preset, setPreset] = useState<string>(presetKey(DEFAULT_EXPIRY_DAYS))
  const [expiry, setExpiry] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!event) return
    // 기본은 1주다(데모). 과거 기한을 되살리는 선택지는 아예 두지 않는다.
    setPreset(presetKey(DEFAULT_EXPIRY_DAYS))
    setExpiry(expiryFromPreset(DEFAULT_EXPIRY_DAYS))
    setError(null)
    setBusy(false)
  }, [event])

  if (!event) return null

  function save() {
    // 지역 const 로 받아 둔다 — 중첩 함수 안에서는 매개변수의 좁혀진 타입이 풀린다.
    const target = event
    if (!target) return
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        // 빈 문자열은 `기한 없음` 이다. **생략(undefined)은 계약이 허용하지 않는다** —
        // 서버가 기존 기한을 그대로 쓰면 다음 sweep 에서 또 폐기된다.
        await revertDiscard(target.id, { expiresAt: expiry || null })
        onDone(
          `${target.name} 재고로 되돌렸습니다 · ${
            expiry ? `${expiryText(expiry)}로 기한 재설정` : '기한 없음'
          }`,
        )
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet open onClose={onClose} title="폐기 되돌리기">
      <p className="mt-1 max-w-full text-xs text-ink2 [overflow-wrap:anywhere]">
        <b>{event.name}</b> {qtyUnit(event.quantity, event.unit)} ·{' '}
        {event.reason ? DISCARD_REASON_LABEL[event.reason] : '기타'}
        {event.auto ? ' (자동)' : ''}
      </p>

      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="새 유통기한 (필수)" htmlFor="rv-exp">
          <div role="radiogroup" aria-label="새 유통기한" className="flex flex-wrap gap-2">
            {REVERT_EXPIRY_PRESETS.map((p) => {
              const key = presetKey(p.days)
              const on = preset === key
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setPreset(key)
                    setExpiry(expiryFromPreset(p.days))
                  }}
                  className={`inline-flex h-11 max-w-full flex-none items-center whitespace-nowrap rounded-full border px-3.5 text-[13px] ${
                    on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'
                  }`}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          <input
            id="rv-exp"
            value={expiry}
            onChange={(e) => {
              setExpiry(e.target.value)
              setPreset(CUSTOM)
            }}
            type="date"
            className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
        </Field>

        <p className="max-w-full text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
          기한을 그대로 두면 <b>다음에 화면을 열 때 또 자동 폐기</b>됩니다. 되돌린다는 것은
          &ldquo;아직 쓸 수 있다&rdquo;는 판단이므로 언제까지 쓸지 다시 정합니다.
        </p>

        {error ? <ErrorBlock message={error} /> : null}

        <BtnRow>
          <Btn onClick={save} disabled={busy}>
            재고로 되돌리기
          </Btn>
        </BtnRow>
      </div>
    </Sheet>
  )
}
