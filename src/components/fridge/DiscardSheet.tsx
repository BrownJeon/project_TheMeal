'use client'

/**
 * 폐기 시트 (데모 S6d).
 *
 * **사유가 필수다**(설계안 §7-3). 무엇을 왜 버렸는지가 남지 않으면 이력을 봐도 다음에
 * 덜 버릴 방법을 알 수 없다 — 이 화면의 존재 이유가 그것이다.
 *
 * 사유 목록은 **계약의 `DISCARD_REASONS` 순서를 그대로** 쓴다. 화면이 따로 나열하면
 * 서버가 받는 값과 보이는 순서가 갈라지고, 나중에 사유를 하나 늘릴 때 한쪽만 바뀐다.
 * `기타` 는 메모가 필수인데, 그 판단도 계약의 `discardNeedsNote()` 하나만 본다.
 *
 * 폐기는 되돌릴 수 있지만(이력 → 되돌리기) **재고에서는 바로 사라진다.** 그래서
 * `ConfirmButton` 으로 두 번 묻는다(설계안 §11).
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import UnitInput from '@/components/common/UnitInput'
import ConfirmButton from '@/components/common/ConfirmButton'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { toNum } from '@/components/recipes/numText'
import { fmtQty, qtyUnit } from './fridgeView'
import { discardInventoryItem } from './inventoryActions'
import {
  DISCARD_REASONS,
  DISCARD_REASON_LABEL,
  discardNeedsNote,
  type DiscardReason,
  type InventoryItemDto,
  type InventoryMutationDto,
} from '@/types/api'

export default function DiscardSheet({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItemDto | null
  onClose: () => void
  onDone: (result: InventoryMutationDto, message: string) => void
}) {
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState<DiscardReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item) return
    setQuantity(fmtQty(item.quantity))
    // 사유는 **미리 골라 두지 않는다.** 기본값을 두면 아무 사유나 붙은 폐기가 쌓여
    // 이력이 쓸모없어진다.
    setReason(null)
    setNote('')
    setError(null)
    setBusy(false)
  }, [item])

  if (!item) return null

  const qty = toNum(quantity)
  const needsNote = reason !== null && discardNeedsNote(reason)
  const trimmedNote = note.trim()

  /** 빠진 값 한 줄. `null` 이어야 두 번 묻는 버튼이 나온다. */
  const problem: string | null =
    qty === null || qty <= 0
      ? '폐기한 양을 입력해 주세요'
      : reason === null
        ? '폐기 사유를 골라 주세요'
        : needsNote && !trimmedNote
          ? "'기타'를 골랐으면 사유를 적어 주세요"
          : null

  function save() {
    // 지역 const 로 받아 둔다 — 중첩 함수 안에서는 매개변수의 좁혀진 타입이 풀린다.
    const target = item
    if (!target || reason === null || qty === null) return
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        // **재고보다 많이 적어도 재고만큼만** 버린 것으로 말한다(데모 `takeFrom`).
        const thrown = Math.min(qty, target.quantity)
        onDone(
          await discardInventoryItem(target.id, {
            // 재고 전량이면 수량을 보내지 않는다 — 서버가 전량으로 처리한다.
            quantity: qty >= target.quantity ? null : qty,
            reason,
            note: trimmedNote || null,
          }),
          `${target.name} ${qtyUnit(thrown, target.unit)} 폐기 · ${DISCARD_REASON_LABEL[reason]}`,
        )
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet open onClose={onClose} title="폐기">
      <p className="mt-1 max-w-full text-xs text-ink2 [overflow-wrap:anywhere]">
        <b>{item.name}</b> · 재고 {qtyUnit(item.quantity, item.unit)}
      </p>
      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="폐기한 양" htmlFor="ds-qty">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <UnitInput
                id="ds-qty"
                unit={item.unit}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
              />
            </div>
            <button
              type="button"
              onClick={() => setQuantity(fmtQty(item.quantity))}
              className="inline-flex h-11 flex-none items-center whitespace-nowrap rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink2"
            >
              전량
            </button>
          </div>
        </Field>

        <Field label="폐기 사유 (필수)">
          {/* 줄바꿈으로 흘린다 — 가로 스크롤 레일로 두면 6개 중 뒤쪽 사유가 숨어
              `기타` 만 눌리게 된다. 칩마다 44px 높이라 360px 에서도 오조작이 없다. */}
          <div role="radiogroup" aria-label="폐기 사유" className="flex flex-wrap gap-2">
            {DISCARD_REASONS.map((r) => {
              const on = reason === r
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setReason(r)
                    setError(null)
                  }}
                  className={`inline-flex h-11 max-w-full flex-none items-center whitespace-nowrap rounded-full border px-3.5 text-[13px] ${
                    on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'
                  }`}
                >
                  {DISCARD_REASON_LABEL[r]}
                </button>
              )
            })}
          </div>
        </Field>

        <Field label={needsNote ? '메모 (필수)' : '메모 (선택)'} htmlFor="ds-note">
          <input
            id="ds-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="예: 반만 곰팡이 생김"
            className={`h-[46px] w-full min-w-0 rounded-xl border bg-surface px-3.5 outline-none focus:border-accent ${
              needsNote && !trimmedNote ? 'border-warn' : 'border-line'
            }`}
          />
          {needsNote ? (
            <p className="text-[11px] leading-relaxed text-ink3">
              사유가 &lsquo;기타&rsquo;뿐이면 이력을 봐도 아무것도 알 수 없습니다. 무엇이
              문제였는지 한 줄만 적어 주세요.
            </p>
          ) : null}
        </Field>

        {error ? <ErrorBlock message={error} /> : null}

        {/* 확정이 왼쪽(설계안 §11). 폐기는 재고에서 바로 사라지므로 두 번 묻는다.
            **빠진 값이 있으면 두 번 묻는 버튼을 아예 내보내지 않는다** — `ConfirmButton` 은
            첫 탭에 무조건 무장하므로, 사유를 안 고른 채 눌러도 `정말 버릴까요?` 가 떠서
            "고르지 않아도 되는 것"처럼 읽힌다. 그 자리에는 무엇이 빠졌는지 말하는
            같은 모양의 버튼을 둔다. */}
        <BtnRow>
          {problem ? (
            <Btn onClick={() => setError(problem)} disabled={busy}>
              폐기 처리
            </Btn>
          ) : (
            <ConfirmButton
              label="폐기 처리"
              confirmLabel="정말 버릴까요?"
              disabled={busy}
              resetKey={item.id}
              onArm={() => setError('한 번 더 누르면 폐기됩니다 — 이력에서 되돌릴 수 있어요')}
              onConfirm={save}
              className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-[15px] font-semibold text-on-accent disabled:opacity-40"
            />
          )}
        </BtnRow>
      </div>
    </Sheet>
  )
}
