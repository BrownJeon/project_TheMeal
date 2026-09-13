/**
 * 실시간 영양 파생 회귀 테스트 (피드백 1-6).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **입력칸은 1인분, 파생은 총량** — 이 경계가 무너지면 저장되는 1인분 값이 조용히
 *     배가 되고 되돌릴 방법이 없다
 *  ② 모르는 값(`null`)은 0 으로 채우지 않는다 — `단백질 0g 인 요리`는 거짓이다
 *  ③ 재료 지문은 **빈 줄을 무시하고 수량을 숫자로 정규화**한다. 빈 줄 추가·`1`→`1.0`
 *     같은 무의미한 변화로 "재료가 바뀌었습니다"가 뜨면 경고를 아무도 안 읽는다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasAnyMacro, ingredientsSignature, macroTotals, servingsOf } from '../nutritionScale'

const PER = { calories: 640, carbG: 58, proteinG: 31, fatG: 22 }

test('servingsOf — 비었거나 0 이하면 1인분(저장 경로와 같은 규칙)', () => {
  assert.equal(servingsOf(2), 2)
  assert.equal(servingsOf(0.5), 0.5)
  assert.equal(servingsOf(null), 1)
  assert.equal(servingsOf(undefined), 1)
  assert.equal(servingsOf(0), 1)
  assert.equal(servingsOf(-3), 1)
  assert.equal(servingsOf(Number.NaN), 1)
})

test('macroTotals — 1인분 값은 그대로 두고 총량만 곱한다', () => {
  const per = { ...PER }
  const total = macroTotals(per, 2)
  assert.deepEqual(total, { calories: 1280, carbG: 116, proteinG: 62, fatG: 44 })
  // 입력 객체를 고치지 않는다 — 고치면 그 값이 그대로 저장돼 1인분 값이 2배가 된다
  assert.deepEqual(per, PER)
})

test('macroTotals — 모르는 값은 null 그대로', () => {
  const total = macroTotals({ calories: 300, carbG: null, proteinG: null, fatG: 5 }, 3)
  assert.deepEqual(total, { calories: 900, carbG: null, proteinG: null, fatG: 15 })
})

test('macroTotals — 분량이 비면 1인분(총량 = 1인분 값)', () => {
  assert.deepEqual(macroTotals(PER, null), PER)
})

test('hasAnyMacro — 네 칸이 전부 비어야 false', () => {
  assert.equal(hasAnyMacro({ calories: null, carbG: null, proteinG: null, fatG: null }), false)
  assert.equal(hasAnyMacro({ calories: 0, carbG: null, proteinG: null, fatG: null }), true)
  assert.equal(hasAnyMacro(PER), true)
})

const row = (name: string, amount: string, unit: string) => ({ name, amount, unit })

test('ingredientsSignature — 이름 없는 줄은 무시(빈 줄 추가로 경고가 뜨면 안 된다)', () => {
  const before = [row('두부', '1', '모'), row('김치', '200', 'g')]
  const after = [...before, row('', '', '개')]
  assert.equal(ingredientsSignature(after), ingredientsSignature(before))
})

test('ingredientsSignature — 수량을 숫자로 정규화(1 과 1.0 은 같은 재료)', () => {
  assert.equal(
    ingredientsSignature([row('두부', '1.0', '모')]),
    ingredientsSignature([row('두부', '1', '모')]),
  )
  assert.equal(
    ingredientsSignature([row(' 두부 ', '1', ' 모 ')]),
    ingredientsSignature([row('두부', '1', '모')]),
  )
})

test('ingredientsSignature — 이름·수량·단위가 달라지면 달라진다', () => {
  const base = ingredientsSignature([row('두부', '1', '모')])
  assert.notEqual(base, ingredientsSignature([row('두부', '2', '모')]))
  assert.notEqual(base, ingredientsSignature([row('두부', '1', '개')]))
  assert.notEqual(base, ingredientsSignature([row('순두부', '1', '모')]))
  assert.notEqual(base, ingredientsSignature([]))
})

test('ingredientsSignature — 칸 경계가 섞이지 않는다', () => {
  // 구분자 없이 이어 붙이면 둘이 같은 지문이 되어 바뀐 것을 못 알아챈다
  assert.notEqual(
    ingredientsSignature([row('소금', '1', 'g')]),
    ingredientsSignature([row('소금1', '', 'g')]),
  )
})

test('ingredientsSignature — 줄 순서가 바뀌면 다른 지문이다(순서도 사용자가 고친 것)', () => {
  assert.notEqual(
    ingredientsSignature([row('두부', '1', '모'), row('김치', '200', 'g')]),
    ingredientsSignature([row('김치', '200', 'g'), row('두부', '1', '모')]),
  )
})
