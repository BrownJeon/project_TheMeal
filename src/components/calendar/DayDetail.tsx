'use client'

/**
 * 일 상세 — 끼니별 **계획 vs 기록** 두 줄 (데모 S10).
 *
 * **한 줄에 두 동작이 있으면 작은 쪽을 먼저 가로챈다**: 체크박스 = 먹음 토글,
 * 나머지 = 수정 시트. 이벤트를 줄 단위로만 받으면 체크하려다 수정 화면이 열린다
 * (데모 v18 에서 실제로 그랬다). 그래서 `Check` 가 클릭을 직접 받고 전파를 멈추며,
 * 보이는 크기(24px)는 두고 히트영역만 44px 로 넓힌다.
 */
import Check from '@/components/common/Check'
import CalorieText from '@/components/common/CalorieText'
import { Badge } from '@/components/common/ui'
import type { SlotGroup, SlotRow } from '@/components/common/dayRows'

export default function DayDetail({
  groups,
  pendingKey,
  onToggle,
  onOpenRow,
  onAddToSlot,
}: {
  groups: SlotGroup[]
  pendingKey: string | null
  onToggle: (row: SlotRow) => void
  onOpenRow: (row: SlotRow) => void
  onAddToSlot: (slot: SlotGroup['slot']) => void
}) {
  return (
    <div className="min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
      {groups.map((g) => (
        <div
          key={g.slot}
          className="grid grid-cols-[44px_minmax(0,1fr)] gap-2.5 border-b border-line py-2.5 last:border-b-0"
        >
          <div className="pt-1 text-xs text-ink3">{g.label}</div>
          <div className="min-w-0">
            {g.rows.length === 0 ? (
              <div className="flex min-h-[30px] items-center gap-2">
                <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">기록</span>
                <span className="text-ink3">없음</span>
                <button
                  type="button"
                  onClick={() => onAddToSlot(g.slot)}
                  className="ml-auto min-h-[30px] flex-none px-1 text-[13px] font-medium text-accent"
                >
                  추가
                </button>
              </div>
            ) : (
              g.rows.map((row) => (
                <div key={row.key} className="min-w-0">
                  {row.plan ? (
                    <div className="flex min-h-[30px] min-w-0 items-center gap-2">
                      <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">
                        계획
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink2">
                        {row.plan.customName?.trim() || (row.plan.recipeId ? '레시피' : '계획')}
                      </span>
                    </div>
                  ) : null}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenRow(row)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onOpenRow(row)
                      }
                    }}
                    aria-label={`${row.name} ${row.eaten ? '기록' : '계획'} 수정`}
                    className="flex min-h-[30px] min-w-0 cursor-pointer items-center gap-2"
                  >
                    <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">
                      기록
                    </span>
                    <Check
                      inRow
                      checked={row.eaten}
                      disabled={pendingKey === row.key}
                      onToggle={() => onToggle(row)}
                      label={`${row.name} 먹음 여부`}
                    />
                    <span className="min-w-0 flex-1 truncate">{row.name}</span>
                    {row.sourceLabel ? (
                      <span className="flex-none">
                        <Badge>{row.sourceLabel}</Badge>
                      </span>
                    ) : null}
                    <CalorieText calories={row.calories} eaten={row.eaten} />
                    <span aria-hidden="true" className="flex-none text-ink3">
                      ›
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
