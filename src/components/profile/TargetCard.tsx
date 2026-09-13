'use client'

/**
 * 권장 칼로리 카드 (데모 S13) — 값과 **계산 근거**(기초대사 × 활동계수 ± 목표)를 함께 보인다.
 * 근거 없이 결과만 보이면 왜 그 숫자인지 알 수 없어 사용자가 값을 신뢰하지 못한다.
 *
 * `dirty` 일 때는 입력한 값으로 **즉시 다시 계산한 미리보기**를 보여주되, 저장 전에는
 * 그날 목표가 바뀌지 않는다는 사실을 함께 적는다(§7-7 — 저장은 명시적이다).
 */
import { fmtNum } from '@/components/common/format'
import { Card } from '@/components/common/ui'
import type { TargetPreview } from './targetFormula'

export default function TargetCard({
  value,
  dirty,
}: {
  value: TargetPreview
  dirty: boolean
}) {
  const goalText =
    value.goalAdjust === 0
      ? '목표 유지'
      : value.goalAdjust < 0
        ? `− 감량 ${-value.goalAdjust}`
        : `+ 증량 ${value.goalAdjust}`

  return (
    <Card>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-ink2">{dirty ? '바꾼 값 기준 권장 칼로리' : '오늘 권장 칼로리'}</div>
          <div
            className={`text-[34px] font-medium leading-tight tabular-nums ${
              value.clampedToMinimum ? 'text-warn' : ''
            }`}
          >
            {value.incomplete ? '—' : fmtNum(value.target)}
            <span className="text-xs font-normal text-ink3"> kcal</span>
          </div>
        </div>
        <div className="flex-none text-right text-xs leading-relaxed text-ink2">
          {value.overridden ? (
            <>직접 지정한 값</>
          ) : value.incomplete ? (
            <>계산에 필요한 값이 없습니다</>
          ) : (
            <>
              기초대사 <span className="tabular-nums">{fmtNum(value.bmr)}</span>
              <br />× 활동 <span className="tabular-nums">{value.activityFactor}</span>
              <br />
              {goalText}
            </>
          )}
        </div>
      </div>
      <div className="mt-2 text-[11px] leading-relaxed text-ink3">
        {value.incomplete
          ? '키·체중·나이·성별을 채우면 Mifflin-St Jeor 공식으로 계산됩니다.'
          : value.clampedToMinimum
            ? '계산값이 하한 1,200 kcal 보다 낮아 하한으로 맞췄습니다.'
            : 'Mifflin-St Jeor 공식 · 아래 값을 바꾸면 즉시 다시 계산됩니다(저장해야 반영)'}
      </div>
    </Card>
  )
}
