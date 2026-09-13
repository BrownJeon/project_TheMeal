/**
 * 분석 화면의 **표시 규칙** — 순수 함수만 둔다(가이드 §2-1 · §6-1 · §7-2).
 *
 * 여기 있는 것은 전부 "한 방향만 보면 통과하는" 종류다:
 *   · 기간 칩 → 날짜 범위(주 시작이 월요일인가, `이번 달`이 월말인가 오늘인가)
 *   · 뒤집힌 기간 스왑 · 미래 클램프 · 180일 상한
 *   · 지출 페이지 — **기간이 좁아져 쪽수가 줄면 현재 쪽을 당긴다**(빈 화면 방지)
 * 눈으로 보면 "그럴듯하게" 동작해서 놓친다. 테스트로 고정한다.
 *
 * ⚠️ **집계를 다시 하지 않는다.** 평균·최고·최저·합계는 서버 값을 그대로 쓴다
 * ([[derived-state-not-incremental]]). 이 파일의 파생은 **계약에 없는 것만**이고,
 * 그것도 `daily[]` 라는 같은 원장 하나에서 나온다.
 */
import { DOW, addDays, parseIso, todayIso } from '@/components/common/format'
export { ACHIEVE_HIGH, ACHIEVE_LOW } from '@/types/api'
import { ACHIEVE_HIGH, ACHIEVE_LOW, ANALYSIS_MAX_DAYS as CONTRACT_ANALYSIS_MAX_DAYS } from '@/types/api'
import type { AnalysisDailyDto, MacroVerdict } from '@/types/api'

// ── 기간 ────────────────────────────────────────────────────────────────

export type Preset = 'week' | '14' | 'month' | 'custom'

export const PERIOD_CHIPS: readonly { value: Preset; label: string }[] = [
  { value: 'week', label: '이번 주' },
  { value: '14', label: '최근 14일' },
  { value: 'month', label: '이번 달' },
  { value: 'custom', label: '기간 지정' },
] as const

export const DEFAULT_PRESET: Preset = '14'

/**
 * 화면이 그릴 수 있는 최대 기간.
 *
 * 하루 폭 최소 20px 이므로 180일이면 SVG 폭 3,638px 이다 — 그 이상은 스크롤이 의미를
 * 잃는다(데모 1198행도 `Math.min(n,180)` 으로 같은 상한을 둔다).
 *
 * ⚠️ **서버 상한은 366일**(`lib/dates.ts` 의 `MAX_RANGE_DAYS`)이라 여기서 자르지 않으면
 * 1년치가 그대로 온다. 화면이 유일한 방어선이다 → Leader 보고 항목.
 */
export const ANALYSIS_MAX_DAYS = CONTRACT_ANALYSIS_MAX_DAYS

export const MAX_DAYS_MESSAGE = `기간은 최대 ${ANALYSIS_MAX_DAYS}일까지 볼 수 있어요`

export interface Range {
  from: string
  to: string
}

/** 양 끝을 포함한 일수. */
export function countDays(from: string, to: string): number {
  const ms = parseIso(to).getTime() - parseIso(from).getTime()
  return Math.floor(ms / 86_400_000) + 1
}

/** 그 주의 월요일. `getDay()` 는 일요일이 0 이라 `+6 % 7` 로 월요일 기준으로 돌린다. */
export function mondayOf(iso: string): string {
  const d = parseIso(iso)
  return addDays(iso, -((d.getDay() + 6) % 7))
}

/**
 * 칩 → 날짜 범위(데모 1186~1194행).
 *
 * `month` 의 끝은 **월말이 아니라 오늘**이다 — 아직 오지 않은 날을 0 짜리 막대로 그리면
 * "먹은 게 없다"로 읽힌다.
 */
export function rangeOf(preset: Preset, today: string = todayIso(), custom?: Range): Range {
  if (preset === 'custom') {
    const from = custom?.from || addDays(today, -13)
    const to = custom?.to || today
    return from <= to ? { from, to } : { from: to, to: from }
  }
  if (preset === 'week') return { from: mondayOf(today), to: today }
  if (preset === 'month') {
    const d = parseIso(today)
    return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, to: today }
  }
  return { from: addDays(today, -13), to: today }
}

export interface ClampedRange extends Range {
  /** 180일 상한에 걸려 잘렸는가 — 잘렸으면 화면이 토스트로 알린다. */
  clamped: boolean
}

/**
 * 조회 직전 정규화 — **미래를 자르고**, 뒤집힌 구간을 바로잡고, 180일에서 끊는다.
 *
 * 미래를 자르는 이유: `<input type="date" max>` 는 키보드로 친 값을 막지 못한다
 * (`normalizeBirthDate` 가 같은 이유로 있다).
 */
export function clampRange(range: Range, today: string = todayIso()): ClampedRange {
  const a = range.from <= range.to ? range.from : range.to
  const b = range.from <= range.to ? range.to : range.from
  const from = a > today ? today : a
  let to = b > today ? today : b
  let clamped = false
  if (countDays(from, to) > ANALYSIS_MAX_DAYS) {
    to = addDays(from, ANALYSIS_MAX_DAYS - 1)
    clamped = true
  }
  return { from, to, clamped }
}

// ── 표기 ────────────────────────────────────────────────────────────────

/** `2026-09-01` → `9/1`(데모 `mdLabel`). 축에도 라벨에도 같은 서식을 쓴다. */
export function fmtMd(iso: string): string {
  const d = parseIso(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

/** `2026-09-08` → `9/8 화` — 타일 부제(최고·최저 날짜). */
export function fmtMdDow(iso: string): string {
  return `${fmtMd(iso)} ${DOW[parseIso(iso).getDay()]}`
}

/**
 * 리포트 작성 시각 → `9/13 14:02`. **KST 로 포맷**한다 — `createdAt` 은 UTC ISO 이고
 * 기기 시간대로 찍으면 서버가 기록한 시각과 달라진다(`format.ts` 의 원칙과 같다).
 */
export function fmtStamp(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  // 로케일이 `en-GB` 인 이유: `hour12:false` 가 로케일에 따라 **24시 표기**(h24)로 나와
  // 자정이 `24:00` 이 된다(ja-JP 등). `format.ts` 의 `hourKst` 와 같은 선택이다.
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(t)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  // ICU 는 `hour:'2-digit'` 과 섞이면 `month:'numeric'` 도 2자리로 넓힌다(`09/13`) —
  // 축 라벨(`9/13`)과 서식이 갈라지므로 앞의 0 을 직접 떼어 낸다.
  return `${Number(get('month'))}/${Number(get('day'))} ${get('hour')}:${get('minute')}`
}

// ── 타일 파생 ──────────────────────────────────────────────────────────────
//
// **판정 기준과 "기록이 있었는가"는 이제 서버에서 온다**(Leader 가 계약을 넓혔다):
//   · `ACHIEVE_LOW`/`ACHIEVE_HIGH` — `@/types/api` 한 곳에만 산다
//   · `AnalysisDailyDto.recorded` — `calories === 0` 과 **다르다.** 0kcal 로 남긴 기록이
//     있는 날을 "기록 없음"으로 세면 달성일 분모가 서버의 `avg/max/min` 모수와 어긋난다.
//   · `AnalysisCalorieDto.achieveDays` — 달성일 수도 서버가 센다(탄단지 KDRI 판정과 같은 규칙).
//
// 여기 남은 것은 **`over`/`low` 쪼개기뿐**이다(서버는 달성일만 준다). 같은 상수·같은
// `recorded` 를 보므로 서버 값과 규칙이 갈라질 수 없다.

export interface AchieveCounts {
  /** 기록이 있는 날 수 — **서버의 `recorded` 플래그** 기준(0kcal 기록도 센다). */
  recorded: number
  ok: number
  over: number
  low: number
}

export function achieveCounts(
  daily: readonly AnalysisDailyDto[],
  target: number | null,
): AchieveCounts {
  const recordedDays = daily.filter((d) => d.recorded)
  if (target === null || target <= 0) {
    return { recorded: recordedDays.length, ok: 0, over: 0, low: 0 }
  }
  let ok = 0
  let over = 0
  let low = 0
  for (const d of recordedDays) {
    if (d.calories > target * ACHIEVE_HIGH) over += 1
    else if (d.calories < target * ACHIEVE_LOW) low += 1
    else ok += 1
  }
  return { recorded: recordedDays.length, ok, over, low }
}

/**
 * 기록이 있는 날 수 — 도넛 가운데(`13일`)와 달성일 분모가 같은 함수를 본다.
 * **서버의 `calorie.recordedDays` 와 같은 값**이어야 한다(둘 다 `recorded` 를 센다).
 */
export function recordedDays(daily: readonly AnalysisDailyDto[]): number {
  return daily.filter((d) => d.recorded).length
}

/**
 * 그 값을 기록한 날짜. 서버가 준 `max`/`min` 과 **같은 값인 날**을 찾는다.
 *
 * `0` 은 찾지 않는다 — 기록 없는 날도 0 이라 엉뚱한 날짜를 집는다. 그때는 `null` 이고
 * 화면은 부제를 `기록 없음` 으로 둔다(**날짜를 지어내지 않는다**).
 */
export function dateOfCalories(
  daily: readonly AnalysisDailyDto[],
  value: number,
): string | null {
  if (value <= 0) return null
  return daily.find((d) => d.calories === value)?.date ?? null
}

/** 오늘이 그 날짜인가 — 최저 타일에 `· 진행 중` 을 붙일지 판단한다. */
export function isTodayDate(daily: readonly AnalysisDailyDto[], date: string | null): boolean {
  if (date === null) return false
  return daily.some((d) => d.date === date && d.today)
}

// ── 탄단지 판정 표기 (색만으로 말하지 않는다) ───────────────────────────

/** 색각 이상에서 색이 사라져도 읽히도록 **기호·글자·색** 세 겹으로 인코딩한다. */
export const VERDICT_SYMBOL: Record<MacroVerdict, string> = {
  LOW: '▼',
  OK: '●',
  HIGH: '▲',
}

/** `var(--*)` 토큰만 쓴다 — 하드코딩하면 다크모드가 깨진다. */
export const VERDICT_CLASS: Record<MacroVerdict, string> = {
  LOW: 'text-protein',
  OK: 'text-ink2',
  HIGH: 'text-warn',
}

// ── 지출 페이지 ─────────────────────────────────────────────────────────

export const SPENDING_PAGE_SIZE = 5

export interface PageView {
  /** 클램프된 쪽 번호 — **상태가 아니라 파생값**이다(§7-2) */
  page: number
  pages: number
  start: number
  end: number
  /** 5건 이하면 조작을 아예 감춘다 */
  showNav: boolean
  label: string
}

/**
 * 표시 직전에 쪽 번호를 **클램프**한다.
 *
 * `useEffect` 로 `setPage` 하면 빈 화면이 한 프레임 보인다 — 기간이 좁아져 쪽수가 줄었을
 * 때 렌더가 먼저 돌기 때문이다([[derived-state-not-incremental]]).
 */
export function pageView(total: number, pageState: number, size = SPENDING_PAGE_SIZE): PageView {
  const pages = Math.max(1, Math.ceil(total / size))
  const page = Math.min(Math.max(0, pageState), pages - 1)
  const start = page * size
  const end = Math.min(total, start + size)
  return {
    page,
    pages,
    start,
    end,
    showNav: total > size,
    label: `${total}건 중 ${start + 1}–${end}`,
  }
}
