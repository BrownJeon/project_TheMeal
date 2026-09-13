/**
 * 먹음 토글의 **되돌릴 수 없는 경로**를 고정한다 (사용자 보고 2026-09-13).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 보고: *"달력의 식단기록을 **사진으로 추가**한 후에 체크를 해제하면 식단내역이 사라진다"*
 * 재현: `PATCH /api/meals/:id {eaten:false}` → DB 행 삭제. 사진 기록은 계획이 없어
 *      **돌아갈 곳이 없다** — 사진·AI 가 읽은 항목·사용자가 고친 영양값이 함께 사라진다.
 *
 * 고정하는 것:
 *  ① 계획이 있는 줄은 **즉시** 토글한다(계획이 남으므로 되돌릴 수 있다)
 *  ② 계획이 없는 기록을 끄는 첫 탭은 **보내지 않는다**(arm) — 여기가 이번 결함의 핵심
 *  ③ 같은 줄을 다시 누르면 실행한다
 *  ④ **다른 줄이 무장돼 있으면** 이 줄은 여전히 arm 이다(무장이 줄을 넘어가면 엉뚱한
 *     기록이 한 번에 지워진다 — 목록에서 손가락이 미끄러지는 실제 경로다)
 *  ⑤ 켜는 방향(먹지 않음 → 먹음)은 되돌릴 수 있으므로 언제나 즉시
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { decideToggle, isDestructiveToggle } from '../useEatenToggle'
import type { SlotRow } from '../dayRows'

function row(over: Partial<SlotRow> = {}): SlotRow {
  return {
    key: 'LUNCH:log-1',
    slot: 'LUNCH',
    log: { id: 'log-1' } as SlotRow['log'],
    plan: null,
    name: '김치볶음밥',
    calories: 524,
    eaten: true,
    sourceLabel: '사진',
    ...over,
  }
}

const planned = (over: Partial<SlotRow> = {}): SlotRow =>
  row({ plan: { id: 'plan-1' } as SlotRow['plan'], ...over })

test('계획이 없는 기록을 끄는 것은 파괴적이다', () => {
  assert.equal(isDestructiveToggle(row()), true)
  // 계획이 있으면 계획이 남는다 — 되돌릴 수 있다.
  assert.equal(isDestructiveToggle(planned()), false)
  // 켜는 방향은 무엇도 지우지 않는다.
  assert.equal(isDestructiveToggle(row({ eaten: false })), false)
})

test('① 계획이 있는 줄은 첫 탭에 바로 실행한다', () => {
  assert.deepEqual(decideToggle(planned(), null), { kind: 'run' })
})

test('⑤ 켜는 방향은 언제나 바로 실행한다', () => {
  assert.deepEqual(decideToggle(row({ eaten: false }), null), { kind: 'run' })
  assert.deepEqual(decideToggle(planned({ eaten: false }), null), { kind: 'run' })
})

test('② 계획이 없는 기록의 첫 탭은 보내지 않고 경고한다', () => {
  const d = decideToggle(row(), null)
  assert.equal(d.kind, 'arm')
  assert.ok(d.kind === 'arm' && d.message.includes('김치볶음밥'))
  // "해제"가 아니라 **지워진다**고 말해야 판단할 수 있다.
  assert.ok(d.kind === 'arm' && d.message.includes('지워집니다'))
  assert.ok(d.kind === 'arm' && d.message.includes('한 번 더'))
})

test('③ 같은 줄을 다시 누르면 실행한다', () => {
  const r = row()
  assert.deepEqual(decideToggle(r, r.key), { kind: 'run' })
})

test('④ 무장은 줄을 넘어가지 않는다 — 다른 줄은 여전히 한 번 더 묻는다', () => {
  const other = row({ key: 'DINNER:log-9', name: '된장찌개' })
  const d = decideToggle(other, 'LUNCH:log-1')
  assert.equal(d.kind, 'arm', '다른 줄의 무장으로 이 줄이 지워지면 안 된다')
  assert.ok(d.kind === 'arm' && d.message.includes('된장찌개'))
})
