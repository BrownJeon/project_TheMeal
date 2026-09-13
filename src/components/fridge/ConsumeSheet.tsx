'use client'

/**
 * 사용 시트 (데모 S6d).
 *
 * 수량은 **숫자만** 받고 단위는 접미 표기다(설계안 §7-3) — 값에 단위를 섞으면 숫자
 * 키패드 입력·수정이 망가진다. `전량` 버튼은 재고 수량을 그대로 채운다.
 *
 * 폐기와 달리 **두 번 묻지 않는다.** 사용은 되돌리기가 없지만 일상 동작이라 확인을
 * 붙이면 매번 두 번 눌러야 한다 — 데모도 한 번이다. 되돌릴 수 없는 쪽(폐기·삭제)에만
 * `ConfirmButton` 을 쓴다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import UnitInput from '@/components/common/UnitInput'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { toNum } from '@/components/recipes/numText'
import { fmtQty, qtyUnit } from './fridgeView'
import { consumeInventoryItem } from './inventoryActions'
import type { InventoryItemDto, InventoryMutationDto } from '@/types/api'

export default function ConsumeSheet({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItemDto | null
  onClose: () => void
  onDone: (result: InventoryMutationDto, message: string) => void
}) {
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 시트를 열 때마다 그 재료의 재고 수량으로 채운다(데모 `openConsume`). 전량 사용이
  // 가장 흔한 동작이라 기본값을 그것으로 둔다.
  useEffect(() => {
    if (!item) return
    setQuantity(fmtQty(item.quantity))
    setError(null)
    setBusy(false)
  }, [item])

  if (!item) return null

  const qty = toNum(quantity)

  function save() {
    // 지역 const 로 받아 둔다 — 중첩 함수 안에서는 매개변수의 좁혀진 타입이 풀린다.
    const target = item
    if (!target) return
    if (qty === null || qty <= 0) {
      setError('사용한 양을 입력해 주세요')
      return
    }
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        // 재고 전량이면 수량을 보내지 않는다 — 서버가 "전량"으로 처리한다(계약
        // `ConsumeInput`). 부동소수 반올림(0.30000000000000004)으로 티끌만큼 남는 줄이
        // 생기는 것을 피하는 길이기도 하다.
        const body = qty >= target.quantity ? {} : { quantity: qty }
        const used = Math.min(qty, target.quantity)
        onDone(
          await consumeInventoryItem(target.id, body),
          `${target.name} ${qtyUnit(used, target.unit)} 사용 처리했습니다`,
        )
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet open onClose={onClose} title="사용">
      <p className="mt-1 max-w-full text-xs text-ink2 [overflow-wrap:anywhere]">
        <b>{item.name}</b> · 재고 {qtyUnit(item.quantity, item.unit)}
      </p>
      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="사용한 양" htmlFor="cs-qty">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <UnitInput
                id="cs-qty"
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

        {error ? <ErrorBlock message={error} /> : null}

        <BtnRow>
          <Btn onClick={save} disabled={busy}>
            사용 처리
          </Btn>
        </BtnRow>
      </div>
    </Sheet>
  )
}
