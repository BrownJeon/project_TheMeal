/**
 * 부족 영양소 리포트 — **기간을 열쇠로 한 캐시**(설계안 §7-6-1).
 *
 * 이 모듈이 지키는 규약 셋, 전부 "안 지켜도 화면은 멀쩡해 보이는" 것들이다:
 *
 * 1. **자동으로 돌지 않는다.** 기간을 여는 것만으로 LLM 이 돌면 같은 화면에서 매번 다른
 *    조언이 나오고 비용이 기록 수만큼 늘어난다. 읽기(`readNutrientReport`)는 저장본만
 *    본다 — 없으면 `null` 이고, 새로 쓰는 것은 `runNutrientReport` 뿐이다.
 * 2. **`force:true` 일 때만 덮어쓴다.** 사용자가 `다시 분석` 을 누른 경우다. 그 밖에는
 *    저장본을 그대로 준다.
 * 3. **`stale` 은 저장 당시 기록 수와 지금 기록 수의 차이**다(`!==`, 증감 아님). 기록을
 *    지워서 수가 줄어든 것도 "리포트가 읽은 것과 다르다"는 뜻이므로 똑같이 낡았다.
 *
 * 이것이 집계 중 **유일하게 저장하는 값**이다(Leader 판단 ②). 그 예외를 허락하는 이유는
 * LLM 호출 비용 하나뿐이고, 그래서 낡음을 `stale` 로 드러내는 것이 값을 저장한 대가다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { Prisma } from '@prisma/client'

import type { MealSlot, NutrientReportDto, NutrientReportReadDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { countDays, dbDateRange, fromDbDate } from '@/lib/dates'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import {
  NUTRIENT_REPORT_SCHEMA,
  REPORT_MEALS_MAX,
  buildNutrientReportMessages,
  nutrientReportExtraCheck,
  type ReportMealLine,
} from '@/lib/ai/prompts/nutrientReport'
import { getAnalysis } from '@/lib/analysis/service'
import { AnalysisError, deadlineBudget } from '@/lib/analysis/http'
import { periodKeyOf, type AnalysisRange } from '@/lib/analysis/period'

/** 저장 JSON 의 모양. DTO 에서 `periodKey`·`stale`·`createdAt` 을 뺀 것 — 그 셋은 행이 안다. */
interface StoredReport {
  summary: string
  findings: string[]
  advice: string[]
  basis: string[]
  logCount: number
}

const EMPTY_PERIOD_MESSAGE = '이 기간에는 식사 기록이 없습니다. 기록을 남긴 뒤 다시 분석해 주세요.'

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
}

/**
 * 저장된 JSON 을 읽는다. **모양이 깨졌으면 `null`** — 예전 버전이 쓴 행이나 손으로 고친
 * 행이 있을 수 있다. 던지면 그 기간의 분석 화면이 통째로 안 뜨고, 사용자는 무엇이
 * 잘못됐는지 알 길이 없다. 못 읽으면 "리포트 없음"으로 떨어져 다시 쓰면 그만이다.
 */
export function parseStoredReport(json: unknown): StoredReport | null {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) return null
  const d = json as Record<string, unknown>
  if (typeof d.summary !== 'string' || d.summary.trim() === '') return null
  return {
    summary: d.summary,
    findings: asStringArray(d.findings),
    advice: asStringArray(d.advice),
    basis: asStringArray(d.basis),
    logCount: typeof d.logCount === 'number' && Number.isFinite(d.logCount) ? d.logCount : 0,
  }
}

export function toReportDto(
  periodKey: string,
  stored: StoredReport,
  createdAt: Date,
  currentLogCount: number,
): NutrientReportDto {
  return {
    periodKey,
    summary: stored.summary,
    findings: stored.findings,
    advice: stored.advice,
    basis: stored.basis,
    logCount: stored.logCount,
    // 증감이 아니라 **다름**이다 — 기록을 지워 수가 줄어든 것도 리포트가 읽은 것과 다르다.
    stale: stored.logCount !== currentLogCount,
    createdAt: createdAt.toISOString(),
  }
}

async function countLogs(userId: string, range: AnalysisRange): Promise<number> {
  return prisma.mealLog.count({ where: { userId, date: dbDateRange(range.from, range.to) } })
}

/** 소유자 검사는 **쿼리가 한다** — `userId` 없이 `periodKey` 만으로 찾지 않는다. */
async function findStored(userId: string, periodKey: string) {
  return prisma.nutrientReport.findUnique({
    where: { userId_periodKey: { userId, periodKey } },
    select: { json: true, createdAt: true },
  })
}

/**
 * `GET` — **저장본만** 읽는다. LLM 을 부르지 않으므로 기간 칩을 눌러 댈 때마다 불러도 된다.
 */
export async function readNutrientReport(userId: string, range: AnalysisRange): Promise<NutrientReportReadDto> {
  const periodKey = periodKeyOf(range)
  const [row, logCount] = await Promise.all([findStored(userId, periodKey), countLogs(userId, range)])
  const stored = row === null ? null : parseStoredReport(row.json)
  return {
    report: stored === null || row === null ? null : toReportDto(periodKey, stored, row.createdAt, logCount),
    logCount,
  }
}

/** 프롬프트에 실을 식사 목록 — **최신순으로 잘라** 오래된 것부터 다시 세운다. */
async function readReportMeals(userId: string, range: AnalysisRange): Promise<ReportMealLine[]> {
  const rows = await prisma.mealLog.findMany({
    where: { userId, date: dbDateRange(range.from, range.to) },
    // 자를 때 **최근 것이 남아야** 한다(오래된 쪽을 버린다) — 조언은 최근 식습관에 대한 것이다.
    orderBy: [{ date: 'desc' }, { loggedAt: 'desc' }],
    take: REPORT_MEALS_MAX,
    select: { date: true, slot: true, name: true, calories: true },
  })
  return rows
    .map((r) => ({
      date: fromDbDate(r.date),
      slot: r.slot as MealSlot,
      name: r.name,
      calories: r.calories,
    }))
    .reverse()
}

/**
 * `POST` — 저장본이 있고 `force` 가 아니면 **그대로 돌려준다**(LLM 을 부르지 않는다).
 * 그 외에는 새로 쓰고 저장한다.
 */
export async function runNutrientReport(
  userId: string,
  range: AnalysisRange,
  force: boolean,
): Promise<NutrientReportDto> {
  const periodKey = periodKeyOf(range)

  if (!force) {
    const cached = await readNutrientReport(userId, range)
    if (cached.report !== null) return cached.report
  }

  // 프롬프트가 쓰는 숫자는 **분석 화면과 같은 함수**에서 나온다. 따로 세면 리포트가
  // "폐기 3건" 이라 말하는데 타일은 2건인 화면이 된다.
  const [analysis, meals] = await Promise.all([getAnalysis(userId, range), readReportMeals(userId, range)])

  if (analysis.logCount === 0) {
    // 실패가 아니라 **결과**다. 기록이 없는 기간에 LLM 을 부르면 없는 이야기를 지어낸다.
    throw new AnalysisError(400, EMPTY_PERIOD_MESSAGE)
  }

  const { data } = await runJsonAnalysis<StoredReport>({
    messages: buildNutrientReportMessages({
      from: range.from,
      to: range.to,
      days: countDays(range.from, range.to),
      logCount: analysis.logCount,
      meals,
      calorie: analysis.calorie,
      macros: analysis.macros,
      inventory: analysis.inventory,
    }),
    schema: NUTRIENT_REPORT_SCHEMA,
    extraCheck: nutrientReportExtraCheck,
    // 재시도(1회)까지 **합쳐서** 하나의 데드라인을 쓴다. 시도마다 상한을 따로 주면 최악의
    // 경우 예산이 두 배가 되고, 사용자는 우리 안내 대신 nginx 504 를 본다.
    resolveTimeoutMs: deadlineBudget(),
  })

  const stored: StoredReport = {
    summary: data.summary,
    findings: asStringArray(data.findings),
    advice: asStringArray(data.advice),
    basis: asStringArray(data.basis),
    // **이 리포트가 읽은 기록 수**를 함께 저장한다 — `stale` 판정의 기준값이다.
    logCount: analysis.logCount,
  }

  // `createdAt` 을 다시 찍는다. 다시 분석했는데 화면의 작성 시각이 그대로면 사용자는
  // 새로 쓰이지 않았다고 본다(NutrientReport 에는 updatedAt 이 없다).
  const now = new Date()
  const row = await prisma.nutrientReport.upsert({
    where: { userId_periodKey: { userId, periodKey } },
    // Prisma 의 Json 입력 타입은 인덱스 시그니처를 요구한다(`recipes/service.ts` 와 같은 처리).
    create: { userId, periodKey, json: stored as unknown as Prisma.InputJsonValue, createdAt: now },
    update: { json: stored as unknown as Prisma.InputJsonValue, createdAt: now },
    select: { createdAt: true },
  })

  return toReportDto(periodKey, stored, row.createdAt, analysis.logCount)
}
