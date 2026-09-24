/**
 * 월 그리드 점(`DayDotDto[]`) — 달력 한 칸이 필요한 최소 정보만 만든다.
 *
 * 점 색 판정(`status`)을 **서버가 한다**. 화면 두 곳(달력·분석)이 각자 기준을 들면
 * 같은 날이 한쪽에선 '적정', 다른 쪽에선 '초과'로 보인다. 경계값은 데모와 같다:
 * 권장의 110% 초과 → `over`, 80% 미만 → `low`.
 *
 * 날짜 수만큼 쿼리를 날리지 않는다 — 구간 전체를 **groupBy 두 번**으로 집계하고
 * 체중 타임라인을 한 번 훑어 날짜별 권장 칼로리를 만든다.
 */
import type { DayDotDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { assertRange, compareDateStrings, dbDateRange, eachDateInRange, fromDbDate } from '@/lib/dates'
import { PROFILE_SELECT, buildTarget } from '@/lib/meals/day'
import { LOW_RATIO, OVER_RATIO } from '@/lib/analysis/kdri'

/**
 * 데모 `dotClass()` 와 같은 경계 — 화면 합의 기준이 데모다.
 *
 * **정의는 `lib/analysis/kdri.ts` 에 있다**(task-017). 탄단지 그램 판정도 같은 경계를
 * 쓰는데 그쪽은 클라이언트 컴포넌트가 부르므로, 이 파일(Prisma 를 import 한다)에 상수가
 * 있으면 브라우저 번들에 Prisma 가 끌려 들어온다. 여기서는 기존 호출부가 깨지지 않게
 * 그대로 다시 내보내기만 한다.
 */
export { LOW_RATIO, OVER_RATIO }

export function classifyDot(input: {
  calories: number
  target: number
  hasLog: boolean
  hasPlan: boolean
}): DayDotDto['status'] {
  if (!input.hasLog) return input.hasPlan ? 'plan' : 'none'
  // 프로필이 덜 채워져 권장 칼로리를 모를 때는 판정하지 않는다 — 기록은 있으므로
  // 중립값 `ok` 를 주고, 화면은 `target === 0` 을 보고 중립색으로 그린다.
  if (input.target <= 0) return 'ok'
  if (input.calories > input.target * OVER_RATIO) return 'over'
  if (input.calories < input.target * LOW_RATIO) return 'low'
  return 'ok'
}

export async function getDayDots(userId: string, from: string, to: string): Promise<DayDotDto[]> {
  assertRange(from, to)
  const range = dbDateRange(from, to)

  const [profile, weightRows, logGroups, planGroups] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: PROFILE_SELECT }),
    // 구간 끝까지의 체중 기록 전부 — "그 날짜 이전 최신 체중"을 한 번 훑어 풀기 위함.
    prisma.bodyLog.findMany({
      where: { userId, date: { lte: range.lte } },
      orderBy: { date: 'asc' },
      select: { date: true, weightKg: true },
    }),
    prisma.mealLog.groupBy({
      by: ['date'],
      where: { userId, date: range },
      _sum: { calories: true },
      _count: { _all: true },
    }),
    prisma.mealPlan.groupBy({
      by: ['date'],
      where: { userId, date: range },
      _count: { _all: true },
    }),
  ])

  // 구간 시작보다 이른 기록이 하나도 없을 때만 "가장 이른 기록"으로 대신한다
  // (`resolveWeightForDate` 와 같은 규칙 — 근거는 그쪽 주석).
  const fallbackWeight =
    weightRows.length > 0
      ? null
      : ((
          await prisma.bodyLog.findFirst({
            where: { userId },
            orderBy: { date: 'asc' },
            select: { weightKg: true },
          })
        )?.weightKg ?? null)

  const weights = weightRows.map((row) => ({ date: fromDbDate(row.date), weightKg: row.weightKg }))
  const logByDate = new Map(
    logGroups.map((group) => [
      fromDbDate(group.date),
      { calories: group._sum.calories ?? 0, count: group._count._all },
    ]),
  )
  const planDates = new Set(planGroups.map((group) => fromDbDate(group.date)))

  let cursor = 0
  // 구간 앞쪽(첫 체중 기록 이전) 날짜도 가장 이른 기록으로 채운다 —
  // `resolveWeightForDate` 와 같은 규칙이라야 홈과 달력의 권장 칼로리가 일치한다.
  let currentWeight: number | null = weights.length > 0 ? weights[0].weightKg : fallbackWeight
  return eachDateInRange(from, to).map((date) => {
    while (cursor < weights.length && compareDateStrings(weights[cursor].date, date) <= 0) {
      currentWeight = weights[cursor].weightKg
      cursor += 1
    }
    const target = buildTarget(date, profile, currentWeight)
    const log = logByDate.get(date)
    const calories = log?.calories ?? 0
    const hasLog = (log?.count ?? 0) > 0
    const hasPlan = planDates.has(date)
    return {
      date,
      calories,
      target: target.target,
      hasPlan,
      status: classifyDot({ calories, target: target.target, hasLog, hasPlan }),
    }
  })
}
