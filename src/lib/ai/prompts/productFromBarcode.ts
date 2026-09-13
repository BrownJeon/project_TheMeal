/**
 * `productFromBarcode` — 바코드 번호로 제품명·1회 제공량·영양정보를 **웹검색**해서 찾는다
 * (설계안 §7-1(1) 바코드 등록 ③단계, §8-1 과 같은 방식).
 *
 * ── 이 프롬프트가 특히 강하게 말하는 것: 못 찾으면 못 찾았다고 하라 ─────────────
 * **국내 밀키트는 공개 DB 커버리지가 낮다**는 전제로 설계한 경로다. 모델은 빈손으로
 * 돌아오는 것을 싫어해서 그럴듯한 제품명과 칼로리를 지어내는데, 그 값이 그대로
 * `ProductBarcode` **전역 캐시**에 들어가면 **다른 사용자까지** 그 거짓말을 보게 된다.
 * 그래서 `found:false` 를 **정상 경로**로 명시하고, 스키마에서도 모든 값이 null 이 될 수 있게 한다.
 *
 * 입력은 숫자 8~14자리뿐이라(`normalizeBarcode` 가 보장) 인젝션 표면이 없다.
 */
import { MAX_CALORIES, MAX_MACRO_GRAM } from '@/lib/nutrition/macros'

export const BARCODE_PRODUCT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'name', 'brand', 'servingAmount', 'servingUnit', 'calories', 'carbG', 'proteinG', 'fatG', 'source'],
  properties: {
    /** 못 찾았으면 false. 이때 나머지는 전부 null 이어야 한다. */
    found: { type: 'boolean' },
    name: { type: ['string', 'null'], maxLength: 200 },
    brand: { type: ['string', 'null'], maxLength: 120 },
    servingAmount: { type: ['number', 'null'], minimum: 0, maximum: 100000 },
    servingUnit: { type: ['string', 'null'], maxLength: 20 },
    calories: { type: ['number', 'null'], minimum: 0, maximum: MAX_CALORIES },
    carbG: { type: ['number', 'null'], minimum: 0, maximum: MAX_MACRO_GRAM },
    proteinG: { type: ['number', 'null'], minimum: 0, maximum: MAX_MACRO_GRAM },
    fatG: { type: ['number', 'null'], minimum: 0, maximum: MAX_MACRO_GRAM },
    /** 확인한 사이트 이름·도메인. **화면에 그대로 표시된다**(§8-1). */
    source: { type: ['string', 'null'], maxLength: 80 },
  },
} as const

/**
 * ajv 로 못 잡는 모순: `found:true` 인데 이름이 없거나 출처가 없다.
 * **출처 없는 값은 쓸 수 없다** — 사용자가 어디 기준인지 알아야 고칠지 판단한다(§8-1).
 */
export function barcodeExtraCheck(data: unknown): string[] {
  const out: string[] = []
  const d = (data ?? {}) as Record<string, unknown>
  if (d.found !== true) return out
  if (typeof d.name !== 'string' || d.name.trim().length === 0) {
    out.push('/name: found=true 인데 제품명이 없다 — 제품을 확인하지 못했다면 found 를 false 로 하라')
  }
  if (typeof d.source !== 'string' || d.source.trim().length === 0) {
    out.push('/source: 어느 사이트에서 확인했는지 반드시 적어라(출처 없는 값은 쓰지 않는다)')
  }
  return out
}

export function buildBarcodePrompt(barcode: string): string {
  return `바코드 번호 ${barcode} 에 해당하는 **식품 제품**을 웹에서 찾아 영양정보를 정리하라.

[찾는 방법]
- 바코드 번호 그대로 검색한다. 국내 제품이면 한국어로도 검색한다.
- 제조사 공식 페이지 · 대형마트 상품 페이지 · 식품안전나라 같은 신뢰할 수 있는 출처를 우선한다.

[반드시 지킬 것]
- **확실하지 않으면 found 를 false 로 하고 나머지를 전부 null 로 둔다.** 지어낸 제품명과 칼로리는
  빈손보다 나쁘다 — 이 값은 캐시에 저장되어 다음 사람에게도 그대로 보인다.
- 바코드 번호가 검색 결과에 **그대로 나오지 않으면** 그 제품이라고 단정하지 마라(비슷한 이름은 근거가 아니다).
- 영양정보는 **1회 제공량 기준**으로 적고 그 양을 servingAmount/servingUnit 에 함께 적는다.
  100g 기준 값밖에 없으면 servingAmount=100, servingUnit="g" 로 적는다.
- 제공량을 모르면 servingAmount/servingUnit 을 null 로 둔다. **0 을 쓰지 마라**("0g 제공"이 된다).
- source 에는 실제로 확인한 사이트 이름이나 도메인을 적는다. 추측이면 found=false 다.
- 제품명은 한국어 제품이면 한국어로 적는다.`
}
