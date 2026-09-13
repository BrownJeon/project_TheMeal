/**
 * Range 파싱 회귀. 영상 탐색(seek)은 브라우저가 `Range` 로 하는데, 여기가 틀리면
 * "재생은 되는데 중간으로 못 넘어간다" 는 형태로만 드러나 원인을 찾기 어렵다.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { __parseRangeForTest as parseRange } from '../serveFile'

const SIZE = 1000

test('serveFile: 일반 범위', () => {
  assert.deepEqual(parseRange('bytes=0-499', SIZE), { start: 0, end: 499 })
  assert.deepEqual(parseRange('bytes=500-', SIZE), { start: 500, end: 999 })
  // 끝이 파일보다 크면 파일 끝으로 자른다(206 을 돌려주되 존재하는 만큼만).
  assert.deepEqual(parseRange('bytes=900-5000', SIZE), { start: 900, end: 999 })
})

test('serveFile: 접미 범위(bytes=-N) — 마지막 N바이트', () => {
  assert.deepEqual(parseRange('bytes=-200', SIZE), { start: 800, end: 999 })
  // 파일보다 큰 접미 범위는 처음부터다(음수 start 가 되면 안 된다).
  assert.deepEqual(parseRange('bytes=-5000', SIZE), { start: 0, end: 999 })
})

test('serveFile: 헤더가 없거나 쓸 수 없으면 null — 호출부가 전체 응답(200)으로 간다', () => {
  for (const h of [null, '', 'bytes=', 'bytes=-', 'items=0-10', 'bytes=abc-def', 'bytes=500-400', 'bytes=1000-', 'bytes=-0']) {
    assert.equal(parseRange(h, SIZE), null, `${JSON.stringify(h)} 는 null 이어야 한다`)
  }
})
