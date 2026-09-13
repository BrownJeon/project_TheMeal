/**
 * 스와이프 덱 제스처 판정 회귀 테스트 — task-010 완료 기준 3.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 탭 판정은 **맨해튼 거리**(`|dx|+|dy|`)다 — 유클리드로 바꾸면 (5,4) 가 탭이 아니게 된다
 *  ② 경계는 전부 **미만/초과**다 — `dy === -80` 도, `|dx| === 60` 도 아무 일이 없다
 *  ③ 판정 순서는 **탭 → 위 → 좌우** — 대각선으로 밀면 "선택"이 이긴다
 *  ④ **왼쪽으로 미는 것이 다음**이고, **키보드 `→` 도 다음**이다(방향이 반대인 것이 정상)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyGesture, classifyKey, type DeckGesture } from '../deckGesture'

const CASES: readonly [number, number, DeckGesture][] = [
  [0, 0, 'tap'],
  [5, 4, 'tap'], // 합 9 — 미만
  [6, 5, 'none'], // 합 11 — 탭도 아니고 어느 임계값도 못 넘는다
  [0, -81, 'pick'],
  [0, -80, 'none'], // 경계는 **미만**이라 -80 은 선택이 아니다
  [-61, 0, 'next'],
  [61, 0, 'prev'],
  [-61, -81, 'pick'], // 위가 좌우를 이긴다
  [-60, 0, 'none'], // 경계는 **초과**라 60 은 안 넘어간다
  [60, 0, 'none'],
]

test('classifyGesture — 임계값 표', () => {
  for (const [dx, dy, expected] of CASES) {
    assert.equal(classifyGesture(dx, dy), expected, `(${dx}, ${dy})`)
  }
})

test('classifyGesture — 아래로 밀어도 아무 일이 없다(되돌아온다)', () => {
  assert.equal(classifyGesture(0, 120), 'none')
  assert.equal(classifyGesture(0, 81), 'none')
})

test('classifyGesture — 대각선: 위가 충분하면 좌우보다 먼저 이긴다', () => {
  assert.equal(classifyGesture(200, -81), 'pick')
  assert.equal(classifyGesture(-200, -81), 'pick')
  // 위가 모자라면 좌우로 떨어진다
  assert.equal(classifyGesture(-200, -79), 'next')
  assert.equal(classifyGesture(200, -79), 'prev')
})

test('classifyKey — 화살표 방향은 스와이프의 반대다(캐러셀 규약)', () => {
  assert.equal(classifyKey('ArrowRight'), 'next')
  assert.equal(classifyKey('ArrowLeft'), 'prev')
  assert.equal(classifyKey('ArrowUp'), 'pick')
  assert.equal(classifyKey('Enter'), 'tap')
  assert.equal(classifyKey(' '), 'tap')
  assert.equal(classifyKey('ArrowDown'), 'none')
  assert.equal(classifyKey('a'), 'none')
})
