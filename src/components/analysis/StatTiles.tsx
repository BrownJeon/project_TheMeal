'use client'

/**
 * 칼로리 통계 타일 4개 (데모 1216~1222행 · 가이드 §6-1).
 *
 * **큰 숫자는 서버 값을 그대로 쓴다**(`avg`·`max`·`min`·`achievePct`). 화면이 다시 더하면
 * 막대·도넛과 조용히 갈라진다([[derived-state-not-incremental]]).
 *
 * ⚠️ 부제 셋(`권장 달성일`·최고/최저 **날짜**)은 계약에 없어 `daily[]` 에서 파생한다
 * (designer 가 §15-② 로 요청했지만 `AnalysisCalorieDto` 에 들어가지 않았다). 판정 기준
 * (0.8~1.1배)이 화면에 박히는 것이 그 대가다 → `analysisView.achieveCounts` 참고.
 *
 * **기록 0건이면 값은 `—`**. `0` 으로 쓰면 "0kcal 먹었다"로 읽힌다.
 */
import { fmtNum } from '@/components/common/format'
import type { AnalysisCalorieDto } from '@/types/api'
import { achieveCounts, dateOfCalories, fmtMdDow, isTodayDate } from './analysisView'

function Tile({
  label,
  value,
  unit,
  sub,
  subClassName = '',
}: {
  label: string
  value: string
  unit?: string
  sub: string
  subClassName?: string
}) {
  return (
    <div className="min-w-0 rounded-xl bg-surface2 px-3.5 py-3">
      <div className="truncate text-xs text-ink2">{label}</div>
      <div className="mt-0.5 text-[26px] font-medium leading-[1.15] tabular-nums">
        {value}
        {unit ? <small className="ml-0.5 text-[13px] font-normal text-ink3">{unit}</small> : null}
      </div>
      <div className={`mt-0.5 truncate text-[11.5px] text-ink3 ${subClassName}`}>{sub}</div>
    </div>
  )
}

export default function StatTiles({
  calorie,
  logCount,
}: {
  calorie: AnalysisCalorieDto
  logCount: number
}) {
  const has = logCount > 0
  // **달성일·기록일 수는 서버 값을 그대로 쓴다**(`achieveDays`·`recordedDays`).
  // 같은 숫자를 화면이 또 세면 기준이 바뀔 때 한쪽만 고쳐진다 — 탄단지 KDRI 판정을
  // 서버에 둔 것과 같은 이유다. 화면이 계산하는 것은 서버가 주지 않는 `over`/`low` 뿐이다.
  const recorded = calorie.recordedDays
  const ok = calorie.achieveDays ?? 0
  const { over, low } = achieveCounts(calorie.daily, calorie.target)
  const maxDate = dateOfCalories(calorie.daily, calorie.max)
  const minDate = dateOfCalories(calorie.daily, calorie.min)

  const avgSub =
    calorie.target === null || calorie.achievePct === null
      ? '권장 미설정'
      : `권장 ${fmtNum(calorie.target)}의 ${calorie.achievePct}%`

  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <Tile
        label="일 평균 섭취"
        value={has ? fmtNum(calorie.avg) : '—'}
        unit={has ? 'kcal' : undefined}
        sub={has ? avgSub : '기록 없음'}
      />
      <Tile
        label="권장 달성일"
        value={has && calorie.target !== null ? String(ok) : '—'}
        unit={has && calorie.target !== null ? `/ ${recorded}일` : undefined}
        sub={
          !has
            ? '기록 없음'
            : calorie.target === null
              ? '권장 미설정'
              : `초과 ${over} · 부족 ${low}`
        }
      />
      <Tile
        label="최고"
        value={has ? fmtNum(calorie.max) : '—'}
        unit={has ? 'kcal' : undefined}
        sub={maxDate ? fmtMdDow(maxDate) : '기록 없음'}
      />
      <Tile
        label="최저"
        value={has ? fmtNum(calorie.min) : '—'}
        unit={has ? 'kcal' : undefined}
        sub={
          minDate
            ? `${fmtMdDow(minDate)}${isTodayDate(calorie.daily, minDate) ? ' · 진행 중' : ''}`
            : '기록 없음'
        }
      />
    </div>
  )
}
