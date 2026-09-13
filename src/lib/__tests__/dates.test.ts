/**
 * 날짜 경계·KST 회귀 테스트.
 *
 * 실행(미러를 건드리지 않는다 — `sync-local.sh` 없이 돈다):
 *   cd ~/.node-local/themeal && NODE_PATH=$PWD/node_modules \
 *     TSX_TSCONFIG_PATH=<baseUrl=NFS루트 인 임시 tsconfig> \
 *     node --import tsx --test <NFS>/src/lib/__tests__/dates.test.ts
 *
 * 고정하는 계약:
 * 1. 달력 날짜는 시간대를 갖지 않는 `YYYY-MM-DD` 문자열이고, `todayKst()` 는 서버
 *    로컬 시간대와 무관하게 **KST 자정 경계**에서만 바뀐다.
 * 2. DB 로 가는 날짜는 항상 **UTC 자정**이다. 로컬 자정으로 만들면 KST(+9)에서
 *    전날로 잘려 하루가 밀린다(2026-09-11 실측으로 재현).
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  InvalidInputError,
  MAX_RANGE_DAYS,
  addDays,
  ageOn,
  assertDateString,
  assertRange,
  compareDateStrings,
  countDays,
  dbDateRange,
  eachDateInRange,
  fromDbDate,
  isDateString,
  monthBounds,
  toDbDate,
  todayKst,
} from '@/lib/dates'

test('todayKst 는 KST 자정 경계에서만 날짜가 바뀐다', () => {
  // 2026-09-11 23:59:59.999 KST = 14:59:59.999Z — 아직 9/11
  assert.equal(todayKst(new Date('2026-09-11T14:59:59.999Z')), '2026-09-11')
  // 1ms 뒤 = 9/12 00:00 KST
  assert.equal(todayKst(new Date('2026-09-11T15:00:00.000Z')), '2026-09-12')
  // UTC 자정(= KST 09:00)은 이미 같은 날 오전이다 — UTC 기준으로 읽으면 하루 밀린다
  assert.equal(todayKst(new Date('2026-09-12T00:00:00.000Z')), '2026-09-12')
  // 연말 경계: 12/31 23:30 KST 는 아직 2026년
  assert.equal(todayKst(new Date('2026-12-31T14:30:00.000Z')), '2026-12-31')
  assert.equal(todayKst(new Date('2026-12-31T15:00:00.000Z')), '2027-01-01')
})

test('toDbDate 는 UTC 자정을 만들고 fromDbDate 로 같은 날로 돌아온다', () => {
  for (const date of ['2026-01-01', '2026-02-28', '2026-09-11', '2026-12-31', '2028-02-29']) {
    const stored = toDbDate(date)
    assert.equal(stored.toISOString(), `${date}T00:00:00.000Z`, `${date} 는 UTC 자정이어야 한다`)
    assert.equal(fromDbDate(stored), date, `${date} 왕복이 깨졌다`)
  }
})

test('로컬 자정으로 만든 Date 는 KST 에서 하루 밀린다 — 이 클래스를 막는 것이 toDbDate 의 목적', () => {
  // 서버 로컬 시간대가 KST 일 때 `new Date(2026, 8, 12)` 는 2026-09-11T15:00Z 이고,
  // Prisma `@db.Date` 는 UTC 날짜만 잘라 9/11 로 저장한다(실측 P2002 유니크 충돌).
  const localMidnight = new Date(2026, 8, 12, 0, 0, 0)
  const utcDatePart = localMidnight.toISOString().slice(0, 10)
  if (localMidnight.getTimezoneOffset() < 0) {
    assert.notEqual(utcDatePart, '2026-09-12', '동쪽 시간대에서는 로컬 자정이 전날 UTC 다')
  }
  assert.equal(fromDbDate(toDbDate('2026-09-12')), '2026-09-12')
})

test('isDateString 은 형식과 실재 여부를 둘 다 본다', () => {
  for (const good of ['2026-09-11', '2028-02-29', '1900-01-01']) {
    assert.equal(isDateString(good), true, `${good} 는 유효해야 한다`)
  }
  for (const bad of [
    '2026-9-11',
    '2026-09-1',
    '2026-13-01',
    '2026-00-10',
    '2026-02-30',
    '2027-02-29', // 평년
    '2026-09-11T00:00:00Z',
    ' 2026-09-11',
    '',
    null,
    20260911,
  ]) {
    assert.equal(isDateString(bad), false, `${String(bad)} 는 거부돼야 한다`)
  }
  assert.throws(() => assertDateString('2026-02-30'), InvalidInputError)
})

test('addDays 는 월·연·윤년 경계를 넘는다', () => {
  assert.equal(addDays('2026-09-30', 1), '2026-10-01')
  assert.equal(addDays('2026-10-01', -1), '2026-09-30')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2027-01-01', -1), '2026-12-31')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29') // 윤년
  assert.equal(addDays('2027-02-28', 1), '2027-03-01') // 평년
  assert.equal(addDays('2026-09-11', 0), '2026-09-11')
})

test('구간 계산과 상한', () => {
  assert.equal(countDays('2026-09-11', '2026-09-11'), 1)
  assert.equal(countDays('2026-09-01', '2026-09-30'), 30)
  assert.equal(eachDateInRange('2026-09-29', '2026-10-01').join(','), '2026-09-29,2026-09-30,2026-10-01')
  assert.throws(() => assertRange('2026-09-12', '2026-09-11'), InvalidInputError)
  // 상한을 넘기면 던진다 — 없으면 from=1900 한 방으로 테이블 전체를 훑는다
  assert.throws(() => assertRange('2026-01-01', addDays('2026-01-01', MAX_RANGE_DAYS)), InvalidInputError)
  assert.doesNotThrow(() => assertRange('2026-01-01', addDays('2026-01-01', MAX_RANGE_DAYS - 1)))
})

test('dbDateRange 는 양 끝을 포함하는 UTC 자정 경계다', () => {
  const range = dbDateRange('2026-09-01', '2026-09-30')
  assert.equal(range.gte.toISOString(), '2026-09-01T00:00:00.000Z')
  assert.equal(range.lte.toISOString(), '2026-09-30T00:00:00.000Z')
})

test('monthBounds 는 그 달의 1일과 말일', () => {
  assert.deepEqual(monthBounds('2026-09-11'), { from: '2026-09-01', to: '2026-09-30' })
  assert.deepEqual(monthBounds('2026-02-05'), { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(monthBounds('2028-02-05'), { from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(monthBounds('2026-12-31'), { from: '2026-12-01', to: '2026-12-31' })
})

test('ageOn 은 생일 전후로 갈린다', () => {
  assert.equal(ageOn('1990-09-12', '2026-09-11'), 35) // 생일 하루 전
  assert.equal(ageOn('1990-09-11', '2026-09-11'), 36) // 생일 당일
  assert.equal(ageOn('1990-01-01', '2026-12-31'), 36)
  assert.equal(ageOn('2026-01-01', '2026-06-01'), 0)
})

test('compareDateStrings 는 사전순 = 시간순', () => {
  assert.equal(compareDateStrings('2026-09-11', '2026-09-12'), -1)
  assert.equal(compareDateStrings('2026-10-01', '2026-09-30'), 1)
  assert.equal(compareDateStrings('2026-09-11', '2026-09-11'), 0)
})
