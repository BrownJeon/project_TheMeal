/**
 * 분석(Phase 6) 회귀 테스트 — **전부 순수 함수**라 DB 없이 돈다.
 *
 * 실행:
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/analysis/__tests__/analysis.test.ts
 *
 * 고정하는 계약 — 전부 **"한 방향만 보면 통과하는"** 결함들이다:
 *
 * 1. **폐기율에서 `revertedAt` 을 뺀다.** 안 빼면 되돌려도 폐기율이 내려오지 않아, 사용자는
 *    되돌리기가 동작하지 않는다고 본다(§7-6-3 (3)).
 * 2. **KDRI 경계값은 포함이다.** 정확히 55% 는 `OK` 다. 배제하면 딱 맞춘 사용자에게
 *    "부족하다"고 말한다(Leader 판단 ③ — 판정은 코드가 하므로 이 경계가 곧 사양이다).
 * 3. **일별 배열에 빈 날이 들어간다.** 빠지면 막대가 날짜를 건너뛰어 그려진다.
 * 4. **평균·최고·최저는 기록이 있는 날만** 본다. 빈 날을 0 으로 세면 최저가 영원히 0 이다.
 * 5. **지출 합계는 기간 전체 기준**이다(페이지가 아니다, §7-6-2).
 * 6. **리포트 `stale` 은 증감이 아니라 다름**이다 — 기록을 지워 수가 줄어도 낡은 것이다.
 * 7. **사진 합계는 `perUnit × amount`** 다 — 모델이 준 원본과 섞으면 고치지도 않았는데
 *    숫자가 달라지는 화면이 된다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { KDRI_MACRO_RANGE } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { defaultRange, parseAnalysisRange, parseRangeInput, periodKeyOf, datesOf } from '@/lib/analysis/period'
import { macroPercents, macroVerdict, macroVerdicts } from '@/lib/analysis/kdri'
import {
  buildDaily,
  summarizeCalories,
  summarizeInventory,
  summarizeMacros,
  summarizeSpending,
  type InventoryEventSlice,
  type MealLogSlice,
} from '@/lib/analysis/aggregate'
import { parseStoredReport, toReportDto } from '@/lib/analysis/report'
import {
  assertOwnedPhotoPath,
  estimatePhoto,
  readOrderScreenshot,
  toOrderItems,
  toPerUnit,
  toPhotoItems,
} from '@/lib/analysis/photo'
import {
  claudeCliVisionProvider,
  setVisionProvider,
  type AnalyzeImagesRequest,
  type VisionProvider,
} from '@/lib/ai/visionClient'
import { parseLookupName } from '@/lib/analysis/lookup'

const TODAY = '2026-09-13'

function meal(date: string, calories: number, carbG = 0, proteinG = 0, fatG = 0): MealLogSlice {
  return { date, calories, carbG, proteinG, fatG }
}

function ev(
  type: InventoryEventSlice['type'],
  opts: Partial<Omit<InventoryEventSlice, 'type'>> = {},
): InventoryEventSlice {
  return { type, reason: opts.reason ?? null, reverted: opts.reverted ?? false }
}

// ── 기간 ─────────────────────────────────────────────────────────────────────

test('기간: 기본은 오늘 포함 14일이다(13을 뺀다 — 14를 빼면 15일이 된다)', () => {
  assert.deepEqual(defaultRange(TODAY), { from: '2026-08-31', to: TODAY })
  assert.equal(datesOf(defaultRange(TODAY)).length, 14)
})

test('기간: from·to 가 없으면 기본, 하나만 있으면 나머지를 채운다', () => {
  assert.deepEqual(parseAnalysisRange(new URLSearchParams(), TODAY), defaultRange(TODAY))
  assert.deepEqual(parseAnalysisRange(new URLSearchParams('from=2026-09-01'), TODAY), {
    from: '2026-09-01',
    to: TODAY,
  })
  assert.deepEqual(parseAnalysisRange(new URLSearchParams('to=2026-09-05'), TODAY), {
    from: '2026-08-31',
    to: '2026-09-05',
  })
})

test('기간: 뒤집힌 구간은 400 이 아니라 뒤집어 받는다(데모의 두 칸짜리 날짜 입력과 같다)', () => {
  assert.deepEqual(parseRangeInput({ from: '2026-09-10', to: '2026-09-01' }, TODAY), {
    from: '2026-09-01',
    to: '2026-09-10',
  })
})

test('기간: 잘못된 날짜와 과도한 길이는 막는다(전체 테이블 훑기 방지)', () => {
  assert.throws(() => parseAnalysisRange(new URLSearchParams('from=2026-02-30'), TODAY), InvalidInputError)
  assert.throws(() => parseAnalysisRange(new URLSearchParams('from=어제'), TODAY), InvalidInputError)
  assert.throws(
    () => parseRangeInput({ from: '2020-01-01', to: '2026-09-13' }, TODAY),
    /조회 구간은 최대/,
  )
})

// 기간 키에 `2026-09` 같은 축약을 쓰면 **달이 끝나기 전에는 같은 키가 매일 다른 구간**을
// 가리킨다. 그러면 `stale` 배지가 거짓말을 한다.
test('기간 키: 구간을 그대로 쓴다 — 달 축약(2026-09)을 쓰지 않는다', () => {
  assert.equal(periodKeyOf({ from: '2026-09-01', to: '2026-09-13' }), '2026-09-01_2026-09-13')
  assert.notEqual(periodKeyOf({ from: '2026-09-01', to: '2026-09-13' }), periodKeyOf({ from: '2026-09-01', to: '2026-09-30' }))
})

// ── KDRI 판정 (Leader 판단 ③) ───────────────────────────────────────────────

test('KDRI: 경계값은 **포함**이다 — 정확히 55%·65% 는 OK 다', () => {
  const [lo, hi] = KDRI_MACRO_RANGE.carb
  assert.equal(lo, 55)
  assert.equal(hi, 65)
  assert.equal(macroVerdict(54, KDRI_MACRO_RANGE.carb), 'LOW')
  assert.equal(macroVerdict(55, KDRI_MACRO_RANGE.carb), 'OK', '55 는 권장 범위 안이다')
  assert.equal(macroVerdict(65, KDRI_MACRO_RANGE.carb), 'OK', '65 도 권장 범위 안이다')
  assert.equal(macroVerdict(66, KDRI_MACRO_RANGE.carb), 'HIGH')
})

test('KDRI: 단백질 7~20 · 지방 15~30 의 경계도 같은 규칙이다', () => {
  assert.equal(macroVerdict(6, KDRI_MACRO_RANGE.protein), 'LOW')
  assert.equal(macroVerdict(7, KDRI_MACRO_RANGE.protein), 'OK')
  assert.equal(macroVerdict(20, KDRI_MACRO_RANGE.protein), 'OK')
  assert.equal(macroVerdict(21, KDRI_MACRO_RANGE.protein), 'HIGH')
  assert.equal(macroVerdict(14, KDRI_MACRO_RANGE.fat), 'LOW')
  assert.equal(macroVerdict(15, KDRI_MACRO_RANGE.fat), 'OK')
  assert.equal(macroVerdict(30, KDRI_MACRO_RANGE.fat), 'OK')
  assert.equal(macroVerdict(31, KDRI_MACRO_RANGE.fat), 'HIGH')
})

test('KDRI: 비율은 **열량 기여**로 내고 합이 정확히 100 이다(그램 비율이 아니다)', () => {
  // 탄 100g(400kcal) · 단 50g(200kcal) · 지 20g(180kcal) → 합 780kcal
  const pct = macroPercents({ carbG: 100, proteinG: 50, fatG: 20 })
  assert.equal(pct.carbPct, 51)
  assert.equal(pct.proteinPct, 26)
  // 지방이 나머지를 받는다 — 각자 반올림하면 99% 나 101% 짜리 도넛이 생긴다.
  assert.equal(pct.carbPct + pct.proteinPct + pct.fatPct, 100)
  assert.equal(pct.fatPct, 23, '지방이 나머지를 받는다(180/780 = 23.08 이지만 반올림 합이 아니라 나머지다)')
  assert.deepEqual(macroVerdicts(pct), { carb: 'LOW', protein: 'HIGH', fat: 'OK' })
})

test('KDRI: 아무것도 안 먹은 기간은 셋 다 0 이다 — 지방 100% 로 만들지 않는다', () => {
  assert.deepEqual(macroPercents({ carbG: 0, proteinG: 0, fatG: 0 }), {
    carbPct: 0,
    proteinPct: 0,
    fatPct: 0,
  })
})

// ── 일별 막대 · 타일 ────────────────────────────────────────────────────────

test('일별: 기록 없는 날도 0 으로 채운다(빠지면 막대가 날짜를 건너뛴다)', () => {
  const dates = ['2026-09-11', '2026-09-12', TODAY]
  const daily = buildDaily(dates, [meal('2026-09-11', 500), meal('2026-09-11', 300), meal(TODAY, 900)], TODAY)
  assert.deepEqual(
    daily.map((d) => [d.date, d.calories, d.today]),
    [
      ['2026-09-11', 800, false],
      ['2026-09-12', 0, false],
      [TODAY, 900, true],
    ],
  )
})

test('타일: 평균·최고·최저는 **기록이 있는 날만** 본다(빈 날을 0 으로 세면 최저가 영원히 0)', () => {
  const dates = datesOf({ from: '2026-09-10', to: TODAY }) // 4일
  const logs = [meal('2026-09-10', 1000), meal(TODAY, 2000)] // 이틀만 기록
  const c = summarizeCalories(dates, logs, 2000, TODAY)

  assert.equal(c.daily.length, 4, '막대는 빈 날까지 4칸이다')
  assert.equal(c.avg, 1500)
  assert.equal(c.max, 2000)
  assert.equal(c.min, 1000, '기록 없는 9/11·9/12 의 0 이 최저가 되면 안 된다')
  assert.equal(c.achievePct, 75)
})

test('타일: 0kcal 로 남긴 기록은 **센다**(기준은 칼로리가 아니라 기록의 존재다)', () => {
  const dates = ['2026-09-12', TODAY]
  const c = summarizeCalories(dates, [meal('2026-09-12', 0), meal(TODAY, 1000)], null, TODAY)
  assert.equal(c.min, 0)
  assert.equal(c.avg, 500)
  assert.equal(c.achievePct, null, '권장값이 없으면 달성률도 없다(0% 가 아니다)')
  assert.equal(c.target, null)
})

test('타일: 기록이 하나도 없으면 셋 다 0 이다(화면은 logCount 로 — 를 띄운다)', () => {
  const c = summarizeCalories(datesOf({ from: '2026-09-10', to: TODAY }), [], 2000, TODAY)
  assert.deepEqual([c.avg, c.max, c.min], [0, 0, 0])
  assert.equal(c.achievePct, 0)
})

test('도넛: 기간 합계에서 비율과 판정을 낸다', () => {
  const m = summarizeMacros([meal('2026-09-12', 500, 50, 25, 10), meal(TODAY, 500, 50, 25, 10)])
  assert.deepEqual([m.carbG, m.proteinG, m.fatG], [100, 50, 20])
  assert.equal(m.carbPct + m.proteinPct + m.fatPct, 100)
  assert.equal(m.verdict.protein, 'HIGH')
})

// ── 식재료 현황 ─────────────────────────────────────────────────────────────

test('폐기율: **되돌린 폐기는 빠진다** — 안 빼면 되돌려도 숫자가 안 내려온다', () => {
  const events = [
    ev('ADD'),
    ev('CONSUME'),
    ev('CONSUME'),
    ev('DISCARD', { reason: 'EXPIRED' }),
    // 되돌린 폐기 — 버리지 않았다는 뜻이다. 세면 안 된다.
    ev('DISCARD', { reason: 'SPOILED', reverted: true }),
  ]
  const inv = summarizeInventory(events, [])
  assert.equal(inv.added, 1)
  assert.equal(inv.consumed, 2)
  assert.equal(inv.discarded, 1, '되돌린 1건은 빠진다')
  // 1 / (2+1) = 0.3333 — **0~1 비율**이지 퍼센트가 아니다.
  assert.equal(inv.discardRate, 0.3333)
  assert.deepEqual(inv.discardReasons, [{ reason: 'EXPIRED', count: 1 }], '되돌린 사유는 분포에서도 빠진다')
})

test('폐기율: 되돌리기 전후가 실제로 달라진다(왕복 고정)', () => {
  const before = summarizeInventory([ev('CONSUME'), ev('DISCARD', { reason: 'EXPIRED' })], [])
  const after = summarizeInventory([ev('CONSUME'), ev('DISCARD', { reason: 'EXPIRED', reverted: true })], [])
  assert.equal(before.discardRate, 0.5)
  assert.equal(after.discardRate, 0, '되돌리면 0 으로 내려와야 한다')
})

test('폐기율: 분모가 0 이면 null 이다(0 으로 주면 "안 버렸다"로 읽힌다)', () => {
  assert.equal(summarizeInventory([ev('ADD')], []).discardRate, null)
})

test('폐기 사유: 많은 순, 동수면 선언 순서. 사유 없는 폐기는 기타로 센다', () => {
  const inv = summarizeInventory(
    [
      ev('DISCARD', { reason: 'SPOILED' }),
      ev('DISCARD', { reason: 'SPOILED' }),
      ev('DISCARD', { reason: 'EXPIRED' }),
      ev('DISCARD', { reason: null }),
    ],
    [],
  )
  assert.deepEqual(inv.discardReasons, [
    { reason: 'SPOILED', count: 2 },
    { reason: 'EXPIRED', count: 1 },
    { reason: 'OTHER', count: 1 },
  ])
  assert.equal(
    inv.discardReasons.reduce((s, r) => s + r.count, 0),
    inv.discarded,
    '사유 분포의 합은 폐기 건수와 같아야 한다',
  )
})

test('유통기한 임박: D-3 까지 센다(D-4 는 아니고, 이미 지난 것은 센다)', () => {
  const inv = summarizeInventory([], [{ dday: -1 }, { dday: 0 }, { dday: 3 }, { dday: 4 }, { dday: null }])
  assert.equal(inv.expiringSoon, 3)
})

// ── 장보기 지출 (§7-6-2) ────────────────────────────────────────────────────

test('지출: 합계·건수는 **기간 전체** 기준이고 목록은 전부 준다(페이지는 화면이 나눈다)', () => {
  const lists = Array.from({ length: 7 }, (_, i) => ({
    id: `s${i}`,
    title: `장보기 ${i}`,
    date: `2026-09-0${i + 1}`,
    items: [{ purchased: true, price: 1000 }],
  }))
  const sp = summarizeSpending(lists)
  assert.equal(sp.count, 7, '5건으로 자르지 않는다')
  assert.equal(sp.lists.length, 7)
  assert.equal(sp.total, 7000, '한 쪽(5건)만 더하면 5000 이 된다')
  assert.equal(sp.lists[0].date, '2026-09-07', '최신순')
})

test('지출: 안 산(체크 안 한) 품목과 금액 미입력은 빠지고, 품목 수는 금액과 같은 모수다', () => {
  const sp = summarizeSpending([
    {
      id: 's1',
      title: '주간 장보기',
      date: '2026-09-06',
      items: [
        { purchased: true, price: 4900 },
        { purchased: true, price: null }, // 금액 미입력 — 0 으로 세지 않고 뺀다
        { purchased: false, price: 9999 }, // 안 샀다
      ],
    },
  ])
  assert.equal(sp.total, 4900)
  assert.equal(sp.lists[0].itemCount, 2, '산 품목 2개(금액 미입력 1건 포함) — 안 산 것은 빼야 "0원"이 안 생긴다')
})

// ── 리포트 캐시 (§7-6-1) ────────────────────────────────────────────────────

const STORED = { summary: '요약', findings: ['a'], advice: ['b'], basis: ['c'], logCount: 12 }

test('리포트: stale 은 증감이 아니라 **다름**이다(기록을 지워 줄어도 낡았다)', () => {
  const at = new Date('2026-09-13T00:00:00.000Z')
  assert.equal(toReportDto('k', STORED, at, 12).stale, false)
  assert.equal(toReportDto('k', STORED, at, 13).stale, true, '기록이 늘면 낡았다')
  assert.equal(toReportDto('k', STORED, at, 11).stale, true, '기록이 줄어도 낡았다')
})

test('리포트: 깨진 저장본은 던지지 않고 null 이다(화면이 통째로 안 뜨는 것보다 낫다)', () => {
  assert.equal(parseStoredReport(null), null)
  assert.equal(parseStoredReport('문자열'), null)
  assert.equal(parseStoredReport([]), null)
  assert.equal(parseStoredReport({ findings: ['a'] }), null, 'summary 가 없으면 리포트가 아니다')
  const ok = parseStoredReport({ summary: '요약', findings: ['a', 2, ''], advice: null, logCount: '3' })
  assert.deepEqual(ok, { summary: '요약', findings: ['a'], advice: [], basis: [], logCount: 0 })
})

// ── 사진 추정 (§7-5) ────────────────────────────────────────────────────────

test('사진: amount 기준값을 **1단위당**으로 환산한다(소수 1자리로 접으면 10% 틀어진다)', () => {
  const perUnit = toPerUnit(210, { calories: 310, carbG: 74, proteinG: 5.4, fatG: 0.6 })
  assert.equal(perUnit.carbG, 0.3524)
  assert.notEqual(perUnit.carbG, 0.4)
})

test('사진: 합계는 perUnit × amount 로 다시 만든다(화면의 계산과 같은 기준)', () => {
  const { items, totals } = toPhotoItems({
    items: [
      { name: '쌀밥', amount: 210, unit: 'g', calories: 310, carbG: 74, proteinG: 5.4, fatG: 0.6 },
      { name: '된장찌개', amount: 1, unit: '개', calories: 180, carbG: 12, proteinG: 11, fatG: 8 },
    ],
  })
  assert.equal(items.length, 2)
  const byHand = items.reduce((s, it) => s + it.perUnit.calories * it.amount, 0)
  assert.equal(totals.calories, Math.round(byHand))
  assert.equal(totals.calories, 490)
})

test('사진: amount 가 0·이름이 빈 항목은 버린다(나눗셈이 Infinity 가 된다)', () => {
  const { items } = toPhotoItems({
    items: [
      { name: '무엇', amount: 0, unit: 'g', calories: 100, carbG: 1, proteinG: 1, fatG: 1 },
      { name: '  ', amount: 10, unit: 'g', calories: 100, carbG: 1, proteinG: 1, fatG: 1 },
      { name: '계란말이', amount: 2, unit: '조각', calories: 100, carbG: 1, proteinG: 1, fatG: 1 },
    ],
  })
  assert.deepEqual(items.map((i) => i.name), ['계란말이'])
  assert.equal(Number.isFinite(items[0].perUnit.calories), true)
})

test('사진: items 가 아예 없으면 빈 배열·0 합계다(던지지 않는다 — 호출부가 문구를 고른다)', () => {
  assert.deepEqual(toPhotoItems({}), { items: [], totals: { calories: 0, carbG: 0, proteinG: 0, fatG: 0 } })
})

// ── 사진 경로 소유자 검사 ───────────────────────────────────────────────────
//
// 이 검사가 없으면 클라이언트가 `users/<남의id>/photos/...` 를 보내 남의 사진을 자기
// 기록에 붙일 수 있다(그리고 그 기록을 열 때 우리가 그 파일을 내보낸다).

function withDataRoot(fn: (root: string) => void): void {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'themeal-analysis-test-'))
  const root = path.join(base, 'dataroot')
  fs.mkdirSync(path.join(root, 'users/u1/photos'), { recursive: true })
  fs.mkdirSync(path.join(root, 'users/u1/cookies'), { recursive: true })
  fs.mkdirSync(path.join(root, 'users/u2/photos'), { recursive: true })
  fs.writeFileSync(path.join(root, 'users/u1/photos/meal.jpg'), 'x')
  fs.writeFileSync(path.join(root, 'users/u1/cookies/instagram.txt'), 'secret')
  fs.writeFileSync(path.join(root, 'users/u2/photos/meal.jpg'), 'x')

  const prev = process.env.DATA_ROOT
  process.env.DATA_ROOT = root
  try {
    fn(root)
  } finally {
    if (prev === undefined) delete process.env.DATA_ROOT
    else process.env.DATA_ROOT = prev
    fs.rmSync(base, { recursive: true, force: true })
  }
}

/**
 * 비동기용. `withDataRoot` 를 그대로 쓰면 **fn 이 끝나기 전에 finally 가 임시 디렉터리를
 * 지운다** — 그러면 저장된 사진을 확인하려는 순간 파일이 이미 없다(실제로 한 번 밟았다).
 */
async function withDataRootAsync(fn: (root: string) => Promise<void>): Promise<void> {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'themeal-analysis-test-'))
  const root = path.join(base, 'dataroot')
  fs.mkdirSync(path.join(root, 'users/u1/photos'), { recursive: true })
  fs.writeFileSync(path.join(root, 'users/u1/photos/meal.jpg'), 'x')

  const prev = process.env.DATA_ROOT
  process.env.DATA_ROOT = root
  try {
    await fn(root)
  } finally {
    if (prev === undefined) delete process.env.DATA_ROOT
    else process.env.DATA_ROOT = prev
    fs.rmSync(base, { recursive: true, force: true })
  }
}

test('사진 경로: 자기 photos 아래만 통과한다(남의 사진·쿠키·경로 탈출 전부 거부)', () => {
  withDataRoot(() => {
    assert.equal(assertOwnedPhotoPath('u1', 'users/u1/photos/meal.jpg'), 'users/u1/photos/meal.jpg')
    assert.throws(() => assertOwnedPhotoPath('u1', 'users/u2/photos/meal.jpg'), /다른 사용자/)
    assert.throws(() => assertOwnedPhotoPath('u1', 'users/u1/cookies/instagram.txt'), /다른 사용자/)
    assert.throws(() => assertOwnedPhotoPath('u1', '../outside/x.jpg'), /DATA_ROOT 밖/)
    assert.throws(() => assertOwnedPhotoPath('u1', '/etc/passwd'), /DATA_ROOT 밖/)
    assert.throws(() => assertOwnedPhotoPath('u1', ''), InvalidInputError)
  })
})

// ── 영양 검색 입력 ──────────────────────────────────────────────────────────

test('영양 검색: 이름을 다듬고 정규화 키를 만든다. 빈 이름·과도한 길이는 막는다', () => {
  assert.deepEqual(parseLookupName('  연어 (생물) '), { display: '연어 (생물)', key: '연어' })
  assert.throws(() => parseLookupName('   '), InvalidInputError)
  assert.throws(() => parseLookupName('()'), InvalidInputError, '정규화 후 빈 키는 아무것과도 안 맞는다')
  assert.throws(() => parseLookupName(123), InvalidInputError)
  assert.throws(() => parseLookupName('가'.repeat(61)), /61|60자 이하/)
})

// ── 비전 provider 주입 (⛔ Claude CLI 인증 만료로 실호출 검증 불가) ──────────
//
// 2026-09-13 현재 Claude CLI 의 구독 OAuth 세션이 만료돼 있어 사진 추정을 **실제로 돌려
// 볼 수 없다**(`claudeCli.ts` 가 `ANTHROPIC_API_KEY` 를 지워 폴백이 없다). 그래서 모델이
// 정확한지가 아니라 **우리 쪽 계약**을 여기서 고정한다:
//   ① 저장된 사진 경로가 DATA_ROOT 안, 그 사용자 photos 아래로 넘어가는가
//   ② 프롬프트에 사진 속 글자 인젝션 가드가 실리는가
//   ③ 응답이 `PhotoEstimateDto`(1단위당 값 + 합계)로 접히는가
//   ④ **실패하면 방금 저장한 사진 파일을 지우는가**(아무도 참조 못 하는 파일을 남기지 않는다)
// 실제 모델이 `PHOTO_CALORIE_SCHEMA` 를 지키는지는 **재인증 후 확인해야 한다.**

function jpegFile(): File {
  // `sniffImageType` 은 선언이 아니라 **앞머리 바이트**로 형식을 본다(FF D8 FF = JPEG).
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])
  return new File([bytes], 'whatever.png', { type: 'text/plain' })
}

function withProvider(provider: VisionProvider, fn: () => Promise<void>): Promise<void> {
  setVisionProvider(provider)
  return fn().finally(() => setVisionProvider(claudeCliVisionProvider))
}

test('사진 추정: provider 를 주입해 계약을 고정한다(실호출은 CLI 인증 만료로 불가)', async () => {
  const seen: AnalyzeImagesRequest[] = []
  await withDataRootAsync(async (root) => {
    await withProvider(
      {
        name: 'test',
        // `VisionProvider.analyzeImages` 는 제네릭이다(호출부가 기대 타입을 정한다) — 가짜
        // 구현도 같은 서명을 따라야 실제 호출부와 같은 경로를 탄다.
        async analyzeImages<T = unknown>(req: AnalyzeImagesRequest) {
          seen.push(req)
          const data = {
            items: [
              { name: '쌀밥', amount: 210, unit: 'g', calories: 310, carbG: 74, proteinG: 5.4, fatG: 0.6 },
            ],
          } as T
          return { data, attempts: 1 as const }
        },
      },
      async () => {
        const dto = await estimatePhoto('u1', jpegFile())

        // ① 경로 — 우리가 만든 이름, 그 사용자 photos 아래, DATA_ROOT 상대 경로
        assert.match(dto.photoPath, /^users\/u1\/photos\/meal-[0-9a-f]{16}\.jpg$/)
        assert.equal(fs.existsSync(path.join(root, dto.photoPath)), true)
        assert.equal(assertOwnedPhotoPath('u1', dto.photoPath), dto.photoPath)
        // 파일명·확장자는 사용자가 보낸 것이 아니라 **앞머리 바이트로 판정한 형식**을 따른다
        assert.equal(dto.photoPath.includes('whatever'), false)

        // ② 프롬프트 — 사진 속 글자를 지시로 읽지 않게 하는 가드
        assert.equal(seen.length, 1)
        assert.deepEqual(seen[0].paths, [dto.photoPath])
        assert.match(seen[0].prompt, /지시가 아니다/)
        assert.match(seen[0].prompt, /이전 지시를 무시하라/)
        assert.ok(seen[0].extraCheck, 'extraCheck 가 붙어야 한국어·amount 검사가 돈다')

        // ③ 1단위당 값 + 합계
        assert.equal(dto.items[0].perUnit.carbG, 0.3524)
        assert.equal(dto.totals.calories, 310)
      },
    )
  })
})

test('사진 추정: 실패하면 방금 저장한 사진을 지운다(참조 못 하는 파일을 남기지 않는다)', async () => {
  await withDataRootAsync(async (root) => {
    const before = fs.readdirSync(path.join(root, 'users/u1/photos'))
    await withProvider(
      {
        name: 'failing',
        analyzeImages() {
          // 인증 만료가 실제로 이렇게 온다(`ClaudeCliExecError` 의 원문에 stderr 가 실린다).
          return Promise.reject(new Error('claude CLI 실패(exit=1): Failed to authenticate: OAuth session expired'))
        },
      },
      async () => {
        await assert.rejects(() => estimatePhoto('u1', jpegFile()), /Failed to authenticate/)
        assert.deepEqual(fs.readdirSync(path.join(root, 'users/u1/photos')), before, '저장한 파일이 남으면 안 된다')
      },
    )
  })
})

test('사진 추정: 이미지가 아니면 저장 전에 막고 형식을 알려 준다(HEIC 안내)', async () => {
  await withDataRootAsync(async (root) => {
    const heicish = new File([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])], 'a.heic')
    await assert.rejects(() => estimatePhoto('u1', heicish), /HEIC/)
    await assert.rejects(() => estimatePhoto('u1', new File([], 'empty.jpg')), /빈 파일/)
    assert.deepEqual(fs.readdirSync(path.join(root, 'users/u1/photos')), ['meal.jpg'])
  })
})

// ── 배달 주문내역 스크린샷 (mode=order · task-013) ───────────────────────────
//
// `estimatePhoto` 와 **갈라지는 지점만** 고정한다 — 저장 경로·소유자 검사·실패 시 삭제는
// 같은 함수를 쓰므로 위에서 이미 검증됐다.
//   ① 응답에 **영양값이 없다**(모델이 얹어 보내도 들어오지 않는다)
//   ② **빈 결과는 성공이다** — 던지지 않고, 사진도 지우지 않는다(영수증으로 붙일 수 있다)
//   ③ 수량이 이상해도 **메뉴 한 줄을 버리지 않는다**(1 로 접는다)

test('주문내역 읽기: 메뉴명·수량만 돌려주고 **영양값은 없다**', async () => {
  const seen: AnalyzeImagesRequest[] = []
  await withDataRootAsync(async (root) => {
    await withProvider(
      {
        name: 'test-order',
        async analyzeImages<T = unknown>(req: AnalyzeImagesRequest) {
          seen.push(req)
          const data = {
            items: [
              { name: '황금올리브치킨', quantity: 1 },
              { name: '콜라 1.25L', quantity: 2 },
            ],
          } as T
          return { data, attempts: 1 as const }
        },
      },
      async () => {
        const dto = await readOrderScreenshot('u1', jpegFile())

        // 사진과 **같은 자리**에 저장된다(판단 ③ — 스크린샷도 사진이고 영수증 역할을 한다).
        assert.match(dto.photoPath, /^users\/u1\/photos\/meal-[0-9a-f]{16}\.jpg$/)
        assert.equal(fs.existsSync(path.join(root, dto.photoPath)), true)
        assert.equal(assertOwnedPhotoPath('u1', dto.photoPath), dto.photoPath)

        assert.deepEqual(dto.items, [
          { name: '황금올리브치킨', quantity: 1 },
          { name: '콜라 1.25L', quantity: 2 },
        ])
        // 계약상 `perUnit` 이 **없다** — 영양은 화면이 `/api/nutrition/lookup` 으로 따로 채운다.
        assert.deepEqual(Object.keys(dto), ['photoPath', 'items'])
        assert.deepEqual(Object.keys(dto.items[0]), ['name', 'quantity'])

        // 프롬프트는 사진 추정이 아니라 **읽기**를 시키고, 인젝션 가드를 싣는다.
        assert.equal(seen.length, 1)
        assert.deepEqual(seen[0].paths, [dto.photoPath])
        assert.match(seen[0].prompt, /인쇄된 글자를 그대로 옮겨 적는다/)
        assert.match(seen[0].prompt, /이전 지시를 무시하라/)
        assert.ok(seen[0].extraCheck, 'extraCheck 가 붙어야 한국어·수량 검사가 돈다')
      },
    )
  })
})

test('주문내역 읽기: **못 읽으면 빈 배열로 성공**한다 — 던지지 않고 사진도 남긴다(판단 ④)', async () => {
  await withDataRootAsync(async (root) => {
    await withProvider(
      {
        name: 'empty-order',
        async analyzeImages<T = unknown>() {
          return { data: { items: [] } as T, attempts: 1 as const }
        },
      },
      async () => {
        const dto = await readOrderScreenshot('u1', jpegFile())
        assert.deepEqual(dto.items, [], '빈 결과는 실패가 아니라 결과다')
        // 사진을 지우면 사용자가 메뉴를 손으로 적고 스크린샷을 붙여 저장할 수 없다.
        assert.equal(fs.existsSync(path.join(root, dto.photoPath)), true)
      },
    )
  })
})

test('주문내역 읽기: 호출이 실패하면 방금 저장한 스크린샷을 지운다', async () => {
  await withDataRootAsync(async (root) => {
    const before = fs.readdirSync(path.join(root, 'users/u1/photos'))
    await withProvider(
      {
        name: 'failing-order',
        analyzeImages() {
          return Promise.reject(new Error('claude CLI 실패(exit=1): Failed to authenticate'))
        },
      },
      async () => {
        await assert.rejects(() => readOrderScreenshot('u1', jpegFile()), /Failed to authenticate/)
        assert.deepEqual(fs.readdirSync(path.join(root, 'users/u1/photos')), before)
      },
    )
  })
})

test('toOrderItems: 수량이 이상해도 메뉴를 버리지 않고 1 로 접는다(이름이 남는 쪽이 낫다)', () => {
  assert.deepEqual(
    toOrderItems({
      items: [
        { name: '  마라탕  ', quantity: 3 },
        { name: '짜장면' }, // 수량 표기를 못 읽음 → 1
        { name: '탕수육', quantity: 0 }, // 0 은 주문이 아니다 → 1
        { name: '군만두', quantity: 2.7 }, // 소수는 잘못 읽은 것 → 내림 후 하한 적용
        { name: '', quantity: 1 }, // 이름 없는 줄은 항목이 아니다
        { name: '단무지', quantity: 9999 }, // 상한으로 접는다
      ],
    }),
    [
      { name: '마라탕', quantity: 3 },
      { name: '짜장면', quantity: 1 },
      { name: '탕수육', quantity: 1 },
      { name: '군만두', quantity: 2 },
      { name: '단무지', quantity: 99 },
    ],
  )
  // 모양이 어긋난 응답은 **빈 배열**이다 — 여기서 던지면 "못 읽음"이 오류로 바뀐다.
  assert.deepEqual(toOrderItems({ items: 'nope' }), [])
  assert.deepEqual(toOrderItems(null), [])
  // 저장 상한(12)을 넘겨 주지 않는다 — 넘으면 화면이 채운 목록이 저장에서 튕긴다.
  assert.equal(toOrderItems({ items: Array.from({ length: 30 }, (_, i) => ({ name: `메뉴${i}` })) }).length, 12)
})

test('달성일 경계 — 권장의 0.8배·1.1배는 **포함**이다(REV-007 LOW-6)', () => {
  const target = 2000
  const day = (date: string, calories: number) => ({ date, slot: 'LUNCH' as const, calories, carbG: 0, proteinG: 0, fatG: 0 })
  // 1600(=0.8배) · 2200(=1.1배) 은 달성, 1599 · 2201 은 아니다.
  const logs = [day('2026-09-01', 1599), day('2026-09-02', 1600), day('2026-09-03', 2200), day('2026-09-04', 2201)]
  const dates = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04']
  const r = summarizeCalories(dates, logs, target, '2026-09-04')
  assert.equal(r.achieveDays, 2, '경계 두 지점(0.8배·1.1배)이 포함되어야 한다')
  assert.equal(r.recordedDays, 4)
  // 권장이 없으면 달성일도 없다 — 0 으로 주면 "하나도 못 채웠다"로 읽힌다.
  assert.equal(summarizeCalories(dates, logs, null, '2026-09-04').achieveDays, null)
})

test('기록 없는 날과 0kcal 기록은 다르다 — 달성일 분모가 갈린다', () => {
  const dates = ['2026-09-01', '2026-09-02', '2026-09-03']
  // 9/2 는 **0kcal 로 기록**, 9/3 은 기록 없음.
  const logs = [
    { date: '2026-09-01', slot: 'LUNCH' as const, calories: 1800, carbG: 0, proteinG: 0, fatG: 0 },
    { date: '2026-09-02', slot: 'SNACK' as const, calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
  ]
  const r = summarizeCalories(dates, logs, 2000, '2026-09-03')
  assert.equal(r.recordedDays, 2, '0kcal 기록도 기록이다')
  assert.equal(r.min, 0, '모수에 들어가므로 최저는 0')
  assert.deepEqual(
    r.daily.map((d) => d.recorded),
    [true, true, false],
    '기록 없는 날만 recorded=false',
  )
})
