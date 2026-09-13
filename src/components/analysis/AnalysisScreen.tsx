'use client'

/**
 * S12 분석 — 쌓인 기록을 돌아본다(설계안 §7-6 · 가이드 §1~§7).
 *
 * ── 이 화면의 한 줄 원칙 ────────────────────────────────────────────────
 * **모든 숫자는 `GET /api/analysis` 응답 하나에서 나온다.** 화면이 다시 더하지 않고,
 * 기간이 바뀌면 **전부 다시 받아 통째로 다시 그린다**(Leader 판단 ①②). 타일·막대·도넛·
 * 식재료·지출을 따로 부르면 기간을 바꿀 때 **일부만 갱신된 화면**이 생긴다 — Phase 4 에서
 * "요약 카운트만 바뀌고 배지는 그대로"로 겪은 그 병이다.
 *
 * 유일한 예외가 리포트고, 그건 **사용자가 눌러야 도는** 것이라 따로 부른다(§7-6-1).
 *
 * ── 기간은 하나의 출처에서 파생한다 ─────────────────────────────────────
 * `from`/`to` 를 따로 state 로 들면 칩과 날짜 칸이 어긋난다. 칩·직접입력 → `rangeOf` →
 * `clampRange`(스왑·미래·180일) → 조회, 한 방향이다.
 *
 * ── 응답·쪽 번호·시트를 **기간에 묶어 둔다** ────────────────────────────
 * 상태를 effect 로 비우는 대신 `periodKey` 를 함께 들고 **표시 직전에 대조**한다. 늦게
 * 도착한 이전 기간의 응답이 남거나, 기간을 바꿨는데 3쪽이 그대로 보이는 일이 구조적으로
 * 불가능해진다([[derived-state-not-incremental]] — 상태를 고치지 말고 파생시켜라).
 *
 * 앱/웹 분기는 **하나도 없다** — 네이티브 API 를 쓰는 자리가 없다.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import AppBar from '@/components/shell/AppBar'
import Toast, { useToast } from '@/components/common/Toast'
import { ErrorBlock, LoadingBlock, Section, SectionHeader } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { fmtNum, todayIso } from '@/components/common/format'
import DailyCalorieChart from '@/components/charts/DailyCalorieChart'
import type { AnalysisDto, AnalysisSpendingListDto } from '@/types/api'
import PeriodBar from './PeriodBar'
import StatTiles from './StatTiles'
import MacroSection from './MacroSection'
import NutrientReportSection from './NutrientReportSection'
import InventorySection from './InventorySection'
import SpendingSection from './SpendingSection'
import SpendingDetailSheet from './SpendingDetailSheet'
import { fetchAnalysis } from './analysisActions'
import {
  DEFAULT_PRESET,
  MAX_DAYS_MESSAGE,
  clampRange,
  dateOfCalories,
  fmtMd,
  isTodayDate,
  rangeOf,
  recordedDays,
  type Preset,
  type Range,
} from './analysisView'

/** 기간에 묶인 상태 — 키가 다르면 **없는 것으로 본다.** */
interface Keyed<T> {
  key: string
  value: T
}

export default function AnalysisScreen() {
  const router = useRouter()
  const today = todayIso()
  const { message, show } = useToast()

  const [preset, setPreset] = useState<Preset>(DEFAULT_PRESET)
  const [custom, setCustom] = useState<Range>(() => rangeOf(DEFAULT_PRESET, todayIso()))
  const [loaded, setLoaded] = useState<Keyed<AnalysisDto> | null>(null)
  const [failed, setFailed] = useState<Keyed<string> | null>(null)
  const [pageState, setPageState] = useState<Keyed<number>>({ key: '', value: 0 })
  const [sheet, setSheet] = useState<Keyed<AnalysisSpendingListDto> | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  const { from, to, clamped } = useMemo(
    () => clampRange(rangeOf(preset, today, custom), today),
    [preset, custom, today],
  )
  const periodKey = `${from}_${to}`
  // 실패는 **시도 단위**로 묶는다 — 기간 키로만 묶으면 `다시 시도` 로 성공해도 오류
  // 블록이 그대로 남아(키가 여전히 같다) 화면이 영영 복구되지 않는다.
  const attemptKey = `${periodKey}#${retryKey}`

  const data = loaded?.key === periodKey ? loaded.value : null
  const error = failed?.key === attemptKey ? failed.value : null
  const page = pageState.key === periodKey ? pageState.value : 0
  const sheetRow = sheet?.key === periodKey ? sheet.value : null

  // 180일에서 잘렸으면 알린다. 같은 구간에서 두 번 띄우지 않는다.
  const clampToldRef = useRef('')
  useEffect(() => {
    if (!clamped || clampToldRef.current === periodKey) return
    clampToldRef.current = periodKey
    show(MAX_DAYS_MESSAGE)
  }, [clamped, periodKey, show])

  /**
   * 경쟁 요청: 칩을 빠르게 연타하면 이전 요청이 나중에 도착해 **엉뚱한 기간의 숫자**가
   * 남는다 — 새 조회를 시작할 때 이전 것을 `abort()` 하고, 응답에도 기간 키를 붙인다.
   */
  useEffect(() => {
    const controller = new AbortController()
    const key = `${from}_${to}`
    const attempt = `${key}#${retryKey}`
    fetchAnalysis(from, to, { signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return
        setLoaded({ key, value })
      })
      .catch((e) => {
        if (isAbort(e)) return
        setFailed({ key: attempt, value: errorMessage(e) })
      })
    return () => controller.abort()
  }, [from, to, retryKey])

  const onPreset = (next: Preset) => {
    // `기간 지정` 으로 넘어갈 때 **지금 보고 있는 기간**을 칸에 채운다 — 빈 칸에서
    // 시작하면 사용자가 방금까지 보던 것과 다른 구간이 조회된다.
    if (next === 'custom') setCustom({ from, to })
    setPreset(next)
  }

  const calorie = data?.calorie
  const minDate = calorie ? dateOfCalories(calorie.daily, calorie.min) : null
  const minIsToday = calorie ? isTodayDate(calorie.daily, minDate) : false

  return (
    <>
      <AppBar title="분석" />
      <div className="min-w-0 px-4 pb-6">
        <PeriodBar
          preset={preset}
          custom={custom}
          range={{ from, to }}
          logCount={data?.logCount ?? null}
          onPreset={onPreset}
          onFrom={(iso) => setCustom((c) => ({ ...c, from: iso }))}
          onTo={(iso) => setCustom((c) => ({ ...c, to: iso }))}
        />

        {error !== null ? (
          <div className="mt-3">
            <ErrorBlock message={error} onRetry={() => setRetryKey((k) => k + 1)} />
          </div>
        ) : data === null || calorie === undefined ? (
          <LoadingBlock label="분석을 계산하는 중…" />
        ) : (
          <>
            <StatTiles calorie={calorie} logCount={data.logCount} />

            <Section>
              <SectionHeader
                title="일별 섭취 칼로리"
                right={
                  <span className="flex-none text-[13px] text-ink3">
                    {calorie.target === null
                      ? '권장 미설정'
                      : `점선 = 권장 ${fmtNum(calorie.target)}`}
                  </span>
                }
              />
              {/* 차트는 콘텐츠 칼럼의 **일반 블록 자식**이어야 한다 — flex/grid 안에 넣으면
                  넓은 SVG 가 페이지를 가로로 민다(가이드 §3-6). */}
              <DailyCalorieChart
                daily={calorie.daily}
                target={calorie.target}
                avg={calorie.avg}
                maxValue={calorie.max}
                minValue={calorie.min}
                onPickDate={(date) => {
                  show(`${fmtMd(date)} 기록으로 이동`)
                  router.push(`/calendar?date=${date}`)
                }}
              />
              {data.logCount === 0 ? (
                <p className="mt-1.5 text-[11px] text-ink3">이 기간에는 식사 기록이 없습니다</p>
              ) : minIsToday ? (
                <p className="mt-1.5 break-keep text-[11px] text-ink3">
                  오늘은 아직 끼니가 남아 있어 최저로 잡힐 수 있습니다.
                </p>
              ) : null}
            </Section>

            <MacroSection
              macros={data.macros}
              days={calorie.recordedDays}
              meals={data.logCount}
              logCount={data.logCount}
            />

            <NutrientReportSection from={from} to={to} logCount={data.logCount} onToast={show} />

            <InventorySection inv={data.inventory} />

            <SpendingSection
              spending={data.spending}
              from={from}
              to={to}
              page={page}
              onPage={(next) => setPageState({ key: periodKey, value: next })}
              onOpen={(row) => setSheet({ key: periodKey, value: row })}
            />
          </>
        )}
      </div>

      <Toast message={message} />
      <SpendingDetailSheet row={sheetRow} onClose={() => setSheet(null)} />
    </>
  )
}
