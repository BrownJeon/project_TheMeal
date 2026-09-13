'use client'

/**
 * 사용 · 폐기 이력 (데모 S6c).
 *
 * **날짜 그룹은 서버가 묶어 준다**(`HistoryDto.days`) — 화면이 다시 묶으면 자정 경계에서
 * 기기 시간대에 따라 그룹이 하루씩 갈라진다(서버는 KST 로 묶는다). 요약(사용·폐기·폐기율)도
 * 서버 값을 그대로 쓴다. 이 화면이 직접 세면 재고 목록과 숫자가 어긋난다
 * ([[derived-state-not-incremental]]).
 *
 * 폐기 행을 누르면 되돌리기 시트가 열린다. **이미 되돌린 행은 누를 수 없다** — 두 번
 * 되돌리면 재고가 두 배로 들어온다.
 */
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Toast, { useToast } from '@/components/common/Toast'
import { Card, EmptyBlock, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { todayIso } from '@/components/common/format'
import { goBackOr } from '@/components/common/navigation'
import ChipRow from '@/components/recipes/ChipRow'
import { fmtDayGroup } from './fridgeView'
import { fetchHistory } from './inventoryActions'
import EventRow from './EventRow'
import RevertSheet from './RevertSheet'
import {
  EVENT_LABEL,
  formatDiscardRate,
  type HistoryDto,
  type HistoryFilter,
  type HistoryPeriod,
  type InventoryEventDto,
} from '@/types/api'

const PERIODS: readonly { value: HistoryPeriod; label: string }[] = [
  { value: 'week', label: '이번 주' },
  { value: 'month', label: '이번 달' },
  { value: 'all', label: '전체' },
] as const

/** 낱말은 계약의 `EVENT_LABEL` 에서 읽는다 — 화면이 따로 적으면 서버와 갈라진다. */
const FILTERS: readonly { value: HistoryFilter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'consume', label: EVENT_LABEL.CONSUME },
  { value: 'discard', label: EVENT_LABEL.DISCARD },
  { value: 'add', label: EVENT_LABEL.ADD },
] as const

function SummaryCard({ summary }: { summary: HistoryDto['summary'] }) {
  return (
    <Card flat className="mt-3">
      <div className="flex min-w-0 items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs text-ink2">{EVENT_LABEL.CONSUME}</div>
          <div className="text-xl font-medium tabular-nums">
            {summary.consume}
            <small className="text-xs font-normal text-ink3">건</small>
          </div>
        </div>
        <div className="min-w-0">
          <div className="truncate text-xs text-ink2">{EVENT_LABEL.DISCARD}</div>
          <div className="text-xl font-medium tabular-nums">
            {summary.discard}
            <small className="text-xs font-normal text-ink3">건</small>
          </div>
        </div>
        <div className="min-w-0 text-right">
          <div className="truncate text-xs text-ink2">폐기율</div>
          {/* 문구는 **계약의 formatDiscardRate()** 가 만든다 — discardRate 는 0~1 비율이라
              화면이 그대로 찍으면 32% 가 0.32% 로 나간다(Leader 2026-09-12 보강).
              null 은 `-` 다. `0%` 로 쓰면 "안 버렸다"로 읽힌다. */}
          <div className="text-xl font-medium tabular-nums">
            {formatDiscardRate(summary.discardRate)}
          </div>
        </div>
      </div>
    </Card>
  )
}

export default function HistoryScreen() {
  const router = useRouter()
  const [period, setPeriod] = useState<HistoryPeriod>('week')
  const [filter, setFilter] = useState<HistoryFilter>('all')
  const [data, setData] = useState<HistoryDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reverting, setReverting] = useState<InventoryEventDto | null>(null)
  const { message, show } = useToast()
  const today = todayIso()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await fetchHistory(period, filter))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [period, filter])

  useEffect(() => {
    void load()
  }, [load])

  // 자동 폐기 배너나 분석 화면에서 바로 들어올 수 있다 — 뒤가 없으면 냉장고로 보낸다.
  // 판정은 `goBackOr` 한 곳에 모았다(피드백 2-5: 같은 코드가 세 화면에 복사돼 있었다).
  const goBack = () => goBackOr(router, '/fridge')

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">사용 · 폐기 이력</h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        <div className="flex flex-col gap-1.5">
          <ChipRow options={PERIODS} value={period} onChange={setPeriod} ariaLabel="기간" />
          <ChipRow options={FILTERS} value={filter} onChange={setFilter} ariaLabel="유형" />
        </div>

        {data ? <SummaryCard summary={data.summary} /> : null}

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <div className="mt-3">
            <ErrorBlock message={error} onRetry={() => void load()} />
          </div>
        ) : data && data.days.length ? (
          data.days.map((day) => (
            <div key={day.date}>
              <div className="mb-1.5 mt-4 text-[12.5px] font-medium text-ink2">
                {fmtDayGroup(day.date, today)}
              </div>
              <Card className="px-3.5 py-0.5">
                <div className="flex flex-col">
                  {day.events.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      onRevert={() => setReverting(event)}
                    />
                  ))}
                </div>
              </Card>
            </div>
          ))
        ) : (
          <div className="mt-3">
            <EmptyBlock>이 기간에는 기록이 없습니다</EmptyBlock>
          </div>
        )}

        <div className="mt-5 border-t border-line pt-4 text-[11px] leading-relaxed text-ink3">
          폐기 항목을 누르면 되돌릴 수 있습니다. 되돌린 기록은 목록에 <b>되돌림</b>으로 남고
          폐기율에서는 빠집니다. <b>자동</b> 배지는 유통기한이 지나 자동으로 폐기된
          항목입니다.
        </div>
      </div>

      <RevertSheet
        event={reverting}
        onClose={() => setReverting(null)}
        onDone={(msg) => {
          setReverting(null)
          show(msg)
          // 되돌린 행의 `되돌림` 배지와 폐기율은 **서버만 안다** — 응답이 재고만 주므로
          // 이력은 다시 받아 전량 그린다.
          void load()
        }}
      />
      <Toast message={message} />
    </>
  )
}
