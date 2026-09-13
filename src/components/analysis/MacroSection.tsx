'use client'

/**
 * 탄단지 비율 — **색만으로 말하지 않는다**(가이드 §4).
 *
 * 색각 이상에서 빨강/초록이 사라져도 읽히도록 한 줄에 **세 가지 단서**를 넣는다:
 * 색 점 · 기호(▼●▲) · 글자(`약간 낮음`/`적정`/`약간 높음`). 기호는 `aria-hidden` 이고
 * 줄 전체에 문장형 `aria-label` 을 건다.
 *
 * 판정(`verdict`)과 권장 범위(`KDRI_MACRO_RANGE`)는 **서버·계약에서 온다.** 화면이 다시
 * 판정하거나 `55–65%` 를 손으로 적으면 배지와 범례가 조용히 갈라진다.
 */
import MacroDonut from '@/components/charts/MacroDonut'
import { Card, EmptyBlock, Section, SectionHeader } from '@/components/common/ui'
import { KDRI_MACRO_RANGE, MACRO_VERDICT_LABEL, type AnalysisMacrosDto, type MacroVerdict } from '@/types/api'
import { VERDICT_CLASS, VERDICT_SYMBOL } from './analysisView'

type MacroKey = 'carb' | 'protein' | 'fat'

const ROWS: readonly { key: MacroKey; label: string; dot: string }[] = [
  { key: 'carb', label: '탄수화물', dot: 'bg-carb' },
  { key: 'protein', label: '단백질', dot: 'bg-protein' },
  { key: 'fat', label: '지방', dot: 'bg-fat' },
] as const

function ariaLine(label: string, pct: number, range: readonly [number, number], verdict: MacroVerdict) {
  return `${label} ${pct}퍼센트, 권장 ${range[0]}에서 ${range[1]}퍼센트, ${MACRO_VERDICT_LABEL[verdict]}`
}

export default function MacroSection({
  macros,
  days,
  meals,
  logCount,
}: {
  macros: AnalysisMacrosDto
  /** 기록이 있는 날 수 — 도넛 가운데 큰 글자 */
  days: number
  meals: number
  logCount: number
}) {
  // 기록은 있는데 탄단지가 전부 0 인 경우가 있다(칼로리만 적은 기록). 그때 `verdict` 는
  // 전부 `LOW` 로 오는데(0% 는 실제로 범위 아래다) 그걸 "부족"으로 보여 주면 **안 먹은
  // 기간이 식습관 문제처럼** 보인다 — 두 조건을 따로 가른다(서버 인계 메모 ⑧).
  const noMacros = macros.carbG + macros.proteinG + macros.fatG === 0
  const pct: Record<MacroKey, number> = {
    carb: macros.carbPct,
    protein: macros.proteinPct,
    fat: macros.fatPct,
  }

  return (
    <Section>
      <SectionHeader
        title="영양소 비율"
        right={
          <span className="flex-none text-[13px] text-ink3">
            {logCount === 0 ? '기록 없음' : `${days}일 합계 기준`}
          </span>
        }
      />
      {logCount === 0 ? (
        <EmptyBlock>영양소 비율은 기록이 있어야 나옵니다</EmptyBlock>
      ) : noMacros ? (
        <EmptyBlock>이 기간의 기록에는 탄·단·지 값이 없습니다 — 기록을 수정하면 채울 수 있어요</EmptyBlock>
      ) : (
        <Card>
          <div className="flex min-w-0 items-center gap-[18px]">
            <MacroDonut
              carbPct={macros.carbPct}
              proteinPct={macros.proteinPct}
              fatPct={macros.fatPct}
              days={days}
              meals={meals}
            />
            <ul className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]">
              {ROWS.map((row) => {
                const range = KDRI_MACRO_RANGE[row.key]
                const verdict = macros.verdict[row.key]
                return (
                  <li
                    key={row.key}
                    className="min-w-0"
                    aria-label={ariaLine(row.label, pct[row.key], range, verdict)}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <b className={`h-2.5 w-2.5 flex-none rounded-[3px] ${row.dot}`} aria-hidden="true" />
                      <span className="min-w-0 truncate">{row.label}</span>
                      <span className="ml-auto flex-none text-[15px] font-medium tabular-nums">
                        {pct[row.key]}%
                      </span>
                    </div>
                    <div aria-hidden="true" className="mt-0.5 text-[11px] text-ink3">
                      권장 {range[0]}–{range[1]}% ·{' '}
                      <span className={`font-semibold ${VERDICT_CLASS[verdict]}`}>
                        {VERDICT_SYMBOL[verdict]} {MACRO_VERDICT_LABEL[verdict]}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </Card>
      )}
    </Section>
  )
}
