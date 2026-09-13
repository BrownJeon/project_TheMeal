/**
 * 장보기 복귀 경로·합계 회귀 테스트 — 설계안 §7-3.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 복귀 대상을 **한 곳으로 고정하지 않는다** — 냉장고·레시피·추천 세 경로
 *  ② 주소로 받은 값이 그대로 이동 경로가 되지 않는다(`//evil.com` 으로 못 보낸다)
 *  ③ 합계는 **서버의 `checkedTotal`** 이 정답이고, 아직 저장 안 된 금액이 있을 때만
 *     화면 값으로 더한다 — 저장이 끝나면 두 값이 같아진다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  amountText,
  checkedCount,
  choiceOf,
  displayTotal,
  isShoppingOrigin,
  originLabel,
  returnPathOf,
} from '../shoppingView'
import type { ShoppingItemDto, ShoppingListDto } from '../../../types/api'

test('복귀 경로 — 들어온 곳으로 돌아간다', () => {
  assert.equal(returnPathOf('fridge'), '/fridge')
  assert.equal(returnPathOf('recipe', 'r1'), '/recipes/r1')
  assert.equal(returnPathOf('recommend'), '/recommend')
})

test('복귀 경로 — 모르는 출처는 냉장고로. 주소 값이 그대로 경로가 되지 않는다', () => {
  assert.equal(returnPathOf(undefined), '/fridge')
  assert.equal(returnPathOf('//evil.com'), '/fridge')
  assert.equal(returnPathOf('https://evil.com'), '/fridge')
  // 레시피 출처인데 id 가 없으면 목록으로 — 없는 상세로 보내 404 를 만들지 않는다.
  assert.equal(returnPathOf('recipe'), '/recipes')
  // id 는 인코딩된다(경로 조작 방지).
  assert.equal(returnPathOf('recipe', 'a/b'), '/recipes/a%2Fb')
})

test('출처 판정·라벨', () => {
  assert.equal(isShoppingOrigin('fridge'), true)
  assert.equal(isShoppingOrigin('nope'), false)
  assert.equal(originLabel('recipe'), '레시피')
  assert.equal(originLabel('nope'), '냉장고 재고')
})

function shopItem(part: Partial<ShoppingItemDto> & { id: string }): ShoppingItemDto {
  return {
    name: '재료',
    quantity: null,
    unit: null,
    totalPrice: null,
    checked: false,
    source: 'RECIPE',
    substitute: null,
    ...part,
  }
}

function shopList(items: ShoppingItemDto[], checkedTotal: number): ShoppingListDto {
  return {
    id: 'L1',
    title: '장보기',
    recipeId: 'r1',
    recipeTitle: '김치찌개',
    items,
    checkedTotal,
    completedAt: null,
    createdAt: '2026-09-12T00:00:00.000Z',
  }
}

test('합계 — 고치는 중이 아니면 서버의 checkedTotal 을 그대로 쓴다', () => {
  const list = shopList(
    [
      shopItem({ id: 'a', totalPrice: 8900, checked: true }),
      shopItem({ id: 'b', totalPrice: 7200, checked: false }),
    ],
    8900,
  )
  assert.equal(displayTotal(list, new Map()), 8900)
  // 값이 같은 draft 는 "고치는 중"이 아니다 — 서버 값을 계속 쓴다.
  assert.equal(displayTotal(list, new Map([['a', 8900]])), 8900)
})

test('합계 — 아직 저장 안 된 금액이 있으면 화면 값으로 더한다', () => {
  const list = shopList(
    [
      shopItem({ id: 'a', totalPrice: 8900, checked: true }),
      shopItem({ id: 'b', totalPrice: 7200, checked: true }),
    ],
    16100,
  )
  // a 를 9,900 으로 고치는 중 → 9,900 + 7,200
  assert.equal(displayTotal(list, new Map([['a', 9900]])), 17100)
  // 금액을 지우는 중(빈 칸) → 0 으로 센다("아직 안 적음")
  assert.equal(displayTotal(list, new Map([['a', null]])), 7200)
})

test('합계 — 체크가 풀린 항목은 고치는 중이어도 더하지 않는다', () => {
  const list = shopList(
    [
      shopItem({ id: 'a', totalPrice: 8900, checked: false }),
      shopItem({ id: 'b', totalPrice: 7200, checked: true }),
    ],
    7200,
  )
  assert.equal(displayTotal(list, new Map([['a', 9900]])), 7200)
})

test('체크 개수·수량 표기', () => {
  const items = [
    shopItem({ id: 'a', checked: true }),
    shopItem({ id: 'b', checked: false }),
    shopItem({ id: 'c', checked: true }),
  ]
  assert.equal(checkedCount(items), 2)
  assert.equal(amountText(shopItem({ id: 'a', quantity: 300, unit: 'g' })), '300g')
  assert.equal(amountText(shopItem({ id: 'b', quantity: 0.5, unit: '포기' })), '0.5포기')
  // 분량을 모르는 재료는 빈 문자열 — `0개` 로 쓰면 "0개 사라"가 된다.
  assert.equal(amountText(shopItem({ id: 'c', quantity: null, unit: null })), '')
})

// ── 대체 재료 선택 (피드백 2-4) ──────────────────────────────────────────

test('대체 선택 — 저장값에서 유도한다(별도 플래그를 두지 않는다)', () => {
  assert.equal(choiceOf(null, '연두부'), 'ORIGINAL')
  assert.equal(choiceOf('', '연두부'), 'ORIGINAL')
  assert.equal(choiceOf('연두부', '연두부'), 'SUGGESTED')
  // 앞뒤 공백 차이로 제안이 '직접 입력'으로 보이면 안 된다.
  assert.equal(choiceOf(' 연두부 ', '연두부'), 'SUGGESTED')
  assert.equal(choiceOf('순두부', '연두부'), 'CUSTOM')
  // 제안이 아직 안 왔어도 사용자가 적어 둔 값은 '직접 입력'이다.
  assert.equal(choiceOf('순두부', null), 'CUSTOM')
})

