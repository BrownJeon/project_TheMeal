'use client'

/**
 * 달력 — 데모 S10.
 *
 * 월 그리드의 점과 일 상세는 **모두 `MealLog` 에서 파생**된다(설계안 §7-5). 화면은
 * 저장된 집계를 들고 있지 않고, 무엇이든 바뀌면 **하루치와 그 달 점을 다시 받아** 그린다.
 * 증분 갱신하면 되돌리는 경로를 빠뜨린다(`derived-state-not-incremental`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import AppBar from '@/components/shell/AppBar'
import MonthGrid from './MonthGrid'
import DayDetail from './DayDetail'
import MealLogSheet, { type SheetTarget } from './MealLogSheet'
import MealFollowUpSheets from './MealFollowUpSheets'
import { beginFlow, slotByHour, type Flow } from './mealFlow'
import Toast, { useToast } from '@/components/common/Toast'
import { apiGet, errorMessage } from '@/components/common/api'
import { buildSlotGroups, type SlotRow } from '@/components/common/dayRows'
import { useEatenToggle } from '@/components/common/useEatenToggle'
import { deleteLog } from '@/components/common/mealActions'
import {
  fmtMonthDay,
  fmtNum,
  fmtYearMonth,
  isoOf,
  monthRange,
  parseIso,
  todayIso,
} from '@/components/common/format'
import MacroTargetBars from '@/components/nutrition/MacroTargetBars'
import { Badge, Card, ErrorBlock, LoadingBlock, Section, SectionHeader } from '@/components/common/ui'
import type { DayDotDto, DaySummaryDto } from '@/types/api'

const STATUS_BADGE: Record<DayDotDto['status'], { tone: 'good' | 'warn' | 'neutral'; text: string }> = {
  ok: { tone: 'good', text: '적정' },
  over: { tone: 'warn', text: '초과' },
  low: { tone: 'neutral', text: '부족' },
  plan: { tone: 'neutral', text: '계획만' },
  none: { tone: 'neutral', text: '기록 없음' },
}

/** `YYYY-MM-DD` 이면서 **실제로 있는 날짜**인가. 주소로 들어온 값은 아무것도 믿지 않는다. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isValidIso = (value: string): boolean =>
  ISO_DATE.test(value) && isoOf(parseIso(value)) === value

export default function CalendarScreen() {
  const [today, setToday] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [cursor, setCursor] = useState<{ year: number; month: number } | null>(null)

  const [dots, setDots] = useState<DayDotDto[]>([])
  const [day, setDay] = useState<DaySummaryDto | null>(null)
  const [dayLoading, setDayLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetTarget | null>(null)
  /**
   * 레시피로 기록한 뒤 이어지는 시트(평가 → 재료 차감 제안). **값 하나로 관리**한다 —
   * 시트마다 열림 플래그를 두면 닫기·열기 순서가 어긋나는 순간 두 개가 겹쳐 보인다.
   */
  const [flow, setFlow] = useState<Flow>(null)
  const { message, show } = useToast()

  /**
   * `?date=` 로 온 **그날**을 연다 (분석의 일별 막대 → `/calendar?date=2026-09-05`).
   *
   * 없으면 오늘이다. Phase 5 에서 추천 허브의 `/recipes?filter=fav` 가 **링크는 맞는데
   * 화면이 주소를 안 읽어** 조용히 망가져 있었다 — 같은 결함을 반복하지 않는다.
   *
   * `useSearchParams()` 를 쓰지 않는 이유는 `RecipesScreen` 과 같다: 이 페이지는 정적으로
   * 프리렌더되는데 그 훅을 쓰면 Suspense 경계를 요구하거나 페이지가 통째로 동적이 된다.
   *
   * **형식이 맞는 날짜만 받는다.** `isoOf(parseIso(x)) === x` 로 왕복을 확인하면 `2026-02-31`
   * 처럼 형식만 맞고 존재하지 않는 날짜도 걸러진다(`parseIso` 가 3월 3일로 넘겨 버린다).
   */
  useEffect(() => {
    const t = todayIso()
    const wanted = new URLSearchParams(window.location.search).get('date')
    const initial = wanted !== null && isValidIso(wanted) ? wanted : t
    const d = parseIso(initial)
    setToday(t)
    setSelected(initial)
    setCursor({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }, [])

  const loadDots = useCallback(async (year: number, month: number) => {
    const { from, to } = monthRange(year, month)
    try {
      setDots(await apiGet<DayDotDto[]>(`/api/meals?from=${from}&to=${to}`))
    } catch (e) {
      // 점이 없어도 상세는 보여야 한다 — 오류는 상세 쪽 영역에만 싣는다.
      setError(errorMessage(e))
    }
  }, [])

  const loadDay = useCallback(async (iso: string, silent = false) => {
    if (!silent) setDayLoading(true)
    try {
      setDay(await apiGet<DaySummaryDto>(`/api/meals?date=${iso}`))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setDayLoading(false)
    }
  }, [])

  useEffect(() => {
    if (cursor) void loadDots(cursor.year, cursor.month)
  }, [cursor, loadDots])

  useEffect(() => {
    if (selected) void loadDay(selected)
  }, [selected, loadDay])

  const dotMap = useMemo(() => new Map(dots.map((d) => [d.date, d])), [dots])

  const refresh = useCallback(async () => {
    if (!selected || !cursor) return
    await Promise.all([loadDay(selected, true), loadDots(cursor.year, cursor.month)])
  }, [selected, cursor, loadDay, loadDots])

  // 먹음 토글은 **홈과 공유하는 훅**이 처리한다 — 계획이 없는 기록을 끄는 것은 삭제라
  // 두 번 묻는다(사용자 보고 2026-09-13). 훅 머리말에 재현과 근거가 있다.
  const [deletingKey, setDeletingKey] = useState<string | null>(null)
  const { toggle: onToggle, pendingKey } = useEatenToggle({
    onDay: setDay,
    onReload: refresh,
    show,
  })

  /**
   * 계획 없는 기록의 `✕`. **체크 해제가 아니라 삭제다** — `ConfirmButton` 이 이미 두 번
   * 물었으므로 여기서 또 묻지 않는다.
   *
   * `DELETE /api/meals/:id` 는 그날 요약을 돌려주지 않으므로(계약상 `DayMutationDto`)
   * 하루치를 다시 받는다. 월 그리드의 점도 함께 — 점만 옛 상태로 남으면 같은 날이
   * 달력 위아래에서 다르게 보인다.
   */
  async function onDelete(row: SlotRow) {
    if (!row.log) return
    setDeletingKey(row.key)
    try {
      await deleteLog(row.log.id)
      await refresh()
      show(`'${row.name}' 기록을 지웠습니다`)
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setDeletingKey(null)
    }
  }

  function openRow(row: SlotRow) {
    if (!selected) return
    if (row.log) {
      setSheet({ kind: 'edit', date: selected, log: row.log })
      return
    }
    if (row.plan) setSheet({ kind: 'fromPlan', date: selected, slot: row.slot, plan: row.plan })
  }

  /**
   * 달을 옮기면 **선택도 그 달로 데려간다** — 선택이 지난달에 남아 있으면 아래 상세가
   * 그리드에 보이지도 않는 날을 가리키고, 그 날의 점 상태도 이 달 조회에 없어 배지가
   * '기록 없음' 으로 떨어진다. 오늘이 든 달이면 오늘, 아니면 1일.
   */
  function moveMonth(delta: number) {
    if (!cursor) return
    const d = new Date(cursor.year, cursor.month - 1 + delta, 1)
    const year = d.getFullYear()
    const month = d.getMonth() + 1
    setCursor({ year, month })
    const { from } = monthRange(year, month)
    const t = today ?? from
    setSelected(t.startsWith(from.slice(0, 7)) ? t : from)
  }

  const status = selected ? (dotMap.get(selected)?.status ?? 'none') : 'none'
  const badge = STATUS_BADGE[status]

  return (
    <>
      <AppBar
        title={cursor ? fmtYearMonth(cursor.year, cursor.month) : '달력'}
        right={
          <div className="flex flex-none items-center">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="이전 달"
              className="grid h-11 w-10 place-items-center rounded-full text-lg text-ink2"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="다음 달"
              className="grid h-11 w-10 place-items-center rounded-full text-lg text-ink2"
            >
              ›
            </button>
          </div>
        }
      />

      <div className="min-w-0 px-4 pb-24">
        {cursor && selected && today ? (
          <MonthGrid
            year={cursor.year}
            month={cursor.month}
            dots={dotMap}
            selected={selected}
            today={today}
            onSelect={setSelected}
          />
        ) : (
          <LoadingBlock />
        )}

        <Section>
          <SectionHeader
            title={
              <>
                {selected ? fmtMonthDay(selected) : '—'}
                {day ? (
                  <span className="ml-1.5 text-[13px] font-normal tabular-nums text-ink3">
                    {fmtNum(day.eaten.calories)} /{' '}
                    {day.target.target > 0 ? fmtNum(day.target.target) : '—'} kcal
                  </span>
                ) : null}
              </>
            }
            right={<Badge tone={badge.tone}>{badge.text}</Badge>}
          />
          {dayLoading ? (
            <LoadingBlock />
          ) : error ? (
            <ErrorBlock message={error} onRetry={() => selected && void loadDay(selected)} />
          ) : day ? (
            <>
              {/**
               * 탄단지 목표 대비 (task-017, 시안 A). **식단을 등록·수정하면 `refresh()` 가
               * 하루치를 다시 받아 이 카드도 바로 다시 계산된다** — 저장된 집계가 없으므로
               * 되돌리는 경로를 빠뜨릴 곳이 없다([[derived-state-not-incremental]]).
               */}
              <Card className="mb-2">
                <div className="mb-2.5 text-[11px] text-ink3">탄단지</div>
                <MacroTargetBars target={day.target} actual={day.eaten} />
              </Card>
              <DayDetail
                groups={buildSlotGroups(day)}
                pendingKey={pendingKey ?? deletingKey}
                onToggle={onToggle}
                onDelete={onDelete}
                onOpenRow={openRow}
                onAddToSlot={(slot) => selected && setSheet({ kind: 'create', date: selected, slot })}
              />
              <div className="mt-2 text-[11px] text-ink3">
                줄을 누르면 <b className="font-semibold">수정</b>할 수 있습니다. 체크박스는 먹음
                여부만 바꾸고, <b className="font-semibold">삭제</b>는 두 번 눌러야 지워집니다.
              </div>
            </>
          ) : null}
        </Section>
      </div>

      <button
        type="button"
        onClick={() => selected && setSheet({ kind: 'create', date: selected, slot: slotByHour() })}
        aria-label="기록 추가"
        className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-3xl leading-none text-on-accent shadow-lg"
        style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
      >
        +
      </button>

      <MealLogSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSaved={(msg) => {
          setSheet(null)
          show(msg)
          void refresh()
        }}
        onRecipeSaved={(targets, msg) => {
          setSheet(null)
          show(msg)
          void refresh()
          // 하나도 저장되지 않았으면 `beginFlow` 가 null 을 준다 — 빈 평가 시트가 뜨지 않는다.
          setFlow(beginFlow(targets))
        }}
      />
      <MealFollowUpSheets
        flow={flow}
        onFlow={setFlow}
        onToast={show}
        onChanged={() => void refresh()}
      />
      <Toast message={message} />
    </>
  )
}
