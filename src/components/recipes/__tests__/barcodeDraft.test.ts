/**
 * 바코드 조회 결과 → 등록 폼 초기값 회귀 테스트 — 설계안 §7-1(1)(4).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **출처가 저장 후에도 남는다**(`summary`) — `RecipeInput` 에 출처 필드가 없다
 *  ② 모르는 단위는 **수량을 옮기지 않는다** — `300 (모르는 단위)` 를 `300개` 로 바꾸면
 *     재고 매칭과 재료비가 300배 틀어진다
 *  ③ 조리 시간·나라·난이도는 **비워 둔다** — 바코드로 알 수 없는 값을 지어내면
 *     추천에서 엉뚱하게 걸린다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { draftFromProduct, servingLineOf } from '../barcodeDraft'
import { sourceLabelOf } from '../ingredientNutrition'
import type { BarcodeProductDto } from '../../../types/api'

const base: BarcodeProductDto = {
  barcode: '8801007014302',
  name: '김치찌개 밀키트',
  brand: '비비고',
  servingAmount: 460,
  servingUnit: 'g',
  calories: 290,
  carbG: 18,
  proteinG: 19,
  fatG: 15,
  source: 'openfoodfacts',
}

test('브랜드를 제목 앞에 붙이되 이미 들어 있으면 중복하지 않는다', () => {
  assert.equal(draftFromProduct(base).title, '비비고 김치찌개 밀키트')
  assert.equal(
    draftFromProduct({ ...base, name: '비비고 김치찌개' }).title,
    '비비고 김치찌개',
  )
  assert.equal(draftFromProduct({ ...base, brand: null }).title, '김치찌개 밀키트')
})

test('출처는 요약에 남겨 저장 후에도 확인된다', () => {
  const d = draftFromProduct(base)
  assert.equal(d.summary, '바코드 8801007014302 · 출처: openfoodfacts')
  assert.equal(d.sourceLine.includes('openfoodfacts'), true)
  assert.equal(d.sourceLine.includes('저장 전에 확인'), true)
})

test('아는 단위는 1회 제공량을 그대로 재료 수량으로 옮긴다', () => {
  const [row] = draftFromProduct(base).ingredients
  assert.equal(row.name, '김치찌개 밀키트')
  assert.equal(row.amount, '460')
  assert.equal(row.unit, 'g')
})

test('모르는 단위·없는 수량은 1개로 두고 숫자를 옮기지 않는다', () => {
  const unknown = draftFromProduct({ ...base, servingUnit: '컨테이너' }).ingredients[0]
  assert.equal(unknown.amount, '1')
  assert.equal(unknown.unit, '개')

  const missing = draftFromProduct({ ...base, servingAmount: null }).ingredients[0]
  assert.equal(missing.amount, '1')
})

// ── task-014: 조회 결과의 영양을 재료 줄에 싣는다(판단 ⑧) ──────────────────

test('🔴 제공량을 수량으로 썼으면 영양도 그 값으로 나눈다 — 수량과 짝이 맞아야 한다', () => {
  const [row] = draftFromProduct(base).ingredients
  // 460g 짜리 제품 290kcal → 1g당 0.6304kcal. 460 을 곱하면 다시 290 이다.
  assert.equal(row.perUnit?.calories, Math.round((290 / 460) * 10_000) / 10_000)
  assert.equal(Math.round((row.perUnit?.calories ?? 0) * 460), 290)
})

test('제공량을 못 썼으면 `1 개당` = 제품 한 개당이다', () => {
  const [row] = draftFromProduct({ ...base, servingUnit: '컨테이너' }).ingredients
  assert.equal(row.amount, '1')
  assert.equal(row.perUnit?.calories, 290)
})

test('출처는 `바코드 <번호> · <출처>` 앞머리로 웹검색과 구분된다', () => {
  const [row] = draftFromProduct(base).ingredients
  assert.equal(row.nutritionSource, '바코드 8801007014302 · openfoodfacts')
  assert.equal(sourceLabelOf(row), '바코드 8801007014302 · openfoodfacts')
})

test('🔴 영양 네 칸 중 하나라도 없으면 **전부 넣지 않는다** — 합계를 조용히 낮추지 않게', () => {
  const [row] = draftFromProduct({ ...base, fatG: null }).ingredients
  assert.equal(row.perUnit, null)
  assert.equal(row.nutritionSource, null)
})

test('영양은 문자열로 옮기고 모르는 값은 빈 문자열 — 0 으로 지어내지 않는다', () => {
  const d = draftFromProduct({ ...base, carbG: null, proteinG: null, fatG: null })
  assert.equal(d.calories, '290')
  assert.equal(d.carb, '')
  assert.equal(d.protein, '')
  assert.equal(d.fat, '')
})

test('1회 제공량 줄은 모르면 null — `1회 제공량 null` 을 만들지 않는다', () => {
  assert.equal(servingLineOf(base), '1회 제공량 460g')
  assert.equal(servingLineOf({ ...base, servingAmount: null }), null)
  assert.equal(servingLineOf({ ...base, servingUnit: null }), null)
})
