/**
 * 냉장고 화면의 **순수 표시 규칙** — 데모(`docs/demo/themeal-demo.html` S6·S6c)의 파생
 * 헬퍼(`qf`·`expText`·`expBadge`·`dday`)를 그대로 옮긴 것.
 *
 * 컴포넌트에서 떼어 둔 이유: 이 규칙들은 **세 화면(재고 목록·이력·되돌리기 시트)이 공유**
 * 한다. 각자 적으면 같은 재료가 화면마다 다른 D-day 색으로 보인다.
 *
 * 여기에는 **서버가 이미 준 값을 다시 계산하는 코드가 없다** — `dday`·`totalPrice`·
 * `discardRate` 는 전부 응답에 실려 온다(계약 §냉장고 재고). 이 파일이 하는 일은
 * 그 값을 **문자열·색으로 옮기는 것뿐**이다.
 */
import type { InventoryItemDto, InventorySort, RecipeCostDto } from '@/types/api'
import { DOW, fmtNum, parseIso, todayIso } from '@/components/common/format'
// 기준 문구는 **화면 세 곳이 같은 함수**를 쓴다(등록 시트·재고 행·레시피 재료 줄).
// 각자 조립하면 같은 값이 `100g 기준` 과 `100g당` 으로 갈라져 읽힌다.
import { describeBasis } from '@/lib/inventory/nutrition'

/** `0.25` 는 그대로, `1.0` 은 `1` 로. 재고 수량은 정수가 훨씬 많다(데모 `qf`). */
export function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0'
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}

/** `3개` · `0.5포기`. 단위는 **값이 아니라 접미 표기**다(§7-3). */
export function qtyUnit(quantity: number, unit: string): string {
  return `${fmtQty(quantity)}${unit}`
}

export type DdayTone = 'bad' | 'warn' | 'neutral'

/**
 * D-day 색 (설계안 §7-3 "≤3일 경고, 지남 위험" + 데모 `expBadge`).
 *
 * 데모는 `d<=1` 을 위험으로 칠한다 — 오늘·내일 안에 쓰지 않으면 버리게 되는 구간이라
 * 3일 경고와 같은 색이면 구분이 안 된다. **이미 지난 것**(`d<0`)도 위험이다: 지연 평가
 * sweep 이 돌기 전 한순간 목록에 남을 수 있는데, 그걸 회색으로 두면 멀쩡해 보인다.
 */
export function ddayTone(dday: number | null): DdayTone {
  if (dday === null) return 'neutral'
  if (dday <= 1) return 'bad'
  if (dday <= 3) return 'warn'
  return 'neutral'
}

/** `D-3` · 지난 것은 `D+2`(며칠 지났는지). 기한 없음은 `—`. */
export function ddayLabel(dday: number | null): string {
  if (dday === null) return '—'
  return dday < 0 ? `D+${-dday}` : `D-${dday}`
}

/**
 * `2026-09-17` → `9/17까지`. **해가 다르면 연도를 붙인다**(`27.1/15까지`) —
 * `1/15까지` 만 보면 올해인지 내년인지 알 수 없다(데모 `expText`).
 */
export function expiryText(iso: string, today: string = todayIso()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const yearPrefix = iso.slice(0, 4) === today.slice(0, 4) ? '' : `${iso.slice(2, 4)}.`
  return `${yearPrefix}${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}까지`
}

/**
 * `100g 기준 350kcal` — **기준과 숫자를 늘 함께 적는다**(task-015 판단 ①).
 *
 * 🔴 `350kcal` 만 적으면 의미가 없다. `100g당` 인지 `1회 제공량 30g` 인지에 따라 같은
 * 숫자가 3배 넘게 다른 값을 뜻하고, 어느 쪽인지는 **행에서는 확인할 방법이 없다.**
 *
 * 저장된 값은 `basisUnit` **1개당**이라 여기서 기준량을 다시 곱해 라벨에 인쇄돼 있던
 * 숫자를 되돌린다(`lib/inventory/nutrition.fromPerUnit` 과 같은 산술이지만, 행에 필요한
 * 것은 칼로리 하나뿐이라 네 칸을 다 만들지 않는다).
 */
export function nutritionMetaText(item: InventoryItemDto): string | null {
  const n = item.nutrition
  if (!n) return null
  const basis = describeBasis(null, n.basisAmount, n.basisUnit)
  return `${basis} ${fmtNum(n.perUnit.calories * n.basisAmount)}kcal`
}

/**
 * 재고 행 둘째 줄: `2개 · 3,600원 · 9/17까지 · 100g 기준 350kcal`.
 * **총액은 서버가 준 `totalPrice` 그대로.**
 *
 * 영양을 **맨 뒤에** 붙이는 것은 의도다 — 행은 한 줄로 잘리므로 좁은 폭에서 먼저 사라질
 * 것을 고르는 일이고, 수량·금액·기한이 냉장고를 볼 때 먼저 필요한 값이다.
 */
export function itemMetaText(item: InventoryItemDto, today: string = todayIso()): string {
  const parts = [qtyUnit(item.quantity, item.unit)]
  // 단가를 모르면 `totalPrice` 가 null 이다 — 0 원으로 적으면 "공짜"로 읽힌다(계약).
  if (item.totalPrice !== null) parts.push(`${fmtNum(item.totalPrice)}원`)
  if (item.expiresAt) parts.push(expiryText(item.expiresAt, today))
  const nutrition = nutritionMetaText(item)
  if (nutrition !== null) parts.push(nutrition)
  return parts.join(' · ')
}

// ── 정렬 ────────────────────────────────────────────────────────────────
//
// **왜 화면이 정렬하나**: 변경 응답(`InventoryMutationDto.items`)은 목록을 통째로 주지만
// 요청 본문에 정렬 기준이 없다 — 서버는 사용자가 무엇으로 보고 있는지 모른다. 그래서
// 사용·폐기 직후에 서버 기본 순서로 되돌아가 버린다. 조회 쿼리(`sort=`)와 **같은 규칙**을
// 여기에 한 번 더 두어, 어떤 응답이 와도 화면의 순서가 유지되게 한다.

export const INVENTORY_SORTS: readonly { value: InventorySort; label: string }[] = [
  { value: 'expiry', label: '유통기한순' },
  { value: 'name', label: '이름순' },
  { value: 'recent', label: '최근 등록순' },
] as const

export const DEFAULT_INVENTORY_SORT: InventorySort = 'expiry'

export function isInventorySort(v: unknown): v is InventorySort {
  return typeof v === 'string' && INVENTORY_SORTS.some((s) => s.value === v)
}

const byName = (a: InventoryItemDto, b: InventoryItemDto) => a.name.localeCompare(b.name, 'ko')

export function sortItems(
  items: readonly InventoryItemDto[],
  sort: InventorySort,
): InventoryItemDto[] {
  const rows = [...items]
  if (sort === 'name') return rows.sort(byName)
  if (sort === 'recent') return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : byName(a, b)))
  // expiry: 기한 없는 것은 **맨 뒤**로. 앞에 두면 "임박한 것부터"라는 목적이 깨진다.
  return rows.sort((a, b) => {
    if (a.dday === null && b.dday === null) return byName(a, b)
    if (a.dday === null) return 1
    if (b.dday === null) return -1
    return a.dday === b.dday ? byName(a, b) : a.dday - b.dday
  })
}

// ── 임박(D-3) ───────────────────────────────────────────────────────────
//
// **'임박'은 앱 전체에서 하나의 뜻이어야 한다**: D-3 이내(이미 지난 것 포함). 서버가
// 냉장고 털기 카드에 싣는 `RecommendCardDto.expiringUsed` 도 같은 기준이라(계약 Phase 5),
// 홈이 D-6 까지를 '임박'이라 부르면 같은 낱말이 화면마다 다른 재료를 가리키게 된다.
// (데모 `renderHomeExp` 는 `<=6` 이다 — 그 값은 `ddayTone` 의 경고 구간(≤3)과도 어긋나
//  회색 칩이 '임박' 줄에 섞인다. 여기서는 D-3 으로 맞췄다 → Leader 보고 항목.)
//
// 홈의 임박 칩 줄과 냉장고의 '냉장고 털기' 배지가 **같은 함수**를 쓴다 — 각자 세면 홈에는
// 3개가 뜨는데 냉장고 배지는 '임박 없음'인 상태가 만들어진다.

export const EXPIRING_MAX_DDAY = 3

/** 임박한 것부터. 기한 없는 재고(`dday === null`)는 애초에 임박이 아니라 빠진다. */
export function expiringItems(
  items: readonly InventoryItemDto[],
  limit?: number,
): InventoryItemDto[] {
  const rows = items
    .filter((i) => i.dday !== null && i.dday <= EXPIRING_MAX_DDAY)
    .sort((a, b) => (a.dday === b.dday ? byName(a, b) : (a.dday as number) - (b.dday as number)))
  return limit === undefined ? rows : rows.slice(0, limit)
}

/**
 * '냉장고 털기' 버튼의 배지 — **가장 급한 재료 하나**를 이름과 함께 보여준다(데모 2738행).
 * 개수만 적으면(`임박 3개`) 무엇이 급한지 몰라 냉장고를 한 번 더 열어 봐야 한다.
 *
 * **이름과 D-day 를 따로 준다.** 한 문자열로 합쳐 주면 화면이 줄일 수 있는 곳이 통째로
 * 한 덩어리뿐이라, `유기농 무농약 어린잎 샐러드 채소 모둠 D-1` 같은 이름 하나가 버튼의
 * 부제(`— 남은 재료만으로 찾기`)를 폭 0 으로 밀어낸다(360px 실측). 이름만 줄이고 D-day 는
 * 남겨야 배지가 제 뜻을 지킨다. `text` 는 그 둘을 합친 **읽어 주기용**(aria/title)이다.
 */
export interface ExpiringBadge {
  /** 임박한 것이 없으면 null */
  name: string | null
  /** `D-1` · `D+2`. 임박 없음이면 빈 문자열 */
  dday: string
  text: string
  tone: DdayTone
}

export function expiringBadge(items: readonly InventoryItemDto[]): ExpiringBadge {
  const top = expiringItems(items, 1)[0]
  if (!top) return { name: null, dday: '', text: '임박 없음', tone: 'neutral' }
  const dday = ddayLabel(top.dday)
  return { name: top.name, dday, text: `${top.name} ${dday}`, tone: ddayTone(top.dday) }
}

// ── 유통기한 프리셋 ──────────────────────────────────────────────────────
//
// 등록 시트(3일/1주/2주/1달/없음)와 되돌리기 시트(3일/1주/기한 없음)가 **같은 계산**을
// 쓴다. 되돌리기는 과거 기한을 그대로 살리면 다음 sweep 에서 또 폐기되므로 프리셋이
// 필수 장치다(계약 `RevertInput`).

export interface ExpiryPreset {
  /** `null` 이면 기한 없음 */
  days: number | null
  label: string
}

export const EXPIRY_PRESETS: readonly ExpiryPreset[] = [
  { days: 3, label: '3일' },
  { days: 7, label: '1주' },
  { days: 14, label: '2주' },
  { days: 30, label: '1달' },
  { days: null, label: '없음' },
] as const

/** 되돌리기는 "아직 쓸 수 있다"는 짧은 판단이라 2주·1달을 주지 않는다(데모 S6d). */
export const REVERT_EXPIRY_PRESETS: readonly ExpiryPreset[] = [
  { days: 3, label: '3일' },
  { days: 7, label: '1주' },
  { days: null, label: '기한 없음' },
] as const

export const DEFAULT_EXPIRY_DAYS = 7

/** 프리셋 → `YYYY-MM-DD`. 기한 없음은 빈 문자열(= `<input type=date>` 의 빈 값). */
export function expiryFromPreset(days: number | null, today: string = todayIso()): string {
  if (days === null) return ''
  const d = parseIso(today)
  d.setDate(d.getDate() + days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// ── 금액 ────────────────────────────────────────────────────────────────

/**
 * 총액을 치는 동안 보여 주는 **단가 환산 안내**(§7-3). 자릿수 실수(30000 vs 3000)를
 * 여기서 잡는다 — 저장 뒤에는 단가만 남아서 되짚기 어렵다.
 *
 * 수량이 비면 환산할 수 없다. 그때 1 로 가정해 버리면 `30,000원/개` 가 맞는 것처럼
 * 보이므로, **가정하지 않고 무엇이 빠졌는지 말한다.**
 */
export function unitPriceHint(total: number | null, quantity: number | null, unit: string): string {
  if (total === null || total <= 0) {
    return '금액을 넣으면 단가가 계산되어 레시피 재료 총액에 반영됩니다.'
  }
  if (quantity === null || quantity <= 0) return '수량을 함께 넣으면 단가가 계산됩니다.'
  return `단가 ${fmtNum(total / quantity)}원 / ${unit}`
}

// ── 이력(S6c) ───────────────────────────────────────────────────────────

/** `2026-09-12` → `9월 12일 (금)`, 오늘이면 ` · 오늘` 을 덧붙인다(데모 `renderInvLog`). */
export function fmtDayGroup(iso: string, today: string = todayIso()): string {
  const d = parseIso(iso)
  const label = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`
  return iso === today ? `${label} · 오늘` : label
}

/**
 * 이벤트 시각 → `HH:MM`.
 *
 * **KST 고정**이다. 기기 시간대로 찍으면 해외에서 같은 이벤트가 다른 시각으로 보이고,
 * 날짜 그룹(서버가 KST 로 묶은 `HistoryDayDto.date`)과 어긋나 "9월 12일 그룹에 11일
 * 23시"가 나온다.
 */
export function fmtTimeKst(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

// 폐기율 문구는 **계약의 `formatDiscardRate()`** 를 쓴다(Leader 2026-09-12 보강).
// 서버는 0~1 비율을 주고 데모는 퍼센트를 만들어, 화면이 그대로 찍으면 `32%` 가 `0.32%` 로
// 나간다 — 눈으로는 "숫자가 나오니 맞나 보다" 하고 넘어가는 종류라 문자열 조립을 한 곳에
// 둔다. 여기서 같은 함수를 다시 쓰지 않는다.

// ── 레시피 재료비 ────────────────────────────────────────────────────────

/**
 * 재료 총액 표시 (§7-3).
 *
 * **하나라도 빠졌으면 `5,100원~` 처럼 부분값으로 쓴다.** 총액만 덩그러니 보여주면
 * 사용자는 그게 전체 비용인 줄 안다 — 실제로는 재고에 없거나·가격을 모르거나·단위 계열이
 * 달라 뺀 재료가 있다. 몇 개를 왜 뺐는지는 서버가 `note` 로 준다(화면이 다시 적지 않는다).
 *
 * 아는 재료가 하나도 없으면 `total` 이 **0 이 아니라 null** 이다(계약) — `0원` 으로 쓰면
 * "공짜로 만들 수 있다"가 된다.
 */
export function recipeCostText(cost: RecipeCostDto): { amount: string; suffix: string } {
  if (cost.total === null) return { amount: '—', suffix: '' }
  const partial = cost.countedCount < cost.ingredientCount
  return { amount: fmtNum(cost.total), suffix: partial ? '원~' : '원' }
}
