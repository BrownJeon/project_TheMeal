'use client'

/**
 * S9b 계획표 — 날짜 × 끼니 (가이드 §5-2).
 *
 * ── 숫자 ────────────────────────────────────────────────────────────────────
 * 날짜 열 40px · 끼니 열 최소 90px · 간격 4px → 3열(아침·점심·저녁)은 **360px 에서도 가로
 * 스크롤이 없고**(40+3×90+4×4 = 326 ≤ 328), 간식까지 4열이면 세 폭 모두에서 생긴다(420px).
 * 그 사실을 숨기지 않고 오른쪽 페이드로 드러낸다 — 다만 **안 넘치면 페이드도 없다**
 * (넘치지 않는 줄의 페이드는 그것대로 "잘린 것"으로 보인다).
 *
 * ── 가로로 움직이는 것은 이 `<div>` **하나뿐**이다 ──────────────────────────
 * 페이지 본문은 절대 가로로 스크롤되지 않는다. 바깥으로 `-mx-4` 블리드를 주지 않는 이유:
 * 블리드를 주면 sticky 날짜 열이 좌우 패딩 위로 올라타 화면 가장자리에 붙는다.
 *
 * ── `<table>` 을 쓴다 ───────────────────────────────────────────────────────
 * 데모는 CSS 그리드(`.week`)지만 `border-spacing:4px` + 둥근 셀로 **보이는 결과는 같고**,
 * `<th scope>` 가 스크린리더에 "저녁, 9/10" 을 공짜로 준다. 평평한 그리드로는 ARIA 로
 * 복구할 자리가 없다(가이드 §8-⑦ — 모양 변화 없음).
 *
 * ── 누르는 것은 `<button>` 이고 **그 자체가 52px** 이다 ─────────────────────
 * 셀(`<td>`)이 52px 인 게 아니다 — 44px 은 행 높이가 아니라 눌리는 요소의 높이다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EmptyBlock } from '@/components/common/ui'
import { DOW, fmtNum, parseIso } from '@/components/common/format'
import { planCellOf, type PlanDay } from './recommendView'
import { SLOT_LABEL, type MealSlot } from '@/types/api'

const DATE_COL = 40
const SLOT_COL_MIN = 90
const CELL_GAP = 4

export default function PlanTable({
  dates,
  slots,
  days,
  today,
  onCell,
}: {
  dates: readonly string[]
  slots: readonly MealSlot[]
  days: readonly PlanDay[]
  today: string
  onCell: (date: string, slot: MealSlot) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState(false)

  const update = useCallback(() => {
    const el = wrapRef.current
    if (!el) return
    // 오른쪽에 **아직 볼 것이 남아 있을 때만** 페이드를 건다(끝까지 밀면 사라진다).
    const next = el.scrollWidth - el.clientWidth - el.scrollLeft > 1
    setFade((prev) => (prev === next ? prev : next))
  }, [])

  useLayoutEffect(update)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [update])

  if (slots.length === 0) {
    return (
      <div className="mt-2">
        <EmptyBlock>끼니를 한 개 이상 선택해 주세요</EmptyBlock>
      </div>
    )
  }

  const minWidth = DATE_COL + slots.length * SLOT_COL_MIN + (slots.length + 1) * CELL_GAP

  return (
    <div
      ref={wrapRef}
      onScroll={update}
      className="mt-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={
        fade
          ? {
              maskImage: 'linear-gradient(to right, #000 calc(100% - 24px), transparent)',
              WebkitMaskImage: 'linear-gradient(to right, #000 calc(100% - 24px), transparent)',
            }
          : undefined
      }
    >
      <table className="w-full border-separate border-spacing-1 text-[12px]" style={{ minWidth }}>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-ground" style={{ width: DATE_COL }}>
              <span className="sr-only">날짜</span>
            </th>
            {slots.map((slot) => (
              <th
                key={slot}
                scope="col"
                className="py-1 text-[12px] font-medium text-ink2"
                style={{ minWidth: SLOT_COL_MIN }}
              >
                {SLOT_LABEL[slot]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((date) => {
            const d = parseIso(date)
            const isToday = date === today
            return (
              <tr key={date}>
                {/* 배경이 투명하면 가로로 밀 때 밑의 셀이 비쳐 글자가 겹친다. */}
                <th
                  scope="row"
                  className={`sticky left-0 z-10 bg-ground text-center align-middle text-[12px] leading-tight ${
                    isToday ? 'font-bold text-accent' : 'font-medium text-ink2'
                  }`}
                  style={{ width: DATE_COL }}
                >
                  {DOW[d.getDay()]}
                  <br />
                  <span className={`text-[11px] ${isToday ? 'text-accent' : 'text-ink3'}`}>
                    {d.getDate()}
                  </span>
                </th>
                {slots.map((slot) => {
                  const cell = planCellOf(days, date, slot)
                  const name = cell?.name.trim() ?? ''
                  return (
                    <td key={slot} className="p-0 align-top">
                      <button
                        type="button"
                        onClick={() => onCell(date, slot)}
                        title={name || undefined}
                        aria-label={`${d.getMonth() + 1}월 ${d.getDate()}일 ${SLOT_LABEL[slot]} ${
                          name || '빈 칸'
                        }`}
                        className={`min-h-[52px] w-full rounded-lg px-1.5 py-1.5 text-left ${
                          isToday ? 'bg-accent-soft' : 'bg-surface2'
                        }`}
                      >
                        {name ? (
                          <>
                            <span className="line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
                            <span className="mt-0.5 block text-[11px] text-ink3 tabular-nums">
                              {cell?.calories === null || cell?.calories === undefined
                                ? '—'
                                : fmtNum(cell.calories)}
                            </span>
                          </>
                        ) : (
                          <span className="block text-center text-[15px] leading-[36px] text-ink3">
                            ＋
                          </span>
                        )}
                      </button>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
