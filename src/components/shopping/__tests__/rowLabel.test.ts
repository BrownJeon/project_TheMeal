/**
 * 장보기 목록 줄의 **이름 표기** 회귀 테스트.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 왜 고정하나 — 목록 줄에서 **대체 재료 줄이 사라졌다.** 대체품을 골라 둔 항목이 목록에서
 * 구분되지 않으면 사용자는 자기가 뭘 사기로 했는지 잊고, 완료하면 **고른 이름으로 재고가
 * 만들어지므로** 목록과 냉장고가 어긋난다. 그래서 이름 자리가 하는 말은 셋이다.
 *   ① 대체품을 골랐으면 **실제로 살 것**을 보여준다 (`두부` → `연두부`)
 *   ② 원래 이름은 사라지지 않는다 — `title`(과 스크린리더 이름)에 남는다
 *   ③ **바꾼 것이 아닌데 표식을 달지 않는다** — 저장값이 원래 이름과 같거나(공백만 다른
 *      경우 포함) 비어 있으면 평범한 줄이다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { rowLabel } from '../ShoppingItemRow'
import type { ShoppingItemDto } from '../../../types/api'

const item = (over: Partial<ShoppingItemDto> = {}): ShoppingItemDto => ({
  id: 'i1',
  name: '두부',
  quantity: 1,
  unit: '모',
  totalPrice: null,
  checked: false,
  source: 'RECIPE',
  substitute: null,
  ...over,
})

test('대체 재료가 없으면 원래 이름 그대로, 표식 없음', () => {
  assert.deepEqual(rowLabel(item()), { text: '두부', substituted: false, title: '두부' })
})

test('빈 문자열·공백뿐인 대체 이름은 "안 바꾼 것"이다', () => {
  // 서버·예전 화면이 빈 문자열을 남겼더라도 `↔` 표식이 뜨면 안 된다.
  assert.equal(rowLabel(item({ substitute: '' })).substituted, false)
  assert.equal(rowLabel(item({ substitute: '   ' })).substituted, false)
  assert.equal(rowLabel(item({ substitute: '   ' })).text, '두부')
})

test('대체 재료를 골랐으면 **실제로 살 것**을 보여주고, 원래 이름은 title 에 남는다', () => {
  assert.deepEqual(rowLabel(item({ substitute: '연두부' })), {
    text: '연두부',
    substituted: true,
    title: '두부 대신 연두부',
  })
})

test('원래 이름과 같은 값(공백 차이 포함)은 바꾼 것이 아니다', () => {
  const same = rowLabel(item({ substitute: ' 두부 ' }))
  assert.equal(same.substituted, false)
  assert.equal(same.text, '두부')
  // `두부 대신 두부` 같은 문구가 스크린리더로 읽히면 안 된다.
  assert.equal(same.title, '두부')
})

test('직접 추가한 항목도 같은 규칙을 쓴다 — 출처로 갈리지 않는다', () => {
  const manual = rowLabel(item({ source: 'MANUAL', name: '우유', substitute: '멸균우유' }))
  assert.equal(manual.text, '멸균우유')
  assert.equal(manual.title, '우유 대신 멸균우유')
})
