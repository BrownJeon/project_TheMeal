/**
 * 구매 단위 유추 회귀 테스트 — 피드백 2-3.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 양념은 **레시피 사용량을 쓰지 않는다**(`간장 1큰술` → `1병`)
 *  ② 소분 구매재료는 레시피 사용량이 곧 구매량이다(`돼지고기 300g` → `300g`)
 *  ③ **모르면 비운다** — `null` 이지 `0`·`1` 이 아니다
 *  ④ 긴 낱말이 먼저 걸린다(`고추장` 이 `고추` 로 접히지 않는다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  COOKING_ONLY_UNITS,
  classifyPurchase,
  findSeasoningRule,
  purchaseAmountFor,
} from '../purchaseUnits'

test('양념 — 레시피 사용량이 아니라 포장 단위로 채운다', () => {
  assert.deepEqual(purchaseAmountFor('간장', 1, '큰술'), { quantity: 1, unit: '병' })
  assert.deepEqual(purchaseAmountFor('진간장', 2, '큰술'), { quantity: 1, unit: '병' })
  assert.deepEqual(purchaseAmountFor('고춧가루', 3, '큰술'), { quantity: 1, unit: '봉' })
  assert.deepEqual(purchaseAmountFor('고추장', 1, '큰술'), { quantity: 1, unit: '통' })
  // 사용량이 g 로 적혀 있어도 양념이면 포장 단위가 이긴다 — `소금 5g` 을 사러 갈 수는 없다.
  assert.deepEqual(purchaseAmountFor('소금', 5, 'g'), { quantity: 1, unit: '봉' })
})

test('양념 — 이름이 붙어 있어도(정규화·부분일치) 걸린다', () => {
  assert.equal(classifyPurchase('양조 간장'), 'SEASONING')
  assert.equal(classifyPurchase('다진 마늘'), 'SEASONING')
  assert.equal(classifyPurchase('참기름 (고소한)'), 'SEASONING')
})

test('소분 구매재료 — 레시피 사용량이 곧 구매량', () => {
  assert.deepEqual(purchaseAmountFor('돼지고기', 300, 'g'), { quantity: 300, unit: 'g' })
  assert.deepEqual(purchaseAmountFor('계란', 2, '개'), { quantity: 2, unit: '개' })
  assert.equal(classifyPurchase('돼지고기'), 'PORTIONED')
  // 생마늘은 소분 구매다 — `다진마늘`(양념)과 갈라야 한다.
  assert.equal(classifyPurchase('마늘'), 'PORTIONED')
})

test('모르면 비운다 — 조리 전용 단위는 구매량을 지어내지 않는다', () => {
  assert.deepEqual(purchaseAmountFor('대파', 1, '줌'), { quantity: null, unit: null })
  assert.deepEqual(purchaseAmountFor('밥', 1, '컵'), { quantity: null, unit: null })
  for (const unit of COOKING_ONLY_UNITS) {
    const got = purchaseAmountFor('알수없는재료', 1, unit)
    assert.equal(got.quantity, null, `${unit} 는 구매 단위가 아니다`)
    assert.equal(got.unit, null)
  }
})

test('수량이 없는 재료는 수량만 비고 단위는 남는다', () => {
  assert.deepEqual(purchaseAmountFor('양파', null, '개'), { quantity: null, unit: '개' })
  assert.deepEqual(purchaseAmountFor('양파', null, null), { quantity: null, unit: null })
  assert.deepEqual(purchaseAmountFor('양파', 1, ''), { quantity: 1, unit: null })
})

test('긴 낱말이 먼저 걸린다 — 짧은 낱말이 뒤에 추가돼도 안 접힌다', () => {
  assert.equal(findSeasoningRule('고추장')?.unit, '통')
  assert.equal(findSeasoningRule('후춧가루')?.unit, '봉')
  assert.equal(findSeasoningRule('베이킹파우더')?.unit, '봉')
})

test('빈 이름·비문자열은 양념이 아니다(아무것도 유추하지 않는다)', () => {
  assert.equal(findSeasoningRule(''), null)
  assert.equal(findSeasoningRule(null), null)
  assert.equal(findSeasoningRule(123), null)
  assert.equal(classifyPurchase(''), 'PORTIONED')
})
