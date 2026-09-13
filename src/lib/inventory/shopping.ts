/**
 * 장보기 — 목록 생성(레시피 부족분 자동 담기) · 항목 CRUD · **완료 반영**.
 *
 * ══ 완료 반영이 이 Phase 에서 가장 어려운 부분이다 ══
 *
 * **증분이 아니라 전량 재계산이다**(§7-3). 완료는 늘 두 걸음이다:
 *   ① 이전 반영을 **전부 되돌린다** → ② **지금 체크 상태**로 새로 반영한다.
 *
 * 왜 이렇게까지 하나: 증분("체크된 것만 재고에 더하기")으로 만들면 **켜는 경로만** 있고
 * 끄는 경로가 없다. 체크를 풀고 다시 완료해도 재고가 그대로 남고, 완료를 두 번 누르면
 * 수량이 계속 불어난다 — 2026-09-10 데모 v5 에서 실제로 겪었다
 * ([[derived-state-not-incremental]]).
 *
 * 되돌리려면 "무엇을 했는지"를 알아야 한다. 새로 만든 재고는 `InventoryItem.shoppingListId`
 * 로 찾을 수 있지만 **기존 재고에 합쳐 넣은 경우는 그 필터로 못 찾는다**(행이 원래 있던
 * 것이다). 그래서 `ShoppingItem` 에 합치기 **직전** 값(`prevQuantity`·`prevUnit`·
 * `prevUnitPrice`)과 대상(`appliedItemId`)을 스냅샷으로 남긴다.
 *
 * **되돌리기는 적용의 역순으로** 한다. 두 항목이 같은 재고에 차례로 합쳐졌다면 뒤 항목의
 * 스냅샷은 "앞 항목까지 반영된 상태"다 — 앞에서부터 되돌리면 그 중간 상태가 최종값으로
 * 남는다.
 */
import type { Prisma } from '@prisma/client'
import type {
  ShoppingCompleteDto,
  ShoppingListDto,
  StorageLocation,
} from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError, toDbDate } from '@/lib/dates'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { DEFAULT_UNIT } from '@/lib/recipes/taxonomy'
import { purchaseAmountFor } from '@/lib/recipes/purchaseUnits'
import { loadInventoryIndex, matchNormalized } from '@/lib/recipes/match'
import {
  INVENTORY_NAME_MAX,
  SHOPPING_ITEMS_MAX,
  SHOPPING_TITLE_MAX,
  parseName,
  parseNullableText,
  parseQuantity,
  parseTotalPrice,
  parseUnit,
  toShoppingList,
  today,
  unitPriceFrom,
} from '@/lib/inventory/dto'
import {
  canConvertUnit,
  convertQuantity,
  convertUnitPrice,
  roundQuantity,
  roundUnitPrice,
} from '@/lib/inventory/convert'
import { readInventory } from '@/lib/inventory/items'
import { sweepExpired, type PrismaTx } from '@/lib/inventory/sweep'

/** 목록 화면이 한 번에 보여 주는 장보기 수. 개인용이라 이 이상 쌓일 일이 없다. */
export const SHOPPING_LIST_LIMIT = 50

/** 장보기로 들어온 재고의 기본 보관 위치. 장보기 항목에는 위치 칸이 없다(§7-3 등록 폼). */
const DEFAULT_SHOPPING_LOCATION: StorageLocation = 'FRIDGE'

/** 완료 반영은 항목 수만큼 쿼리가 늘어난다 — 기본 5초로는 빠듯해 넉넉히 잡는다. */
const COMPLETE_TX_OPTIONS = { timeout: 20_000, maxWait: 10_000 }

const LIST_SELECT = {
  id: true,
  title: true,
  recipeId: true,
  doneAt: true,
  createdAt: true,
  recipe: { select: { title: true } },
  items: {
    select: {
      id: true,
      name: true,
      amount: true,
      unit: true,
      price: true,
      purchased: true,
      fromRecipe: true,
      substituteName: true,
      order: true,
    },
  },
} as const

/** 완료 반영에만 필요한 스냅샷까지 읽는 select. 일반 조회는 이 컬럼들을 내보내지 않는다. */
const APPLY_ITEM_SELECT = {
  id: true,
  name: true,
  amount: true,
  unit: true,
  price: true,
  purchased: true,
  substituteName: true,
  order: true,
  appliedItemId: true,
  prevQuantity: true,
  prevUnit: true,
  prevUnitPrice: true,
} as const

type ApplyItem = {
  id: string
  name: string
  amount: number | null
  unit: string | null
  price: number | null
  purchased: boolean
  substituteName: string | null
  order: number
  appliedItemId: string | null
  prevQuantity: number | null
  prevUnit: string | null
  prevUnitPrice: Prisma.Decimal | null
}

/**
 * 장보기 한 항목이 남기는 `ADD` 이벤트의 id 를 **결정적으로** 만든다.
 *
 * 되돌릴 때 "이 항목이 남긴 이벤트"를 정확히 집어야 하는데, `InventoryEvent` 에는
 * 장보기를 가리키는 컬럼이 없다. id 를 항목 id 에서 계산하면 컬럼을 늘리지 않고도
 * 정확히 집어낼 수 있고, 같은 항목을 두 번 반영하려 하면 유니크 충돌로 드러난다.
 */
function shoppingEventId(shoppingItemId: string): string {
  return `shop_${shoppingItemId}`
}

const byOrder = (a: { order: number; id: string }, b: { order: number; id: string }): number =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// ── 조회 ────────────────────────────────────────────────────────────────

export async function listShoppingLists(userId: string): Promise<{ items: ShoppingListDto[] }> {
  const rows = await prisma.shoppingList.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: SHOPPING_LIST_LIMIT,
    select: LIST_SELECT,
  })
  return { items: rows.map(toShoppingList) }
}

/** 남의 목록은 `null` → 라우트가 404 로 바꾼다. 소유자 조건은 **쿼리 안에** 있다. */
export async function getShoppingList(userId: string, id: string): Promise<ShoppingListDto | null> {
  const row = await prisma.shoppingList.findFirst({ where: { id, userId }, select: LIST_SELECT })
  return row === null ? null : toShoppingList(row)
}

async function readList(userId: string, id: string): Promise<ShoppingListDto> {
  const row = await prisma.shoppingList.findFirst({ where: { id, userId }, select: LIST_SELECT })
  if (row === null) throw new InvalidInputError('장보기 목록을 찾을 수 없습니다')
  return toShoppingList(row)
}

// ── 입력 검증 ───────────────────────────────────────────────────────────

interface ParsedShoppingItem {
  name: string
  amount: number | null
  unit: string | null
  price: number | null
  substituteName: string | null
}

function parseShoppingItem(raw: unknown): ParsedShoppingItem {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InvalidInputError('장보기 항목은 객체여야 합니다')
  }
  const item = raw as Record<string, unknown>
  return {
    name: parseName(item.name),
    amount: item.quantity === undefined || item.quantity === null ? null : parseQuantity(item.quantity),
    unit: item.unit === undefined || item.unit === null ? null : parseUnit(item.unit),
    price: parseTotalPrice(item.totalPrice),
    substituteName: parseNullableText(item.substitute ?? null, 'substitute', INVENTORY_NAME_MAX),
  }
}

function parseTitle(value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') throw new InvalidInputError('title 은 문자열이어야 합니다')
  const trimmed = value.normalize('NFC').trim()
  if (trimmed.length === 0) return fallback
  if (trimmed.length > SHOPPING_TITLE_MAX) {
    throw new InvalidInputError(`title 은 ${SHOPPING_TITLE_MAX}자 이하여야 합니다`)
  }
  return trimmed
}

// ── 생성 ────────────────────────────────────────────────────────────────

function parseRecipeId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw new InvalidInputError('recipeId 는 문자열이어야 합니다')
  return value
}

/**
 * 목록 생성. `recipeId` 를 주고 `items` 를 생략하면 **그 레시피의 부족 재료만** 담긴다
 * (보유분 제외, §7-3). 보유/부족 판정은 레시피 상세와 **같은 함수**(`match.ts`)를 쓴다 —
 * 따로 두면 "상세에서는 부족인데 장보기에는 안 담기는" 어긋남이 생긴다.
 */
export async function createShoppingList(
  userId: string,
  body: Record<string, unknown>,
): Promise<ShoppingListDto> {
  const recipeId = parseRecipeId(body.recipeId)

  let recipeTitle: string | null = null
  let autoItems: ParsedShoppingItem[] = []

  if (recipeId !== null) {
    const recipe = await prisma.recipe.findFirst({
      where: { id: recipeId, userId },
      select: {
        title: true,
        ingredients: {
          select: { name: true, normalizedName: true, amount: true, unit: true, order: true },
          orderBy: { order: 'asc' },
        },
      },
    })
    if (recipe === null) throw new InvalidInputError('레시피를 찾을 수 없습니다')
    recipeTitle = recipe.title

    if (body.items === undefined) {
      const index = await loadInventoryIndex(userId)
      autoItems = recipe.ingredients
        .filter((ing) => matchNormalized(index, normalizeIngredientName(ing.normalizedName || ing.name)) === null)
        .map((ing) => {
          // **레시피 사용량 ≠ 구매량**(피드백 2-3). `간장 1큰술` 을 그대로 담으면 마트에서
          // 쓸 수 없는 숫자가 된다 — 양념은 포장 단위(`1병`)로 바꾸고, 유추가 안 되는
          // 재료는 **비워 둔다**(`null`, 0 이 아니다). 판정은 `purchaseUnits.ts` 한 곳뿐이다.
          const buy = purchaseAmountFor(ing.name, ing.amount, ing.unit)
          return {
            name: ing.name,
            amount: buy.quantity,
            unit: buy.unit,
            price: null,
            substituteName: null,
          }
        })
    }
  }

  let given: ParsedShoppingItem[] | null = null
  if (body.items !== undefined && body.items !== null) {
    if (!Array.isArray(body.items)) throw new InvalidInputError('items 는 배열이어야 합니다')
    given = body.items.map(parseShoppingItem)
  }

  const items = given ?? autoItems
  if (items.length > SHOPPING_ITEMS_MAX) {
    throw new InvalidInputError(`장보기 항목은 ${SHOPPING_ITEMS_MAX}개 이하여야 합니다`)
  }

  // 레시피 제목이 200자까지 허용되므로 그대로 이어 붙이면 VARCHAR(191) 을 넘는다.
  const fallbackTitle =
    recipeTitle === null ? '장보기' : `${recipeTitle} 장보기`.slice(0, SHOPPING_TITLE_MAX)

  const created = await prisma.shoppingList.create({
    data: {
      userId,
      title: parseTitle(body.title, fallbackTitle),
      recipeId,
      items: {
        create: items.map((item, index) => ({
          name: item.name,
          normalizedName: normalizeIngredientName(item.name),
          amount: item.amount,
          unit: item.unit,
          price: item.price,
          substituteName: item.substituteName,
          // 레시피 부족분 자동 담김인지, 사용자가 직접 넣은 것인지(§7-3 출처 배지)
          fromRecipe: given === null && recipeId !== null,
          order: index,
        })),
      },
    },
    select: { id: true },
  })

  return readList(userId, created.id)
}

// ── 항목 CRUD ───────────────────────────────────────────────────────────

/** 목록 소유자 확인 — 항목 경로는 전부 이 한 줄을 먼저 탄다(남의 listId 는 404). */
async function listExists(userId: string, listId: string): Promise<boolean> {
  const list = await prisma.shoppingList.findFirst({ where: { id: listId, userId }, select: { id: true } })
  return list !== null
}

export async function addShoppingItem(
  userId: string,
  listId: string,
  body: Record<string, unknown>,
): Promise<ShoppingListDto | null> {
  if (!(await listExists(userId, listId))) return null
  const parsed = parseShoppingItem(body)

  const count = await prisma.shoppingItem.count({ where: { listId } })
  if (count >= SHOPPING_ITEMS_MAX) {
    throw new InvalidInputError(`장보기 항목은 ${SHOPPING_ITEMS_MAX}개 이하여야 합니다`)
  }
  const last = await prisma.shoppingItem.findFirst({
    where: { listId },
    orderBy: { order: 'desc' },
    select: { order: true },
  })

  await prisma.shoppingItem.create({
    data: {
      listId,
      name: parsed.name,
      normalizedName: normalizeIngredientName(parsed.name),
      amount: parsed.amount,
      unit: parsed.unit,
      price: parsed.price,
      substituteName: parsed.substituteName,
      fromRecipe: false,
      order: (last?.order ?? -1) + 1,
    },
  })
  return readList(userId, listId)
}

/**
 * 항목 수정(체크 포함).
 *
 * **여기서는 재고를 건드리지 않는다.** 이미 완료한 목록의 항목을 고쳐도 재고는 다음
 * `완료` 에서 통째로 다시 계산된다 — 체크 한 번에 재고가 조용히 바뀌면 사용자가 언제
 * 무엇이 반영됐는지 알 수 없다.
 */
export async function patchShoppingItem(
  userId: string,
  listId: string,
  itemId: string,
  body: Record<string, unknown>,
): Promise<ShoppingListDto | null> {
  if (!(await listExists(userId, listId))) return null
  const exists = await prisma.shoppingItem.findFirst({ where: { id: itemId, listId }, select: { id: true } })
  if (exists === null) return null

  const data: Prisma.ShoppingItemUpdateManyMutationInput = {}
  if (body.name !== undefined) {
    const name = parseName(body.name)
    data.name = name
    data.normalizedName = normalizeIngredientName(name)
  }
  if (body.quantity !== undefined) {
    data.amount = body.quantity === null ? null : parseQuantity(body.quantity)
  }
  if (body.unit !== undefined) data.unit = body.unit === null ? null : parseUnit(body.unit)
  if (body.totalPrice !== undefined) data.price = parseTotalPrice(body.totalPrice)
  if (body.substitute !== undefined) {
    data.substituteName = parseNullableText(body.substitute, 'substitute', INVENTORY_NAME_MAX)
  }
  if (body.checked !== undefined) {
    if (typeof body.checked !== 'boolean') throw new InvalidInputError('checked 는 true/false 여야 합니다')
    data.purchased = body.checked
  }

  await prisma.shoppingItem.updateMany({ where: { id: itemId, listId }, data })
  return readList(userId, listId)
}

/**
 * 항목 삭제.
 *
 * 이미 재고에 반영된 항목이면 **반영을 먼저 전부 되돌린 뒤** 지우고 나머지를 다시
 * 반영한다. 그냥 지우면 그 항목이 재고에 남긴 흔적을 되돌릴 근거(스냅샷)가 함께
 * 사라져 **영영 되돌릴 수 없는 재고**가 남는다.
 */
export async function deleteShoppingItem(
  userId: string,
  listId: string,
  itemId: string,
): Promise<ShoppingListDto | null> {
  const list = await prisma.shoppingList.findFirst({
    where: { id: listId, userId },
    select: { id: true, items: { select: APPLY_ITEM_SELECT } },
  })
  if (list === null) return null
  if (!list.items.some((it) => it.id === itemId)) return null

  const hasApplied = list.items.some((it) => it.appliedItemId !== null)

  await prisma.$transaction(async (tx) => {
    if (hasApplied) await undoApplied(tx, userId, listId, list.items)
    await tx.shoppingItem.deleteMany({ where: { id: itemId, listId } })
    if (hasApplied) {
      const remaining = await tx.shoppingItem.findMany({ where: { listId }, select: APPLY_ITEM_SELECT })
      await applyChecked(tx, userId, listId, remaining)
    }
  }, COMPLETE_TX_OPTIONS)

  return readList(userId, listId)
}

/**
 * 목록 통째로 삭제 = 화면의 **`장보기 취소`**(피드백 2-1).
 *
 * ── 완료된 목록도 취소할 수 있다. 대신 **먼저 되돌린다** ─────────────────────
 * 완료를 누른 목록은 이미 재고에 들어가 있다. 그냥 지우면 **재고만 남고 근거가 사라져**
 * 영영 되돌릴 수 없는 수량·단가가 생긴다(합쳐 넣은 경우 `prevQuantity` 스냅샷이 유일한
 * 복원 근거인데, 그게 `ShoppingItem` 행과 함께 지워진다).
 *
 * "완료된 목록은 취소할 수 없다"로 막는 선택지도 있었지만 그러면 사용자가 되돌리는 방법을
 * 스스로 조합해야 한다(체크 전부 해제 → 완료 → 취소). 되돌리기 경로(`undoApplied`)는 이미
 * 있고 `deleteShoppingItem` 이 매일 쓰고 있으므로, **취소는 되돌리기 + 삭제**로 정의한다.
 *
 * `ShoppingItem` 은 `onDelete: Cascade` 로 함께 지워진다. 다만 `InventoryItem.shoppingListId`
 * 는 FK 가 아니라 단순 컬럼이라 cascade 가 닿지 않는다 — 되돌린 뒤에도 남아 있는 참조는
 * 직접 끊는다(없는 목록을 가리키는 재고가 남으면 나중에 원인 모를 조회 실패가 된다).
 *
 * @returns 삭제했으면 되돌린 항목 수. 남의 목록·없는 목록이면 `null`(라우트가 404).
 */
export async function deleteShoppingList(
  userId: string,
  listId: string,
): Promise<{ id: string; undone: number } | null> {
  const list = await prisma.shoppingList.findFirst({
    where: { id: listId, userId },
    select: { id: true, items: { select: APPLY_ITEM_SELECT } },
  })
  if (list === null) return null

  const undone = list.items.filter((it) => it.appliedItemId !== null).length

  await prisma.$transaction(async (tx) => {
    if (undone > 0) await undoApplied(tx, userId, listId, list.items)
    await tx.inventoryItem.updateMany({
      where: { userId, shoppingListId: listId },
      data: { shoppingListId: null },
    })
    // 소유자 조건을 **쿼리 안에** 둔다(`delete` 가 아니라 `deleteMany` 인 이유).
    await tx.shoppingList.deleteMany({ where: { id: listId, userId } })
  }, COMPLETE_TX_OPTIONS)

  return { id: listId, undone }
}

// ── 완료 반영 ───────────────────────────────────────────────────────────

/** ① 이전 반영을 전부 되돌린다. **적용의 역순**으로 돈다(같은 재고에 두 번 합쳐진 경우). */
async function undoApplied(
  tx: PrismaTx,
  userId: string,
  listId: string,
  items: readonly ApplyItem[],
): Promise<void> {
  const ordered = [...items].sort(byOrder)
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const item = ordered[i]
    if (item.appliedItemId === null) continue
    if (item.prevQuantity === null) {
      // 신규 생성분 — 되돌리기는 행 삭제다.
      await tx.inventoryItem.deleteMany({ where: { id: item.appliedItemId, userId } })
    } else {
      // 합친 분 — 직전 값으로 복원한다. `prevUnitPrice` 가 null 이었다면 **그 null 자체가
      // 복원 대상**이다(모르던 상태로 돌아가야 라운드트립이 성립한다).
      await tx.inventoryItem.updateMany({
        where: { id: item.appliedItemId, userId },
        data: {
          quantity: item.prevQuantity,
          unit: item.prevUnit ?? DEFAULT_UNIT,
          unitPrice: item.prevUnitPrice,
        },
      })
    }
  }
  // 장보기가 남긴 `ADD` 이력도 함께 걷어낸다 — id 가 결정적이라 정확히 집힌다.
  await tx.inventoryEvent.deleteMany({
    where: { userId, id: { in: ordered.map((it) => shoppingEventId(it.id)) } },
  })
  await tx.shoppingItem.updateMany({
    where: { listId },
    data: { appliedItemId: null, prevQuantity: null, prevUnit: null, prevUnitPrice: null },
  })
}

/** ② 지금 체크 상태로 새로 반영하고 스냅샷을 다시 남긴다. 반영 건수를 돌려준다. */
async function applyChecked(
  tx: PrismaTx,
  userId: string,
  listId: string,
  items: readonly ApplyItem[],
): Promise<number> {
  const todayDate = today()
  const checked = [...items].sort(byOrder).filter((it) => it.purchased)
  let applied = 0

  for (const item of checked) {
    // 대체 재료를 샀으면 **그 이름으로** 재고에 들어간다('두부' 대신 '연두부').
    const name = item.substituteName !== null && item.substituteName.trim() !== '' ? item.substituteName.trim() : item.name
    const normalized = normalizeIngredientName(name)
    const quantity = item.amount !== null && item.amount > 0 ? item.amount : 1
    const unit = item.unit !== null && item.unit.trim() !== '' ? item.unit : DEFAULT_UNIT
    const purchasedUnitPrice = unitPriceFrom(item.price, quantity)

    // 합칠 대상: **정규화 이름이 정확히 같고** 단위를 환산할 수 있는 재고.
    // 읽기(보유/부족 배지)는 부분 일치까지 인정하지만 **쓰기는 엄격하게** 본다 —
    // 잘못 합치면 수량·단가가 조용히 망가지고 되돌릴 근거도 남지 않는다.
    const target =
      normalized === ''
        ? null
        : ((
            await tx.inventoryItem.findMany({
              where: { userId, normalizedName: normalized },
              select: { id: true, quantity: true, unit: true, unitPrice: true, location: true },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            })
          ).find((row) => canConvertUnit(row.unit, unit)) ?? null)

    let appliedItemId: string
    let location: StorageLocation = DEFAULT_SHOPPING_LOCATION

    if (target !== null) {
      const q0 = convertQuantity(target.quantity, target.unit, unit) ?? target.quantity
      const stockPrice = target.unitPrice === null ? null : Number(target.unitPrice)
      const p0 = stockPrice === null ? null : convertUnitPrice(stockPrice, target.unit, unit)
      const newQuantity = roundQuantity(q0 + quantity)

      // **가중평균**: (기존 수량×기존 단가 + 구매 수량×구매 단가) ÷ 합친 수량.
      // 예: 계란 4개 350원/개 + 10개 4,900원 → 14개 450원/개.
      //
      // 한쪽 가격을 모르면 **아는 쪽 단가로 전체를 매기지 않는다**(§7-3). 아는 쪽 금액만
      // 합친 수량으로 나눈다 — 모르는 몫을 아는 값으로 채우면 없는 돈이 생긴다.
      const knownValue = (p0 === null ? 0 : p0 * q0) + (purchasedUnitPrice === null ? 0 : purchasedUnitPrice * quantity)
      const mergedPrice =
        p0 === null && purchasedUnitPrice === null ? null : roundUnitPrice(knownValue / newQuantity)

      await tx.shoppingItem.update({
        where: { id: item.id },
        data: {
          appliedItemId: target.id,
          prevQuantity: target.quantity,
          prevUnit: target.unit,
          prevUnitPrice: target.unitPrice,
        },
      })
      await tx.inventoryItem.updateMany({
        where: { id: target.id, userId },
        data: { quantity: newQuantity, unit, unitPrice: mergedPrice },
      })
      appliedItemId = target.id
      location = target.location
    } else {
      const created = await tx.inventoryItem.create({
        data: {
          userId,
          name,
          normalizedName: normalized,
          quantity,
          unit,
          location,
          // 유통기한은 담을 때 받지 않는다 — 나중에 재고 화면에서 채운다(§7-3).
          expiresAt: null,
          purchasedAt: toDbDate(todayDate),
          unitPrice: purchasedUnitPrice,
          shoppingListId: listId,
        },
        select: { id: true },
      })
      await tx.shoppingItem.update({
        where: { id: item.id },
        // `prevQuantity: null` 이 "신규 생성분"의 표시다 — 되돌리기는 행 삭제가 된다.
        data: { appliedItemId: created.id, prevQuantity: null, prevUnit: null, prevUnitPrice: null },
      })
      appliedItemId = created.id
    }

    await tx.inventoryEvent.create({
      data: {
        id: shoppingEventId(item.id),
        userId,
        itemId: appliedItemId,
        type: 'ADD',
        quantity,
        name,
        unit,
        location,
        reasonNote: '장보기',
        auto: false,
      },
    })
    applied += 1
  }

  return applied
}

/**
 * `POST /api/shopping/:id/complete`.
 *
 * **두 번 눌러도 결과가 같고**(멱등), **체크를 모두 풀고 완료하면 재고·단가가 정확히
 * 장보기 이전 값으로 돌아간다**(라운드트립). 두 성질 모두 "먼저 되돌리고 다시 반영한다"는
 * 한 가지 구조에서 나온다 — 조건 분기로 만든 것이 아니다.
 */
export async function completeShoppingList(
  userId: string,
  listId: string,
): Promise<ShoppingCompleteDto | null> {
  // 반영 전에 기한 지난 재고를 먼저 정리한다 — 정리 전 상태에 합치면 곧바로 자동
  // 폐기될 재고에 돈을 섞게 된다.
  await sweepExpired(userId)

  const result = await prisma.$transaction(async (tx) => {
    const list = await tx.shoppingList.findFirst({
      where: { id: listId, userId },
      select: { id: true, items: { select: APPLY_ITEM_SELECT } },
    })
    if (list === null) return null

    const items = list.items
    await undoApplied(tx, userId, listId, items)
    const applied = await applyChecked(tx, userId, listId, items)

    await tx.shoppingList.updateMany({
      where: { id: listId, userId },
      data: { status: 'DONE', doneAt: new Date() },
    })
    return { applied }
  }, COMPLETE_TX_OPTIONS)

  if (result === null) return null

  const [list, inventory] = await Promise.all([readList(userId, listId), readInventory(userId)])
  return { list, items: inventory, applied: result.applied }
}
