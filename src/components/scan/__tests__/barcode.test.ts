/**
 * 바코드 숫자 규칙 회귀 테스트 — 설계안 §7-1(1).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① GS1 mod-10 확인숫자 계산이 맞다(EAN-8·UPC-A·EAN-13 같은 규칙)
 *  ② **확인숫자가 틀려도 막지 않는다** — 사내 코드가 실제로 있고, 막으면 직접 입력으로도
 *     못 넘어간다. 대신 `checksumOk:false` 로 알려 화면이 "다시 확인"을 띄운다
 *  ③ 길이가 8·12·13·14 가 아니면 조회하지 않는다(오타를 서버까지 보내지 않는다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { barcodeChecksumOk, normalizeBarcode } from '../barcode'

test('실재하는 EAN-13 확인숫자를 통과시킨다', () => {
  // 4006381333931 은 GS1 문서의 표준 예제, 8801007014302·8801117320201 은 국내 밀키트 코드
  for (const code of ['4006381333931', '8801007014302', '8801117320201']) {
    assert.equal(barcodeChecksumOk(code), true, code)
  }
})

test('한 자리만 틀려도 잡아낸다', () => {
  assert.equal(barcodeChecksumOk('4006381333932'), false)
  assert.equal(barcodeChecksumOk('8801007014303'), false)
})

test('길이가 맞지 않거나 숫자가 아니면 false', () => {
  assert.equal(barcodeChecksumOk('12345'), false)
  assert.equal(barcodeChecksumOk('880100701430a'), false)
  assert.equal(barcodeChecksumOk(''), false)
})

test('하이픈·공백이 섞여 있어도 숫자만 뽑는다', () => {
  const r = normalizeBarcode(' 880-1007 014302 ')
  assert.equal(r.ok, true)
  assert.equal(r.ok && r.barcode, '8801007014302')
  assert.equal(r.ok && r.checksumOk, true)
})

test('확인숫자가 틀려도 조회는 하되 알려 준다 — 사내 코드가 실제로 있다', () => {
  const r = normalizeBarcode('8809238520117')
  assert.equal(r.ok, true)
  assert.equal(r.ok && r.checksumOk, false)
})

test('길이가 안 맞으면 서버까지 보내지 않는다', () => {
  const r = normalizeBarcode('12345')
  assert.equal(r.ok, false)
  assert.equal(r.ok === false && r.message.includes('5자리'), true)
})

test('빈 입력은 안내만 준다', () => {
  const r = normalizeBarcode('   ')
  assert.equal(r.ok, false)
  assert.equal(r.ok === false && r.message, '바코드 숫자를 입력해 주세요')
})
