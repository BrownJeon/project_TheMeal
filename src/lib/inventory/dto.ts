/**
 * 냉장고·장보기 — Prisma 행 ↔ DTO, 그리고 입력 검증.
 *
 * 한 파일에 양방향을 두는 이유는 `recipes/dto.ts` 와 같다: 어느 필드가 어떤 범위를
 * 갖는지 한 곳에서 보여야 읽는 쪽과 쓰는 쪽이 갈라지지 않는다.
 *
 * **파생값은 여기서 계산하고 저장하지 않는다** — `totalPrice`(단가×수량) · `dday` ·
 * `checkedTotal` 은 전부 조회 시점의 값이다([[derived-state-not-incremental]]).
 */
import type { Prisma } from '@prisma/client'
import type {
  DiscardReason,
  IngredientNutritionDto,
  InventoryEventDto,
  InventoryEventType,
  InventoryItemDto,
  InventorySort,
  Macros,
  ShoppingItemDto,
  ShoppingListDto,
  StorageLocation,
} from '@/types/api'
import { DISCARD_REASONS, STORAGE_LOCATIONS, discardNeedsNote } from '@/types/api'
import { InvalidInputError, fromDbDate, isDateString, toDbDate, todayKst } from '@/lib/dates'
import { INGREDIENT_NAME_MAX, cleanDisplayName } from '@/lib/recipes/normalize'
import { DEFAULT_UNIT } from '@/lib/recipes/taxonomy'
import { AMOUNT_MAX, NUTRITION_SOURCE_MAX, PER_UNIT_DIGITS } from '@/lib/recipes/dto'
import { MAX_CALORIES, MAX_MACRO_GRAM } from '@/lib/nutrition/macros'
// 저장된 칸 → DTO 환산은 **순수 모듈**에 둔다(`lib/recipes/match.ts` 도 같은 함수를 쓰는데,
// 그쪽이 이 파일을 import 하면 `match → inventory/dto → recipes/dto → match` 순환이 된다).
import { readStoredNutrition } from '@/lib/inventory/nutrition'

export { readStoredNutrition }

// ── 길이·범위 한계 ──────────────────────────────────────────────────────
//
// **문자열 상한은 `@db.VarChar(n)` 과 같아야 한다**([[db-column-width-matches-validation]]).
// `InventoryItem.name`·`memo`, `ShoppingList.title`, `InventoryEvent.reasonNote` 는
// schema.prisma 에서 그냥 `String` 이고 MySQL 기본이 `VARCHAR(191)` 이다 — 앱 상한을
// 그보다 크게 잡으면 검증은 통과하고 저장에서 P2000 으로 터진다.

export const VARCHAR_DEFAULT_MAX = 191
export const INVENTORY_NAME_MAX = INGREDIENT_NAME_MAX
export const MEMO_MAX = VARCHAR_DEFAULT_MAX
export const REASON_NOTE_MAX = VARCHAR_DEFAULT_MAX
export const SHOPPING_TITLE_MAX = VARCHAR_DEFAULT_MAX
/** `recipes/dto.ts` 의 `UNIT_MAX` 와 같은 값. 단위는 자유 문자열로 받되 길이만 막는다. */
export const UNIT_MAX = 10
export const MAX_QUANTITY = 100_000
/** 총액 상한 — 1억 원. 영수증 한 줄이 이보다 크면 자릿수 오타로 본다. */
export const MAX_TOTAL_PRICE = 100_000_000
export const SHOPPING_ITEMS_MAX = 200

const KST_OFFSET_MS = 9 * 60 * 60 * 1000

/**
 * 타임스탬프 → **KST 달력 날짜**.
 *
 * `InventoryEvent.at` 은 시각(DateTime)이라 그대로 `toISOString().slice(0,10)` 하면
 * UTC 날짜가 나온다 — KST 오전 0~9시에 남긴 이력이 전날 그룹으로 밀린다.
 */
export function kstDateOf(at: Date): string {
  return todayKst(at)
}

/** KST 달력 날짜의 **시작 시각**(UTC). 이력 조회의 하한으로 쓴다. */
export function kstDayStart(date: string): Date {
  return new Date(toDbDate(date).getTime() - KST_OFFSET_MS)
}

/**
 * 오늘(KST) 기준 남은 일수. 기한 없음이면 null, 음수면 이미 지났다.
 *
 * 두 값 모두 `YYYY-MM-DD` 문자열로 비교한다 — 시각이 끼어들면 "오늘 23시에 조회하면
 * D-0 이 D--1 로 보이는" 류의 하루 밀림이 생긴다.
 */
export function dDayOf(expiresAt: string | null, today: string): number | null {
  if (expiresAt === null) return null
  return Math.round((toDbDate(expiresAt).getTime() - toDbDate(today).getTime()) / 86_400_000)
}

function decimalToNumber(value: Prisma.Decimal | null): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// ── 재고 행 → DTO ───────────────────────────────────────────────────────

export const INVENTORY_ITEM_SELECT = {
  id: true,
  name: true,
  quantity: true,
  unit: true,
  location: true,
  expiresAt: true,
  purchasedAt: true,
  memo: true,
  unitPrice: true,
  perUnitCalories: true,
  perUnitCarbG: true,
  perUnitProteinG: true,
  perUnitFatG: true,
  nutritionBasisAmount: true,
  nutritionBasisUnit: true,
  nutritionSource: true,
  createdAt: true,
} as const

export interface InventoryItemRow {
  id: string
  name: string
  quantity: number
  unit: string
  location: StorageLocation
  expiresAt: Date | null
  purchasedAt: Date | null
  memo: string | null
  unitPrice: Prisma.Decimal | null
  /** 1단위당 영양 다섯 칸(task-015). **선택 필드**로 둔 이유는 `match.IngredientRow` 와
   *  같다 — 영양 칸을 읽지 않는 기존 호출부(테스트 포함)가 이 타입을 만들 수 있어야 한다. */
  perUnitCalories?: number | null
  perUnitCarbG?: number | null
  perUnitProteinG?: number | null
  perUnitFatG?: number | null
  nutritionBasisAmount?: number | null
  nutritionBasisUnit?: string | null
  nutritionSource?: string | null
  createdAt: Date
}

export function toInventoryItem(row: InventoryItemRow, today: string): InventoryItemDto {
  const expiresAt = row.expiresAt === null ? null : fromDbDate(row.expiresAt)
  const unitPrice = decimalToNumber(row.unitPrice)
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    location: row.location,
    expiresAt,
    purchasedAt: row.purchasedAt === null ? null : fromDbDate(row.purchasedAt),
    memo: row.memo,
    unitPrice,
    // 파생값이다 — 저장하지 않는다. 단가를 모르면 총액도 `null` 이고 `0` 이 아니다
    // (0 원은 "공짜"로 합산돼 재료 총액을 조용히 틀리게 만든다).
    totalPrice: unitPrice === null ? null : Math.round(unitPrice * row.quantity),
    dday: dDayOf(expiresAt, today),
    // 파생이 아니라 저장값이다 — 다만 **다섯 칸이 함께 차거나 함께 빈다**는 규칙은 읽는
    // 쪽에서 다시 강제한다(`readStoredNutrition`).
    nutrition: readStoredNutrition(row),
    createdAt: row.createdAt.toISOString(),
  }
}

/**
 * 목록 정렬 — **DB 가 아니라 메모리에서** 한다.
 *
 * `expiry` 는 기한 없음을 **맨 뒤**로 보내야 하는데 MySQL 은 ASC 에서 NULL 을 먼저
 * 내보내고 Prisma 의 `nulls:'last'` 는 MySQL 에서 안 먹는다(레시피 `sort=time` 에서
 * 이미 겪었다). `name` 은 한국어 정렬이라 `localeCompare` 가 필요하다. 개인용 냉장고는
 * 수십 행이므로 전부 읽어 정렬해도 비용이 없다.
 */
export function sortInventory(items: InventoryItemDto[], sort: InventorySort): InventoryItemDto[] {
  const rows = [...items]
  if (sort === 'name') {
    rows.sort((a, b) => a.name.localeCompare(b.name, 'ko') || (a.id < b.id ? -1 : 1))
    return rows
  }
  if (sort === 'recent') {
    rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1))
    return rows
  }
  rows.sort((a, b) => {
    if (a.dday === null && b.dday === null) return a.name.localeCompare(b.name, 'ko')
    if (a.dday === null) return 1
    if (b.dday === null) return -1
    return a.dday - b.dday || a.name.localeCompare(b.name, 'ko')
  })
  return rows
}

// ── 이력 행 → DTO ───────────────────────────────────────────────────────

export interface InventoryEventRow {
  id: string
  type: InventoryEventType
  name: string
  quantity: number
  unit: string
  location: StorageLocation
  reason: DiscardReason | null
  reasonNote: string | null
  auto: boolean
  revertedAt: Date | null
  at: Date
}

export function toInventoryEvent(row: InventoryEventRow): InventoryEventDto {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    location: row.location,
    reason: row.reason,
    reasonNote: row.reasonNote,
    auto: row.auto,
    revertedAt: row.revertedAt === null ? null : row.revertedAt.toISOString(),
    at: row.at.toISOString(),
  }
}

// ── 장보기 행 → DTO ─────────────────────────────────────────────────────

export interface ShoppingItemRow {
  id: string
  name: string
  amount: number | null
  unit: string | null
  price: number | null
  purchased: boolean
  fromRecipe: boolean
  substituteName: string | null
  order: number
}

export function toShoppingItem(row: ShoppingItemRow): ShoppingItemDto {
  return {
    id: row.id,
    name: row.name,
    quantity: row.amount,
    unit: row.unit,
    totalPrice: row.price,
    checked: row.purchased,
    source: row.fromRecipe ? 'RECIPE' : 'MANUAL',
    substitute: row.substituteName,
  }
}

export interface ShoppingListRow {
  id: string
  title: string
  recipeId: string | null
  doneAt: Date | null
  createdAt: Date
  items: ShoppingItemRow[]
  recipe?: { title: string } | null
}

export function toShoppingList(row: ShoppingListRow): ShoppingListDto {
  const items = [...row.items]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(toShoppingItem)
  return {
    id: row.id,
    title: row.title,
    recipeId: row.recipeId,
    recipeTitle: row.recipe?.title ?? null,
    items,
    // 파생값 — 체크된 항목의 총액 합. 금액을 안 적은 항목은 0 으로 세지 않고 그냥 빠진다.
    checkedTotal: items.reduce((sum, it) => sum + (it.checked && it.totalPrice !== null ? it.totalPrice : 0), 0),
    completedAt: row.doneAt === null ? null : row.doneAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }
}

// ── 입력 검증 ───────────────────────────────────────────────────────────

export function parseName(value: unknown, field = 'name'): string {
  if (typeof value !== 'string') throw new InvalidInputError(`${field} 는 문자열이어야 합니다`)
  const name = cleanDisplayName(value)
  if (name.length === 0) throw new InvalidInputError('이름을 입력하세요')
  if (name.length > INVENTORY_NAME_MAX) {
    throw new InvalidInputError(`이름은 ${INVENTORY_NAME_MAX}자 이하여야 합니다`)
  }
  return name
}

export function parseQuantity(value: unknown, field = 'quantity'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자여야 합니다`)
  }
  if (value <= 0) throw new InvalidInputError(`${field} 는 0 보다 커야 합니다`)
  if (value > MAX_QUANTITY) throw new InvalidInputError(`${field} 는 ${MAX_QUANTITY} 이하여야 합니다`)
  return Math.round(value * 1000) / 1000
}

export function parseUnit(value: unknown): string {
  if (typeof value !== 'string') throw new InvalidInputError('unit 은 문자열이어야 합니다')
  const unit = value.normalize('NFC').trim()
  if (unit.length === 0) return DEFAULT_UNIT
  if (unit.length > UNIT_MAX) throw new InvalidInputError(`단위는 ${UNIT_MAX}자 이하여야 합니다`)
  // **알 수 없는 단위를 400 으로 막지 않는다** — Phase 3 의 AI 분석이 `스푼`·`쪽` 같은
  // 목록 밖 단위를 내놓는데 거기서 막으면 분석 전체가 실패한다(`recipes/dto.ts` 와 같은
  // 판단). 매칭은 단위가 아니라 정규화된 **이름**으로 하므로 낯선 단위가 매칭을 깨지 않고,
  // 환산이 필요한 곳은 `convert.ts` 가 `null` 로 답해 스스로 제외한다.
  return unit
}

export function parseLocation(value: unknown): StorageLocation {
  if (typeof value === 'string' && (STORAGE_LOCATIONS as string[]).includes(value)) {
    return value as StorageLocation
  }
  throw new InvalidInputError('location 값이 올바르지 않습니다')
}

export function parseNullableDate(value: unknown, field: string): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || value.trim().length === 0) return null
  if (!isDateString(value)) throw new InvalidInputError(`${field} 는 YYYY-MM-DD 형식이어야 합니다`)
  return value
}

export function parseNullableText(value: unknown, field: string, max: number): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidInputError(`${field} 는 문자열이거나 null 이어야 합니다`)
  const trimmed = value.normalize('NFC').trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > max) throw new InvalidInputError(`${field} 는 ${max}자 이하여야 합니다`)
  return trimmed
}

/**
 * 구매 **총액**(원). 단가가 아니다 — 사용자는 영수증 총액을 알지 단가를 모른다.
 *
 * `0` 도 `null` 로 접는다. "0원에 샀다"와 "얼마인지 모른다"를 구분해 봐야 쓸 데가 없고,
 * 0 을 그대로 두면 단가 0 이 되어 재료 총액이 조용히 작아진다.
 */
export function parseTotalPrice(value: unknown, field = 'totalPrice'): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자이거나 null 이어야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > MAX_TOTAL_PRICE) throw new InvalidInputError(`${field} 는 ${MAX_TOTAL_PRICE} 이하여야 합니다`)
  const won = Math.round(value)
  return won === 0 ? null : won
}

/** 총액 → 단가(원/단위). 총액이나 수량을 모르면 `null` 이다. */
export function unitPriceFrom(totalPrice: number | null, quantity: number): number | null {
  if (totalPrice === null || !Number.isFinite(quantity) || quantity <= 0) return null
  return Math.round((totalPrice / quantity) * 100) / 100
}

// ── 영양 입력 (task-015) ────────────────────────────────────────────────

/** 값 하나 — 숫자·유한·0 이상·상한 이하. 자릿수는 저장 자릿수에 맞춰 접는다. */
function parseNutritionNumber(value: unknown, field: string, max: number, digits: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new InvalidInputError(`${field} 는 숫자여야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > max) throw new InvalidInputError(`${field} 는 ${max} 이하여야 합니다`)
  const f = 10 ** digits
  return Math.round(value * f) / f
}

/**
 * 재고 한 줄의 영양. **다섯 칸이 함께 차거나 함께 빈다**(판단 ①·⑥).
 *
 * - `undefined`(키 없음) → `undefined`. 부분 수정에서 "손대지 않는다"는 뜻이다.
 * - `null`              → `null`. **지운다.** 출처를 잘못 붙였을 때 비울 길이 있어야 한다.
 * - 객체                → 다섯 칸을 전부 검사한다. 하나라도 없으면 **400 이다.**
 *
 * 🔴 **기준량 없는 값은 받지 않는다.** `perUnit` 만 오면 그 숫자가 어느 양 기준인지 알 수
 * 없고, 레시피 재료가 물려받을 때 곱할 근거가 사라진다 — 기준을 잘못 짚은 값은 3배 넘게
 * 틀어지면서도 화면에서는 그럴듯해 보인다(판단 ①). 그래서 부분 입력은 조용히 접지 않고
 * 400 으로 되받는다: 누른 사람이 있으니 400 이 되돌아갈 자리가 있다.
 *
 * `perUnit` 상한은 레시피 재료와 같은 값을 쓰지만 **여기는 1단위당**이다. `1통` 처럼 단위가
 * 클 때 한 줄이 상한 가까이 갈 수 있으므로 상한 자체를 좁히지 않는다.
 */
export function parseIngredientNutrition(
  value: unknown,
  field = 'nutrition',
): IngredientNutritionDto | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidInputError(`${field} 는 객체이거나 null 이어야 합니다`)
  }
  const raw = value as Record<string, unknown>

  const perUnitRaw = raw.perUnit
  if (perUnitRaw === undefined || perUnitRaw === null || typeof perUnitRaw !== 'object' || Array.isArray(perUnitRaw)) {
    throw new InvalidInputError(`${field}.perUnit 은 객체여야 합니다`)
  }
  const pu = perUnitRaw as Record<string, unknown>
  const read = (key: keyof Macros, max: number): number => {
    if (pu[key] === undefined || pu[key] === null) {
      throw new InvalidInputError(
        `${field}.perUnit 은 calories·carbG·proteinG·fatG 를 모두 담아야 합니다(빠진 값: ${key})`,
      )
    }
    return parseNutritionNumber(pu[key], `${field}.perUnit.${key}`, max, PER_UNIT_DIGITS)
  }
  const perUnit: Macros = {
    calories: read('calories', MAX_CALORIES),
    carbG: read('carbG', MAX_MACRO_GRAM),
    proteinG: read('proteinG', MAX_MACRO_GRAM),
    fatG: read('fatG', MAX_MACRO_GRAM),
  }

  // 기준량은 **0 일 수 없다.** 0 이면 `perUnit × basisAmount` 가 0 이 되어 라벨에 인쇄돼
  // 있던 숫자를 되돌려 보여줄 수 없고, 애초에 0 으로 나눠서 만들 수 있는 값도 아니다.
  const basisAmount = parseNutritionNumber(raw.basisAmount, `${field}.basisAmount`, AMOUNT_MAX, 3)
  if (basisAmount <= 0) {
    throw new InvalidInputError(`${field}.basisAmount 는 0 보다 커야 합니다 — 기준 없는 숫자는 쓸 수 없습니다`)
  }
  const basisUnit = parseNullableText(raw.basisUnit ?? null, `${field}.basisUnit`, UNIT_MAX)
  if (basisUnit === null) {
    throw new InvalidInputError(`${field}.basisUnit 을 입력하세요 — 기준량의 단위(g·ml·개)가 필요합니다`)
  }

  return {
    perUnit,
    basisAmount,
    basisUnit,
    // 출처가 없으면 **직접 입력**이다(화면이 그렇게 표시한다). 빈 문자열도 null 로 접는다.
    source: parseNullableText(raw.source ?? null, `${field}.source`, NUTRITION_SOURCE_MAX),
  }
}

/** 저장용 컬럼 묶음 — `null` 이면 다섯 칸을 전부 비운다(부분적으로 남기지 않는다). */
export function nutritionColumns(nutrition: IngredientNutritionDto | null) {
  if (nutrition === null) {
    return {
      perUnitCalories: null,
      perUnitCarbG: null,
      perUnitProteinG: null,
      perUnitFatG: null,
      nutritionBasisAmount: null,
      nutritionBasisUnit: null,
      nutritionSource: null,
    }
  }
  return {
    perUnitCalories: nutrition.perUnit.calories,
    perUnitCarbG: nutrition.perUnit.carbG,
    perUnitProteinG: nutrition.perUnit.proteinG,
    perUnitFatG: nutrition.perUnit.fatG,
    nutritionBasisAmount: nutrition.basisAmount,
    nutritionBasisUnit: nutrition.basisUnit,
    nutritionSource: nutrition.source,
  }
}

export function parseDiscardReason(value: unknown): DiscardReason {
  if (typeof value !== 'string' || !(DISCARD_REASONS as string[]).includes(value)) {
    throw new InvalidInputError('폐기 사유를 골라 주세요')
  }
  return value as DiscardReason
}

/** `OTHER` 는 메모가 필수다 — 사유가 '기타'뿐이면 이력을 봐도 아무것도 알 수 없다. */
export function parseReasonNote(reason: DiscardReason, value: unknown): string | null {
  const note = parseNullableText(value === undefined ? null : value, 'note', REASON_NOTE_MAX)
  if (discardNeedsNote(reason) && note === null) {
    throw new InvalidInputError("'기타'를 골랐으면 사유를 적어 주세요")
  }
  return note
}

/** 오늘(KST). 라우트마다 `new Date()` 를 만들면 한 요청 안에서 날짜가 갈릴 수 있다. */
export function today(): string {
  return todayKst()
}
