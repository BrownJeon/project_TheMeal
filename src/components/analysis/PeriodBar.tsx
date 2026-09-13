'use client'

/**
 * 기간 칩 4개 + 기간 지정 날짜 2칸 + 기간 라벨 (데모 955~959행).
 *
 * ── `<input type="date">` 두 칸에 `min-w-0` 은 **필수**다 ───────────────────
 * flex 기본 `min-width:auto` 라 축소를 거부하고, 그게 페이지 전체를 뷰포트보다 넓게
 * 만들어 오른쪽을 잘라먹은 그 사고다([[mobile-viewport-checklist]]). 마크업은
 * `recommend/PlanRangeCard` 와 같은 관용구를 쓴다(주석까지 함께 옮겼다).
 *
 * 날짜는 **원래 값 그대로** 들고 있고, 스왑·미래 클램프·180일 상한은 조회 직전에
 * `clampRange` 가 한 곳에서 한다 — 사용자가 시작일을 고치는 도중에 칸이 서로 바뀌면
 * 무엇을 고치고 있었는지 놓친다.
 */
import ChipRow from '@/components/recipes/ChipRow'
import { Field } from '@/components/common/ui'
import { fmtNum, todayIso } from '@/components/common/format'
import { PERIOD_CHIPS, countDays, fmtMd, type Preset, type Range } from './analysisView'

const DATE_INPUT =
  'h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-[13.5px] outline-none focus:border-accent'

export default function PeriodBar({
  preset,
  custom,
  range,
  logCount,
  onPreset,
  onFrom,
  onTo,
}: {
  preset: Preset
  custom: Range
  /** 실제로 조회한 기간(정규화 후) — 라벨은 **조회한 것**을 말해야 한다 */
  range: Range
  /** 기간 내 기록 수. 아직 못 받았으면 null — `0건` 으로 쓰면 "없다"로 읽힌다 */
  logCount: number | null
  onPreset: (p: Preset) => void
  onFrom: (iso: string) => void
  onTo: (iso: string) => void
}) {
  const today = todayIso()
  return (
    <div className="min-w-0">
      <ChipRow options={PERIOD_CHIPS} value={preset} onChange={onPreset} ariaLabel="분석 기간" />

      {preset === 'custom' ? (
        <div className="mt-2.5 flex min-w-0 gap-2">
          <Field label="시작" htmlFor="an-from" className="flex-1">
            <input
              id="an-from"
              type="date"
              value={custom.from}
              max={today}
              onChange={(e) => onFrom(e.target.value)}
              className={DATE_INPUT}
            />
          </Field>
          <Field label="종료" htmlFor="an-to" className="flex-1">
            <input
              id="an-to"
              type="date"
              value={custom.to}
              max={today}
              onChange={(e) => onTo(e.target.value)}
              className={DATE_INPUT}
            />
          </Field>
        </div>
      ) : null}

      <p className="mt-2 min-w-0 text-[13px] text-ink2">
        {fmtMd(range.from)} – {fmtMd(range.to)} ·{' '}
        <b>{countDays(range.from, range.to)}일</b>
        {logCount === null ? null : <> · 기록 {fmtNum(logCount)}건</>}
      </p>
    </div>
  )
}
