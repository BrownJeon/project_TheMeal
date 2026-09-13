/**
 * 장보기 화면의 **순수 규칙** — 복귀 경로와 합계.
 *
 * 컴포넌트에서 떼어 둔 이유는 둘 다 **틀리면 조용히 틀리는** 종류라서다.
 * 복귀 경로는 잘못 가도 화면이 뜨긴 하고, 합계는 한 자리만 어긋난다.
 */
import type { ShoppingItemDto, ShoppingListDto } from '@/types/api'

// ── 복귀 경로 ────────────────────────────────────────────────────────────
//
// **장보기는 세 곳에서 들어온다** — 냉장고 / 레시피 상세 / 추천. 완료 후 복귀 대상을 한
// 곳으로 고정하면 안 된다(설계안 §7-3: 예전 데모는 무조건 레시피 상세로 보내서, 냉장고에서
// 들어온 경우 엉뚱한 곳으로 튀었다).
//
// 주소에 **돌아갈 경로를 통째로 싣지 않는다.** `?back=/...` 는 외부 주소나 `//evil.com`
// 을 넣어 딴 데로 보낼 수 있는 손잡이가 된다. 출처 이름만 받고 경로는 여기서 만든다.

export type ShoppingOrigin = 'fridge' | 'recipe' | 'recommend'

const ORIGINS: readonly ShoppingOrigin[] = ['fridge', 'recipe', 'recommend']

export function isShoppingOrigin(v: unknown): v is ShoppingOrigin {
  return typeof v === 'string' && (ORIGINS as readonly string[]).includes(v)
}

/** 모르는 출처는 냉장고로 보낸다 — 장보기의 결과(재고)가 거기 있다. */
export function returnPathOf(from: unknown, recipeId?: string | null): string {
  if (from === 'recipe') {
    return recipeId ? `/recipes/${encodeURIComponent(recipeId)}` : '/recipes'
  }
  if (from === 'recommend') return '/recommend'
  return '/fridge'
}

export const ORIGIN_LABEL: Record<ShoppingOrigin, string> = {
  fridge: '냉장고 재고',
  recipe: '레시피',
  recommend: '추천',
}

export function originLabel(from: unknown): string {
  return isShoppingOrigin(from) ? ORIGIN_LABEL[from] : ORIGIN_LABEL.fridge
}

// ── 합계 ────────────────────────────────────────────────────────────────

/**
 * 화면에 띄울 체크 총액.
 *
 * 정답은 서버의 `checkedTotal` 이다(계약: 파생값). 다만 금액을 **고치는 동안**에는 그 값이
 * 아직 옛 금액이라, 데모처럼 입력 즉시 합계가 따라오려면 지금 화면의 값으로 더해야 한다.
 * 그래서 **저장되지 않은 금액 수정이 있을 때만** 로컬 합계를 쓰고, 없으면 서버 값을
 * 그대로 쓴다 — 저장이 끝나면 두 값은 같아진다.
 *
 * 금액을 모르는 항목은 **0 으로 센다**. 여기서 0 은 "공짜"가 아니라 "아직 안 적음"이고,
 * 합계는 어차피 사용자가 적은 만큼만 말할 수 있다(재고 단가의 `null` 과는 다른 자리다).
 */
export function displayTotal(
  list: ShoppingListDto,
  priceDrafts: ReadonlyMap<string, number | null>,
): number {
  let dirty = false
  let sum = 0
  for (const item of list.items) {
    const hasDraft = priceDrafts.has(item.id)
    const value = hasDraft ? (priceDrafts.get(item.id) ?? null) : item.totalPrice
    if (hasDraft && value !== item.totalPrice) dirty = true
    if (item.checked) sum += value ?? 0
  }
  return dirty ? sum : list.checkedTotal
}

export const checkedCount = (items: readonly ShoppingItemDto[]): number =>
  items.filter((i) => i.checked).length

// ── 대체 재료 선택 (피드백 2-4) ──────────────────────────────────────────
//
// 저장되는 것은 `ShoppingItem.substituteName` **하나뿐**이다. "제안을 골랐는가"를 따로
// 저장하지 않는 이유는 이 코드베이스가 보유/부족·총액에서 지키는 것과 같다 —
// 값과 플래그를 둘 다 들면 언젠가 갈라지고, 그때 화면은 `연두부` 칩이 눌려 있는데 저장된
// 이름은 다른 것이 된다([[derived-state-not-incremental]]).

export type SubstituteChoice = 'ORIGINAL' | 'SUGGESTED' | 'CUSTOM'

/** 지금 무엇이 골라져 있는지 — 저장값과 제안값에서 **유도**한다. */
export function choiceOf(substitute: string | null, suggested: string | null): SubstituteChoice {
  if (substitute === null || substitute.trim() === '') return 'ORIGINAL'
  if (suggested !== null && substitute.trim() === suggested.trim()) return 'SUGGESTED'
  return 'CUSTOM'
}

/** `300g` · 수량이 없으면 빈 문자열(레시피가 분량을 안 적은 재료). */
export function amountText(item: ShoppingItemDto): string {
  if (item.quantity === null) return item.unit ?? ''
  const q = Number.isInteger(item.quantity)
    ? String(item.quantity)
    : String(Number(item.quantity.toFixed(2)))
  return `${q}${item.unit ?? ''}`
}
