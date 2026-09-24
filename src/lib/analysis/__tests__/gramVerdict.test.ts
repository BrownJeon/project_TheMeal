/**
 * 목표 그램 대비 판정(`gramVerdict`) 경계값 회귀 테스트 — task-017.
 *
 * 고정하는 계약:
 * 1. 경계는 **양 끝 포함**이다. 정확히 80% 는 `LOW` 가 아니고 정확히 110% 도 `HIGH` 가
 *    아니다 — 딱 맞춘 사용자에게 "부족/초과"라고 말하지 않는다(`macroVerdict` 와 같은 규약).
 * 2. 기준선은 **달력 점과 같은 두 숫자**(`OVER_RATIO`·`LOW_RATIO`)다. 여기가 갈라지면
 *    같은 날이 달력에선 '적정', 탄단지 막대에선 '초과'로 보인다.
 * 3. 목표를 모르면(`targetG <= 0`) **판정을 지어내지 않는다** — `OK`(보류)다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { LOW_RATIO, OVER_RATIO, gramVerdict } from '@/lib/analysis/kdri'
import { LOW_RATIO as MONTH_LOW, OVER_RATIO as MONTH_OVER } from '@/lib/meals/month'

test('달력 점과 탄단지 판정은 같은 경계를 본다 — 정의는 하나다', () => {
  assert.equal(MONTH_LOW, LOW_RATIO)
  assert.equal(MONTH_OVER, OVER_RATIO)
  assert.equal(LOW_RATIO, 0.8)
  assert.equal(OVER_RATIO, 1.1)
})

test('경계는 양 끝 포함 — 정확히 80%·110% 는 적정이다', () => {
  const target = 100
  assert.equal(gramVerdict(79.9, target), 'LOW')
  assert.equal(gramVerdict(80, target), 'OK') // 경계 포함
  assert.equal(gramVerdict(100, target), 'OK')
  assert.equal(gramVerdict(110, target), 'OK') // 경계 포함
  assert.equal(gramVerdict(110.1, target), 'HIGH')
})

test('목표를 모르면 판정을 보류한다 — 못 먹은 것이 아니라 못 센 것이다', () => {
  assert.equal(gramVerdict(0, 0), 'OK')
  assert.equal(gramVerdict(240, 0), 'OK')
  assert.equal(gramVerdict(240, -10), 'OK')
})

test('아무것도 안 먹은 날은 부족이다 — 목표를 아는 한', () => {
  assert.equal(gramVerdict(0, 55), 'LOW')
})

test('승인된 목업의 예시 수치가 그대로 재현된다', () => {
  // 목표 1,630kcal → 탄 245 · 단 55 · 지 48 / 오늘 탄 236 · 단 34 · 지 63
  assert.equal(gramVerdict(236, 245), 'OK') // 96.3%
  assert.equal(gramVerdict(34, 55), 'LOW') // 61.8%
  assert.equal(gramVerdict(63, 48), 'HIGH') // 131.3%
})
