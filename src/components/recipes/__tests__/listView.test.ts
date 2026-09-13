/**
 * 목록 보기 3종 회귀 테스트 (피드백 1-2).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **기본은 타일**이지만, **이미 저장된 선택은 덮지 않는다** — 기본값을 바꾸면서
 *     저장값까지 갈아엎으면 카드형으로 쓰던 사용자의 선택이 조용히 사라진다
 *  ② 저장 키는 그대로다(`themeal.recipes.view`). 키를 바꾸면 전원이 기본값으로 초기화된다
 *  ③ 토글 순서는 **타일 · 카드 · 문구**
 *  ④ 타일만 별점 정렬 — 큰 타일(별점 4.5↑)이 위로 와야 한다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_VIEW, VIEWS, VIEW_KEY, parseView, sortForView } from '../listView'

test('기본 보기는 타일', () => {
  assert.equal(DEFAULT_VIEW, 'tile')
})

test('토글 순서는 타일 · 카드 · 문구', () => {
  assert.deepEqual([...VIEWS], ['tile', 'feed', 'text'])
})

test('저장 키는 바뀌지 않았다 — 기존 선택을 계속 읽는다', () => {
  assert.equal(VIEW_KEY, 'themeal.recipes.view')
})

test('parseView — 기존 저장값(feed·tile)은 그대로 살아난다', () => {
  assert.equal(parseView('feed'), 'feed')
  assert.equal(parseView('tile'), 'tile')
  assert.equal(parseView('text'), 'text')
})

test('parseView — 없/모르는 값은 null(호출부가 기본값을 쓴다)', () => {
  assert.equal(parseView(null), null)
  assert.equal(parseView(undefined), null)
  assert.equal(parseView(''), null)
  assert.equal(parseView('grid'), null)
  assert.equal(parseView(3), null)
})

test('sortForView — 타일만 별점순, 나머지는 최근 등록순', () => {
  assert.equal(sortForView('tile'), 'rating')
  assert.equal(sortForView('feed'), 'recent')
  assert.equal(sortForView('text'), 'recent')
})
