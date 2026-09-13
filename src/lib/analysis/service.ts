/**
 * `GET /api/analysis` 조립 — DB 읽기 + 순수 집계(설계안 §7-6).
 *
 * **한 번의 GET 으로 전부 준다**(Leader 판단 ①). 타일·막대·도넛·식재료·지출을 따로 부르면
 * 기간을 바꿀 때 일부만 갱신된 화면이 생긴다 — Phase 4 에서 "요약 카운트만 바뀌고 배지는
 * 그대로"로 이미 겪었다.
 *
 * 판정·계산은 전부 `aggregate.ts`·`kdri.ts` 의 순수 함수다. 여기는 **무엇을 읽어 어떤
 * 순서로 넘기는가**만 안다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { AnalysisDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { addDays, dbDateRange, fromDbDate, todayKst } from '@/lib/dates'
import { dDayOf, kstDateOf, kstDayStart } from '@/lib/inventory/dto'
import { sweepExpired } from '@/lib/inventory/sweep'
import { resolveTargetForDate } from '@/lib/meals/day'
import {
  summarizeCalories,
  summarizeInventory,
  summarizeMacros,
  summarizeSpending,
  type ExpiringSlice,
  type InventoryEventSlice,
  type MealLogSlice,
  type SpendingListSlice,
} from '@/lib/analysis/aggregate'
import { datesOf, type AnalysisRange } from '@/lib/analysis/period'

/**
 * 기간의 식사 기록 슬라이스. **분석과 리포트가 같은 함수를 쓴다** — 다른 쿼리로 읽으면
 * `logCount` 가 갈라져 `stale` 배지가 거짓말을 한다.
 */
export async function readMealLogSlices(userId: string, range: AnalysisRange): Promise<MealLogSlice[]> {
  const rows = await prisma.mealLog.findMany({
    where: { userId, date: dbDateRange(range.from, range.to) },
    orderBy: [{ date: 'asc' }, { loggedAt: 'asc' }],
    select: { date: true, calories: true, carbG: true, proteinG: true, fatG: true },
  })
  return rows.map((r) => ({
    date: fromDbDate(r.date),
    calories: r.calories,
    carbG: r.carbG,
    proteinG: r.proteinG,
    fatG: r.fatG,
  }))
}

/**
 * `InventoryEvent.at` 은 **시각**이라 날짜 컬럼처럼 비교하면 안 된다. KST 하루의 시작을
 * 경계로 잡고 `to` 의 **다음 날 0시 미만**까지 읽는다(`lte`로 `to` 0시를 쓰면 마지막 날의
 * 기록이 통째로 빠진다).
 */
async function readInventoryEvents(userId: string, range: AnalysisRange): Promise<InventoryEventSlice[]> {
  const rows = await prisma.inventoryEvent.findMany({
    where: {
      userId,
      at: { gte: kstDayStart(range.from), lt: kstDayStart(addDays(range.to, 1)) },
    },
    select: { type: true, reason: true, revertedAt: true },
  })
  return rows.map((r) => ({ type: r.type, reason: r.reason, reverted: r.revertedAt !== null }))
}

/** 유통기한 임박은 **지금 재고**의 상태다(기간과 무관) — 화면의 `유통기한 임박` 타일. */
async function readExpiring(userId: string, today: string): Promise<ExpiringSlice[]> {
  const rows = await prisma.inventoryItem.findMany({
    where: { userId, expiresAt: { not: null } },
    select: { expiresAt: true },
  })
  return rows.map((r) => ({ dday: r.expiresAt === null ? null : dDayOf(fromDbDate(r.expiresAt), today) }))
}

/**
 * 완료된 장보기 — **완료한 날**(`doneAt`) 기준이다. 만든 날로 잡으면 지난달에 만들어 이번
 * 달에 산 목록이 지난달 지출로 들어간다.
 */
async function readSpending(userId: string, range: AnalysisRange): Promise<SpendingListSlice[]> {
  const rows = await prisma.shoppingList.findMany({
    where: {
      userId,
      status: 'DONE',
      doneAt: { not: null, gte: kstDayStart(range.from), lt: kstDayStart(addDays(range.to, 1)) },
    },
    select: {
      id: true,
      title: true,
      doneAt: true,
      items: { select: { purchased: true, price: true } },
    },
  })
  const out: SpendingListSlice[] = []
  for (const r of rows) {
    // 쿼리가 `not: null` 로 거르지만 타입은 여전히 nullable 이다. 여기서 `?? new Date()` 로
    // 때우면 **없는 날짜를 오늘로 지어내는** 셈이라, 조용히 빼고 넘어간다.
    if (r.doneAt === null) continue
    out.push({
      id: r.id,
      title: r.title,
      // `doneAt` 은 시각이라 KST 달력 날짜로 접는다(UTC 로 자르면 KST 새벽 완료가 전날이 된다).
      date: kstDateOf(r.doneAt),
      items: r.items.map((i) => ({ purchased: i.purchased, price: i.price })),
    })
  }
  return out
}

export async function getAnalysis(userId: string, range: AnalysisRange): Promise<AnalysisDto> {
  // 지연 평가 — 냉장고·홈과 같이 **조회할 때** 기한 지난 재고를 정리한다. 안 하면 분석의
  // `유통기한 임박` 이 이미 지난 항목까지 세고, 폐기 이벤트는 아직 안 생겨 숫자가 어긋난다.
  await sweepExpired(userId)

  const today = todayKst()
  const [logs, events, expiring, spendingRows, target] = await Promise.all([
    readMealLogSlices(userId, range),
    readInventoryEvents(userId, range),
    readExpiring(userId, today),
    readSpending(userId, range),
    resolveTargetForDate(userId, range.to),
  ])

  return {
    from: range.from,
    to: range.to,
    // 프로필이 미완성이면 권장값이 없다 — 0 을 주면 달성률이 0% 로 찍혀 "하나도 못 먹었다"로 읽힌다.
    calorie: summarizeCalories(datesOf(range), logs, target.incomplete ? null : target.target, today),
    macros: summarizeMacros(logs),
    inventory: summarizeInventory(events, expiring),
    spending: summarizeSpending(spendingRows),
    logCount: logs.length,
  }
}
