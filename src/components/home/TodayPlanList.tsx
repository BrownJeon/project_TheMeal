'use client'

/**
 * 홈의 "오늘 식단 계획" (데모 S1).
 *
 * 홈에서는 **체크박스 하나만** 동작한다(줄을 눌러 수정하는 곳은 달력이다). 체크하면
 * 그 자리에서 링·남은 칼로리·탄단지가 다시 그려진다 — 서버 하루치를 다시 받아 그리므로
 * 홈에서 체크하든 달력에서 체크하든 같은 값이 된다.
 */
import Check from '@/components/common/Check'
import CalorieText from '@/components/common/CalorieText'
import { EmptyBlock } from '@/components/common/ui'
import { nonEmptyGroups, type SlotGroup, type SlotRow } from '@/components/common/dayRows'

export default function TodayPlanList({
  groups,
  pendingKey,
  onToggle,
}: {
  groups: SlotGroup[]
  pendingKey: string | null
  onToggle: (row: SlotRow) => void
}) {
  const visible = nonEmptyGroups(groups)

  if (visible.length === 0) {
    return <EmptyBlock>오늘 계획이나 기록이 없습니다 · 달력에서 추가하세요</EmptyBlock>
  }

  return (
    <div className="min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
      {visible.map((g) => (
        <div
          key={g.slot}
          className="grid grid-cols-[44px_minmax(0,1fr)] gap-2.5 border-b border-line py-2.5 last:border-b-0"
        >
          <div className="pt-1 text-xs text-ink3">{g.label}</div>
          <div className="min-w-0">
            {g.rows.map((row) => (
              <div key={row.key} className="flex min-h-[30px] min-w-0 items-center gap-2">
                {/* 계획이 있을 때만 토글이다. 계획 없는 기록(사진·직접입력)은 끄면 **지워지고**
                    돌아갈 곳이 없어서, 체크박스라는 "되돌릴 수 있다"는 모양을 주지 않는다
                    (달력 `DayDetail` 머리말의 표 참고). 지우는 것은 **달력에서** 한다 —
                    여기는 애초에 "체크박스 하나만 동작하는" 자리다(위 머리말).
                    자리를 비우지 않고 **읽기 전용 ✓** 를 둔다: 열이 흐트러지지 않고
                    "먹었다"는 사실도 그대로 읽힌다. */}
                {row.plan ? (
                  <Check
                    checked={row.eaten}
                    disabled={pendingKey === row.key}
                    onToggle={() => onToggle(row)}
                    label={`${row.name} 먹음 여부`}
                  />
                ) : (
                  <span className="grid h-6 w-6 flex-none place-items-center text-[13px] text-accent">
                    <span aria-hidden="true">✓</span>
                    <span className="sr-only">{row.name} 먹음</span>
                  </span>
                )}
                {/* 홈 줄에는 출처 배지(사진·레시피·계획)를 달지 않는다 — 데모 S1 과 같고,
                    좁은 폭에서 배지가 먹는 40px 만큼 음식 이름이 더 잘린다. 출처는 달력에서 본다. */}
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                <CalorieText calories={row.calories} eaten={row.eaten} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
