'use client'

/**
 * 월 그리드 (데모 S10).
 *
 * 칸의 점은 **서버가 판정한 `status`** 를 그대로 색으로 옮긴다(`DayDotDto`). 화면이
 * 권장 대비 기준을 따로 들고 있으면 달력과 분석이 다른 색을 칠하게 된다.
 *
 * 날짜를 누르면 아래 상세가 **실제로 그날 기록으로 바뀐다** — 선택 표시만 옮기고 상세가
 * 고정이면 달력을 쓸 이유가 없다(데모 v12 까지 실제로 그랬다).
 */
import { DOW, isoOf } from '@/components/common/format'
import type { DayDotDto } from '@/types/api'

/** 점 하나의 클래스를 상태별로 **통째로** 적는다 — 크기까지 다른 값이 있어 덧씌우지 않는다. */
const DOT_CLASS: Record<DayDotDto['status'], string> = {
  ok: 'h-1.5 w-1.5 rounded-full bg-good',
  over: 'h-1.5 w-1.5 rounded-full bg-warn',
  low: 'h-1.5 w-1.5 rounded-full bg-protein',
  plan: 'h-[5px] w-[5px] rounded-full border-[1.5px] border-ink3',
  none: 'h-1.5 w-1.5 opacity-0',
}

const STATUS_TEXT: Record<DayDotDto['status'], string> = {
  ok: '적정',
  over: '초과',
  low: '부족',
  plan: '계획만',
  none: '기록 없음',
}

export default function MonthGrid({
  year,
  month,
  dots,
  selected,
  today,
  onSelect,
}: {
  year: number
  month: number
  dots: Map<string, DayDotDto>
  selected: string
  today: string
  onSelect: (iso: string) => void
}) {
  const first = new Date(year, month - 1, 1)
  const lead = (first.getDay() + 7) % 7
  const len = new Date(year, month, 0).getDate()
  const prevLen = new Date(year, month - 1, 0).getDate()
  const tail = (7 - ((lead + len) % 7)) % 7

  const cells: React.ReactNode[] = []

  for (let i = lead - 1; i >= 0; i--) {
    cells.push(
      <div key={`p${i}`} aria-hidden="true" className="grid aspect-square place-items-center text-sm tabular-nums text-ink3 opacity-50">
        {prevLen - i}
      </div>,
    )
  }

  for (let d = 1; d <= len; d++) {
    const iso = isoOf(new Date(year, month - 1, d))
    const dot = dots.get(iso)
    const status = dot?.status ?? 'none'
    const isToday = iso === today
    const isSel = iso === selected

    cells.push(
      <button
        key={iso}
        type="button"
        onClick={() => onSelect(iso)}
        aria-pressed={isSel}
        aria-label={`${month}월 ${d}일${isToday ? ' 오늘' : ''} · ${STATUS_TEXT[status]}`}
        className={`flex aspect-square min-w-0 flex-col items-center justify-center gap-[3px] rounded-[10px] text-sm tabular-nums ${
          isToday ? 'bg-accent-soft font-bold text-accent' : ''
        } ${isSel ? 'outline outline-2 -outline-offset-2 outline-ink' : ''}`}
      >
        <span>{d}</span>
        <i aria-hidden="true" className={`block ${DOT_CLASS[status]}`} />
      </button>,
    )
  }

  for (let i = 1; i <= tail; i++) {
    cells.push(
      <div key={`n${i}`} aria-hidden="true" className="grid aspect-square place-items-center text-sm tabular-nums text-ink3 opacity-50">
        {i}
      </div>,
    )
  }

  return (
    <>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {DOW.map((d) => (
          <div key={d} className="py-1.5 text-[11px] text-ink3">
            {d}
          </div>
        ))}
        {cells}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-0.5" aria-hidden="true">
        {(['ok', 'over', 'low', 'plan'] as const).map((s) => (
          <span key={s} className="text-[11px] text-ink3">
            <i className={`mr-1 inline-block align-middle ${DOT_CLASS[s]}`} />
            {STATUS_TEXT[s]}
          </span>
        ))}
      </div>
    </>
  )
}
