/**
 * 냉장고 재고 CRUD.
 *
 * **변경 응답은 목록을 통째로 돌려준다**(`InventoryMutationDto`, 계약 §Phase 4). 부분
 * 갱신을 돌려주면 화면이 "바뀐 것만 갈아끼우는" 코드를 갖게 되고, 그 코드에는 늘
 * 되돌리는 경로가 빠진다([[derived-state-not-incremental]]). 어차피 개인 냉장고는
 * 수십 행이라 전량 재전송이 싸다.
 *
 * **조회·변경 모두 `sweepExpired` 를 탄다** — 지연 평가라 누군가 화면을 열지 않으면
 * 기한 지난 재료가 계속 남는다. 다만 순서가 다르다: 조회는 **정리한 뒤** 보여주고,
 * 변경은 **사용자 동작을 먼저 처리한 뒤** 정리한다. 반대로 하면 "폐기를 눌렀는데
 * 그 항목이 이미 자동 폐기돼 사라졌다"는 404 가 난다.
 */
import type { Prisma } from '@prisma/client'
import type {
  InventoryItemDto,
  InventoryListDto,
  InventoryMutationDto,
  InventorySort,
  StorageLocation,
} from '@/types/api'
import { STORAGE_LOCATIONS } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError, toDbDate } from '@/lib/dates'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { DEFAULT_UNIT } from '@/lib/recipes/taxonomy'
import {
  INVENTORY_ITEM_SELECT,
  MEMO_MAX,
  nutritionColumns,
  parseIngredientNutrition,
  parseLocation,
  parseName,
  parseNullableDate,
  parseNullableText,
  parseQuantity,
  parseTotalPrice,
  parseUnit,
  sortInventory,
  toInventoryItem,
  today,
  unitPriceFrom,
} from '@/lib/inventory/dto'
import { canonicalUnit, convertQuantity, convertUnitPrice, roundQuantity } from '@/lib/inventory/convert'
import { sweepExpired } from '@/lib/inventory/sweep'

const SORTS: InventorySort[] = ['expiry', 'name', 'recent']

export interface ParsedInventoryQuery {
  location: StorageLocation | 'ALL'
  sort: InventorySort
}

export function parseInventoryQuery(params: URLSearchParams): ParsedInventoryQuery {
  const rawLocation = params.get('location')
  let location: StorageLocation | 'ALL' = 'ALL'
  if (rawLocation !== null && rawLocation !== '' && rawLocation !== 'ALL') {
    if (!(STORAGE_LOCATIONS as string[]).includes(rawLocation)) {
      throw new InvalidInputError('location 값이 올바르지 않습니다')
    }
    location = rawLocation as StorageLocation
  }
  const rawSort = params.get('sort')
  const sort: InventorySort =
    rawSort !== null && (SORTS as string[]).includes(rawSort) ? (rawSort as InventorySort) : 'expiry'
  return { location, sort }
}

/** 목록 조회(정렬까지). sweep 은 호출부가 먼저 돌린다 — 건수를 응답에 실어야 하기 때문. */
export async function readInventory(
  userId: string,
  query: ParsedInventoryQuery = { location: 'ALL', sort: 'expiry' },
): Promise<InventoryItemDto[]> {
  const rows = await prisma.inventoryItem.findMany({
    where: { userId, ...(query.location === 'ALL' ? {} : { location: query.location }) },
    select: INVENTORY_ITEM_SELECT,
  })
  const todayDate = today()
  return sortInventory(
    rows.map((row) => toInventoryItem(row, todayDate)),
    query.sort,
  )
}

export async function listInventory(
  userId: string,
  query: ParsedInventoryQuery = { location: 'ALL', sort: 'expiry' },
): Promise<InventoryListDto> {
  const autoDiscarded = await sweepExpired(userId)
  return { items: await readInventory(userId, query), autoDiscarded }
}

/**
 * 변경 응답 조립. **`items` 는 위치 필터 없이 전부**를 준다 — 화면 상단의 냉장/냉동/상온
 * 탭 개수가 이 목록에서 파생되므로, 보고 있는 탭만 주면 나머지 탭 숫자가 굳는다.
 */
async function mutationResult(
  userId: string,
  itemId: string | null,
  autoDiscarded: number,
): Promise<InventoryMutationDto> {
  const items = await readInventory(userId)
  return {
    items,
    autoDiscarded,
    item: itemId === null ? null : (items.find((it) => it.id === itemId) ?? null),
  }
}

export async function createInventoryItem(
  userId: string,
  body: Record<string, unknown>,
): Promise<InventoryMutationDto> {
  const name = parseName(body.name)
  // **이름만 넣어도 저장된다**(§7-3 빠른 추가) — 나머지는 나중에 채운다.
  const quantity = body.quantity === undefined || body.quantity === null ? 1 : parseQuantity(body.quantity)
  const unit = body.unit === undefined || body.unit === null ? DEFAULT_UNIT : parseUnit(body.unit)
  const location = body.location === undefined || body.location === null ? 'FRIDGE' : parseLocation(body.location)
  const expiresAt = parseNullableDate(body.expiresAt ?? null, 'expiresAt')
  const purchasedAt = parseNullableDate(body.purchasedAt ?? null, 'purchasedAt')
  const memo = parseNullableText(body.memo ?? null, 'memo', MEMO_MAX)
  const unitPrice = unitPriceFrom(parseTotalPrice(body.totalPrice), quantity)
  // 이름 검색·바코드·라벨 사진 중 어디서 왔든 **같은 모양**으로 들어온다(task-015).
  // 안 보냈으면(`undefined`) 비운 채로 저장한다 — 빈 영양이 정상 상태다.
  const nutrition = parseIngredientNutrition(body.nutrition) ?? null

  const created = await prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.create({
      data: {
        userId,
        name,
        normalizedName: normalizeIngredientName(name),
        quantity,
        unit,
        location,
        expiresAt: expiresAt === null ? null : toDbDate(expiresAt, 'expiresAt'),
        purchasedAt: purchasedAt === null ? null : toDbDate(purchasedAt, 'purchasedAt'),
        memo,
        unitPrice,
        ...nutritionColumns(nutrition),
      },
      select: { id: true },
    })
    await tx.inventoryEvent.create({
      data: {
        userId,
        itemId: item.id,
        type: 'ADD',
        quantity,
        name,
        unit,
        location,
        auto: false,
      },
    })
    return item
  })

  // 등록을 먼저 처리하고 정리한다. 기한이 이미 지난 항목을 등록하면 여기서 곧바로
  // 자동 폐기되는데, 그게 §7-3 의 규칙 그대로다(배너로 이유가 보인다).
  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, created.id, autoDiscarded)
}

/**
 * 부분 수정. 보낸 키만 바뀐다.
 *
 * **단위를 바꿀 때의 규칙**(§7-1 단위 변경 규칙과 같은 판단):
 * - 같은 계열(g↔kg, ml↔L)이면 수량과 단가를 **실제로 환산**한다(180g → 0.18kg).
 *   수량을 함께 보냈으면 그 값이 우선이고 단가만 환산한다.
 * - 계열이 다르면(개↔g) 환산이 성립하지 않으므로 **단가를 버린다.** 다른 기준의
 *   단가를 그대로 들고 있으면 재료 총액이 조용히 틀리는데, 화면에는 그 사실이
 *   드러나지 않는다 — 모르는 편이 틀린 것보다 낫다(`unitPrice = null`).
 */
export async function updateInventoryItem(
  userId: string,
  id: string,
  body: Record<string, unknown>,
): Promise<InventoryMutationDto | null> {
  const current = await prisma.inventoryItem.findFirst({
    where: { id, userId },
    select: INVENTORY_ITEM_SELECT,
  })
  if (current === null) return null

  const data: Prisma.InventoryItemUpdateManyMutationInput = {}
  let quantity = current.quantity
  let unit = current.unit
  let unitPrice = current.unitPrice === null ? null : Number(current.unitPrice)

  if (body.name !== undefined) {
    const name = parseName(body.name)
    data.name = name
    data.normalizedName = normalizeIngredientName(name)
  }
  if (body.location !== undefined) data.location = parseLocation(body.location)
  if (body.expiresAt !== undefined) {
    const value = parseNullableDate(body.expiresAt, 'expiresAt')
    data.expiresAt = value === null ? null : toDbDate(value, 'expiresAt')
  }
  if (body.purchasedAt !== undefined) {
    const value = parseNullableDate(body.purchasedAt, 'purchasedAt')
    data.purchasedAt = value === null ? null : toDbDate(value, 'purchasedAt')
  }
  if (body.memo !== undefined) data.memo = parseNullableText(body.memo, 'memo', MEMO_MAX)
  // 영양은 **다섯 칸이 한 덩어리**다 — 키가 왔을 때만, 그리고 통째로 바꾼다(`null` 이면
  // 통째로 비운다). 한 칸만 고치는 길을 열면 "칼로리만 남고 기준량이 사라진" 행이 생기고,
  // 그 행은 합계에서 곱할 근거 없이 세어진다(판단 ①).
  if (body.nutrition !== undefined) {
    Object.assign(data, nutritionColumns(parseIngredientNutrition(body.nutrition) ?? null))
  }

  const nextUnit = body.unit === undefined ? null : parseUnit(body.unit)
  const quantityGiven = body.quantity !== undefined && body.quantity !== null
  const nextQuantity = quantityGiven ? parseQuantity(body.quantity) : null

  if (nextUnit !== null && canonicalUnit(nextUnit) !== canonicalUnit(unit)) {
    if (!quantityGiven) {
      const converted = convertQuantity(quantity, unit, nextUnit)
      if (converted !== null) quantity = roundQuantity(converted)
    }
    unitPrice = unitPrice === null ? null : convertUnitPrice(unitPrice, unit, nextUnit)
    unit = nextUnit
    data.unit = unit
  } else if (nextUnit !== null) {
    data.unit = nextUnit
    unit = nextUnit
  }

  if (nextQuantity !== null) quantity = nextQuantity
  data.quantity = quantity

  if (body.totalPrice !== undefined) {
    unitPrice = unitPriceFrom(parseTotalPrice(body.totalPrice), quantity)
  }
  data.unitPrice = unitPrice

  // 소유자 조건을 **쿼리 안에** 둔다 — 위에서 확인했더라도 쓰기 쿼리 자체가 스스로
  // 막아야 그 사이의 경합에서도 남의 행을 건드리지 않는다.
  const { count } = await prisma.inventoryItem.updateMany({ where: { id, userId }, data })
  if (count === 0) return null

  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, id, autoDiscarded)
}

/**
 * 삭제 — **이력을 남기지 않는다.**
 *
 * 삭제는 "잘못 적었다"를 지우는 동작이다. 사용도 폐기도 아닌데 이벤트를 남기면 폐기율
 * 분모가 흔들려 "덜 버리려고 보는 숫자"를 못 믿게 된다. 실제로 먹었거나 버린 것은
 * 사용/폐기 버튼을 쓴다.
 */
export async function deleteInventoryItem(userId: string, id: string): Promise<InventoryMutationDto | null> {
  const { count } = await prisma.inventoryItem.deleteMany({ where: { id, userId } })
  if (count === 0) return null
  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, null, autoDiscarded)
}

export { mutationResult }
