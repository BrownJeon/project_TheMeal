/**
 * 냉장고 털기 **2차 검증** — 이 파일이 Phase 5 의 완료 기준이다(설계안 §7-4-2 ③).
 *
 * ── 왜 한 번 더 거르는가 ─────────────────────────────────────────────────────
 * 프롬프트에 "이 목록 밖의 재료는 쓰지 마라"를 아무리 강하게 적어도 모델은 **지어낸다.**
 * 특히 소금·간장·식용유처럼 "집에 당연히 있겠지" 싶은 것들을 슬쩍 끼워 넣는다. 그런 요리를
 * 그대로 보여 주면 이 기능의 전제 — **장을 보러 가지 않아도 된다** — 가 무너진다.
 * 사용자는 요리를 시작한 뒤에야 재료가 없다는 것을 안다.
 *
 * 그래서 **하나라도 재고에 없으면 그 요리를 통째로 버린다.** 부분적으로 고치지 않는다:
 * 없는 재료를 빼고 내보내면 그건 다른 요리이고, 대체품을 고르는 것은 모델이 아니라
 * 사용자(장보기 화면의 대체 재료 제안)가 할 일이다.
 *
 * ── 판정은 `lib/recipes/match.ts` 하나뿐이다 ─────────────────────────────────
 * 여기서 이름 비교 규칙을 새로 만들지 않는다. 레시피 상세의 `보유` 배지와 이 판정이
 * 다른 규칙을 쓰면, 상세에서는 보유인데 냉장고 털기에서는 버려지는 요리가 생긴다.
 *
 * 순수 함수만 둔다 — 그래야 "지어낸 재료가 섞이면 카드 0개"를 LLM 없이 테스트로 고정한다.
 *
 * ⚠️ **서버 전용 모듈**(`cards.ts` 를 거쳐 `@/lib/db` 가 딸려 온다). 화면은 `@/types/api` 만 쓴다.
 */
import type { RecommendCardDto } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { buildInventoryIndex, matchNormalized, type InventoryIndex } from '@/lib/recipes/match'
import { byCookTime, type NormalizedDish } from '@/lib/recommend/cards'

/** 한 번에 고를 수 있는 재고 수. 개인 냉장고가 이보다 크면 그건 창고다. */
export const FRIDGE_ITEMS_MAX = 200

/**
 * `POST /api/recommend/fridge` 본문 → 재고 id 목록.
 *
 * **빈 배열은 400** 이다 — "아무것도 안 고름"과 "전체 선택"을 서버가 구분할 수 없고,
 * 화면은 기본으로 전체를 선택한다(§7-4-2 ①). 남의 재고 id 가 섞여 있어도 여기서 막지
 * 않는다: 조회 쿼리에 `userId` 조건이 있어 애초에 나오지 않고, 그래야 "그 id 가 존재한다"는
 * 사실조차 흘리지 않는다.
 */
export function parseFridgeItemIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new InvalidInputError('쓸 재료를 하나 이상 고르세요')
  }
  if (value.length > FRIDGE_ITEMS_MAX) {
    throw new InvalidInputError(`재료는 ${FRIDGE_ITEMS_MAX}개까지 고를 수 있습니다`)
  }
  const out: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new InvalidInputError('itemIds 는 문자열 배열이어야 합니다')
    }
    if (!out.includes(raw)) out.push(raw)
  }
  return out
}

/** 검증에 쓰는 재고 한 줄. 화면 DTO(`InventoryItemDto`)에서 필요한 칸만 추린 것이다. */
export interface FridgeStockItem {
  id: string
  name: string
  normalizedName: string
  quantity: number
  unit: string
  unitPrice: number | null
  /** 남은 일수. `null` = 기한 없음, 음수 = 이미 지남. 정렬·`expiringUsed` 에 쓴다. */
  dday: number | null
}

/** 고른 재고만으로 만든 인덱스. **여기 없는 이름은 전부 "지어낸 재료"다.** */
export function buildStockIndex(items: readonly FridgeStockItem[]): InventoryIndex {
  return buildInventoryIndex(
    items.map((it) => ({
      id: it.id,
      name: it.name,
      normalizedName: it.normalizedName,
      quantity: it.quantity,
      unit: it.unit,
      unitPrice: it.unitPrice,
    })),
  )
}

export function buildDdayMap(items: readonly FridgeStockItem[]): Map<string, number | null> {
  return new Map(items.map((it) => [it.id, it.dday]))
}

export interface FridgeVerifyResult {
  kept: NormalizedDish[]
  /** 버린 요리 수 — 화면이 "N개는 재고 밖 재료를 써서 제외"라고 말한다. */
  dropped: number
  /** 서버 로그용. 어떤 요리가 **어떤 재료 때문에** 버려졌는지 남기지 않으면 튜닝할 수 없다. */
  rejections: { name: string; missing: string[] }[]
}

/**
 * 고른 재고 **부분집합**에 대해 요리를 검증한다.
 *
 * 재고가 비어 있으면(`allowed` 가 빈 인덱스) **전부 버린다** — 그게 맞다. 아무것도 없는
 * 냉장고로 만들 수 있는 요리는 없고, 있다고 말하는 쪽이 거짓말이다.
 */
export function verifyDishesAgainstStock(
  dishes: readonly NormalizedDish[],
  allowed: InventoryIndex,
): FridgeVerifyResult {
  const kept: NormalizedDish[] = []
  const rejections: { name: string; missing: string[] }[] = []

  for (const dish of dishes) {
    const missing: string[] = []
    for (const ing of dish.ingredients) {
      if (matchNormalized(allowed, ing.normalizedName) === null) missing.push(ing.name)
    }
    if (missing.length === 0) {
      kept.push(dish)
      continue
    }
    rejections.push({ name: dish.name, missing })
  }

  return { kept, dropped: rejections.length, rejections }
}

/**
 * 정렬(§7-4-2 ④): **임박 재료를 많이 쓰는 순 → 조리 시간 짧은 순.**
 *
 * 임박을 우선하는 이유는 이 기능이 "버리기 전에 먹는" 도구이기 때문이다. 같은 조건이면
 * 빨리 만들 수 있는 쪽이 앞에 선다(조리 시간을 모르는 카드는 뒤로 간다).
 */
export function sortFridgeCards(cards: readonly RecommendCardDto[]): RecommendCardDto[] {
  const rows = [...cards]
  rows.sort((a, b) => {
    if (b.expiringUsed.length !== a.expiringUsed.length) return b.expiringUsed.length - a.expiringUsed.length
    const time = byCookTime(a.cookTimeMin, b.cookTimeMin)
    if (time !== 0) return time
    // 재고를 더 많이 쓰는 쪽이 "털기"에 가깝다.
    return b.ownedCount - a.ownedCount
  })
  return rows
}
