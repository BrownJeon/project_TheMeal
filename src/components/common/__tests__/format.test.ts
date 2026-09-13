/**
 * 생년월일·나이 회귀 테스트 — 피드백 3-1.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 나이는 **기준일을 받아** 센다(기기 시각이 아니라 KST 오늘) — 생일 당일에 어긋나지 않는다
 *  ② 범위 밖·형식 오류·없는 날짜는 `null` 이다(`<input type=date>` 의 min/max 를 믿지 않는다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BIRTH_DATE_MAX,
  BIRTH_DATE_MIN,
  ageFromBirthDate,
  normalizeBirthDate,
} from '../format'

test('만 나이 — 생일이 지났는지로 한 살이 갈린다', () => {
  // 1990-05-20 생, 기준일 2026-09-12 → 생일 지남
  assert.equal(ageFromBirthDate('1990-05-20', '2026-09-12'), 36)
  // 생일 당일은 이미 만 나이가 올라간다
  assert.equal(ageFromBirthDate('1990-09-12', '2026-09-12'), 36)
  // 생일 하루 전은 아직 아니다 — 여기가 시간대가 어긋나면 틀리는 자리다
  assert.equal(ageFromBirthDate('1990-09-13', '2026-09-12'), 35)
  assert.equal(ageFromBirthDate(null, '2026-09-12'), null)
})

test('생년월일 검증 — 범위 1970~2020', () => {
  assert.equal(normalizeBirthDate('1990-05-20'), '1990-05-20')
  assert.equal(normalizeBirthDate(BIRTH_DATE_MIN), BIRTH_DATE_MIN)
  assert.equal(normalizeBirthDate(BIRTH_DATE_MAX), BIRTH_DATE_MAX)
  assert.equal(normalizeBirthDate('1969-12-31'), null)
  assert.equal(normalizeBirthDate('2021-01-01'), null)
})

test('생년월일 검증 — 형식·없는 날짜는 거른다', () => {
  assert.equal(normalizeBirthDate(''), null)
  assert.equal(normalizeBirthDate(null), null)
  assert.equal(normalizeBirthDate(undefined), null)
  assert.equal(normalizeBirthDate('1990-5-20'), null)
  assert.equal(normalizeBirthDate('1990-13-01'), null)
  // 2월 31일은 Date 가 3월로 굴려 버린다 — 그대로 받으면 저장값이 조용히 달라진다.
  assert.equal(normalizeBirthDate('1990-02-31'), null)
  // 윤년은 통과해야 한다.
  assert.equal(normalizeBirthDate('1992-02-29'), '1992-02-29')
  assert.equal(normalizeBirthDate('1991-02-29'), null)
})
