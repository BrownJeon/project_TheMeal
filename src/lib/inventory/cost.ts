/**
 * 레시피 재료 총액 — **아는 만큼만 말한다**(설계안 §7-3).
 *
 * 총액 = Σ(재고 단가 × 레시피 사용량). 재고가 없거나·단가를 모르거나·단위 계열이 달라
 * 환산이 안 되는 재료는 **뺀다.** 그리고 몇 개를 왜 뺐는지 함께 돌려준다 — 총액만
 * 덩그러니 보여주면 사용자는 그게 전체 비용인 줄 안다. 하나라도 빠졌으면 화면은
 * `5,100원~` 처럼 부분값으로 적고, '1만원 이하' 추천 조건에서는 이 레시피를 제외한다
 * (모르면서 싸다고 하지 않는다).
 *
 * **저장하지 않는다.** 재고가 바뀌면(장보기·추가·사용·폐기) 다음 조회에서 저절로 다시
 * 계산된다([[derived-state-not-incremental]]).
 */
import type { RecipeCostDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import {
  loadInventoryIndex,
  matchInventoryRow,
  type InventoryIndex,
} from '@/lib/recipes/match'
import { convertUnitPrice } from '@/lib/inventory/convert'

export interface CostIngredient {
  name: string
  normalizedName: string
  amount: number | null
  unit: string | null
}

export function computeRecipeCost(
  index: InventoryIndex,
  ingredients: readonly CostIngredient[],
): RecipeCostDto {
  let total = 0
  let countedCount = 0
  let noStock = 0
  let noPrice = 0
  let unitMismatch = 0

  for (const ing of ingredients) {
    const row = matchInventoryRow(index, normalizeIngredientName(ing.normalizedName || ing.name))
    if (row === null) {
      noStock += 1
      continue
    }
    const stockPrice = row.unitPrice ?? null
    if (stockPrice === null) {
      noPrice += 1
      continue
    }
    // 사용량이나 단위를 모르면 곱할 수가 없다. `unitMismatch` 는 "환산이 성립하지
    // 않는다"는 뜻이라 이 경우도 여기에 센다 — 없는 버킷을 지어내기보다, 빠졌다는
    // 사실을 사용자에게 정확히 전달하는 쪽이 낫다.
    if (ing.amount === null || !Number.isFinite(ing.amount) || ing.amount <= 0 || ing.unit === null) {
      unitMismatch += 1
      continue
    }
    const pricePerRecipeUnit = convertUnitPrice(stockPrice, row.unit ?? '', ing.unit)
    if (pricePerRecipeUnit === null) {
      unitMismatch += 1
      continue
    }
    total += pricePerRecipeUnit * ing.amount
    countedCount += 1
  }

  const ingredientCount = ingredients.length
  const excluded = { noStock, noPrice, unitMismatch }
  return {
    // 하나도 못 세면 **`0` 이 아니라 `null`** 이다. 0 원은 "공짜"로 읽힌다.
    total: countedCount === 0 ? null : Math.round(total),
    countedCount,
    ingredientCount,
    excluded,
    note: costNote(countedCount, ingredientCount, excluded),
  }
}

/** 화면이 그대로 쓰는 한 줄. 문구를 서버가 만드는 이유는 계약과 화면이 갈라지지 않게 하기 위해서다. */
function costNote(
  countedCount: number,
  ingredientCount: number,
  excluded: { noStock: number; noPrice: number; unitMismatch: number },
): string {
  if (ingredientCount === 0) return '등록된 재료가 없습니다'
  if (countedCount === 0) return '가격을 아는 재료가 없습니다'
  const parts: string[] = []
  if (excluded.noStock > 0) parts.push(`재고 없음 ${excluded.noStock}`)
  if (excluded.noPrice > 0) parts.push(`가격 미입력 ${excluded.noPrice}`)
  if (excluded.unitMismatch > 0) parts.push(`단위 다름 ${excluded.unitMismatch}`)
  return `${countedCount}/${ingredientCount}개 기준${parts.length > 0 ? ` · 제외 ${parts.join('·')}` : ''}`
}

/** 남의 레시피는 `null` → 라우트가 404 로 바꾼다(403 은 그 id 가 있다는 것을 알려 준다). */
export async function recipeCost(userId: string, recipeId: string): Promise<RecipeCostDto | null> {
  const recipe = await prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: {
      id: true,
      ingredients: { select: { name: true, normalizedName: true, amount: true, unit: true } },
    },
  })
  if (recipe === null) return null
  const index = await loadInventoryIndex(userId)
  return computeRecipeCost(index, recipe.ingredients)
}
