/**
 * 배달 **주문내역 스크린샷** 항목의 값 규칙 (task-013 · 계약 `OrderScreenshotReadDto`).
 *
 * ── 왜 `photoItems.ts` 와 파일을 나누나 ─────────────────────────────────────
 * 저장되는 모양은 같다(`MealItemInput`). 다른 것은 **어떻게 그 값에 도달하는가**다:
 * 사진은 모델이 양과 영양을 추정해 주지만, 주문내역 응답에는 **숫자가 하나도 없다**
 * (`{name, quantity}` 뿐 — 주문내역에 영양정보가 인쇄돼 있지 않으므로 물으면 그건 읽기가
 * 아니라 지어내기다). 그래서 이 파일의 규칙은 전부 "**없는 값을 어떻게 다루는가**"에 관한
 * 것이고, `photoItems.ts` 의 규칙(표시값 = perUnit × amount)은 그대로 빌려 쓴다.
 *
 * ── 🔴 `perUnit = 0` 은 "0kcal" 이 아니라 "아직 안 찾음"이다 ────────────────
 * 값만으로는 둘을 구분할 수 없다 — 직접 추가한 빈 항목도, 검색이 404 로 끝난 항목도,
 * 정말 0kcal 인 항목도 전부 `0` 이다. 구분은 **값이 아니라 상태**(`OrderFillStatus`)가
 * 들고 있고, 화면은 항목마다 그 상태를 글자로 보여 준다. 상태를 `PhotoEditItem` 에 넣지
 * 않은 이유: 저장되지 않는 값이고(서버로 안 나간다), 넣는 순간 `withName`·`changeUnit` 등
 * 값 규칙 함수 전부가 "이 편집이 상태를 어떻게 바꾸는가"를 함께 결정해야 한다 —
 * 테스트가 고정한 규칙에 화면 사정이 섞인다.
 */
import type { Macros, NutritionLookupDto, OrderScreenshotItemDto } from '@/types/api'
import {
  MACRO_KEYS,
  PHOTO_ITEMS_MAX,
  emptyItem,
  round4,
  withAmount,
  withLookup,
  type PhotoEditItem,
} from './photoItems'

/**
 * 주문 한 줄의 기준 단위.
 *
 * 주문내역에 인쇄된 숫자는 **주문 수량**뿐이다(200g 이 아니라 `2개`). 배달 메뉴 한 줄은
 * 그 자체로 1인분이므로 `인분` 을 기준으로 두고 `amount = quantity` 로 시작한다.
 * `g` 을 쓰면 "2g 을 시켰다"가 되고 `개` 를 쓰면 치킨 2마리인지 2조각인지 화면이 거짓말을
 * 한다 — 둘 다 **화면에 적혀 있지 않은 것**을 말하는 셈이다.
 */
export const ORDER_ITEM_UNIT = '인분'

/**
 * 항목별 영양 채우기의 진행 상태.
 *
 * `found` 일 때는 항목이 `source` 를 들고 있으므로 화면이 **출처 줄**을 띄운다(계약이 못
 * 박은 요구). 나머지 다섯은 값이 없거나 없을 예정이라는 뜻이고, 각각 사용자가 해야 할 일이
 * 다르다 — 그래서 하나로 뭉치지 않는다.
 */
export type OrderFillStatus =
  /** 차례를 기다리는 중(아직 요청을 보내지 않았다) */
  | 'pending'
  /** 지금 이 항목을 찾는 중 */
  | 'searching'
  /** 채웠다 — 출처는 `sourceLabelOf` 가 말한다 */
  | 'found'
  /** 404. **오류가 아니라 '못 찾음'** 이고 입력값을 덮어쓰지 않았다(§8-1) */
  | 'notfound'
  /** 그 밖의 실패(시간 초과·서버 오류) */
  | 'failed'
  /** 사용자가 멈췄거나 도구가 죽어 **보내 보지도 못했다** */
  | 'canceled'

export type OrderFillStatusMap = Readonly<Record<string, OrderFillStatus>>

/**
 * 항목 밑에 붙는 한 줄. `found` 만 `null` 인 이유는 그 자리에 **출처**가 대신 오기 때문이다.
 *
 * 문구가 전부 "다음에 무엇을 하면 되는지"로 끝난다 — 상태만 알려 주고 길을 안 주면
 * 사용자는 0kcal 짜리 항목을 그대로 저장한다.
 */
export const ORDER_FILL_NOTE: Record<OrderFillStatus, string | null> = {
  pending: '영양 차례 기다리는 중',
  searching: '영양정보 찾는 중…',
  found: null,
  notfound: '영양정보를 못 찾았어요 — 직접 입력하거나 이름을 고쳐 돋보기로 다시 찾으세요',
  failed: '영양정보를 가져오지 못했어요 — 직접 입력하거나 돋보기로 다시 찾으세요',
  canceled: '영양을 아직 찾지 않았어요 — 돋보기로 찾을 수 있어요',
}

/** 아직 값이 없다는 뜻인 상태들 — 저장 전 확인 문구가 이 기준으로 센다. */
const EMPTY_STATUSES: readonly OrderFillStatus[] = ['pending', 'searching', 'notfound', 'failed', 'canceled']

export const isUnfilled = (status: OrderFillStatus | undefined): boolean =>
  status !== undefined && EMPTY_STATUSES.includes(status)

// ── 읽은 결과 → 편집 항목 ────────────────────────────────────────────────────

export interface OrderItemsSeed {
  items: PhotoEditItem[]
  /**
   * 항목 id → **주문 수량**. `PhotoEditItem` 에 넣지 않는 이유는 저장되지 않는 값이라서다
   * (`MealItemInput` 에 자리가 없다). 영양 검색 결과를 몇 배 할지 정하는 데만 쓴다.
   */
  quantities: Record<string, number>
  status: Record<string, OrderFillStatus>
}

/**
 * `OrderScreenshotItemDto[]` → 편집 항목.
 *
 * 서버도 12개에서 자르지만(`ORDER_ITEMS_MAX`) 여기서 한 번 더 자른다 — 계약을 두 번 믿지
 * 않는다. 넘겨 보내면 저장이 400 으로 튕기고 사용자는 이유를 알 수 없다.
 */
export function itemsFromOrder(read: readonly OrderScreenshotItemDto[]): OrderItemsSeed {
  const seed: OrderItemsSeed = { items: [], quantities: {}, status: {} }
  for (const row of read.slice(0, PHOTO_ITEMS_MAX)) {
    const quantity = Number.isFinite(row.quantity) && row.quantity >= 1 ? Math.floor(row.quantity) : 1
    const item: PhotoEditItem = {
      ...emptyItem(),
      name: row.name,
      unit: ORDER_ITEM_UNIT,
      amount: quantity,
    }
    seed.items.push(item)
    seed.quantities[item.id] = quantity
    seed.status[item.id] = 'pending'
  }
  return seed
}

// ── 영양 채우기 ──────────────────────────────────────────────────────────────

/**
 * 검색 결과를 항목에 넣되 **주문 수량만큼 곱한다.**
 *
 * `withLookup` 은 응답의 기준량(`1인분 650kcal`)을 그대로 항목의 양으로 삼는다 — 사진 탭은
 * 그게 맞다(한 접시를 찍었다). 하지만 주문내역의 `콜라 ×2` 를 그대로 두면 **한 캔만 기록되고
 * 아무도 눈치채지 못한다**(숫자는 그럴듯하게 채워져 있다). 그래서 수량을 곱해 총량을 만든다.
 *
 * `perUnit` 은 건드리지 않는다 — 양만 늘리면 표시값(`perUnit × amount`)이 저절로 따라오고,
 * 사용자가 나중에 양을 고쳐도 1단위당 기준이 살아 있다(§7-5 의 존재 이유).
 *
 * 수량은 **주문서에 적힌 값**이라 사용자가 양을 손으로 고친 뒤 다시 검색해도 그대로 곱한다.
 */
export function withOrderLookup(
  item: PhotoEditItem,
  dto: NutritionLookupDto,
  quantity: number,
): PhotoEditItem {
  const filled = withLookup(item, dto)
  const q = Number.isFinite(quantity) && quantity > 1 ? Math.floor(quantity) : 1
  return q > 1 ? withAmount(filled, round4(filled.amount * q)) : filled
}

const macroChanged = (a: Macros, b: Macros): boolean => MACRO_KEYS.some((k) => a[k] !== b[k])

/**
 * 사용자가 항목을 고쳤을 때 상태를 어떻게 옮길지.
 *
 * ① 검색이 도는 중(`searching`)이면 건드리지 않는다 — 그 결과가 상태를 정한다.
 * ② 돋보기로 **다시 찾아 채웠으면**(`rev` 가 오르고 출처가 있다) `found` 다.
 * ③ 영양 수치를 **직접 고쳤으면** 안내를 지운다(`undefined`) — 사용자가 채운 값에
 *    "못 찾았어요"가 계속 붙어 있으면 그 문구를 아무도 안 읽게 된다.
 * 그 밖에는(이름·양 수정) 상태를 유지한다. 양은 `perUnit` 을 바꾸지 않으므로 ③에 안 걸린다.
 */
export function statusAfterChange(
  status: OrderFillStatus | undefined,
  prev: PhotoEditItem,
  next: PhotoEditItem,
): OrderFillStatus | undefined {
  if (status === 'searching') return status
  if (next.rev !== prev.rev && next.source !== null) return 'found'
  if (macroChanged(prev.perUnit, next.perUnit)) return undefined
  return status
}

// ── 진행·요약 문구 ───────────────────────────────────────────────────────────

export interface FillCounts {
  found: number
  notfound: number
  failed: number
  skipped: number
}

/** `3개 중 2번째 찾는 중…` — 몇 개가 남았는지 모르면 취소할지 기다릴지 정할 수 없다. */
export const fillProgressLabel = (index: number, total: number, name: string): string =>
  `${total}개 중 ${index}번째 찾는 중 · ${name}`

/**
 * 검색이 끝난 뒤 **딱 한 번** 띄우는 요약.
 *
 * 항목마다 토스트를 띄우지 않는 이유: 12개가 연달아 실패하면 토스트 12개가 쌓인다(도구
 * 로그인이 만료되면 실제로 전부 실패한다). 개별 결과는 이미 항목마다 글자로 붙어 있으므로
 * 여기서는 **한 줄 요약**만 말한다.
 */
export function fillSummaryMessage(counts: FillCounts): string {
  const total = counts.found + counts.notfound + counts.failed + counts.skipped
  if (total === 0) return '영양을 찾을 항목이 없어요'
  const rest: string[] = []
  if (counts.notfound > 0) rest.push(`못 찾음 ${counts.notfound}개`)
  if (counts.failed > 0) rest.push(`실패 ${counts.failed}개`)
  if (counts.skipped > 0) rest.push(`건너뜀 ${counts.skipped}개`)
  const head = `${total}개 중 ${counts.found}개를 채웠어요`
  return rest.length === 0 ? head : `${head} · ${rest.join(' · ')}`
}

/** 저장 직전 확인 문구 — 값이 없는 항목이 섞여 있으면 **저장을 막지는 않고 말해 준다.** */
export function unfilledWarning(count: number): string | null {
  if (count <= 0) return null
  return `영양정보가 없는 항목이 ${count}개 있어요 — 그대로 저장하면 0kcal 로 기록됩니다`
}
