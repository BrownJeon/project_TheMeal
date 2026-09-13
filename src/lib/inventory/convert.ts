/**
 * 단위 환산 — **같은 계열끼리만 한다**(설계안 §7-3).
 *
 * 왜 계열을 넘지 않나: 단위는 "1단위당 값"의 **기준**이다. `1큰술` 이 `1통` 의 몇 분의
 * 일인지는 재료마다 다르고 우리가 알 방법이 없다. 그런데도 환산해 버리면 `다진 마늘
 * 1큰술` 을 기록했을 때 재고 `1통` 이 통째로 차감된다 — 데모 v11 에서 실제로 그랬다.
 * 그래서 **모르면 `null` 을 돌려주고 추정하지 않는다.** 호출부는 그 사실을 화면에
 * 그대로 적는다(`단위가 달라 직접 입력` · `제외 단위 다름 2`).
 *
 * 순수 함수만 둔다(Prisma import 금지) — 화면도 같은 판정을 즉시 쓸 수 있어야 한다.
 */

export type UnitFamily = 'mass' | 'volume'

/**
 * 소문자 정규화 키 → 계열.
 *
 * `L` 과 `l` 을 따로 적지 않으려고 **소문자로 접어서** 찾는다. `taxonomy.UNITS` 는 `L`
 * 을 쓰지만 사용자·AI 는 `l`·`ML` 을 섞어 쓴다 — 표기가 갈린다고 환산이 깨지면
 * 같은 재료가 두 줄로 쌓인다.
 */
const FAMILY_OF: Readonly<Record<string, UnitFamily>> = {
  g: 'mass',
  kg: 'mass',
  ml: 'volume',
  l: 'volume',
}

/** 계열 안의 기준량(질량은 g, 부피는 ml). */
const SCALE_OF: Readonly<Record<string, number>> = {
  g: 1,
  kg: 1000,
  ml: 1,
  l: 1000,
}

/** 표기 흔들림을 없애고 비교용 키로 만든다. 표시용 문자열은 원문을 그대로 둔다. */
export function canonicalUnit(unit: string | null | undefined): string {
  if (typeof unit !== 'string') return ''
  return unit.normalize('NFC').trim().toLowerCase()
}

export function unitFamily(unit: string | null | undefined): UnitFamily | null {
  const key = canonicalUnit(unit)
  return FAMILY_OF[key] ?? null
}

/**
 * 두 단위 사이에 **배수 관계가 분명한가**.
 *
 * 같은 단위이거나(`개`↔`개`) 같은 계열이면(`g`↔`kg`) 참이다. `개`↔`g` 는 거짓이다 —
 * 계란 1개가 몇 g 인지는 재료마다 다르다.
 */
export function canConvertUnit(from: string | null | undefined, to: string | null | undefined): boolean {
  const a = canonicalUnit(from)
  const b = canonicalUnit(to)
  if (a === '' || b === '') return false
  if (a === b) return true
  const fa = FAMILY_OF[a]
  const fb = FAMILY_OF[b]
  return fa !== undefined && fa === fb
}

/** `from` 단위 수량 → `to` 단위 수량. 환산 불가면 **`null`**(0 이 아니다). */
export function convertQuantity(
  quantity: number,
  from: string | null | undefined,
  to: string | null | undefined,
): number | null {
  if (!Number.isFinite(quantity)) return null
  const a = canonicalUnit(from)
  const b = canonicalUnit(to)
  if (a === '' || b === '') return null
  if (a === b) return quantity
  const fa = FAMILY_OF[a]
  const fb = FAMILY_OF[b]
  if (fa === undefined || fa !== fb) return null
  return (quantity * SCALE_OF[a]) / SCALE_OF[b]
}

/**
 * `원/from` 단가 → `원/to` 단가.
 *
 * 수량과 **반대 방향**으로 곱한다: 1,000원/kg 은 1원/g 이다(수량은 1kg = 1000g).
 * 여기서 방향을 뒤집으면 금액이 1000배 틀리고, 총액만 보는 화면에서는 그 사실이
 * 드러나지 않는다.
 */
export function convertUnitPrice(
  unitPrice: number,
  from: string | null | undefined,
  to: string | null | undefined,
): number | null {
  if (!Number.isFinite(unitPrice)) return null
  const a = canonicalUnit(from)
  const b = canonicalUnit(to)
  if (a === '' || b === '') return null
  if (a === b) return unitPrice
  const fa = FAMILY_OF[a]
  const fb = FAMILY_OF[b]
  if (fa === undefined || fa !== fb) return null
  return (unitPrice * SCALE_OF[b]) / SCALE_OF[a]
}

/** 수량 반올림 — 소수 3자리. 누적 연산으로 `0.30000000000000004` 가 남지 않게 한다. */
export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** 단가 반올림 — `Decimal(12,2)` 컬럼과 같은 자릿수. 더 정밀하게 들고 있어도 저장에서 잘린다. */
export function roundUnitPrice(value: number): number {
  return Math.round(value * 100) / 100
}
