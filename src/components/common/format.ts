/**
 * 날짜·숫자 표기. **날짜는 전부 로컬 시각 기준 `YYYY-MM-DD` 문자열**로 다룬다.
 *
 * `new Date(iso)` 로 파싱하면 `2026-09-11` 이 UTC 자정으로 해석돼 KST 에서는 전날
 * 09:00 이 된다 — 달력이 하루씩 밀리는 전형적인 사고다. 그래서 파싱은 직접 쪼갠다.
 */

export const DOW = ['일', '월', '화', '수', '목', '금', '토'] as const

/** 숫자 → `1,240`. 화면의 모든 수치는 이 함수를 거친다(자릿점 규칙을 한 곳에 둔다). */
export const fmtNum = (n: number): string => Math.round(n).toLocaleString('ko-KR')

export function isoOf(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 오늘(`YYYY-MM-DD`) — **서버와 같은 KST 기준**으로 만든다.
 *
 * 기기 로컬 날짜를 쓰면 시간대가 다른 기기(해외·기기 설정 변경)에서 하루 어긋나
 * "오늘"이 서버가 저장한 날짜와 달라진다. 서버는 KST 로 저장하므로 화면도 KST 로 읽는다.
 * ([dev-api] 가 `toDbDate()` 로 같은 문제를 서버 쪽에서 잡았다 — 양쪽 기준이 같아야 한다.)
 */
export const todayIso = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())

/** KST 기준 현재 시각(시). 기본 끼니 추정에 쓴다 — 날짜와 같은 기준이어야 한다. */
export const hourKst = (): number =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      hour12: false,
    }).format(new Date()),
  )

/** `YYYY-MM-DD` → 로컬 자정 Date. 잘못된 값이면 오늘로 수렴시킨다. */
export function parseIso(iso: string): Date {
  const parts = iso.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return new Date()
  return new Date(parts[0], parts[1] - 1, parts[2])
}

export function addDays(iso: string, n: number): string {
  const d = parseIso(iso)
  d.setDate(d.getDate() + n)
  return isoOf(d)
}

/** `2026-09-11` → `9월 11일 금` */
export function fmtMonthDay(iso: string): string {
  const d = parseIso(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}`
}

/** `2026-09-11` → `2026년 9월` */
export function fmtYearMonth(year: number, month: number): string {
  return `${year}년 ${month}월`
}

/** 그 달의 1일·말일 ISO — 월 그리드 점(`GET /api/meals?from=&to=`) 조회 범위. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(year, month, 0).getDate()
  const mm = String(month).padStart(2, '0')
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` }
}

/**
 * `birthDate` → 만 나이. 생일이 안 지났으면 한 살 뺀다.
 *
 * ⚠️ **기준일은 기기 시각이 아니라 KST 오늘**(`todayIso`)이다. `new Date()` 로 재면
 * 시간대가 다른 기기에서 **생일 당일에 나이가 하루치 어긋난다** — 권장 칼로리(BMR)가
 * 나이에 직접 걸려 있어 그날 하루의 목표가 통째로 달라진다. 서버가 KST 로 저장하므로
 * 화면도 KST 로 읽는다(이 파일 머리말의 원칙과 같다).
 *
 * `today` 를 넘기면 그 날짜 기준으로 잰다(테스트용).
 */
export function ageFromBirthDate(birthDate: string | null, today: string = todayIso()): number | null {
  if (!birthDate) return null
  const b = parseIso(birthDate)
  const t = parseIso(today)
  let age = t.getFullYear() - b.getFullYear()
  const beforeBirthday =
    t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())
  if (beforeBirthday) age -= 1
  return age
}

/**
 * 나이 → `birthDate`. 설계안 §7-7 "나이로 입력하면 해당 연도 기준으로 저장한다".
 * 1월 1일로 저장하므로 `ageFromBirthDate` 로 되읽으면 입력한 나이가 그대로 나온다.
 *
 * ⚠️ **지금은 어디서도 쓰지 않는다.** 프로필 화면이 생년월일을 직접 받게 바뀌었기 때문이다
 * (피드백 3-1). 설계안 §7-7 이 아직 "나이로 입력하면…"이라고 적고 있어 지우지 않고 둔다
 * → **Leader 보고 항목**(문구가 정리되면 이 함수도 함께 지운다). 새 입력 경로에서 쓰지 마라
 * — 1월 1일로 뭉개져 실제 생일을 덮어쓴다.
 */
export function birthDateFromAge(age: number, today: string = todayIso()): string {
  return `${parseIso(today).getFullYear() - Math.round(age)}-01-01`
}

// ── 생년월일 선택 (피드백 3-1) ──────────────────────────────────────────────
//
// 나이를 숫자로 받으면 해마다 사용자가 직접 고쳐야 하고, 안 고치면 권장 칼로리가 조용히
// 틀린다. 생년월일은 한 번만 넣으면 나이가 **매년 저절로** 맞는다.

export const BIRTH_YEAR_MIN = 1970
export const BIRTH_YEAR_MAX = 2020
export const BIRTH_DATE_MIN = `${BIRTH_YEAR_MIN}-01-01`
export const BIRTH_DATE_MAX = `${BIRTH_YEAR_MAX}-12-31`

/**
 * 입력받은 생년월일이 쓸 수 있는 값인가. 범위 밖·형식 오류는 `null` 이다.
 *
 * `<input type="date" min max>` 는 **키보드로 친 값을 막지 못한다**(브라우저마다 다르다).
 * 화면이 저장 전에 이 함수로 한 번 더 거른다 — 서버도 `parseBirthDate` 로 다시 본다.
 */
export function normalizeBirthDate(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  // 존재하지 않는 날짜(2026-02-31)를 거른다 — `parseIso` 는 Date 가 굴려서 받아 준다.
  const [y, m, d] = trimmed.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  if (y < BIRTH_YEAR_MIN || y > BIRTH_YEAR_MAX) return null
  return trimmed
}
