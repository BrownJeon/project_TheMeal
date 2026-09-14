/**
 * 레시피 재료가 **냉장고 값을 물려받는다**(task-015 판단 ⑤).
 *
 * ## 세 가지 규칙뿐이다
 *
 * 1. **비어 있을 때만 채운다.** 재료에 이미 영양이 있으면 손대지 않는다 — 사용자가 손으로
 *    고친 값이 저장할 때마다 조용히 바뀌면 안 된다. (그래서 이 함수는 `perUnit` 이 `null`
 *    인 줄만 본다. "같은 값이면 덮어도 된다" 같은 예외를 두지 않는다 — 그런 예외는 언제나
 *    "왜 내 값이 바뀌었지"로 끝난다.)
 * 2. **물려받았다는 사실이 출처에 드러난다.** `냉장고 · 제품 라벨 · 1회 제공량` 처럼 앞에
 *    `냉장고` 가 붙는다(§8-1 이 출처 표시를 계약으로 요구하는 이유와 같다 — 사용자가 고칠지
 *    판단할 근거가 있어야 한다).
 * 3. **환산이 성립할 때만 물려준다.** 재고의 값은 `basisUnit` 1개당인데(`100g당` 라벨이면
 *    `g`), 재료는 자기 `unit` 1개당 값을 들고 있어야 한다. `g → kg` 는 환산되고 `g → 개` 는
 *    안 된다 — **계란 1개가 몇 g 인지는 재료마다 다르고 우리가 알 방법이 없다**
 *    (`inventory/convert.ts` 가 계열을 넘지 않는 이유와 같다). 못 하면 **비워 둔다.**
 *    억지로 채운 값은 화면에서 그럴듯해 보이면서 합계·분석·리포트까지 흘러간다.
 *
 * ## 매칭은 `normalizedName` 으로
 *
 * 보유/부족 배지가 이미 그 키를 쓴다(`lib/recipes/match.ts`). 여기서 별도의 매칭 규칙을
 * 만들면 **"보유라고 표시되는데 영양은 안 물려받는" 재료**가 생기고, 사용자는 둘이 다른
 * 규칙을 쓴다는 것을 알 방법이 없다.
 *
 * **순수 함수만 둔다**(prisma import 금지) — 재고를 찾아 주는 일은 호출부가 함수로 넘긴다.
 */
import type { IngredientNutritionDto, Macros } from '@/types/api'
import { convertPerUnit, perUnitWithinLimits } from '@/lib/inventory/nutrition'

/** 출처 접두어. 화면이 `냉장고 · …` 를 보고 "물려받은 값"임을 알아본다. */
export const INHERITED_SOURCE_PREFIX = '냉장고'

/** `RecipeIngredient.nutritionSource` 상한과 같은 값(`recipes/dto.NUTRITION_SOURCE_MAX`). */
const SOURCE_MAX = 80

/**
 * 물려받을 재료 한 줄에서 이 모듈이 보는 것 전부.
 *
 * `ParsedIngredient` 를 그대로 받지 않는 이유: 이 모듈은 이름·수량·메모를 볼 이유가 없고,
 * 좁게 받아야 테스트가 한 줄로 읽힌다(`nutrition.IngredientNutritionRow` 와 같은 판단).
 */
export interface InheritableIngredient {
  normalizedName: string
  unit: string | null
  perUnit?: Macros | null
  nutritionSource?: string | null
}

/** 정규화 이름 → 재고의 영양(없으면 null). 호출부가 `matchInventoryRow` 로 만들어 넘긴다. */
export type InventoryNutritionResolver = (normalizedName: string) => IngredientNutritionDto | null

/** `냉장고 · 제품 라벨 · 1회 제공량`. 원 출처가 없으면(직접 입력) `냉장고` 하나뿐이다. */
export function inheritedSource(source: string | null | undefined): string {
  const base = typeof source === 'string' ? source.trim() : ''
  if (base === '') return INHERITED_SOURCE_PREFIX
  return `${INHERITED_SOURCE_PREFIX} · ${base}`.slice(0, SOURCE_MAX)
}

export interface InheritResult<T> {
  ingredients: T[]
  /** 실제로 채운 줄 수. 화면이 `재료 3개에 냉장고 영양을 넣었습니다` 로 쓴다. */
  filled: number
}

/**
 * 비어 있는 재료 영양을 재고에서 채운다. **입력을 고치지 않고 새 배열을 돌려준다** —
 * 호출부가 "무엇이 바뀌었는지"를 비교할 수 있어야 하고, 제자리 수정은 그 비교를 없앤다.
 */
export function inheritIngredientNutrition<T extends InheritableIngredient>(
  ingredients: readonly T[],
  resolve: InventoryNutritionResolver,
): InheritResult<T> {
  let filled = 0
  const out = ingredients.map((item) => {
    // ① 이미 값이 있으면 건드리지 않는다(규칙 1).
    if (item.perUnit !== undefined && item.perUnit !== null) return item
    // ② 단위가 없으면 "1단위당"이 성립하지 않는다. `소금 약간` 류의 줄이 여기 해당하고,
    //    그런 줄은 수량도 없어 어차피 합계에 들어가지 못한다.
    const unit = typeof item.unit === 'string' ? item.unit.trim() : ''
    if (unit === '') return item

    const key = item.normalizedName
    if (typeof key !== 'string' || key === '') return item
    const stock = resolve(key)
    if (stock === null) return item

    // ③ 재고의 `basisUnit` 1개당 → 재료의 `unit` 1개당. 못 하면 **비워 둔다**(규칙 3).
    const perUnit = convertPerUnit(stock.perUnit, stock.basisUnit, unit)
    if (perUnit === null || !perUnitWithinLimits(perUnit)) return item

    filled += 1
    return { ...item, perUnit, nutritionSource: inheritedSource(stock.source) }
  })
  return { ingredients: out, filled }
}
