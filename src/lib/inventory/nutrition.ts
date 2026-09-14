/**
 * 식재료 영양 — **기준량 ↔ 1단위당 환산이 일어나는 곳은 여기 하나뿐이다**(task-015).
 *
 * ## 왜 한 곳이어야 하나
 *
 * 영양값이 들어오는 입구는 셋이다 — 이름 웹검색(`NutritionLookupDto`) · 바코드
 * (`BarcodeProductDto`) · 영양성분표 사진(`NutritionLabelReadDto`). 셋 다 **"어떤 양 기준의
 * 값"** 을 주고, 우리는 그것을 **1단위당**으로 접어 저장한다(판단 ②). 그 나눗셈이 화면마다
 * 따로 구현되면 같은 라벨이 화면마다 다른 값이 되고, 저장된 뒤에는 어느 쪽이 맞았는지
 * 알 방법이 없다 — task-014 에서 총량÷1인분 나눗셈을 `lib/recipes/nutrition.ts` 한 곳에
 * 가둔 것과 같은 이유다.
 *
 * ## 🔴 `perUnit` 은 `basisUnit` 1개당이다
 *
 * `InventoryItem.unit`(재고를 세는 단위) 1개당이 **아니다.** 라벨은 `100g당` 이라고 적는데
 * 재고는 `우유 1개` 로 셀 수 있고, `1개` 가 몇 ml 인지는 우리가 알 방법이 없다
 * (`convert.ts` 가 계열을 넘지 않는 이유와 같다). 저장 시점에 `개` 로 억지 환산하면
 * 되돌릴 근거가 사라지므로, **읽은 기준 그대로** 들고 있다가 쓰는 쪽에서 환산할 수 있을
 * 때만 환산한다(`convertPerUnit` 이 못 하면 `null` 이다 — 0 이 아니다).
 *
 * **순수 함수만 둔다**(prisma·node 내장 import 금지) — 등록 시트가 저장 전에 같은 환산을
 * 미리 보여줘야 하고, 그 계산이 화면에 따로 구현되면 보여준 값과 저장된 값이 갈라진다.
 */
import type {
  BarcodeProductDto,
  IngredientNutritionDto,
  Macros,
  NutritionBasisKind,
  NutritionLookupDto,
} from '@/types/api'
import { NUTRITION_BASIS_LABEL } from '@/types/api'
import { MAX_CALORIES, MAX_MACRO_GRAM, roundMacros } from '@/lib/nutrition/macros'
import { canonicalUnit, convertQuantity } from '@/lib/inventory/convert'

/**
 * 소수 4자리 — **1단위당 값은 아주 작을 수 있다**(밥 1g당 탄수화물 0.3524g). 그램처럼
 * 1자리로 접으면 210g 을 곱하는 순간 10% 넘게 틀어진다.
 * (`lib/analysis/photo.ts` 의 `round4` · `lib/recipes/dto.ts` 의 `PER_UNIT_DIGITS` 와 같은 값.)
 */
export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

/** 기준량이 쓸 만한 수인가. **0 은 안 된다** — 1단위당 값을 만들 수 없다. */
export function isUsableBasisAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * `basisAmount` 기준값 → **1단위당 값**(§8-1·§7-5 와 같은 규칙).
 *
 * `basisAmount` 가 0 이하면 `null` 이다 — 나누면 `Infinity` 가 되고, 그 값은 화면에서
 * "아주 큰 수"로 보일 뿐 틀렸다는 사실이 드러나지 않는다.
 */
export function toPerUnit(macros: Macros, basisAmount: number): Macros | null {
  if (!isUsableBasisAmount(basisAmount)) return null
  return {
    calories: round4(macros.calories / basisAmount),
    carbG: round4(macros.carbG / basisAmount),
    proteinG: round4(macros.proteinG / basisAmount),
    fatG: round4(macros.fatG / basisAmount),
  }
}

/**
 * 1단위당 값 → **기준량 기준 값**(`toPerUnit` 의 역방향).
 *
 * 화면이 `100g당 350kcal` 처럼 **라벨에 인쇄돼 있던 숫자를 그대로 되돌려** 보여줄 때 쓴다.
 * 저장은 1단위당으로 하면서 표시는 원문대로 하는 것이 이 쌍의 목적이다.
 */
export function fromPerUnit(perUnit: Macros, basisAmount: number): Macros {
  return roundMacros({
    calories: perUnit.calories * basisAmount,
    carbG: perUnit.carbG * basisAmount,
    proteinG: perUnit.proteinG * basisAmount,
    fatG: perUnit.fatG * basisAmount,
  })
}

/**
 * `from` 단위 1개당 값 → `to` 단위 1개당 값. **환산이 성립하지 않으면 `null`**(0 이 아니다).
 *
 * 방향에 주의: `1kg당` 값은 `1g당` 값의 **1000배**다. 그래서 곱하는 수는
 * `convertQuantity(1, to, from)` = "to 1개는 from 몇 개인가" 다. 방향을 뒤집으면 값이
 * 1000배 틀리고, 합계만 보는 화면에서는 그 사실이 드러나지 않는다
 * (`convert.convertUnitPrice` 가 같은 함정을 같은 방식으로 피한다).
 */
export function convertPerUnit(
  perUnit: Macros,
  from: string | null | undefined,
  to: string | null | undefined,
): Macros | null {
  if (canonicalUnit(from) === '' || canonicalUnit(to) === '') return null
  const factor = convertQuantity(1, to, from)
  if (factor === null || !Number.isFinite(factor) || factor <= 0) return null
  return {
    calories: round4(perUnit.calories * factor),
    carbG: round4(perUnit.carbG * factor),
    proteinG: round4(perUnit.proteinG * factor),
    fatG: round4(perUnit.fatG * factor),
  }
}

/** 네 칸이 전부 0 인가 — "읽기는 했는데 값이 없다"를 호출부가 판정할 때 쓴다. */
export function isZeroMacros(macros: Macros): boolean {
  return macros.calories === 0 && macros.carbG === 0 && macros.proteinG === 0 && macros.fatG === 0
}

/**
 * 1단위당 값이 저장 상한 안인가.
 *
 * 상한은 레시피 영양칸과 같은 값을 쓰지만 **여기는 1단위당**이다 — `1통` 처럼 단위가 클 때
 * 한 줄이 상한 가까이 갈 수 있으므로 상한 자체를 좁히지 않는다(`recipes/dto.parsePerUnit`
 * 과 같은 판단).
 */
export function perUnitWithinLimits(perUnit: Macros): boolean {
  return (
    perUnit.calories >= 0 &&
    perUnit.calories <= MAX_CALORIES &&
    perUnit.carbG >= 0 &&
    perUnit.carbG <= MAX_MACRO_GRAM &&
    perUnit.proteinG >= 0 &&
    perUnit.proteinG <= MAX_MACRO_GRAM &&
    perUnit.fatG >= 0 &&
    perUnit.fatG <= MAX_MACRO_GRAM
  )
}

/**
 * 기준량 한 조각 — `100g당` · `1회 제공량 30g` · `총 내용량 500g`.
 *
 * **출처 문자열과 화면 문구가 같은 함수에서 나온다.** 따로 만들면 저장된 출처는
 * `제품 라벨 · 1회 제공량` 인데 화면은 `1회 제공량 30g 기준` 이라고 적는 식으로 갈라지고,
 * 사용자는 같은 값을 두 가지로 읽게 된다.
 */
export function basisPhrase(
  kind: NutritionBasisKind | null,
  basisAmount: number,
  basisUnit: string,
): string {
  const amount = Number.isInteger(basisAmount) ? String(basisAmount) : String(round4(basisAmount))
  // `100g당` 은 그 자체로 완결된 문구다 — 앞에 `100g(ml)당` 을 덧붙이면 `100g(ml)당 100g`
  // 처럼 같은 말을 두 번 하게 된다.
  if (kind === 'PER_100') return `${amount}${basisUnit}당`
  if (kind === null) return `${amount}${basisUnit}`
  return `${NUTRITION_BASIS_LABEL[kind]} ${amount}${basisUnit}`
}

/** 화면 문구 — `1회 제공량 30g 기준` · `100g당`. 화면 세 곳이 같은 문장을 쓰게 한다. */
export function describeBasis(
  kind: NutritionBasisKind | null,
  basisAmount: number,
  basisUnit: string,
): string {
  const phrase = basisPhrase(kind, basisAmount, basisUnit)
  return kind === 'PER_100' ? phrase : `${phrase} 기준`
}

// ── 입구 세 곳 → 저장 모양 ───────────────────────────────────────────────
//
// 셋 다 "어떤 양 기준의 값"을 주고, 여기서 **한 가지 모양**으로 접힌다. 값이 없거나 기준이
// 없으면 전부 `null` 이다 — **부분 성공을 만들지 않는다**(판단 ①).

/**
 * 이름 웹검색 결과 → 저장 모양.
 *
 * `NutritionLookupDto` 의 `amount`·`unit` 이 곧 기준량이다(`일반적인 1회 제공량 기준`).
 * `source` 는 웹검색이 돌려준 사이트·DB 이름을 그대로 쓴다 — **어디서 왔는지가 보여야
 * 사용자가 고칠지 판단할 수 있다**(§8-1).
 */
export function nutritionFromLookup(dto: NutritionLookupDto): IngredientNutritionDto | null {
  const perUnit = toPerUnit(
    { calories: dto.calories, carbG: dto.carbG, proteinG: dto.proteinG, fatG: dto.fatG },
    dto.amount,
  )
  if (perUnit === null || !perUnitWithinLimits(perUnit)) return null
  const basisUnit = typeof dto.unit === 'string' ? dto.unit.trim() : ''
  if (basisUnit === '') return null
  return { perUnit, basisAmount: dto.amount, basisUnit, source: dto.source }
}

/**
 * 바코드 제품 → 저장 모양(판단 ④ — 바코드는 **이미 영양을 갖고 있다**).
 *
 * `servingAmount`·`servingUnit` 이 없으면 `null` 이다. 제품 DB 에는 1회 제공량 없이 수치만
 * 있는 행이 실제로 있는데(`ProductBarcode.servingAmount` 가 nullable 인 이유), 그런 값은
 * **기준을 모르는 숫자**라 저장하면 안 된다 — 판단 ① 이 라벨에서 막는 것과 같은 실수다.
 */
export function nutritionFromBarcode(product: BarcodeProductDto): IngredientNutritionDto | null {
  if (!isUsableBasisAmount(product.servingAmount)) return null
  const basisUnit = typeof product.servingUnit === 'string' ? product.servingUnit.trim() : ''
  if (basisUnit === '') return null
  const perUnit = toPerUnit(
    {
      calories: product.calories ?? 0,
      carbG: product.carbG ?? 0,
      proteinG: product.proteinG ?? 0,
      fatG: product.fatG ?? 0,
    },
    product.servingAmount,
  )
  if (perUnit === null || !perUnitWithinLimits(perUnit)) return null
  if (isZeroMacros(perUnit)) return null
  return {
    perUnit,
    basisAmount: product.servingAmount,
    basisUnit,
    // 바코드 출처는 `openfoodfacts`·`websearch` 같은 기계 이름이라 앞에 무엇인지 적어 준다.
    source: `제품 바코드 · ${product.source}`,
  }
}

// ── 저장된 칸 → DTO ─────────────────────────────────────────────────────

/**
 * 저장된 일곱 칸 → `IngredientNutritionDto | null`.
 *
 * **하나라도 비면 통째로 `null`** 이다(`recipes/match.readPerUnit` 과 같은 규칙). 빈 칸을
 * 0 으로 채우면 그 재료가 "영양 있음"으로 세어지면서 합계에 조용히 0 을 보태고, 기준량이
 * 빠진 값은 **어느 양 기준인지 모르는 숫자**라 곱할 근거가 없다(판단 ①).
 *
 * 저장 경로가 다섯 칸을 함께 쓰도록 강제하지만(`parseIngredientNutrition`), 읽는 쪽도
 * **저장된 모양을 믿지 않는다** — 컬럼은 전부 nullable 이고, 앞으로 다른 경로가 한 칸만
 * 쓰는 일이 생기면 그 순간부터 합계가 조용히 거짓이 된다.
 */
export function readStoredNutrition(row: {
  perUnitCalories?: number | null
  perUnitCarbG?: number | null
  perUnitProteinG?: number | null
  perUnitFatG?: number | null
  nutritionBasisAmount?: number | null
  nutritionBasisUnit?: string | null
  nutritionSource?: string | null
}): IngredientNutritionDto | null {
  const v = [row.perUnitCalories, row.perUnitCarbG, row.perUnitProteinG, row.perUnitFatG]
  if (v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null
  const basisAmount = row.nutritionBasisAmount
  if (typeof basisAmount !== 'number' || !Number.isFinite(basisAmount) || basisAmount <= 0) return null
  const basisUnit = typeof row.nutritionBasisUnit === 'string' ? row.nutritionBasisUnit.trim() : ''
  if (basisUnit === '') return null
  const [calories, carbG, proteinG, fatG] = v as number[]
  return {
    perUnit: { calories, carbG, proteinG, fatG },
    basisAmount,
    basisUnit,
    source: row.nutritionSource ?? null,
  }
}
