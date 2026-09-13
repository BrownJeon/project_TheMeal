/**
 * 사용 · 폐기 · 되돌리기, 그리고 이력 화면(S6c)의 조회.
 *
 * **`InventoryEvent` 가 원장이다.** 이력 목록·요약·폐기율·분석 타일이 전부 여기서
 * 파생된다. 요약 숫자를 따로 굴리면 "폐기했는데 숫자가 안 바뀌는" 결함이 그대로
 * 재현된다([[derived-state-not-incremental]]).
 *
 * 이벤트는 **이름·단위·위치를 스냅샷으로** 남긴다. 전량 소비로 `InventoryItem` 이
 * 사라지면 `itemId` 만으로는 이력에서 이름조차 읽을 수 없어 "무엇을 썼는지 돌아본다"는
 * 목적 자체가 무너진다(§6).
 */
import type {
  DiscardReason,
  HistoryDayDto,
  HistoryDto,
  HistoryFilter,
  HistoryPeriod,
  InventoryEventType,
  InventoryMutationDto,
} from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError, addDays, compareDateStrings, toDbDate } from '@/lib/dates'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import {
  kstDateOf,
  kstDayStart,
  parseDiscardReason,
  parseNullableDate,
  parseQuantity,
  parseReasonNote,
  toInventoryEvent,
  today,
} from '@/lib/inventory/dto'
import { roundQuantity } from '@/lib/inventory/convert'
import { mutationResult } from '@/lib/inventory/items'
import { sweepExpired, type PrismaTx } from '@/lib/inventory/sweep'

/**
 * 한 번에 돌려주는 이력 상한.
 *
 * `period=all` 은 조건이 없어 몇 년치를 통째로 읽을 수 있다. 계약(`HistoryDto`)에
 * 커서·total 이 없으므로 **최신 N건으로 자른다** — 화면이 위에서부터 읽는 구조라
 * 잘리는 쪽은 가장 오래된 기록이다. → 페이징이 필요해지면 계약 보강 보고 항목.
 */
export const HISTORY_MAX = 500

const FILTER_TYPE: Readonly<Record<HistoryFilter, InventoryEventType | null>> = {
  all: null,
  consume: 'CONSUME',
  discard: 'DISCARD',
  add: 'ADD',
}

const PERIODS: HistoryPeriod[] = ['week', 'month', 'all']
const FILTERS: HistoryFilter[] = ['all', 'consume', 'discard', 'add']

export interface ParsedHistoryQuery {
  period: HistoryPeriod
  filter: HistoryFilter
}

export function parseHistoryQuery(params: URLSearchParams): ParsedHistoryQuery {
  const rawPeriod = params.get('period')
  const rawFilter = params.get('filter')
  return {
    period: rawPeriod !== null && (PERIODS as string[]).includes(rawPeriod) ? (rawPeriod as HistoryPeriod) : 'week',
    filter: rawFilter !== null && (FILTERS as string[]).includes(rawFilter) ? (rawFilter as HistoryFilter) : 'all',
  }
}

/** 기간 시작일(KST 달력 날짜). `all` 은 하한이 없다. */
export function periodStart(period: HistoryPeriod, todayDate: string): string | null {
  if (period === 'all') return null
  // '이번 주' = 오늘 포함 7일. 데모와 같은 기준이다(월요일 시작이 아니다 — 앱을 쓰는
  // 사람에게는 "요 며칠"이 주 경계보다 자연스럽다).
  if (period === 'week') return addDays(todayDate, -6)
  return `${todayDate.slice(0, 7)}-01`
}

/**
 * 이력 조회(S6c).
 *
 * **요약은 유형 칩과 무관하게 기간 전체에서 낸다.** '폐기'만 보고 있다고 사용 건수가
 * 0 이 되면 폐기율이 100% 로 보인다 — 데모도 같은 기준이다.
 */
export async function listHistory(userId: string, query: ParsedHistoryQuery): Promise<HistoryDto> {
  const todayDate = today()
  const from = periodStart(query.period, todayDate)
  const scope = {
    userId,
    ...(from === null ? {} : { at: { gte: kstDayStart(from) } }),
  }

  const typeFilter = FILTER_TYPE[query.filter]

  const [rows, consume, discard] = await Promise.all([
    prisma.inventoryEvent.findMany({
      where: { ...scope, ...(typeFilter === null ? {} : { type: typeFilter }) },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: HISTORY_MAX,
      select: {
        id: true,
        type: true,
        name: true,
        quantity: true,
        unit: true,
        location: true,
        reason: true,
        reasonNote: true,
        auto: true,
        revertedAt: true,
        at: true,
      },
    }),
    prisma.inventoryEvent.count({ where: { ...scope, type: 'CONSUME' } }),
    // **되돌린 폐기는 세지 않는다** — 되돌렸다는 것은 버리지 않았다는 뜻이다.
    prisma.inventoryEvent.count({ where: { ...scope, type: 'DISCARD', revertedAt: null } }),
  ])

  const days: HistoryDayDto[] = []
  let current: HistoryDayDto | null = null
  for (const row of rows) {
    const date = kstDateOf(row.at)
    if (current === null || current.date !== date) {
      current = { date, events: [] }
      days.push(current)
    }
    current.events.push(toInventoryEvent(row))
  }

  const total = consume + discard
  return {
    days,
    summary: {
      consume,
      discard,
      // ⚠️ **0~1 비율**이다(계약의 식 `폐기 / (사용 + 폐기)` 그대로). 화면은 ×100 해서
      // 퍼센트로 적는다. 분모가 0 이면 null — 0 으로 주면 "안 버렸다"로 읽힌다.
      discardRate: total === 0 ? null : Math.round((discard / total) * 10_000) / 10_000,
    },
  }
}

// ── 사용 · 폐기 ─────────────────────────────────────────────────────────

export interface TakeInput {
  /** 비우면 전량 */
  quantity: number | null
  type: 'CONSUME' | 'DISCARD'
  reason: DiscardReason | null
  reasonNote: string | null
}

/**
 * 재고에서 빼고 이벤트를 남긴다. **요청량은 재고량으로 클램프한다** — 재고보다 많이
 * 썼다고 적으면 음수 재고가 남고, 그 음수는 이후 모든 합계를 오염시킨다.
 *
 * 사용·폐기·재료 차감 제안(§7-5)이 **이 한 경로**를 공유한다. 차감만 따로 구현하면
 * 클램프나 스냅샷 중 하나를 빠뜨리게 된다.
 */
export async function takeFromItem(
  tx: PrismaTx,
  userId: string,
  itemId: string,
  input: TakeInput,
): Promise<'not-found' | 'empty' | 'ok'> {
  const item = await tx.inventoryItem.findFirst({
    where: { id: itemId, userId },
    select: { id: true, name: true, quantity: true, unit: true, location: true },
  })
  if (item === null) return 'not-found'

  const requested = input.quantity === null ? item.quantity : input.quantity
  const taken = roundQuantity(Math.min(requested, item.quantity))
  if (taken <= 0) return 'empty'

  await tx.inventoryEvent.create({
    data: {
      userId,
      itemId: item.id,
      type: input.type,
      quantity: taken,
      name: item.name,
      unit: item.unit,
      location: item.location,
      reason: input.reason,
      reasonNote: input.reasonNote,
      auto: false,
    },
  })

  const remaining = roundQuantity(item.quantity - taken)
  if (remaining <= 0) {
    // 전량 소비면 행이 사라진다. 이력에 이름이 남는 것은 스냅샷 덕분이다.
    await tx.inventoryItem.deleteMany({ where: { id: item.id, userId } })
  } else {
    await tx.inventoryItem.updateMany({ where: { id: item.id, userId }, data: { quantity: remaining } })
  }
  return 'ok'
}

export async function consumeItem(
  userId: string,
  itemId: string,
  body: Record<string, unknown>,
): Promise<InventoryMutationDto | null> {
  const quantity = body.quantity === undefined || body.quantity === null ? null : parseQuantity(body.quantity)

  const result = await prisma.$transaction((tx) =>
    takeFromItem(tx, userId, itemId, { quantity, type: 'CONSUME', reason: null, reasonNote: null }),
  )
  if (result === 'not-found') return null
  if (result === 'empty') throw new InvalidInputError('사용한 양을 입력해 주세요')

  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, itemId, autoDiscarded)
}

export async function discardItem(
  userId: string,
  itemId: string,
  body: Record<string, unknown>,
): Promise<InventoryMutationDto | null> {
  const quantity = body.quantity === undefined || body.quantity === null ? null : parseQuantity(body.quantity)
  const reason = parseDiscardReason(body.reason)
  const reasonNote = parseReasonNote(reason, body.note)

  const result = await prisma.$transaction((tx) =>
    takeFromItem(tx, userId, itemId, { quantity, type: 'DISCARD', reason, reasonNote }),
  )
  if (result === 'not-found') return null
  if (result === 'empty') throw new InvalidInputError('폐기한 양을 입력해 주세요')

  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, itemId, autoDiscarded)
}

// ── 되돌리기 ────────────────────────────────────────────────────────────

/**
 * 폐기 되돌리기 — 재고로 복원하고 이벤트에 `revertedAt` 을 찍는다(행은 지우지 않는다).
 *
 * **새 유통기한을 반드시 받는다.** 그대로 되살리면 `expiresAt` 이 여전히 과거라 다음
 * 조회의 sweep 에서 또 폐기된다 — 되돌리기가 무한 반복되는 구조적 결함이 된다(§7-3).
 * 그래서 키 자체가 없으면 400 이고, 과거 날짜를 보내도 400 이다(같은 고리를 만든다).
 */
export async function revertEvent(
  userId: string,
  eventId: string,
  body: Record<string, unknown>,
): Promise<InventoryMutationDto | null> {
  if (!Object.prototype.hasOwnProperty.call(body, 'expiresAt')) {
    throw new InvalidInputError('되돌릴 때는 새 유통기한(expiresAt)을 지정해야 합니다')
  }
  const expiresAt = parseNullableDate(body.expiresAt, 'expiresAt')
  const todayDate = today()
  if (expiresAt !== null && compareDateStrings(expiresAt, todayDate) < 0) {
    throw new InvalidInputError('유통기한은 오늘 이후로 지정해 주세요 — 지난 날짜는 곧바로 다시 자동 폐기됩니다')
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const event = await tx.inventoryEvent.findFirst({
      where: { id: eventId, userId, type: 'DISCARD' },
      select: { id: true, name: true, quantity: true, unit: true, location: true, revertedAt: true },
    })
    if (event === null) return { status: 'not-found' as const }
    if (event.revertedAt !== null) return { status: 'already' as const }

    // `revertedAt: null` 조건을 **쓰기 쿼리 안에** 둔다 — 같은 이벤트에 되돌리기가 두 번
    // 들어와도 재고가 두 개 복원되지 않는다(이 한 줄이 멱등성의 전부다).
    const { count } = await tx.inventoryEvent.updateMany({
      where: { id: eventId, userId, type: 'DISCARD', revertedAt: null },
      data: { revertedAt: new Date() },
    })
    if (count === 0) return { status: 'already' as const }

    const item = await tx.inventoryItem.create({
      data: {
        userId,
        name: event.name,
        normalizedName: normalizeIngredientName(event.name),
        quantity: event.quantity,
        unit: event.unit,
        location: event.location,
        expiresAt: expiresAt === null ? null : toDbDate(expiresAt, 'expiresAt'),
        // ⚠️ 단가는 복원되지 않는다 — `InventoryEvent` 가 금액을 스냅샷하지 않기 때문이다.
        //    되돌린 재료는 '가격 미입력'으로 남고 레시피 재료비에서 빠진다(지어내지 않는다).
        unitPrice: null,
      },
      select: { id: true },
    })
    return { status: 'ok' as const, itemId: item.id }
  })

  if (outcome.status === 'not-found') return null
  if (outcome.status === 'already') throw new InvalidInputError('이미 되돌린 폐기입니다')

  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, outcome.itemId, autoDiscarded)
}
