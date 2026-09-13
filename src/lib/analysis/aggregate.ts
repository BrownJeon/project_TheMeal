/**
 * 분석 집계 — **순수 함수**(설계안 §7-6, Leader 판단 ②).
 *
 * DB 접근은 `service.ts` 가 하고 여기는 이미 읽어 온 슬라이스만 본다. 그래야
 *   · 폐기율에서 `revertedAt` 을 빼먹지 않았는지
 *   · 기록 없는 날이 막대에서 사라지지 않는지
 *   · 지출 합계가 페이지가 아니라 기간 전체인지
 * 를 **DB 없이 테스트로 고정**할 수 있다. 이 셋은 전부 "한 방향만 보면 통과하는" 결함이라
 * 눈으로는 안 잡힌다.
 *
 * **집계를 저장하지 않는다.** 저장하면 기록을 고쳤을 때 되돌리는 경로를 빠뜨린다
 * ([[derived-state-not-incremental]]).
 */
import { ACHIEVE_HIGH, ACHIEVE_LOW } from '@/types/api'
import type {
  AnalysisCalorieDto,
  AnalysisDailyDto,
  AnalysisDiscardReasonDto,
  AnalysisInventoryDto,
  AnalysisMacrosDto,
  AnalysisSpendingDto,
  AnalysisSpendingListDto,
  DiscardReason,
  InventoryEventType,
} from '@/types/api'
import { DISCARD_REASONS } from '@/types/api'
import { sumMacros } from '@/lib/nutrition/macros'
import { EXPIRING_DDAY_MAX } from '@/lib/recommend/cards'
import { macroPercents, macroVerdicts } from '@/lib/analysis/kdri'

export { EXPIRING_DDAY_MAX }

// ── 입력 슬라이스 ────────────────────────────────────────────────────────
//
// Prisma 행이 아니라 **우리가 정한 최소 모양**을 받는다. 테스트가 객체 리터럴로 만들 수
// 있어야 하고, 컬럼이 늘어도 집계가 흔들리지 않아야 한다.

export interface MealLogSlice {
  /** KST 달력 날짜(`YYYY-MM-DD`) */
  date: string
  calories: number
  carbG: number
  proteinG: number
  fatG: number
}

export interface InventoryEventSlice {
  type: InventoryEventType
  reason: DiscardReason | null
  /** 되돌린 폐기는 행이 남고 이 값이 찍힌다. **집계에서 빠진다.** */
  reverted: boolean
}

export interface ExpiringSlice {
  /** 오늘 기준 남은 일수(`dDayOf`). 기한 없음이면 null. */
  dday: number | null
}

export interface SpendingItemSlice {
  purchased: boolean
  /** 구매 총액(원). 안 적었으면 null — **0 으로 세지 않는다**(공짜로 산 게 아니다). */
  price: number | null
}

export interface SpendingListSlice {
  id: string
  title: string | null
  /** 완료한 날(KST 달력 날짜) */
  date: string
  items: SpendingItemSlice[]
}

// ── ① 칼로리 ────────────────────────────────────────────────────────────

/**
 * 일별 막대 — **기간의 모든 날짜가 들어간다.**
 *
 * 기록 없는 날을 빼면 막대가 날짜를 건너뛰어 그려지고, 9/3 옆에 9/7 이 붙어 "매일 먹었는데
 * 들쭉날쭉하다"로 읽힌다. 빈 날은 `calories: 0` 이다.
 */
export function buildDaily(
  dates: readonly string[],
  logs: readonly MealLogSlice[],
  today: string,
): AnalysisDailyDto[] {
  const byDate = new Map<string, number>()
  for (const log of logs) {
    byDate.set(log.date, (byDate.get(log.date) ?? 0) + log.calories)
  }
  const recorded = recordedDates(logs)
  return dates.map((date) => ({
    date,
    calories: Math.round(byDate.get(date) ?? 0),
    today: date === today,
    recorded: recorded.has(date),
  }))
}

/** 기록이 **하나라도 있는** 날짜 집합. 평균·최고·최저의 모수다. */
function recordedDates(logs: readonly MealLogSlice[]): Set<string> {
  return new Set(logs.map((log) => log.date))
}

/**
 * 타일 숫자.
 *
 * **평균·최고·최저는 기록이 있는 날만 놓고 낸다**(데모 `rec=days.filter(x=>x.has)`).
 * 빈 날을 0 으로 함께 세면 하루라도 건너뛴 순간 최저가 영원히 0 이고, 평균은 기간을
 * 늘릴수록 내려간다 — 같은 식습관인데 `최근 14일` 과 `이번 달` 이 다른 사람처럼 보인다.
 *
 * 0kcal 로 기록한 날은 **센다**(기록이 있는 날이다). `has` 의 기준은 칼로리가 아니라
 * 기록의 존재다.
 */
export function summarizeCalories(
  dates: readonly string[],
  logs: readonly MealLogSlice[],
  target: number | null,
  today: string,
): AnalysisCalorieDto {
  const daily = buildDaily(dates, logs, today)
  const recorded = recordedDates(logs)
  const values = daily.filter((d) => recorded.has(d.date)).map((d) => d.calories)

  const avg = values.length === 0 ? 0 : Math.round(values.reduce((a, b) => a + b, 0) / values.length)
  const max = values.length === 0 ? 0 : Math.max(...values)
  const min = values.length === 0 ? 0 : Math.min(...values)

  return {
    avg,
    max,
    min,
    // 권장값이 없으면(프로필 미완성) 달성률도 없다 — 0% 로 주면 "하나도 못 먹었다"로 읽힌다.
    achievePct: target === null || target <= 0 ? null : Math.round((avg / target) * 100),
    recordedDays: values.length,
    // 달성일은 **기록이 있는 날 중에서만** 센다. 빈 날을 0kcal 로 세면 "권장에 한참 못 미친
    // 날"로 잡혀, 기간을 늘릴수록 달성률이 떨어지는 착시가 생긴다.
    achieveDays:
      target === null || target <= 0
        ? null
        : values.filter((v) => v >= target * ACHIEVE_LOW && v <= target * ACHIEVE_HIGH).length,
    target,
    daily,
  }
}

// ── ② 영양소 비율 ───────────────────────────────────────────────────────

export function summarizeMacros(logs: readonly MealLogSlice[]): AnalysisMacrosDto {
  const total = sumMacros(logs.map((l) => ({ calories: l.calories, carbG: l.carbG, proteinG: l.proteinG, fatG: l.fatG })))
  const pct = macroPercents(total)
  return {
    carbG: total.carbG,
    proteinG: total.proteinG,
    fatG: total.fatG,
    ...pct,
    verdict: macroVerdicts(pct),
  }
}

// ── ③ 식재료 현황 ───────────────────────────────────────────────────────

/**
 * **되돌린 폐기는 없던 일이다**(§7-6-3 (3)).
 *
 * 되돌리기는 행을 지우지 않고 `revertedAt` 을 찍으므로, 필터를 빼먹으면 폐기율이 한 번
 * 오른 채 **영원히 내려오지 않는다** — 되돌려도 숫자가 그대로라 사용자는 되돌리기가
 * 동작하지 않는다고 본다. `lib/inventory/events.ts` 의 이력 요약과 같은 규칙이다.
 *
 * ADD·CONSUME 에는 되돌리기 경로가 없지만(되돌리기는 폐기 전용) 필터를 유형과 무관하게
 * 건다 — 나중에 다른 유형에 되돌리기가 생겨도 여기만 조용히 틀리는 일이 없게.
 */
export function summarizeInventory(
  events: readonly InventoryEventSlice[],
  expiring: readonly ExpiringSlice[],
): AnalysisInventoryDto {
  const live = events.filter((e) => !e.reverted)
  const count = (type: InventoryEventType) => live.filter((e) => e.type === type).length

  const added = count('ADD')
  const consumed = count('CONSUME')
  const discarded = count('DISCARD')
  const denominator = consumed + discarded

  const byReason = new Map<DiscardReason, number>()
  for (const e of live) {
    if (e.type !== 'DISCARD') continue
    // 사유가 비어 있는 폐기(옛 데이터·자동 폐기 이전 경로)는 `기타` 로 센다 — 버렸다는
    // 사실 자체는 맞으므로 분포에서 통째로 빠뜨리면 합이 폐기 건수와 안 맞는다.
    const reason: DiscardReason = e.reason ?? 'OTHER'
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1)
  }

  const discardReasons: AnalysisDiscardReasonDto[] = [...byReason.entries()]
    .map(([reason, n]) => ({ reason, count: n }))
    // 많은 사유부터. 동수면 `DISCARD_REASONS` 선언 순서로 — 새로고침마다 순서가 바뀌면
    // 같은 데이터인데 화면이 흔들린다.
    .sort((a, b) => b.count - a.count || DISCARD_REASONS.indexOf(a.reason) - DISCARD_REASONS.indexOf(b.reason))

  return {
    added,
    consumed,
    discarded,
    // 0~1 비율이다(퍼센트 아님) — 화면은 `formatDiscardRate()` 를 쓴다.
    discardRate: denominator === 0 ? null : Math.round((discarded / denominator) * 10_000) / 10_000,
    expiringSoon: expiring.filter((i) => i.dday !== null && i.dday <= EXPIRING_DDAY_MAX).length,
    discardReasons,
  }
}

// ── ④ 장보기 지출 ───────────────────────────────────────────────────────

/**
 * **합계·건수는 기간 전체 기준**이다(§7-6-2). 페이지네이션은 화면이 한다 — 서버가
 * 잘라서 주면 쪽을 넘길 때마다 같은 기간의 지출이 달라 보인다.
 *
 * 금액과 품목 수는 **같은 모수**(실제로 산 = 체크된 품목)를 쓴다. 품목 수만 전체로 세면
 * `5개 품목 · 0원` 같은 줄이 생겨 사용자가 금액 누락으로 오해한다.
 */
export function summarizeSpending(lists: readonly SpendingListSlice[]): AnalysisSpendingDto {
  const rows: AnalysisSpendingListDto[] = lists
    .map((list) => {
      const purchased = list.items.filter((i) => i.purchased)
      return {
        id: list.id,
        date: list.date,
        title: list.title,
        itemCount: purchased.length,
        total: purchased.reduce((sum, i) => sum + (i.price ?? 0), 0),
      }
    })
    // 최신순. 같은 날이면 id 로 고정한다(정렬이 흔들리면 페이지 경계의 줄이 왔다 갔다 한다).
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)))

  return {
    total: rows.reduce((sum, r) => sum + r.total, 0),
    count: rows.length,
    lists: rows,
  }
}
