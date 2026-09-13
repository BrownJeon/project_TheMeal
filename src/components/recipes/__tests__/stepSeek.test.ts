/**
 * 조리 단계 ↔ 영상 구간 규칙 회귀 테스트 (피드백 1-5).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **영상이 없으면 누를 수 없다** — 눌러도 아무 일이 없는 버튼은 고장으로 읽힌다
 *  ② `atSec` 이 없는 단계도 누를 수 없다(웹페이지 등록 레시피의 절반이 그렇다)
 *  ③ 하이라이트는 **재생 지점을 넘지 않는 가장 늦은 구간** — 도입부(첫 구간 이전)는 `-1`
 *  ④ `0` 초는 유효한 구간이다(영상 맨 앞). `null`·음수와 섞이면 1단계가 영영 안 칠해진다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { activeStepIndex, canSeekStep, stepAtSec } from '../stepSeek'

test('stepAtSec — 0 은 유효, null·음수·NaN 은 구간 없음', () => {
  assert.equal(stepAtSec({ atSec: 0 }), 0)
  assert.equal(stepAtSec({ atSec: 12.5 }), 12.5)
  assert.equal(stepAtSec({ atSec: null }), null)
  assert.equal(stepAtSec({ atSec: undefined }), null)
  assert.equal(stepAtSec({ atSec: -1 }), null)
  assert.equal(stepAtSec({ atSec: Number.NaN }), null)
})

test('canSeekStep — 영상이 없으면 구간이 있어도 못 누른다', () => {
  assert.equal(canSeekStep({ atSec: 30 }, true), true)
  assert.equal(canSeekStep({ atSec: 30 }, false), false)
  assert.equal(canSeekStep({ atSec: null }, true), false)
})

test('activeStepIndex — 재생 지점을 넘지 않는 가장 늦은 구간', () => {
  const steps = [{ atSec: 0 }, { atSec: 20 }, { atSec: 45 }]
  assert.equal(activeStepIndex(steps, 0), 0)
  assert.equal(activeStepIndex(steps, 19.9), 0)
  assert.equal(activeStepIndex(steps, 20), 1)
  assert.equal(activeStepIndex(steps, 44), 1)
  assert.equal(activeStepIndex(steps, 120), 2)
})

test('activeStepIndex — 첫 구간 이전(도입부)은 -1', () => {
  // 1단계를 칠하면 "지금 1단계를 하는 중"이라고 거짓말을 하게 된다
  assert.equal(activeStepIndex([{ atSec: 8 }, { atSec: 30 }], 3), -1)
})

test('activeStepIndex — 구간이 없는 단계는 건너뛴다', () => {
  const steps = [{ atSec: 5 }, { atSec: null }, { atSec: 40 }]
  assert.equal(activeStepIndex(steps, 10), 0)
  assert.equal(activeStepIndex(steps, 50), 2)
})

test('activeStepIndex — 재생 지점이 없으면(-재생 전) -1', () => {
  assert.equal(activeStepIndex([{ atSec: 0 }], null), -1)
  assert.equal(activeStepIndex([{ atSec: 0 }], Number.NaN), -1)
})

test('activeStepIndex — 구간이 순서대로 있지 않아도 시간으로 고른다', () => {
  // 서버가 `order` 로 정렬해 주지만, 정렬을 믿고 인덱스로 고르면 한 번 어긋났을 때
  // 엉뚱한 단계가 칠해진다 — 시간만 보므로 결과가 같다
  const steps = [{ atSec: 60 }, { atSec: 10 }, { atSec: 35 }]
  assert.equal(activeStepIndex(steps, 40), 2)
  assert.equal(activeStepIndex(steps, 70), 0)
})
