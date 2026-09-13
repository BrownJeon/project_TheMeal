/**
 * 레시피로 끼니를 남긴 뒤 이어지는 **세 시트의 순서와 계산 규칙** (데모 S11 → S11b → S11a).
 *
 * ```
 * 기록 시트(레시피 선택) → 평가 시트(S11b) → 재료 차감 제안(S11a/S6d)
 * ```
 * 먹은 직후가 만족도를 가장 정확히 기억하는 시점이라 **평가를 먼저** 묻고, 재료 차감은 그
 * 다음이다(설계안 §7-1(5)).
 *
 * 컴포넌트에서 떼어 둔 이유는 두 가지다.
 *  ① **시트가 세 개 연달아 뜬다.** 열림 플래그를 시트마다 두면 두 개가 겹쳐 보이는 순간이
 *     생긴다 — 그래서 "지금 어떤 시트인지"를 **값 하나**(`Flow`)로 표현하고, 전이를 여기
 *     순수 함수로 고정한다(테스트가 순서를 붙잡는다).
 *  ② 인분 배수·영양 환산은 **화면 세 곳**(목록 줄·합계 카드·저장 본문)이 같은 규칙을
 *     써야 한다. 각자 곱하면 목록의 `= 640 kcal` 과 실제로 저장된 값이 갈라진다.
 */
import { hourKst } from '@/components/common/format'
import type { DeductSuggestionDto, Macros, MealSlot } from '@/types/api'

// ── 기본 끼니 ────────────────────────────────────────────────────────────

/**
 * 시각으로 어림잡는 기본 끼니 — 시트에서 바꿀 수 있으니 어림값이면 된다.
 *
 * 달력 FAB(`CalendarScreen`)과 레시피 상세의 `달력에 추가`(Phase 5)가 **같은 함수**를 쓴다.
 * 각자 적으면 같은 시각에 두 화면이 다른 끼니를 기본값으로 내민다.
 *
 * 기준은 **KST**다(`hourKst`) — 기기 시간대로 재면 저장되는 날짜(서버 KST)와 끼니가 어긋난다.
 */
export function slotByHour(hour: number = hourKst()): MealSlot {
  if (hour < 11) return 'BREAKFAST'
  if (hour < 15) return 'LUNCH'
  if (hour < 21) return 'DINNER'
  return 'SNACK'
}

// ── 인분 배수 ────────────────────────────────────────────────────────────
//
// 서버의 `MAX_SERVING_MULTIPLIER`(`src/lib/inventory/deduct.ts`)와 **같은 눈금**이다.
// 화면이 더 큰 값을 만들면 차감 제안 조회(`GET /api/inventory/deduct?servings=`)가 400 이 된다.

export const SERVING_STEP = 0.5
export const MAX_SERVINGS = 5

/**
 * −/+ 한 번. **0.5 눈금으로 접은 뒤** 0~5 로 자른다.
 *
 * 접는 이유: `0.1 + 0.2` 식의 누적 오차가 `2.9999999999999996인분` 을 만들고, 그 값이
 * 그대로 `servings=` 쿼리에 실리면 서버가 `Math.round(n*2)/2` 로 다시 접어 **화면과 서버가
 * 다른 배수**를 보게 된다.
 */
export function stepServings(current: number, delta: number): number {
  const next = current + delta * SERVING_STEP
  const snapped = Math.round(next / SERVING_STEP) * SERVING_STEP
  return Math.min(MAX_SERVINGS, Math.max(0, Number(snapped.toFixed(1))))
}

/** `1.5인분`. 정수도 `1.0인분` 으로 적는다 — 자릿수가 흔들리면 −/+ 를 누를 때 줄이 들썩인다. */
export const fmtServings = (n: number): string => `${n.toFixed(1)}인분`

/** 하나도 안 고르고 저장을 누른 경우(데모 `pick-save`). */
export const PICK_MIN_MESSAGE = '먹은 양을 0.5인분 이상으로 정해 주세요'

// ── 영양 환산 ────────────────────────────────────────────────────────────

/** 레시피에 저장된 **1인분 기준** 값. 모르는 항목은 `null` 이고 0 이 아니다. */
export interface PerServing {
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
}

export interface ScaledMacros {
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
}

const scaleOne = (v: number | null, servings: number): number | null =>
  v === null ? null : Math.round(v * servings)

/** `1인분 영양값 × 인분 배수`(설계안 §7-5). **모르는 값은 계속 모르는 값이다.** */
export function scaleMacros(per: PerServing, servings: number): ScaledMacros {
  return {
    calories: scaleOne(per.calories, servings),
    carbG: scaleOne(per.carbG, servings),
    proteinG: scaleOne(per.proteinG, servings),
    fatG: scaleOne(per.fatG, servings),
  }
}

/**
 * `POST /api/meals` 본문에 실을 모양.
 *
 * `null` 은 **키를 빼서** 보낸다 — 서버가 빈 값을 0 으로 채우는데(`parseMacrosInput`),
 * `null` 을 그대로 실으면 "0 을 입력했다"와 구분되지 않는다. 어차피 저장 결과는 0 이지만
 * 보내는 쪽이 "모른다"를 0 이라고 주장하지는 않게 둔다.
 */
export function macroInput(scaled: ScaledMacros): Partial<Macros> {
  const out: Partial<Macros> = {}
  if (scaled.calories !== null) out.calories = scaled.calories
  if (scaled.carbG !== null) out.carbG = scaled.carbG
  if (scaled.proteinG !== null) out.proteinG = scaled.proteinG
  if (scaled.fatG !== null) out.fatG = scaled.fatG
  return out
}

export interface PickTotals extends Macros {
  /** 칼로리를 모르는 레시피 수 — 합계가 **덜 더해진 값**임을 화면이 말해야 한다. */
  unknown: number
}

/** 고른 레시피들의 합계(데모 `renderPicks` 의 `t`). 모르는 값은 더하지 않고 **세어 둔다.** */
export function pickTotals(rows: readonly { per: PerServing; servings: number }[]): PickTotals {
  const total: PickTotals = { calories: 0, carbG: 0, proteinG: 0, fatG: 0, unknown: 0 }
  for (const row of rows) {
    const s = scaleMacros(row.per, row.servings)
    if (s.calories === null) total.unknown += 1
    total.calories += s.calories ?? 0
    total.carbG += s.carbG ?? 0
    total.proteinG += s.proteinG ?? 0
    total.fatG += s.fatG ?? 0
  }
  return total
}

// ── 저장 뒤 이어지는 흐름 ─────────────────────────────────────────────────

/** 레시피로 남긴 끼니 하나 — 평가·차감 제안이 이 값으로 돈다. */
export interface RecipeMealTarget {
  recipeId: string
  title: string
  /** 먹은 인분 배수. 차감 제안이 이 값으로 수량을 미리 채운다. */
  servings: number
  /** 방금 만든 기록 id — 끼니별 별점(`MealLog.rating`)이 여기 남는다. */
  logId: string
  /** 레시피의 현재 별점(평가 시트 초기값). 아직 없으면 null. */
  rating: number | null
}

/**
 * 지금 열려 있는 시트. **`null` 이면 아무것도 안 떠 있다.**
 *
 * `wait` 는 **시트가 없는 사이 구간**이다 — 데모의 `closeSheets() + setTimeout(…,450)` 에
 * 해당한다. 앞 시트를 닫고 다음을 여는 사이를 상태로 표현해 두면, 두 시트가 같은 순간에
 * 열려 겹쳐 보이는 경우가 **구조적으로 생길 수 없다**(값 하나뿐이라 둘을 동시에 가리킬 수 없다).
 * `deduct` 로 가는 `wait` 동안에는 제안을 미리 받아 온다 — 빈 제안이면 시트를 아예 열지
 * 않기 때문에(빈 시트는 "뭘 하라는 거지"가 된다) 열기 전에 알아야 한다.
 */
export type Flow =
  | { kind: 'wait'; next: 'rating' | 'deduct'; target: RecipeMealTarget; rest: RecipeMealTarget[] }
  | { kind: 'rating'; target: RecipeMealTarget; rest: RecipeMealTarget[] }
  | { kind: 'deduct'; target: RecipeMealTarget; rest: RecipeMealTarget[]; items: DeductSuggestionDto[] }
  | null

/** 시트 사이 간격(ms). 데모와 같은 450 — 토스트를 읽을 틈이자 "다른 시트로 넘어간다"는 신호다. */
export const SHEET_GAP_MS = 450

export function beginFlow(targets: readonly RecipeMealTarget[]): Flow {
  if (targets.length === 0) return null
  return { kind: 'wait', next: 'rating', target: targets[0], rest: targets.slice(1) }
}

/** 평가(저장/건너뛰기/닫기) → 차감 제안. **닫아도 다음으로 간다** — 설계안 §11 S11b. */
export function afterRating(flow: Flow): Flow {
  if (flow === null) return null
  return { kind: 'wait', next: 'deduct', target: flow.target, rest: flow.rest }
}

/** 차감(적용/차감 안 함/닫기) → 다음 레시피의 평가, 없으면 끝. */
export function afterDeduct(flow: Flow): Flow {
  if (flow === null) return null
  const [next, ...rest] = flow.rest
  if (next === undefined) return null
  return { kind: 'wait', next: 'rating', target: next, rest }
}

/** `2개 중 1번째` — 여러 레시피를 한 끼니로 남겼을 때만 보여 준다. */
export function flowPosition(flow: Flow): { index: number; total: number } | null {
  if (flow === null) return null
  const total = flow.rest.length + 1
  return total <= 1 ? null : { index: 1, total }
}

// ── 차감 제안 입력 상태 ───────────────────────────────────────────────────

/**
 * 제안 한 줄의 **입력 상태**. 수량은 문자열로 들고 있는다 — 숫자로 되돌려 넣으면
 * 입력 중간 상태(`''`·`'0'`·`'0.'`)가 사라져 지우기가 안 되고 커서가 튄다
 * (`components/recipes/numText.ts` 와 같은 이유).
 */
export interface DeductDraft {
  quantity: string
  checked: boolean
}

/**
 * 서버 제안 → 초기 입력 상태.
 *
 * ⚠️ **`quantity === null` 은 빈 칸으로 둔다.** 단위 계열이 달라(`1큰술` ↔ `1통`) 서버가
 * 추정을 포기한 자리다 — 화면이 대신 채우면 데모 v11 에서 실제로 났던 "다진 마늘 1큰술이
 * 1통을 통째로 차감" 이 그대로 재현된다. `note` 를 보여 주고 사용자가 넣게 한다.
 */
export function deductDrafts(items: readonly DeductSuggestionDto[]): Record<string, DeductDraft> {
  const out: Record<string, DeductDraft> = {}
  for (const it of items) {
    out[it.itemId] = {
      quantity: it.quantity === null ? '' : String(it.quantity),
      checked: it.checked,
    }
  }
  return out
}

const parseQty = (raw: string): number | null => {
  const t = raw.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * `POST /api/inventory/deduct` 본문.
 *
 * **재고로 자르지 않는다.** 서버가 `min(요청, 재고)` 로 자르므로(`takeFromItem`) 화면이
 * 같은 규칙을 한 번 더 두면 두 곳이 갈라진다. 대신 넘친다는 사실만 줄에 적어 알린다.
 */
export function deductPayload(
  items: readonly DeductSuggestionDto[],
  drafts: Readonly<Record<string, DeductDraft>>,
): { itemId: string; quantity: number }[] {
  const out: { itemId: string; quantity: number }[] = []
  for (const it of items) {
    const draft = drafts[it.itemId]
    if (!draft?.checked) continue
    const qty = parseQty(draft.quantity)
    if (qty === null) continue
    out.push({ itemId: it.itemId, quantity: qty })
  }
  return out
}

/** 입력값이 재고를 넘었는가 — 넘겨도 막지 않고 "재고만큼만 차감됩니다"라고 알린다. */
export function exceedsStock(raw: string, stock: number): boolean {
  const qty = parseQty(raw)
  return qty !== null && qty > stock
}

/**
 * 수량을 치면 그 줄을 **자동으로 체크**한다(비우면 해제).
 *
 * 단위가 달라 비워 둔 줄은 체크도 꺼져 있다. 값만 넣고 체크를 잊으면 아무것도 차감되지
 * 않는데, 화면에는 숫자가 보이므로 "했는데 왜 안 되지"가 된다. **사용자가 직접 넣은 값**만
 * 근거로 삼으므로 추정이 아니다. 체크박스를 직접 끈 경우는 그대로 유지된다(이 함수는
 * 수량 입력에서만 불린다).
 */
export function draftOnQuantity(raw: string): DeductDraft {
  return { quantity: raw, checked: parseQty(raw) !== null }
}
