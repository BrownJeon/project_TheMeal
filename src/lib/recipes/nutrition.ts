/**
 * 재료 영양 합산 — **총량과 1인분을 나누는 경계가 여기 하나뿐이다.**
 *
 * ## 섞으면 값이 조용히 배수로 틀어진다
 *
 * 재료를 더한 값은 **레시피 전체(총량)** 다. 그런데 `Recipe.calories/carbG/proteinG/fatG` 는
 * **1인분**이다(상세의 섹션 제목이 `영양 (1인분)` 인 이유, `components/recipes/nutritionScale.ts`
 * 머리말). 그래서 `1인분 = 재료합계 ÷ servings` 이고, 이 나눗셈을 빠뜨리면 4인분 레시피의
 * 1인분 칼로리가 4배로 저장된다 — 저장된 뒤에는 그게 총량이었는지 1인분이었는지 알 방법이
 * 없어 **되돌릴 수 없다.**
 *
 * ## 부분합을 총합인 척하지 않는다
 *
 * 재료 10개 중 6개만 영양을 찾았으면 그 합은 **부분합**이다. 그래서 이 모듈은 합계만이
 * 아니라 **몇 개 중 몇 개를 셌는지, 왜 못 셌는지**를 함께 돌려준다. 화면은 그 숫자를 그대로
 * 적어야 하고, 서버는 `partial` 인 값을 사용자가 누르지 않은 채로 저장하지 않는다(판단 ③).
 *
 * ## 이 파일은 **순수 함수만** 둔다
 *
 * prisma·node 내장 모듈을 import 하지 않는다 — 등록/수정 화면이 저장 전에 같은 합계를 미리
 * 보여줘야 하는데, 그 계산이 화면에 따로 구현되면 **화면이 보여준 값과 서버가 저장한 값이
 * 갈라진다.** 양쪽이 같은 함수를 부르는 것이 유일한 방어다.
 */
import type { Macros, RecipeNutritionSummaryDto } from '@/types/api'
import { EMPTY_MACROS, roundMacros } from '@/lib/nutrition/macros'

export type { RecipeNutritionSummaryDto }

/**
 * 합산에 필요한 재료 한 줄의 최소 정보.
 *
 * `perUnit` 이 **1단위당** 값이라는 것이 이 모듈 전체의 전제다 — `amount` 를 곱해야 비로소
 * 그 재료가 레시피에 넣는 양이 된다.
 */
export interface IngredientNutritionRow {
  /** `unit` 기준 수량. 모르면 null — 그러면 **곱할 것이 없어 합계에 들어가지 못한다.** */
  amount: number | null
  /** 1단위당 영양. 아직 안 찾았으면 null. */
  perUnit: Macros | null
}

/** 분량이 비었거나 0 이하면 **1인분**으로 본다 — 저장 경로(`servings ?? 1`)와 같은 규칙. */
export function servingsOf(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 1
}

/** 네 칸이 전부 0 인 합계인가 — 화면이 "넣을 값이 없다"를 판정할 때 쓴다. */
export function isZeroMacros(m: Macros): boolean {
  return m.calories === 0 && m.carbG === 0 && m.proteinG === 0 && m.fatG === 0
}

/**
 * 재료 → 합계.
 *
 * **반올림은 마지막에 한 번만 한다.** 재료마다 반올림해 더하면 10줄짜리 레시피에서 오차가
 * 눈에 보이는 크기로 쌓이고, `total` 과 `perServing` 이 서로 안 맞는 값이 된다
 * (`total` 을 반올림한 뒤 나누지 않고, **원본 합계를 나눈 뒤** 반올림하는 이유).
 */
export function summarizeIngredientNutrition(
  rows: readonly IngredientNutritionRow[],
  servings: number | null | undefined,
): RecipeNutritionSummaryDto {
  const n = servingsOf(servings)

  let countedCount = 0
  let missingNutrition = 0
  let missingAmount = 0
  const raw: Macros = { ...EMPTY_MACROS }

  for (const row of rows) {
    if (row.perUnit === null) {
      missingNutrition += 1
      continue
    }
    const amount = row.amount
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      // 영양은 아는데 곱할 수량이 없다. **1 로 가정하지 않는다** — `소금 약간` 에 1g 을
      // 지어내면 그 값이 그대로 저장돼 분석·리포트까지 흘러간다.
      missingAmount += 1
      continue
    }
    countedCount += 1
    raw.calories += row.perUnit.calories * amount
    raw.carbG += row.perUnit.carbG * amount
    raw.proteinG += row.perUnit.proteinG * amount
    raw.fatG += row.perUnit.fatG * amount
  }

  const ingredientCount = rows.length
  return {
    ingredientCount,
    countedCount,
    missingNutrition,
    missingAmount,
    partial: countedCount > 0 && countedCount < ingredientCount,
    total: roundMacros(raw),
    perServing: roundMacros({
      calories: raw.calories / n,
      carbG: raw.carbG / n,
      proteinG: raw.proteinG / n,
      fatG: raw.fatG / n,
    }),
    servings: n,
  }
}

/** 재료가 하나도 없거나 영양이 하나도 없을 때의 빈 요약 — 화면·서버가 같은 모양을 본다. */
export function emptyNutritionSummary(servings: number | null | undefined): RecipeNutritionSummaryDto {
  return summarizeIngredientNutrition([], servings)
}
