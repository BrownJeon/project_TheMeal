/**
 * 피드백 1-7 — **바코드 백그라운드 조회** 회귀 테스트. DB·네트워크 없이 전부 돈다.
 *
 * 실행:
 *   cd ~/.node-local/themeal && TSX_TSCONFIG_PATH=<tsconfig> \
 *     node --import tsx --test <NFS>/src/lib/ingest/__tests__/barcodeBackground.test.ts
 *
 * 고정하는 것 — 전부 **깨져도 조용한** 종류다:
 *  1. `ProductBarcode` 행 하나가 뜻하는 네 상태가 서로 섞이지 않는다
 *     (특히 **'찾는 중' ≠ '찾아봤는데 없음'** — 후자는 30일 TTL 이 걸려 있다)
 *  2. 유령 pending 은 나이로 걸러진다(서버가 죽어도 영원히 '찾는 중'이 남지 않는다)
 *  3. 진행률은 시간에 따라 움직이되 **끝나기 전에는 100 이 되지 않는다**
 *  4. pending 유효기간이 웹검색 최대 소요보다 길다(도는 조회를 죽은 것으로 오인하지 않는다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BARCODE_STAGE_PROGRESS,
  NOT_FOUND_TTL_MS,
  PENDING_PROGRESS_MAX,
  PENDING_TTL_MS,
  SOURCE_NOT_FOUND,
  SOURCE_OPEN_FOOD_FACTS,
  SOURCE_PENDING,
  WEBSEARCH_EXPECTED_MS,
  WEBSEARCH_TIMEOUT_MS,
  classifyBarcodeRow,
  pendingProgress,
} from '../barcode'

const NOW = Date.UTC(2026, 8, 12, 12, 0, 0)

/** `ageMs` 만큼 전에 갱신된 행. 음수면 미래(시계 역행) 행이다. */
const row = (source: string, notFound: boolean, ageMs: number) => ({
  source,
  notFound,
  updatedAt: new Date(NOW - ageMs),
})

// ── 1. 행 하나가 뜻하는 네 상태 ─────────────────────────────────────────

test('행이 없으면 none — 조회한 적이 없다', () => {
  assert.equal(classifyBarcodeRow(null, NOW), 'none')
})

test('찾은 제품은 나이를 안 탄다 — 캐시에 TTL 이 걸린 것은 "못 찾음"뿐이다', () => {
  assert.equal(classifyBarcodeRow(row(SOURCE_OPEN_FOOD_FACTS, false, 0), NOW), 'product')
  assert.equal(
    classifyBarcodeRow(row(SOURCE_OPEN_FOOD_FACTS, false, NOT_FOUND_TTL_MS * 100), NOW),
    'product',
  )
})

test("'찾는 중'과 '찾아봤는데 없음'은 다른 상태다", () => {
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, 1_000), NOW), 'pending')
  assert.equal(classifyBarcodeRow(row(SOURCE_NOT_FOUND, true, 1_000), NOW), 'notfound')
  // 표식 문자열 자체가 겹치면 두 상태를 구분할 수 없다.
  assert.notEqual(SOURCE_PENDING, SOURCE_NOT_FOUND)
})

test('pending 은 notFound=false 인데도 제품으로 읽히지 않는다', () => {
  // `source` 를 먼저 보지 않으면 빈 이름의 pending 행이 "제품"으로 나가 화면에 빈 카드가 뜬다.
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, 0), NOW), 'pending')
})

// ── 2. 유령 pending / 만료된 못 찾음 ────────────────────────────────────

test('오래된 pending 은 없는 것으로 본다 — 서버가 죽어도 영원히 찾는 중이 되지 않는다', () => {
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, PENDING_TTL_MS - 1), NOW), 'pending')
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, PENDING_TTL_MS), NOW), 'none')
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, PENDING_TTL_MS + 1), NOW), 'none')
})

test('오래된 pending 은 "못 찾음"으로 굳지 않는다 — 30일 TTL 을 물려주면 안 된다', () => {
  // 아주 오래된 pending 도 결과는 `none`(=다시 조회)이지 `notfound`·`product` 가 아니다.
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, NOT_FOUND_TTL_MS * 2), NOW), 'none')
})

test('못 찾음은 30일까지만 유효하다 — 나중에 등재될 수 있다', () => {
  assert.equal(classifyBarcodeRow(row(SOURCE_NOT_FOUND, true, NOT_FOUND_TTL_MS - 1), NOW), 'notfound')
  assert.equal(classifyBarcodeRow(row(SOURCE_NOT_FOUND, true, NOT_FOUND_TTL_MS), NOW), 'none')
})

test('시계가 뒤로 갔을 때(미래 행) 살아 있는 조회를 죽이지 않는다', () => {
  assert.equal(classifyBarcodeRow(row(SOURCE_PENDING, false, -5_000), NOW), 'pending')
})

// ── 3. 진행률 ───────────────────────────────────────────────────────────

test('진행률은 웹검색 기준점에서 시작한다', () => {
  assert.equal(pendingProgress(0), BARCODE_STAGE_PROGRESS.websearch)
  // 음수 경과(시계 역행)도 기준점이다 — 막대가 뒤로 가지 않는다.
  assert.equal(pendingProgress(-1_000), BARCODE_STAGE_PROGRESS.websearch)
})

test('진행률은 시간에 따라 움직인다 — 멈춘 것과 도는 것을 구분해야 한다', () => {
  const half = pendingProgress(WEBSEARCH_EXPECTED_MS / 2)
  assert.equal(half, 78) // 60 + (95-60)/2 = 77.5 → 78
  assert.ok(half > pendingProgress(0))

  let prev = -1
  for (let ms = 0; ms <= WEBSEARCH_EXPECTED_MS * 2; ms += 2_500) {
    const now = pendingProgress(ms)
    assert.ok(now >= prev, `진행률이 뒤로 갔다 (${ms}ms: ${prev} → ${now})`)
    prev = now
  }
})

test('예상보다 오래 걸려도 100 이 되지 않는다 — 다 됐는데 안 넘어가는 것처럼 보인다', () => {
  assert.equal(pendingProgress(WEBSEARCH_EXPECTED_MS), PENDING_PROGRESS_MAX)
  assert.equal(pendingProgress(WEBSEARCH_EXPECTED_MS * 10), PENDING_PROGRESS_MAX)
  assert.ok(PENDING_PROGRESS_MAX < BARCODE_STAGE_PROGRESS.done)
})

test('단계 기준점은 조회 순서대로 커진다', () => {
  const { cache, openfoodfacts, websearch, done } = BARCODE_STAGE_PROGRESS
  assert.ok(cache < openfoodfacts)
  assert.ok(openfoodfacts < websearch)
  assert.ok(websearch < done)
  assert.equal(done, 100)
})

// ── 4. 상수 사이의 불변식 ───────────────────────────────────────────────

test('pending 유효기간은 웹검색 최대 소요(타임아웃 × 재시도 1회)보다 길다', () => {
  // 짧으면 **아직 돌고 있는 조회를 죽은 것으로 보고** 같은 웹검색을 또 시작한다.
  assert.ok(PENDING_TTL_MS > WEBSEARCH_TIMEOUT_MS * 2)
})
