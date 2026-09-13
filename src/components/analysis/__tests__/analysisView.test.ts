/**
 * 분석 화면 표시 규칙 회귀 테스트 — 가이드 §2-1 · §6-1 · §7-2.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 기간 칩 4종 — 주는 **월요일**부터, `이번 달` 은 **오늘**까지(월말 아님)
 *  ② 뒤집힌 기간은 **스왑**(계획표처럼 클램프하지 않는다 — 분석은 읽기 전용이다)
 *  ③ 미래는 그리지 않는다 · **180일 상한**에서 자르고 잘렸음을 알린다
 *  ④ 지출 쪽 번호는 **표시 직전 클램프** — 기간이 좁아지면 마지막 쪽으로 당겨진다
 *  ⑤ 최고·최저 날짜는 `0` 을 찾지 않는다(기록 없는 날도 0 이라 엉뚱한 날을 집는다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACHIEVE_HIGH,
  ACHIEVE_LOW,
  ANALYSIS_MAX_DAYS,
  DEFAULT_PRESET,
  SPENDING_PAGE_SIZE,
  VERDICT_SYMBOL,
  achieveCounts,
  clampRange,
  countDays,
  dateOfCalories,
  fmtMd,
  fmtMdDow,
  fmtStamp,
  isTodayDate,
  mondayOf,
  pageView,
  rangeOf,
  recordedDays,
} from '../analysisView'
import type { AnalysisDailyDto } from '../../../types/api'

/** 2026-09-13 은 **일요일**이다 — 주 시작(월요일)이 9/7 인지 보려고 고른 날이다. */
const TODAY = '2026-09-13'

const day = (
  date: string,
  calories: number,
  today = false,
  // **`recorded` 는 칼로리와 별개다** — 0kcal 로 남긴 기록이 있는 날을 표현할 수 있어야
  // 달성일 분모 테스트가 의미를 갖는다(서버가 같은 구분을 준다).
  recorded = calories > 0,
): AnalysisDailyDto => ({
  date,
  calories,
  today,
  recorded,
})

test('기본 칩은 최근 14일', () => {
  assert.equal(DEFAULT_PRESET, '14')
  assert.deepEqual(rangeOf('14', TODAY), { from: '2026-08-31', to: TODAY })
  assert.equal(countDays('2026-08-31', TODAY), 14)
})

test('이번 주는 월요일부터 오늘까지 — 일요일에도 그 주 월요일이다', () => {
  assert.equal(mondayOf(TODAY), '2026-09-07') // 일요일 → 6일 전 월요일
  assert.equal(mondayOf('2026-09-07'), '2026-09-07') // 월요일은 그대로
  assert.equal(mondayOf('2026-09-08'), '2026-09-07')
  assert.deepEqual(rangeOf('week', TODAY), { from: '2026-09-07', to: TODAY })
  assert.equal(countDays('2026-09-07', TODAY), 7)
})

test('이번 달은 1일부터 **오늘**까지 — 월말까지 그리면 빈 막대가 "안 먹었다"로 읽힌다', () => {
  assert.deepEqual(rangeOf('month', TODAY), { from: '2026-09-01', to: TODAY })
  assert.equal(countDays('2026-09-01', TODAY), 13)
  assert.deepEqual(rangeOf('month', '2026-01-05'), { from: '2026-01-01', to: '2026-01-05' })
})

test('기간 지정은 뒤집으면 스왑한다 — 계획표(클램프)와 다르다', () => {
  assert.deepEqual(rangeOf('custom', TODAY, { from: '2026-09-10', to: '2026-09-01' }), {
    from: '2026-09-01',
    to: '2026-09-10',
  })
  // 빈 칸은 기본 기간으로 메운다(입력 중인 상태에서 화면이 깨지지 않게)
  assert.deepEqual(rangeOf('custom', TODAY, { from: '', to: '' }), {
    from: '2026-08-31',
    to: TODAY,
  })
})

test('미래는 그리지 않는다 — 키보드로 친 값도 오늘로 자른다', () => {
  const r = clampRange({ from: '2026-09-10', to: '2026-12-31' }, TODAY)
  assert.deepEqual({ from: r.from, to: r.to }, { from: '2026-09-10', to: TODAY })
  assert.equal(r.clamped, false) // 미래 클램프는 "잘렸다"가 아니다(토스트 대상이 아님)

  const both = clampRange({ from: '2027-01-01', to: '2027-02-01' }, TODAY)
  assert.deepEqual({ from: both.from, to: both.to }, { from: TODAY, to: TODAY })
})

test('180일 상한 — 자르고 잘렸음을 알린다', () => {
  assert.equal(ANALYSIS_MAX_DAYS, 180)
  const exact = clampRange({ from: '2026-03-18', to: TODAY }, TODAY)
  assert.equal(countDays(exact.from, exact.to), 180)
  assert.equal(exact.clamped, false, '정확히 180일은 자르지 않는다')

  const over = clampRange({ from: '2026-01-01', to: TODAY }, TODAY)
  assert.equal(over.from, '2026-01-01')
  assert.equal(countDays(over.from, over.to), 180)
  assert.equal(over.to, '2026-06-29')
  assert.equal(over.clamped, true)
})

test('clampRange 는 스왑도 함께 한다(조회 직전 정규화가 한 곳이다)', () => {
  const r = clampRange({ from: TODAY, to: '2026-09-01' }, TODAY)
  assert.deepEqual({ from: r.from, to: r.to }, { from: '2026-09-01', to: TODAY })
})

test('날짜 표기 — 축·타일·리포트 꼬리말이 같은 서식을 쓴다', () => {
  assert.equal(fmtMd('2026-09-01'), '9/1')
  assert.equal(fmtMd('2026-12-25'), '12/25')
  assert.equal(fmtMdDow('2026-09-08'), '9/8 화')
  assert.equal(fmtMdDow(TODAY), '9/13 일')
  // createdAt 은 UTC ISO 다 — KST(+9) 로 찍는다
  assert.equal(fmtStamp('2026-09-13T05:02:11.000Z'), '9/13 14:02')
  assert.equal(fmtStamp('2026-09-12T15:00:00.000Z'), '9/13 00:00')
  assert.equal(fmtStamp('깨진 값'), '')
})

test('권장 달성일 — 0.8~1.1배 안이 달성, 기록 없는 날(0kcal)은 분모에서 빠진다', () => {
  assert.equal(ACHIEVE_LOW, 0.8)
  assert.equal(ACHIEVE_HIGH, 1.1)
  const daily = [
    day('2026-09-01', 0), // 기록 없음
    day('2026-09-02', 1500), // 1900*0.8 = 1520 미만 → 부족
    day('2026-09-03', 1520), // 경계 — 달성
    day('2026-09-04', 2090), // 1900*1.1 = 2090 → 경계, 달성
    day('2026-09-05', 2091), // 초과
  ]
  assert.deepEqual(achieveCounts(daily, 1900), { recorded: 4, ok: 2, over: 1, low: 1 })
  assert.equal(recordedDays(daily), 4)
})

test('권장이 없으면(프로필 미완성) 달성일을 지어내지 않는다', () => {
  const daily = [day('2026-09-01', 1500), day('2026-09-02', 0)]
  assert.deepEqual(achieveCounts(daily, null), { recorded: 1, ok: 0, over: 0, low: 0 })
  assert.deepEqual(achieveCounts(daily, 0), { recorded: 1, ok: 0, over: 0, low: 0 })
})

test('최고·최저 날짜 — 0 은 찾지 않는다(기록 없는 날도 0 이다)', () => {
  const daily = [day('2026-09-01', 0), day('2026-09-02', 2100), day('2026-09-03', 800, true)]
  assert.equal(dateOfCalories(daily, 2100), '2026-09-02')
  assert.equal(dateOfCalories(daily, 800), '2026-09-03')
  assert.equal(dateOfCalories(daily, 0), null, '0 이면 날짜를 지어내지 않는다')
  assert.equal(dateOfCalories(daily, 9999), null)
  assert.equal(isTodayDate(daily, '2026-09-03'), true)
  assert.equal(isTodayDate(daily, '2026-09-02'), false)
  assert.equal(isTodayDate(daily, null), false)
})

test('지출 페이지 — 5건 이하면 조작을 감춘다', () => {
  const v = pageView(5, 0)
  assert.equal(v.showNav, false)
  assert.equal(v.pages, 1)
  assert.deepEqual([v.start, v.end], [0, 5])
  assert.equal(SPENDING_PAGE_SIZE, 5)

  const six = pageView(6, 0)
  assert.equal(six.showNav, true)
  assert.equal(six.pages, 2)
  assert.equal(six.label, '6건 중 1–5')
})

test('지출 페이지 — 기간이 좁아져 쪽수가 줄면 **마지막 쪽으로 당긴다**(빈 화면 없음)', () => {
  // 9건·3쪽째(index 2)를 보다가 기간을 좁혀 7건이 되면 2쪽(index 1)으로 당겨진다
  assert.equal(pageView(9, 2).page, 1, '9건은 2쪽뿐이다')
  assert.equal(pageView(7, 5).page, 1)
  assert.equal(pageView(3, 9).page, 0)
  assert.equal(pageView(0, 3).page, 0)
  assert.equal(pageView(0, 3).pages, 1)
  assert.equal(pageView(-1, 0).page, 0)
  // 마지막 쪽 라벨은 실제 표시 건수를 따른다
  assert.equal(pageView(9, 1).label, '9건 중 6–9')
})

test('탄단지 판정은 기호로도 읽힌다 — 색만으로 말하지 않는다', () => {
  assert.equal(VERDICT_SYMBOL.LOW, '▼')
  assert.equal(VERDICT_SYMBOL.OK, '●')
  assert.equal(VERDICT_SYMBOL.HIGH, '▲')
})
