'use client'

/**
 * 홈(오늘) — 데모 S1.
 *
 * **화면에서 합계를 다시 더하지 않는다.** `GET /api/meals?date=` 가 돌려주는
 * `eaten`·`remaining`·`target` 을 그대로 쓴다. 달력도 같은 응답을 쓰므로 같은 날은
 * 어느 화면에서 봐도 같은 숫자다(데모에서 홈 910 / 달력 1,240 으로 어긋났던 원인).
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import AppBar from '@/components/shell/AppBar'
import DaySummaryCard from './DaySummaryCard'
import TodayPlanList from './TodayPlanList'
import RecentRecipesRail from './RecentRecipesRail'
import ExpiringSoon from './ExpiringSoon'
import Toast, { useToast } from '@/components/common/Toast'
import { apiGet, errorMessage } from '@/components/common/api'
import { buildSlotGroups, type SlotRow } from '@/components/common/dayRows'
import { setRowEaten } from '@/components/common/mealActions'
import { fmtMonthDay, fmtNum, todayIso } from '@/components/common/format'
import { ErrorBlock, LoadingBlock, Section, SectionHeader } from '@/components/common/ui'
import type { DaySummaryDto } from '@/types/api'

/** 데모 S1 의 기본 장수(452·479행). 조건 화면에서 바꿀 수 있으니 문구도 그 값에 맞춘다. */
const CTA_CARD_COUNT = 3

/** 데모 452행의 ✨ — 조건부터 고르지 않고 추천 허브로 바로 가는 길. */
function StarIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.8 4.6L18.5 9l-3.7 3.2 1 4.8L12 14.6 8.2 17l1-4.8L5.5 9l4.7-1.4z" />
    </svg>
  )
}

export default function HomeScreen() {
  // 날짜는 마운트 후에 정한다 — 서버 렌더 시각과 브라우저 시각이 다르면 하이드레이션이
  // 어긋나고, 자정 전후에는 하루가 밀려 보인다.
  const [date, setDate] = useState<string | null>(null)
  const [day, setDay] = useState<DaySummaryDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const { message, show } = useToast()

  useEffect(() => setDate(todayIso()), [])

  const load = useCallback(async (d: string, silent = false) => {
    if (!silent) setLoading(true)
    try {
      setDay(await apiGet<DaySummaryDto>(`/api/meals?date=${d}`))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (date) void load(date)
  }, [date, load])

  async function onToggle(row: SlotRow) {
    if (!date) return
    setPendingKey(row.key)
    try {
      // 변경 응답에 그날 요약이 실려 온다 — 그걸 그대로 그린다(다시 조회하지 않고,
      // 화면에서 더하지도 않는다). 혹시 못 받으면 그때만 다시 조회한다.
      const next = await setRowEaten(row, !row.eaten)
      if (next) setDay(next)
      else await load(date, true)
      show(
        row.eaten
          ? row.plan
            ? `'${row.name}' 기록을 해제했어요 · 계획만 남습니다`
            : `'${row.name}' 기록을 지웠습니다`
          : `'${row.name}' 먹은 것으로 기록했어요`,
      )
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setPendingKey(null)
    }
  }

  return (
    <>
      <AppBar
        title="오늘"
        subtitle={date ? fmtMonthDay(date) : undefined}
        right={
          <Link
            href="/recommend"
            aria-label="추천"
            title="추천"
            className="grid h-11 w-11 flex-none place-items-center rounded-full text-ink2"
          >
            <StarIcon />
          </Link>
        }
      />
      <div className="min-w-0 px-4 pb-8">
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => date && void load(date)} />
        ) : day ? (
          <>
            <DaySummaryCard day={day} />

            <Section>
              <SectionHeader title="오늘 식단 계획" href="/calendar" hrefLabel="달력" />
              <TodayPlanList
                groups={buildSlotGroups(day)}
                pendingKey={pendingKey}
                onToggle={onToggle}
              />
              {day.plannedCalories > 0 ? (
                <div className="mt-2 text-[11px] text-ink3">
                  아직 먹지 않은 계획 {fmtNum(day.plannedCalories)} kcal — 머리말 합계에는 들어가지
                  않습니다.
                </div>
              ) : null}
            </Section>

            {/* 순서는 데모 S1 그대로다 — 계획 → 임박 → CTA → 최근 레시피.
                CTA 를 최근 레시피 아래로 내리면 접히는 선(≈780px) 밖으로 밀려, 홈을 열어도
                오늘 무엇을 먹을지 정하는 입구가 안 보인다. */}
            <ExpiringSoon />

            {/* 데모 479행의 그 버튼(56px). `Btn` 이 아니라 `Link` 인 이유: 화면 이동이라
                뒤로가기·새 탭·길게 눌러 복사가 전부 브라우저 기본 동작으로 동작해야 한다. */}
            <Link
              href="/recommend/today"
              className="mt-[18px] flex h-14 w-full min-w-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-[16px] font-semibold text-on-accent"
            >
              <span className="flex-none">오늘 뭐먹지?</span>
              <span className="min-w-0 truncate text-[15px] font-light opacity-85">
                — 카드 {CTA_CARD_COUNT}장 추천받기
              </span>
            </Link>

            <RecentRecipesRail />
          </>
        ) : null}
      </div>
      <Toast message={message} />
    </>
  )
}
