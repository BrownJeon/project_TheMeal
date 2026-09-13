'use client'

/**
 * 이력 한 줄 (데모 S6c).
 *
 * **배지를 이름과 같은 줄에 두지 않는다.** `유통기한 경과` + `자동` + `되돌림` 이 겹치면
 * 배지만 180px 을 먹는데 배지는 `flex-none` 이라 줄지 않는다 — 360px 에서 이름 자리가
 * 70px 밖에 안 남는다. 요구된 요소(아이콘·이름·수량·사유 배지·시각)는 모두 그대로 두고
 * **두 줄로 나눠** 좁은 폭에서도 이름이 읽히게 한다.
 *
 * 되돌릴 수 있는 것은 **아직 되돌리지 않은 폐기**뿐이다. 이미 되돌린 행을 또 누르면
 * 재고가 두 배로 들어온다.
 */
import { Badge } from '@/components/common/ui'
import { EventIcon } from './icons'
import { fmtTimeKst, qtyUnit } from './fridgeView'
import { DISCARD_REASON_LABEL, EVENT_LABEL, type InventoryEventDto } from '@/types/api'

export default function EventRow({
  event,
  onRevert,
}: {
  event: InventoryEventDto
  onRevert: () => void
}) {
  const reverted = event.revertedAt !== null
  const isDiscard = event.type === 'DISCARD'
  const revertable = isDiscard && !reverted

  const body = (
    <>
      <EventIcon type={event.type} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span
            className={`min-w-0 max-w-full truncate font-medium [overflow-wrap:anywhere] ${
              reverted ? 'text-ink3 line-through' : ''
            }`}
          >
            {event.name}
          </span>
          <span className="flex-none whitespace-nowrap text-xs tabular-nums text-ink3">
            {qtyUnit(event.quantity, event.unit)}
          </span>
          <span className="ml-auto flex-none whitespace-nowrap text-xs tabular-nums text-ink3">
            {fmtTimeKst(event.at)}
          </span>
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
          {/* 폐기는 **사유가 항상 보인다**(§7-3). 자동 폐기는 `자동` 을 덧붙여 사용자가
              버린 것과 구분하고, 되돌린 것은 `되돌림` 으로 남겨 폐기율에서 빠졌음을 알린다. */}
          {isDiscard ? (
            <>
              <Badge tone={reverted ? 'neutral' : 'bad'}>
                {event.reason ? DISCARD_REASON_LABEL[event.reason] : DISCARD_REASON_LABEL.OTHER}
              </Badge>
              {event.auto ? <Badge tone="neutral">자동</Badge> : null}
              {reverted ? <Badge tone="good">되돌림</Badge> : null}
            </>
          ) : (
            <Badge tone="neutral">{EVENT_LABEL[event.type]}</Badge>
          )}
          {event.reasonNote ? (
            <span className="w-full max-w-full truncate text-xs text-ink3 [overflow-wrap:anywhere]">
              {event.reasonNote}
            </span>
          ) : null}
        </div>
      </div>
    </>
  )

  if (!revertable) {
    return (
      <div className="flex min-h-[56px] min-w-0 items-start gap-2.5 border-b border-line py-2.5 last:border-b-0">
        {body}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onRevert}
      aria-label={`${event.name} 폐기 되돌리기`}
      className="flex min-h-[56px] w-full min-w-0 items-start gap-2.5 border-b border-line py-2.5 text-left last:border-b-0"
    >
      {body}
    </button>
  )
}
