/**
 * 숫자 입력칸 변환 회귀 테스트.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① `0` 은 유효한 값이다(0kcal 음료) — `toNum` 이 통과시킨다
 *  ② **추천 조건에 걸려야 하는 값**(조리 시간·칼로리)은 0 이면 안 된다 → `toPositive`
 *     둘을 같은 함수로 쓰면 "0분 요리"가 저장돼 추천에서 `15분 이내` 로 걸린다
 *  ③ 음수·문자는 `null` — 서버에 400 을 받으러 가지 않는다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromNum, toNum, toPositive } from '../numText'

test('빈 값·공백은 null', () => {
  assert.equal(toNum(''), null)
  assert.equal(toNum('   '), null)
  assert.equal(toPositive(''), null)
})

test('0 은 toNum 에서는 유효하고 toPositive 에서는 아니다', () => {
  assert.equal(toNum('0'), 0)
  assert.equal(toPositive('0'), null)
  assert.equal(toPositive('0.0'), null)
})

test('음수·문자는 둘 다 null', () => {
  assert.equal(toNum('-3'), null)
  assert.equal(toNum('가나다'), null)
  assert.equal(toPositive('-3'), null)
})

test('소수·앞뒤 공백은 정상 처리', () => {
  assert.equal(toNum(' 0.5 '), 0.5)
  assert.equal(toPositive('25'), 25)
})

test('fromNum 은 null·undefined 를 빈 문자열로 — 입력칸이 `null` 을 글자로 보여주지 않게', () => {
  assert.equal(fromNum(null), '')
  assert.equal(fromNum(undefined), '')
  assert.equal(fromNum(0), '0')
  assert.equal(fromNum(640), '640')
})
