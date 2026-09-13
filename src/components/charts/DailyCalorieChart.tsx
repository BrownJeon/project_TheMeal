'use client'

/**
 * 일별 섭취 칼로리 막대 (데모 1224~1245행 · 가이드 §3).
 *
 * ── 넓은 SVG 가 **페이지를 가로로 밀지 못하게** 세 겹으로 막는다(§3-6) ─────
 *  ① 스크롤 컨테이너는 콘텐츠 칼럼의 **일반 블록 자식**이다 — flex/grid item 이 아니다.
 *     블록 박스의 폭은 부모가 정하고 내용이 넓어도 늘어나지 않는다.
 *     **이 차트를 flex/grid 안에 넣지 마라.** 넣어야 하면 그 자리에 `min-w-0` 을 건다.
 *  ② 스크롤 컨테이너 자신에게 `max-w-full` — 부모의 `min-w-0`·`overflow-hidden` 만으로는
 *     자식이 안 눌린다(Phase 2 에서 제목 `<span>` 이 1,101px 로 부푼 그 사고).
 *  ③ SVG 에 `max-w-none w-auto` — 전역 `svg{max-width:100%}` 가 걸리면 SVG 가 컨테이너에
 *     맞춰 **찌그러져** 하루 폭 20px 규칙이 무의미해진다(데모 CSS 303행과 같은 일).
 *
 * 좌표 계산은 전부 `barLayout.ts`(순수)에 있다 — 눈으로 검증할 수 없는 종류라 테스트로
 * 고정했다. 여기서는 **그리기와 실측**만 한다.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { fmtNum } from '@/components/common/format'
import type { AnalysisDailyDto } from '@/types/api'
import { fmtMd } from '@/components/analysis/analysisView'
import {
  BASE_Y,
  H,
  L,
  R,
  T,
  PLOT_H,
  axisMax,
  barGeometry,
  chartWidth,
  columnGeometry,
  dayWidth,
  gridLabel,
  gridLines,
  isOverflowing,
  labelEvery,
  showsLabel,
  yOf,
} from './barLayout'

export default function DailyCalorieChart({
  daily,
  target,
  avg,
  maxValue,
  minValue,
  onPickDate,
}: {
  daily: readonly AnalysisDailyDto[]
  /** 권장 칼로리. `null`(프로필 미완성)이면 **점선을 그리지 않는다** — 숫자를 지어내지 않는다 */
  target: number | null
  avg: number
  /** 서버가 준 최고·최저(기록 있는 날 기준). 그 날 막대 위에 값 라벨을 붙인다 */
  maxValue: number
  minValue: number
  onPickDate: (date: string) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [cw, setCw] = useState(0)

  // 폭은 **실측**한다 — 카드 패딩·스크롤바 유무가 폭을 바꾸므로 계산으로 넣으면 어긋난다.
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => setCw(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const n = daily.length
  const per = dayWidth(cw, n)
  const width = chartWidth(cw, per, n)
  const overflow = cw > 0 && isOverflowing(width, cw)

  // **오른쪽 끝에서 열린다.** `useEffect` 면 페인트 뒤에 옮겨져 왼쪽 끝이 한 프레임 보인다.
  // 의존성은 **기간(칸 수)과 폭뿐**이다 — 매 렌더마다 돌리면 사용자가 민 위치가 리포트
  // 갱신·토스트 때마다 오른쪽으로 튕겨 돌아간다.
  const firstDate = daily[0]?.date ?? ''
  const lastDate = daily[n - 1]?.date ?? ''
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    el.scrollLeft = el.scrollWidth
  }, [firstDate, lastDate, cw])

  const max = axisMax(target, daily.map((d) => d.calories))
  const every = labelEvery(n)
  const summary =
    `${fmtMd(firstDate || '')}부터 ${fmtMd(lastDate || '')}까지 일별 섭취 칼로리.` +
    ` 평균 ${fmtNum(avg)}kcal` +
    (target === null ? ', 권장 미설정' : `, 권장 ${fmtNum(target)}kcal`)

  return (
    <>
      <div className="min-w-0 rounded-[14px] border border-line bg-surface px-1.5 pt-2.5 pb-1">
        <div
          ref={wrapRef}
          className="max-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {cw === 0 ? (
            // 실측 전에는 그리지 않는다(찌그러진 한 프레임 방지). 높이는 잡아 둬 레이아웃이 튀지 않게.
            <div style={{ height: H }} />
          ) : (
            <svg
              width={width}
              height={H}
              viewBox={`0 0 ${width} ${H}`}
              className="block h-auto w-auto max-w-none"
              role="img"
              aria-label={summary}
            >
              {gridLines(max).map((v) => (
                <g key={v}>
                  <line
                    x1={L}
                    x2={width - R}
                    y1={yOf(v, max)}
                    y2={yOf(v, max)}
                    stroke="var(--line)"
                    strokeWidth={1}
                  />
                  <text
                    x={L - 6}
                    y={yOf(v, max) + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--ink3)"
                  >
                    {gridLabel(v)}
                  </text>
                </g>
              ))}

              {target === null ? null : (
                <line
                  x1={L}
                  x2={width - R}
                  y1={yOf(target, max)}
                  y2={yOf(target, max)}
                  stroke="var(--ink2)"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              )}

              {daily.map((d, i) => {
                const bar = barGeometry(i, per)
                const top = yOf(d.calories, max)
                const height = Math.max(0, BASE_Y - top)
                const dim = d.today || d.calories === 0
                const showValue =
                  d.calories > 0 && (d.calories === maxValue || d.calories === minValue)
                return (
                  <g key={d.date}>
                    <rect
                      x={bar.x}
                      y={top}
                      width={bar.width}
                      height={height}
                      rx={3}
                      fill={dim ? 'var(--ink3)' : 'var(--accent)'}
                      opacity={dim ? 0.35 : 0.85}
                    />
                    {showValue ? (
                      <text
                        x={bar.x + bar.width / 2}
                        y={top - 5}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill="var(--ink2)"
                      >
                        {fmtNum(d.calories)}
                      </text>
                    ) : null}
                    {showsLabel(i, n, every) ? (
                      <text
                        x={bar.x + bar.width / 2}
                        y={H - 8}
                        textAnchor="middle"
                        fontSize={11}
                        fill="var(--ink3)"
                      >
                        {fmtMd(d.date)}
                      </text>
                    ) : null}
                  </g>
                )
              })}

              {/*
                터치 타겟은 **열 전체**(폭 per × 높이 150)다. 하루 폭이 20px 까지 줄 수 있어
                44px 폭을 만들 방법이 없으므로(설계안이 20~46px 로 고정) 높이를 다 써서 면적을
                확보한다 — **알려진 예외**(가이드 §16).
                `aria-hidden` 인 이유: 막대 30개를 탭 순서에 넣으면 키보드 사용자가 차트를
                빠져나오지 못한다. 같은 날짜는 달력 탭에서 그대로 도달할 수 있으므로 이 지름길만
                포인터 전용으로 둔다.
              */}
              <g aria-hidden="true">
                {daily.map((d, i) => {
                  const col = columnGeometry(i, per)
                  return (
                    <rect
                      key={d.date}
                      x={col.x}
                      y={T}
                      width={col.width}
                      height={PLOT_H}
                      fill="transparent"
                      className="cursor-pointer"
                      onClick={() => onPickDate(d.date)}
                    >
                      <title>
                        {fmtMd(d.date)} · {fmtNum(d.calories)} kcal{d.today ? ' · 진행 중' : ''}
                      </title>
                    </rect>
                  )
                })}
              </g>
            </svg>
          )}
        </div>
      </div>
      {overflow ? (
        <p className="mt-1.5 text-[11px] text-ink3">← 옆으로 밀어서 지난 날짜를 볼 수 있습니다</p>
      ) : null}
    </>
  )
}
