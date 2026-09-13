'use client'

/**
 * 재고 한 줄 (데모 S6 `#inv-list .item`).
 *
 * 한 줄에 동작이 셋이다 — 왼쪽 덩어리는 **수정 시트**, 오른쪽 두 칩은 **사용·폐기**.
 * 그래서 칩은 44px 높이를 지키고(모바일 UI 원칙), 이름 자리는 `min-w-0 flex-1` 로 줄어들게
 * 둔다. 360px 에서 배지+칩 두 개가 150px 을 가져가므로 이름은 **반드시 줄어야** 한다.
 *
 * 총액은 서버가 준 `totalPrice` 를 그대로 쓴다 — 화면이 `단가 × 수량` 을 다시 곱하면
 * 환산 규칙이 두 곳에 생긴다.
 */
import { Badge } from '@/components/common/ui'
import { ddayLabel, ddayTone, itemMetaText } from './fridgeView'
import type { InventoryItemDto } from '@/types/api'

export default function InventoryRow({
  item,
  today,
  onEdit,
  onConsume,
  onDiscard,
}: {
  item: InventoryItemDto
  today: string
  onEdit: () => void
  onConsume: () => void
  onDiscard: () => void
}) {
  return (
    <div className="flex min-h-[56px] min-w-0 items-center gap-2 border-b border-line py-2 last:border-b-0">
      <button
        type="button"
        onClick={onEdit}
        // `self-stretch` 가 없으면 버튼이 **글자 높이(37px)** 만큼만 잡힌다 — 행은 56px 인데
        // 실제로 눌리는 곳은 그 안의 좁은 띠뿐이라, 행 위아래를 눌러도 아무 일이 안 생긴다.
        className="flex min-w-0 flex-1 flex-col justify-center self-stretch text-left"
        aria-label={`${item.name} 수정`}
      >
        {/* 이름·메모는 **사용자 입력**이다 — `max-w-full` + `overflow-wrap:anywhere` +
            줄임이 셋 다 있어야 띄어쓰기 없는 긴 문자열이 프레임 밖으로 나가지 않는다
            ([[mobile-viewport-checklist]] 2026-09-12 Phase 2 재발). */}
        <div className="max-w-full truncate font-medium [overflow-wrap:anywhere]">{item.name}</div>
        <div className="max-w-full truncate text-xs text-ink3 [overflow-wrap:anywhere]">
          {itemMetaText(item, today)}
          {item.memo ? ` · ${item.memo}` : ''}
        </div>
      </button>
      <Badge tone={ddayTone(item.dday)}>{ddayLabel(item.dday)}</Badge>
      <button
        type="button"
        onClick={onConsume}
        className="inline-flex h-11 flex-none items-center rounded-[10px] border border-line bg-surface px-2.5 text-xs font-medium text-ink2"
      >
        사용
      </button>
      <button
        type="button"
        onClick={onDiscard}
        className="inline-flex h-11 flex-none items-center rounded-[10px] border border-line bg-surface px-2.5 text-xs font-medium text-bad"
      >
        폐기
      </button>
    </div>
  )
}
