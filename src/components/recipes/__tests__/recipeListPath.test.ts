/**
 * 목록 쿼리 조립 회귀 테스트 — 설계안 §7-1(2)(4).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **필터 칩의 조건이 손실 없이 쿼리스트링에 실린다.** 화면이 칩 정의를 다시 적으면
 *     `minRating`·`hasVideo` 처럼 계약 타입에 늦게 들어온 이름이 조용히 빠지고,
 *     그러면 "눌러도 아무 일이 없는 칩"이 된다(설계안이 지목한 실패 모드).
 *  ② 검색어는 trim 하고 빈 값이면 아예 싣지 않는다 — `?q=` 로 빈 조건을 보내면
 *     서버가 "빈 문자열 검색"으로 해석할 여지가 생긴다.
 *  ③ 타일 뷰의 기본 정렬(`sort=rating`)과 커서가 그대로 붙는다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { recipeListPath } from '../recipeActions'
import { RECIPE_FILTER_CHIPS } from '@/lib/recipes/taxonomy'

const paramsOf = (path: string): Record<string, string> => {
  const qs = path.includes('?') ? path.slice(path.indexOf('?') + 1) : ''
  return Object.fromEntries(new URLSearchParams(qs))
}

test('조건이 없으면 쿼리스트링을 붙이지 않는다', () => {
  assert.equal(recipeListPath({}), '/api/recipes')
})

test('필터 칩의 조건이 이름 그대로 실린다', () => {
  for (const chip of RECIPE_FILTER_CHIPS) {
    const got = paramsOf(recipeListPath({ chip: chip.query }))
    for (const [key, value] of Object.entries(chip.query)) {
      assert.equal(got[key], value, `${chip.key} 칩의 ${key} 가 빠졌다`)
    }
  }
})

test('별점 4.5↑ 칩은 minRating 으로, 영상 칩은 hasVideo 로 나간다', () => {
  const top = RECIPE_FILTER_CHIPS.find((c) => c.key === 'top')
  const video = RECIPE_FILTER_CHIPS.find((c) => c.key === 'video')
  assert.ok(top && video)
  assert.equal(paramsOf(recipeListPath({ chip: top.query })).minRating, '4.5')
  assert.equal(paramsOf(recipeListPath({ chip: video.query })).hasVideo, '1')
})

test('검색어는 trim 하고, 비어 있으면 싣지 않는다', () => {
  assert.equal(paramsOf(recipeListPath({ q: '  두부  ' })).q, '두부')
  assert.equal(recipeListPath({ q: '   ' }), '/api/recipes')
  assert.equal(recipeListPath({ q: '' }), '/api/recipes')
})

test('정렬·개수·커서가 함께 붙는다', () => {
  const got = paramsOf(recipeListPath({ sort: 'rating', limit: 24, cursor: 'abc123' }))
  assert.deepEqual(got, { sort: 'rating', limit: '24', cursor: 'abc123' })
})

test('cursor 가 null 이면 싣지 않는다 — 첫 페이지 요청과 같은 주소가 된다', () => {
  assert.equal(recipeListPath({ cursor: null, limit: 24 }), '/api/recipes?limit=24')
})

test('검색어의 & · = 는 인코딩된다(쿼리 구조를 깨지 않는다)', () => {
  const path = recipeListPath({ q: 'a&b=c' })
  assert.ok(path.includes('q=a%26b%3Dc'), path)
  assert.equal(paramsOf(path).q, 'a&b=c')
})
