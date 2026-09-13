'use client'

/**
 * 장보기 지출 (§7-6-2 · 데모 1341~1371행 · 가이드 §7).
 *
 * ── **합계·건수를 다시 계산하지 않는다** ────────────────────────────────
 * `spending.total`·`spending.count` 는 **기간 전체** 기준으로 서버가 준 값이다. 보이는
 * 줄만 더하면 쪽을 넘길 때마다 기간 지출이 달라 보인다.
 *
 * ── 쪽 번호는 상태가 아니라 **파생값** ──────────────────────────────────
 * 기간이 좁아져 쪽수가 줄면 `pageView` 가 표시 직전에 당긴다. `useEffect` 로 고치면 빈
 * 화면이 한 프레임 보인다([[derived-state-not-incremental]]).
 *
 * 줄 자체가 `<button>` 이다 — 안에 `›` 버튼을 또 넣지 않는다(중첩 인터랙티브 금지).
 */
import { useRef } from 'react'
import { EmptyBlock, Card, SectionHeader } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import type { AnalysisSpendingDto, AnalysisSpendingListDto } from '@/types/api'
import { fmtMd, pageView } from './analysisView'

export default function SpendingSection({
  spending,
  from,
  to,
  page,
  onPage,
  onOpen,
}: {
  spending: AnalysisSpendingDto
  from: string
  to: string
  page: number
  onPage: (next: number) => void
  onOpen: (row: AnalysisSpendingListDto) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const rows = spending.lists
  const view = pageView(rows.length, page)
  const shown = rows.slice(view.start, view.end)

  const move = (delta: number) => {
    onPage(view.page + delta)
    // 스크롤을 새로 만들지 않고 **현재 위치만 살짝** 맞춘다(데모 1398행).
    listRef.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <section className="mt-[18px] min-w-0">
      <SectionHeader
        title="장보기 지출"
        right={<span className="flex-none text-[13px] text-ink3">완료 {spending.count}건</span>}
      />
      <Card>
        <div className="flex min-w-0 items-end justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] text-ink2">
            {fmtMd(from)} – {fmtMd(to)} 합계
          </span>
          <span className="flex-none text-2xl font-medium tabular-nums">
            {fmtNum(spending.total)}
            <small className="ml-0.5 text-[13px] font-normal text-ink3">원</small>
          </span>
        </div>

        <div ref={listRef} className="mt-1.5 min-w-0">
          {rows.length === 0 ? (
            <EmptyBlock>이 기간에는 장보기 내역이 없습니다</EmptyBlock>
          ) : (
            shown.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => onOpen(row)}
                className="flex min-h-[56px] w-full min-w-0 items-center gap-2 border-b border-line text-left last:border-b-0"
              >
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {fmtMd(row.date)} {row.title ?? '장보기'}{' '}
                  <span className="text-xs text-ink3">· {row.itemCount}개</span>
                </span>
                <span className="flex-none text-[13.5px] tabular-nums">{fmtNum(row.total)}</span>
                <span aria-hidden="true" className="flex-none text-ink3">
                  ›
                </span>
              </button>
            ))
          )}
        </div>

        {view.showNav ? (
          <nav className="mt-2.5 flex min-w-0 items-center justify-between gap-2">
            {/* `pointer-events:none` 을 쓰지 않는다 — 진짜 `disabled` 면 충분하고,
                포인터를 죽이면 포커스·스크린리더 동작이 함께 죽는다. */}
            <button
              type="button"
              onClick={() => move(-1)}
              disabled={view.page <= 0}
              aria-label="이전 목록"
              className="h-11 flex-none rounded-full border border-line px-3.5 text-[13px] disabled:opacity-40"
            >
              ‹ 이전
            </button>
            <span className="min-w-0 truncate text-[13px] text-ink3 tabular-nums">{view.label}</span>
            <button
              type="button"
              onClick={() => move(1)}
              disabled={view.page >= view.pages - 1}
              aria-label="다음 목록"
              className="h-11 flex-none rounded-full border border-line px-3.5 text-[13px] disabled:opacity-40"
            >
              다음 ›
            </button>
          </nav>
        ) : null}
      </Card>

      <p className="mt-2 min-w-0 break-keep text-[11px] leading-relaxed text-ink3">
        장보기를 완료하면 그 목록이 구매 내역으로 저장되고 여기에 쌓입니다. 줄을 누르면 산
        품목과 금액을 볼 수 있습니다.
      </p>
    </section>
  )
}
