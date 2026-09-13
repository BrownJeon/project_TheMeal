/**
 * 잡 진행 표시 회귀 테스트 — 설계안 §7-1(1) · 계약(`src/types/api.ts`).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 스테퍼 순서는 **계약의 `INGEST_ACTIVE` 그대로**다 — 화면이 자기 목록을 들면
 *     서버가 단계를 늘렸을 때 갈라진다
 *  ② `FAILED` 는 **어디서 멈췄는지 모른다** — 끝까지 갔던 것처럼 그리지 않는다
 *  ③ `DONE` 이면 서버가 뭘 보냈든 막대는 100% — 88% 에 멈춰 있으면 끝난 줄 모른다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INGEST_STEPS,
  fmtDurationSec,
  ingestPercent,
  ingestStepStates,
  metaSubline,
} from '../ingestView'
import { INGEST_ACTIVE } from '../../../types/api'

test('스테퍼 순서는 계약의 INGEST_ACTIVE 와 같다', () => {
  assert.deepEqual([...INGEST_STEPS], [...INGEST_ACTIVE])
  assert.deepEqual(
    [...INGEST_STEPS],
    ['QUEUED', 'DOWNLOADING', 'EXTRACTING', 'ANALYZING'],
  )
})

test('진행 중 단계는 앞은 완료·자기는 진행·뒤는 대기', () => {
  assert.deepEqual(ingestStepStates('EXTRACTING'), ['done', 'done', 'active', 'todo'])
  assert.deepEqual(ingestStepStates('QUEUED'), ['active', 'todo', 'todo', 'todo'])
  assert.deepEqual(ingestStepStates('ANALYZING'), ['done', 'done', 'done', 'active'])
})

test('DONE 은 전부 완료, FAILED 는 전부 대기(어디서 멈췄는지 모른다)', () => {
  assert.deepEqual(ingestStepStates('DONE'), ['done', 'done', 'done', 'done'])
  assert.deepEqual(ingestStepStates('FAILED'), ['todo', 'todo', 'todo', 'todo'])
})

test('퍼센트는 0~100 으로 자르고 DONE 은 무조건 100', () => {
  assert.equal(ingestPercent(42, 'DOWNLOADING'), 42)
  assert.equal(ingestPercent(-5, 'QUEUED'), 0)
  assert.equal(ingestPercent(140, 'ANALYZING'), 100)
  assert.equal(ingestPercent(88, 'DONE'), 100)
  assert.equal(ingestPercent(Number.NaN, 'QUEUED'), 0)
})

test('영상 길이 표기', () => {
  assert.equal(fmtDurationSec(0), '0:00')
  assert.equal(fmtDurationSec(7), '0:07')
  assert.equal(fmtDurationSec(187), '3:07')
  assert.equal(fmtDurationSec(3750), '1:02:30')
  assert.equal(fmtDurationSec(null), null)
  assert.equal(fmtDurationSec(-1), null)
})

test('메타 둘째 줄은 빈 항목을 생략하고, 전부 없으면 null', () => {
  assert.equal(metaSubline('요리하는 준', 187), '요리하는 준 · 3:07')
  assert.equal(metaSubline(null, 187), '3:07')
  assert.equal(metaSubline('요리하는 준', null), '요리하는 준')
  assert.equal(metaSubline('   ', null), null)
  assert.equal(metaSubline(null, null), null)
})
