/**
 * 재료 차감 제안 API 호출(§7-5 · `GET|POST /api/inventory/deduct`).
 *
 * **왜 `components/fridge/inventoryActions.ts` 가 아닌가**: 이 두 엔드포인트를 부르는 곳은
 * 지금 식사기록 흐름 하나뿐이고, 냉장고 쪽 파일은 같은 시각 다른 세션이 손보고 있다
 * (NFS 에는 잠금이 없어 같은 파일을 두 곳에서 쓰면 조용히 덮어쓴다). 차감 시트에 **두 번째
 * 진입점**(추천·홈 등)이 생기면 이 두 함수를 `inventoryActions.ts` 로 옮기는 것이 맞다.
 */
import { apiGet, apiPost } from '@/components/common/api'
import type { DeductApplyInput, DeductSuggestionListDto, InventoryMutationDto } from '@/types/api'

export function deductPath(recipeId: string, servings: number): string {
  const p = new URLSearchParams({ recipeId, servings: String(servings) })
  return `/api/inventory/deduct?${p.toString()}`
}

/**
 * 제안 조회. **재고에 있는 재료만** 올라오고, 단위 계열이 다른 재료는 `quantity=null` ·
 * `checked=false` · `note` 로 온다 — 화면은 그 값을 그대로 그린다(추정 금지).
 */
export const fetchDeductSuggestions = (recipeId: string, servings: number) =>
  apiGet<DeductSuggestionListDto>(deductPath(recipeId, servings))

/**
 * 사용자가 확인한 항목만 일괄 `CONSUME`.
 *
 * 응답은 반영 뒤 재고 목록이지만 **이 흐름(달력)에는 냉장고 화면이 떠 있지 않다** — 다음에
 * 냉장고를 열 때 서버에서 다시 받아 그린다(파생값이라 화면이 들고 있을 이유가 없다).
 */
export const applyDeduction = (input: DeductApplyInput) =>
  apiPost<InventoryMutationDto>('/api/inventory/deduct', input)
