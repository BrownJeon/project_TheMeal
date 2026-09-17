/**
 * 영양 채우기 **요약 문구** 회귀 테스트 (2026-09-15 사용자 보고).
 *
 * ── 왜 테스트로 고정하나 ────────────────────────────────────────────────────
 * 2026-09-15 에 **아무것도 안 채워졌는데 `3개 중 2개를 채웠어요` 가 떴다.** 재료 단위가
 * `개` 인데 검색 결과가 `100g` 기준이라 값을 버린 경우인데, 훅은 응답을 받은 것만으로
 * `found` 를 세고 있었다. 화면은 줄마다 `단위를 바꾼 뒤 다시 찾으세요` 를 띄우고 요약은
 * `채웠어요` 라고 말하니, 사용자는 **어느 쪽을 믿어야 할지 알 수 없다.**
 *
 * 고정하는 계약: **요약의 `N개를 채웠어요` 는 실제로 값이 들어간 줄의 수다.**
 * 응답을 받았지만 값을 넣지 못한 줄은 `found` 가 아니라 따로 센다.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { fillSummaryMessage } from '../nutritionActions'

test('값이 들어간 줄만 "채웠어요" 로 센다', () => {
  assert.equal(fillSummaryMessage({ found: 2, notfound: 1, failed: 0, skipped: 0, mismatch: 0 }), '3개 중 2개를 채웠어요 · 못 찾음 1개')
})

test('단위가 안 맞아 못 채운 줄은 채운 것으로 세지 않는다', () => {
  // 2026-09-15 실제 상황: 양배추·믹스너트는 찾았지만 `개` 단위라 값을 못 넣었고,
  // 드레싱은 못 찾았다. 채워진 줄은 **0개**다.
  assert.equal(
    fillSummaryMessage({ found: 0, notfound: 1, failed: 0, skipped: 0, mismatch: 2 }),
    '3개 중 0개를 채웠어요 · 못 찾음 1개 · 단위 안 맞음 2개',
  )
})

test('전부 단위가 안 맞으면 총 개수에 들어가되 채운 것은 0 이다', () => {
  assert.equal(fillSummaryMessage({ found: 0, notfound: 0, failed: 0, skipped: 0, mismatch: 3 }), '3개 중 0개를 채웠어요 · 단위 안 맞음 3개')
})

test('셀 것이 없으면 그렇게 말한다', () => {
  assert.equal(fillSummaryMessage({ found: 0, notfound: 0, failed: 0, skipped: 0, mismatch: 0 }), '영양을 찾을 항목이 없어요')
})
