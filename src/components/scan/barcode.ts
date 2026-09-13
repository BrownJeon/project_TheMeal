/**
 * 바코드 숫자 규칙 — 순수 함수만 둔다(카메라·DOM 은 `BarcodeScanner.tsx`).
 *
 * 설계안 §7-1(1): EAN-13·EAN-8·UPC-A 를 읽는다. 스캐너가 읽은 코드는 늘 유효하지만
 * **손으로 친 코드는 오타가 난다** — 그래서 확인숫자(check digit)를 계산해 알려준다.
 */

/** `BarcodeDetector` 에 넘길 포맷. 목록을 좁혀야 오검출(QR·Code128)이 줄어든다. */
export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

/** 우리가 조회에 쓰는 길이. UPC-E(8자리)는 EAN-8 과 길이가 같아 함께 통과시킨다. */
const VALID_LENGTHS = new Set([8, 12, 13, 14])

/**
 * GS1 mod-10 확인숫자 검증.
 *
 * 마지막 자리가 확인숫자이고, 그 왼쪽부터 3·1·3·1… 가중치로 더한 합의 10 보수다.
 * 길이에 상관없이 같은 규칙이라 EAN-8/UPC-A/EAN-13/GTIN-14 를 한 함수로 본다.
 */
export function barcodeChecksumOk(code: string): boolean {
  if (!/^\d+$/.test(code) || !VALID_LENGTHS.has(code.length)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop() as number
  let sum = 0
  let weight = 3
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    sum += digits[i] * weight
    weight = weight === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10 === check
}

export type BarcodeCheck =
  | { ok: true; barcode: string; checksumOk: boolean }
  | { ok: false; message: string }

/**
 * 입력값 → 조회에 쓸 코드.
 *
 * **확인숫자가 안 맞아도 막지 않는다.** 사내 코드·판매처 자체 코드처럼 규칙을 안 따르는
 * 제품이 실제로 있고, 그때 조회를 아예 못 하게 하면 직접 입력으로도 못 넘어간다.
 * 대신 `checksumOk:false` 로 알려 화면이 "숫자를 다시 확인해 보세요"를 띄운다.
 */
export function normalizeBarcode(raw: string): BarcodeCheck {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (!digits) return { ok: false, message: '바코드 숫자를 입력해 주세요' }
  if (!VALID_LENGTHS.has(digits.length)) {
    return { ok: false, message: `바코드는 8·12·13자리입니다 (입력 ${digits.length}자리)` }
  }
  return { ok: true, barcode: digits, checksumOk: barcodeChecksumOk(digits) }
}
