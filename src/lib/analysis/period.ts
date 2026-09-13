/**
 * 분석 기간 — 쿼리 파싱과 **기간 키**(설계안 §7-6 · §7-6-1).
 *
 * 기간 계산이 라우트가 아니라 여기 있는 이유: `GET /api/analysis` 와
 * `POST /api/analysis/nutrient-report` 가 **같은 기간을 같은 방식으로** 읽어야 한다.
 * 한쪽이 하루라도 다르게 해석하면 리포트가 "그 기간"의 기록을 안 읽은 채 저장되고,
 * `stale` 판정의 기준값(`logCount`)도 서로 다른 모수를 세게 된다.
 *
 * 순수 함수만 둔다(Prisma import 금지) — 테스트가 DB 없이 돈다.
 */
import { ANALYSIS_DEFAULT_DAYS } from '@/types/api'
import { ANALYSIS_MAX_DAYS } from '@/types/api'
import { addDays, assertDateString, assertRange, countDays, eachDateInRange, InvalidInputError, todayKst } from '@/lib/dates'

export { ANALYSIS_DEFAULT_DAYS }

export interface AnalysisRange {
  from: string
  to: string
}

/**
 * 기본 기간 — `최근 14일`(오늘 포함). 화면의 기본 칩과 같아야 한다.
 *
 * `-13` 인 이유: 양 끝을 포함하므로 오늘 포함 14일이 되려면 13일을 뺀다. `-14` 로 적으면
 * 15일이 들어와 막대가 한 칸 더 그려지고, 같은 "최근 14일"이 화면과 서버에서 달라진다.
 */
export function defaultRange(today: string = todayKst()): AnalysisRange {
  return { from: addDays(assertDateString(today), -(ANALYSIS_DEFAULT_DAYS - 1)), to: today }
}

/**
 * `?from=&to=` 를 읽는다. **둘 다 없으면 기본 기간**, 하나만 있으면 나머지를 채운다.
 *
 * 뒤집힌 구간(`from > to`)은 400 이 아니라 **그냥 뒤집어 받는다** — 데모의 기간 지정
 * 입력이 그렇게 동작하고(`t<f ? {from:t,to:f}`), 두 칸짜리 날짜 입력에서 순서를 바꿔
 * 찍는 것은 오류가 아니라 흔한 조작이다. 길이 상한(`MAX_RANGE_DAYS`)은 `assertRange`
 * 가 본다 — 없으면 `from=1900-01-01` 한 방으로 전체 테이블을 훑게 된다.
 */
export function parseAnalysisRange(params: URLSearchParams, today: string = todayKst()): AnalysisRange {
  const rawFrom = params.get('from')
  const rawTo = params.get('to')
  return normalizeRange(rawFrom, rawTo, today)
}

/** body(`{from,to}`)용 — 쿼리와 **같은 규칙**을 쓴다. */
export function parseRangeInput(
  body: { from?: unknown; to?: unknown },
  today: string = todayKst(),
): AnalysisRange {
  const rawFrom = typeof body.from === 'string' ? body.from : null
  const rawTo = typeof body.to === 'string' ? body.to : null
  return normalizeRange(rawFrom, rawTo, today)
}

function normalizeRange(rawFrom: string | null, rawTo: string | null, today: string): AnalysisRange {
  if (rawFrom === null && rawTo === null) return defaultRange(today)

  const base = defaultRange(today)
  const from = rawFrom === null ? base.from : assertDateString(rawFrom, 'from')
  const to = rawTo === null ? base.to : assertDateString(rawTo, 'to')
  const ordered = from <= to ? { from, to } : { from: to, to: from }
  assertRange(ordered.from, ordered.to)
  // `assertRange` 의 366일은 **모든 조회의 안전망**이고, 분석은 그보다 좁다(REV-007 MEDIUM-3).
  // 화면만 180일에서 자르면 **화면이 유일한 방어선**이 된다 — API 를 직접 부르거나 앱이
  // 다른 값을 보내면 1년치 `daily[]` 와 세 테이블 366일치 조회가 그대로 나간다.
  // 숫자는 계약(`ANALYSIS_MAX_DAYS`) 한 곳에만 산다.
  if (countDays(ordered.from, ordered.to) > ANALYSIS_MAX_DAYS) {
    throw new InvalidInputError(`분석 기간은 최대 ${ANALYSIS_MAX_DAYS}일까지입니다`)
  }
  return ordered
}

/**
 * `NutrientReport.periodKey` — **`YYYY-MM-DD_YYYY-MM-DD` 하나만 쓴다.**
 *
 * schema.prisma 주석은 `2026-09` · `2026-W37` 같은 축약 키도 예로 들지만 쓰지 않는다:
 * `이번 달` 은 1일~**오늘**이라 달이 끝나기 전에는 `2026-09` 가 가리키는 구간이 매일
 * 달라진다. 같은 키에 다른 기간의 리포트가 덮어써지면 `stale` 배지가 거짓말을 한다.
 * 구간을 그대로 키로 쓰면 그 모호함이 아예 없다.
 */
export function periodKeyOf(range: AnalysisRange): string {
  return `${range.from}_${range.to}`
}

/** 기간의 모든 날짜(양 끝 포함). 빈 날 채우기의 기준이다. */
export function datesOf(range: AnalysisRange): string[] {
  return eachDateInRange(range.from, range.to)
}
