/**
 * 조리 단계 순서 변경(이동 모드) 순수 함수 회귀 테스트 — task-020.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test src/components/recipes/__tests__/stepOrder.test.ts
 *
 * 고정하는 것:
 *  ① 이동은 **끼워 넣기**다 — 맞바꾸기로 구현하면 7번을 1번으로 옮길 때 **누르지도 않은
 *     1번이 7번 자리로 날아간다**. 그래서 "7번이 1번, 나머지는 한 칸씩 내려감"을 못박는다
 *  ② 뺀 다음 넣는 **순서**가 아래로 옮길 때 한 칸 어긋나지 않게 한다
 *  ③ `texts → rows → texts` 왕복이 글자를 **그대로** 돌려준다 — 저장 계약(`string[]`)이
 *     바뀌지 않았음이 여기서 지켜진다. id 는 React key 전용이라 왕복에서 사라진다
 *  ④ **단계 1개면 들 수 없다**(옮길 자리가 0개인데 안내문은 번호를 누르라고 한다)
 *  ⑤ 들림은 **배열에서 파생**된다 — 그 줄이 지워지면 들림도 사라진다(저장된 플래그가 아니다)
 *  ⑥ 안내 문장 4종이 데모(`docs/demo/task-020-step-reorder-v1.html`)와 **글자까지** 같다
 *  ⑦ **손잡이 갈래**가 네 갈래 중 어느 것인지 — 틀리면 누른 줄이 아닌 줄이 움직인다
 *  ⑧ 이동 뒤 **포커스가 돌아갈 자리** — 꺼진 버튼으로 보내면 포커스가 또 날아간다
 *  ⑨ `↑↓` **꺼짐 경계**가 한 곳에서 나온다 — 화면의 `disabled`·색과 포커스 복구가 **같은 답**을
 *     봐야 한다(따로 적으면 JSX 만 고쳐도 테스트가 못 잡는다 · reviewer L9)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MSG_IDLE,
  canLiftRows,
  canNudge,
  emptyStep,
  focusTargetAfterMove,
  handleKindOf,
  indexOfRow,
  liftedOf,
  movedRows,
  msgDrop,
  msgLift,
  msgMove,
  stepRowsFrom,
  stepTexts,
  type StepRow,
} from '../stepOrder'

/** 글자를 그대로 id 로 쓰는 고정 줄 — 어느 줄이 어디로 갔는지 한눈에 보려고. */
const rowsOf = (...texts: string[]): StepRow[] => texts.map((t) => ({ id: t, text: t }))
const ids = (rows: StepRow[]): string[] => rows.map((r) => r.id)

test('movedRows — 7번을 1번 자리로: 끼워 넣기다 (맞바꾸기면 FAIL)', () => {
  const rows = rowsOf('1', '2', '3', '4', '5', '6', '7', '8', '9')
  const next = movedRows(rows, '7', 0)
  assert.deepEqual(ids(next), ['7', '1', '2', '3', '4', '5', '6', '8', '9'])
  // 맞바꾸기였다면 ['7','2','3','4','5','6','1','8','9'] 가 된다 — 누르지도 않은 1번이 날아간다
  assert.equal(indexOfRow(next, '1'), 1)
})

test('movedRows — 아래로 옮길 때 한 칸 어긋나지 않는다 (먼저 빼고 나서 넣는다)', () => {
  const rows = rowsOf('a', 'b', 'c', 'd')
  // 1번(a)을 들고 3번(c, 인덱스 2) 자리를 누르면 a 가 c 뒤로 들어간다 — 데모 `moved()` 와 같다
  assert.deepEqual(ids(movedRows(rows, 'a', 2)), ['b', 'c', 'a', 'd'])
  // 한 칸 아래(↓): a → 인덱스 1
  assert.deepEqual(ids(movedRows(rows, 'a', 1)), ['b', 'a', 'c', 'd'])
  // 한 칸 위(↑): d → 인덱스 2
  assert.deepEqual(ids(movedRows(rows, 'd', 2)), ['a', 'b', 'd', 'c'])
})

test('movedRows — 경계: to 가 음수면 맨 앞, 길이를 넘으면 맨 끝', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.deepEqual(ids(movedRows(rows, 'c', -5)), ['c', 'a', 'b'])
  assert.deepEqual(ids(movedRows(rows, 'a', 99)), ['b', 'c', 'a'])
  // 마지막 인덱스(길이-1)는 꺾이지 않고 그대로 맨 끝이다
  assert.deepEqual(ids(movedRows(rows, 'a', 2)), ['b', 'c', 'a'])
})

test('movedRows — 제자리·모르는 id 는 순서를 바꾸지 않고, 원본을 건드리지 않는다', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.deepEqual(ids(movedRows(rows, 'b', 1)), ['a', 'b', 'c'])
  assert.deepEqual(ids(movedRows(rows, '없는줄', 0)), ['a', 'b', 'c'])
  assert.deepEqual(ids(rows), ['a', 'b', 'c'], '입력 배열이 제자리에서 바뀌면 안 된다')
  assert.notEqual(movedRows(rows, 'a', 1), rows, '새 배열을 돌려준다')
})

test('movedRows — 글자는 줄에 붙어 따라간다 (번호는 자리로만 매긴다)', () => {
  const rows: StepRow[] = [
    { id: 'x1', text: '물을 끓인다' },
    { id: 'x2', text: '면을 넣는다' },
    { id: 'x3', text: '간장을 넣는다' },
  ]
  const next = movedRows(rows, 'x3', 0)
  assert.deepEqual(stepTexts(next), ['간장을 넣는다', '물을 끓인다', '면을 넣는다'])
})

test('movedRows — n=1·n=2 경계', () => {
  const one = rowsOf('a')
  assert.deepEqual(ids(movedRows(one, 'a', 0)), ['a'])
  assert.deepEqual(ids(movedRows(one, 'a', 5)), ['a'])
  const two = rowsOf('a', 'b')
  assert.deepEqual(ids(movedRows(two, 'a', 1)), ['b', 'a'])
  assert.deepEqual(ids(movedRows(two, 'b', 0)), ['b', 'a'])
})

test('stepRowsFrom ↔ stepTexts — 왕복이 글자를 그대로 돌려준다 (저장 계약 유지)', () => {
  const texts = ['두부를 썬다', '', '간장 2큰술을 넣고 조린다']
  const rows = stepRowsFrom(texts)
  assert.deepEqual(stepTexts(rows), texts)
  assert.equal(rows.length, texts.length)
  assert.deepEqual(stepTexts(stepRowsFrom([])), [])
  // 글자가 같아도 줄은 서로 다른 줄이다 — id 가 같으면 React 가 두 줄을 한 줄로 본다
  const dup = stepRowsFrom(['같은 문장', '같은 문장'])
  assert.notEqual(dup[0].id, dup[1].id)
})

test('stepRowsFrom — 순서를 바꿔 왕복해도 글자가 섞이지 않는다', () => {
  const rows = stepRowsFrom(['A', 'B', 'C'])
  const moved = movedRows(rows, rows[2].id, 0)
  assert.deepEqual(stepTexts(moved), ['C', 'A', 'B'])
})

test('emptyStep — 매번 다른 id', () => {
  const a = emptyStep()
  const b = emptyStep()
  assert.equal(a.text, '')
  assert.notEqual(a.id, b.id)
})

test('indexOfRow — 모르는 id·null 은 -1', () => {
  const rows = rowsOf('a', 'b')
  assert.equal(indexOfRow(rows, 'b'), 1)
  assert.equal(indexOfRow(rows, 'z'), -1)
  assert.equal(indexOfRow(rows, null), -1)
})

test('canLiftRows — 단계가 1개면 들 수 없다 (옮길 자리가 0개다)', () => {
  assert.equal(canLiftRows(rowsOf('a')), false)
  assert.equal(canLiftRows([]), false)
  assert.equal(canLiftRows(rowsOf('a', 'b')), true)
})

test('liftedOf — 들림은 배열에서 파생된다 (지워진 줄·1개로 줄어든 목록)', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.equal(liftedOf(rows, 'b'), 'b')
  assert.equal(liftedOf(rows, null), null)
  assert.equal(liftedOf(rows, '지워진줄'), null, '배열에 없는 id 는 들림이 아니다')
  assert.equal(liftedOf(rowsOf('a'), 'a'), null, '1개로 줄면 들림이 사라진다')
})

test('handleKindOf — n=1 은 네 갈래 모두 꺼짐이다 (옮길 자리가 0개다)', () => {
  const one = rowsOf('a')
  assert.equal(handleKindOf(one, null, 0), 'disabled')
  // 들린 id 가 남아 있어도 꺼짐이다 — 들림은 배열에서 파생된다
  assert.equal(handleKindOf(one, 'a', 0), 'disabled')
  assert.equal(handleKindOf([], null, 0), 'disabled')
})

test('handleKindOf — 아무것도 안 들렸으면 모든 줄이 「들기」다', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.deepEqual(
    rows.map((_, i) => handleKindOf(rows, null, i)),
    ['lift', 'lift', 'lift'],
  )
})

test('handleKindOf — 들린 줄 자신은 lifted, 나머지 전부 target (W-2)', () => {
  const rows = rowsOf('a', 'b', 'c', 'd')
  // 가운데 줄
  assert.deepEqual(
    rows.map((_, i) => handleKindOf(rows, 'b', i)),
    ['target', 'lifted', 'target', 'target'],
  )
  // 첫 줄
  assert.deepEqual(
    rows.map((_, i) => handleKindOf(rows, 'a', i)),
    ['lifted', 'target', 'target', 'target'],
  )
  // 끝 줄
  assert.deepEqual(
    rows.map((_, i) => handleKindOf(rows, 'd', i)),
    ['target', 'target', 'target', 'lifted'],
  )
})

test('handleKindOf — n=2 양끝', () => {
  const two = rowsOf('a', 'b')
  assert.deepEqual(
    two.map((_, i) => handleKindOf(two, null, i)),
    ['lift', 'lift'],
  )
  assert.deepEqual(
    two.map((_, i) => handleKindOf(two, 'a', i)),
    ['lifted', 'target'],
  )
  assert.deepEqual(
    two.map((_, i) => handleKindOf(two, 'b', i)),
    ['target', 'lifted'],
  )
})

test('handleKindOf — 지워진 줄의 id 가 남아 있으면 「들기」로 돌아온다', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.deepEqual(
    rows.map((_, i) => handleKindOf(rows, '지워진줄', i)),
    ['lift', 'lift', 'lift'],
  )
})

test('handleKindOf — 범위 밖 인덱스는 꺼짐이다 (target 으로 새지 않는다)', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.equal(handleKindOf(rows, 'a', -1), 'disabled')
  assert.equal(handleKindOf(rows, 'a', 3), 'disabled')
  assert.equal(handleKindOf(rows, null, 99), 'disabled')
})

test('canNudge — 첫 줄은 ↑ 가 꺼지고 끝 줄은 ↓ 가 꺼진다 (반대 방향은 살아 있다)', () => {
  const rows = rowsOf('a', 'b', 'c')
  assert.equal(canNudge(rows, 0, 'up'), false, '맨 위에서 ↑')
  assert.equal(canNudge(rows, 0, 'down'), true, '맨 위에서 ↓ 는 살아 있다')
  assert.equal(canNudge(rows, 2, 'down'), false, '맨 끝에서 ↓')
  assert.equal(canNudge(rows, 2, 'up'), true, '맨 끝에서 ↑ 는 살아 있다')
  // 가운데 줄은 양쪽 다 살아 있다
  assert.equal(canNudge(rows, 1, 'up'), true)
  assert.equal(canNudge(rows, 1, 'down'), true)
})

test('canNudge — n=1 은 양 방향 모두 꺼짐이다 (옮길 자리가 0개다)', () => {
  const one = rowsOf('a')
  assert.equal(canNudge(one, 0, 'up'), false)
  assert.equal(canNudge(one, 0, 'down'), false)
  assert.equal(canNudge([], 0, 'up'), false)
  assert.equal(canNudge([], 0, 'down'), false)
})

test('canNudge — n=2 는 두 줄 모두 한 방향만 살아 있다', () => {
  const two = rowsOf('a', 'b')
  assert.deepEqual(
    two.map((_, i) => canNudge(two, i, 'up')),
    [false, true],
  )
  assert.deepEqual(
    two.map((_, i) => canNudge(two, i, 'down')),
    [true, false],
  )
})

test('canNudge — 범위 밖 인덱스는 양 방향 모두 꺼짐이다 (경계가 새지 않는다)', () => {
  const rows = rowsOf('a', 'b', 'c')
  for (const i of [-1, -5, 3, 99]) {
    assert.equal(canNudge(rows, i, 'up'), false, `i=${i} up`)
    assert.equal(canNudge(rows, i, 'down'), false, `i=${i} down`)
  }
})

test('focusTargetAfterMove — 누른 방향 버튼으로 돌아간다', () => {
  const rows = rowsOf('a', 'b', 'c', 'd')
  assert.deepEqual(focusTargetAfterMove(rows, 'b', 'up'), { id: 'b', part: 'up' })
  assert.deepEqual(focusTargetAfterMove(rows, 'c', 'down'), { id: 'c', part: 'down' })
})

test('focusTargetAfterMove — 그 버튼이 꺼졌으면 그 줄 손잡이로 (맨 위 ↑ · 맨 끝 ↓)', () => {
  const rows = rowsOf('a', 'b', 'c')
  // ↑ 를 눌러 맨 위에 닿았다 → ↑ 가 disabled 가 되므로 손잡이로 보낸다
  assert.deepEqual(focusTargetAfterMove(rows, 'a', 'up'), { id: 'a', part: 'handle' })
  // ↓ 를 눌러 맨 끝에 닿았다
  assert.deepEqual(focusTargetAfterMove(rows, 'c', 'down'), { id: 'c', part: 'handle' })
  // 반대 방향은 맨 위·맨 끝에서도 살아 있다
  assert.deepEqual(focusTargetAfterMove(rows, 'a', 'down'), { id: 'a', part: 'down' })
  assert.deepEqual(focusTargetAfterMove(rows, 'c', 'up'), { id: 'c', part: 'up' })
})

test('focusTargetAfterMove — 줄이 사라졌으면 돌아갈 데가 없다 / n=1 은 손잡이', () => {
  const rows = rowsOf('a', 'b')
  assert.equal(focusTargetAfterMove(rows, '지워진줄', 'up'), null)
  // ↑↓ 는 들린 줄에만 그려지고 n=1 이면 들리지 않는다 → 손잡이
  assert.deepEqual(focusTargetAfterMove(rowsOf('a'), 'a', 'up'), { id: 'a', part: 'handle' })
  assert.deepEqual(focusTargetAfterMove(rowsOf('a'), 'a', 'down'), { id: 'a', part: 'handle' })
})

test('focusTargetAfterMove — n=2 에서 한 칸 이동 뒤에는 늘 손잡이다', () => {
  // 2줄에서는 어느 줄이든 한쪽 끝이라 누른 방향 버튼이 꺼진다
  const two = rowsOf('a', 'b')
  assert.deepEqual(focusTargetAfterMove(two, 'a', 'up'), { id: 'a', part: 'handle' })
  assert.deepEqual(focusTargetAfterMove(two, 'b', 'down'), { id: 'b', part: 'handle' })
})

test('canNudge ↔ focusTargetAfterMove — 꺼짐 경계가 한 곳에서 나온다 (단일 출처)', () => {
  // 화면의 `disabled`·꺼짐 색과 포커스 복구가 **같은 판정**을 봐야 한다. 경계를 양쪽에 따로
  // 적으면 이 등식이 깨지고 포커스가 **꺼진 버튼으로** 가서 `body` 로 떨어진다(reviewer L9).
  for (const rows of [rowsOf('a'), rowsOf('a', 'b'), rowsOf('a', 'b', 'c', 'd')]) {
    for (const dir of ['up', 'down'] as const) {
      rows.forEach((row, i) => {
        assert.deepEqual(
          focusTargetAfterMove(rows, row.id, dir),
          { id: row.id, part: canNudge(rows, i, dir) ? dir : 'handle' },
          `n=${rows.length} i=${i} ${dir}`,
        )
      })
    }
  }
})

test('안내 문장 — 데모와 글자까지 같다', () => {
  assert.equal(MSG_IDLE, '이동할 단계의 번호를 누르세요.')
  assert.equal(msgLift(7), '7단계를 들었습니다. 위로·아래로 또는 옮길 자리의 번호를 누르세요.')
  assert.equal(msgMove(7, 6), '7단계가 6단계로 올라갔습니다.')
  assert.equal(msgMove(1, 3), '1단계가 3단계로 내려갔습니다.')
  assert.equal(msgDrop(3), '이동을 마쳤습니다. 지금 3단계입니다.')
})
