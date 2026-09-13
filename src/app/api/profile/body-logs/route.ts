import { NextResponse } from 'next/server'
import type { BodyLogDto } from '@/types/api'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import {
  InvalidInputError,
  addDays,
  assertDateString,
  assertRange,
  dbDateRange,
  fromDbDate,
  todayKst,
  toDbDate,
} from '@/lib/dates'
import { resolveTargetForDate } from '@/lib/meals/day'
import { parseBodyFatPct, parseWeightKg } from '@/lib/nutrition/target'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** 체중 추이 기본 구간 — 프로필의 스파크라인이 보는 범위(§7-7). */
const DEFAULT_SPAN_DAYS = 180

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

type BodyLogRow = { id: string; date: Date; weightKg: number; bodyFatPct: number | null }

function toDto(row: BodyLogRow): BodyLogDto {
  return {
    id: row.id,
    date: fromDbDate(row.date),
    weightKg: row.weightKg,
    bodyFatPct: row.bodyFatPct,
  }
}

/** GET /api/profile/body-logs?from=&to= — 기본 최근 180일, 날짜 오름차순(추이 그래프용). */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const params = new URL(request.url).searchParams
    const today = todayKst()
    const to = params.get('to') === null ? today : assertDateString(params.get('to'), 'to')
    const from =
      params.get('from') === null
        ? addDays(to, -(DEFAULT_SPAN_DAYS - 1))
        : assertDateString(params.get('from'), 'from')
    assertRange(from, to)

    const rows = await prisma.bodyLog.findMany({
      where: { userId: session.user.id, date: dbDateRange(from, to) },
      orderBy: { date: 'asc' },
      select: { id: true, date: true, weightKg: true, bodyFatPct: true },
    })
    return ok(rows.map(toDto))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/profile/body-logs] GET failed', e)
    return fail(500, '체중 기록을 불러오지 못했습니다')
  }
}

/**
 * POST /api/profile/body-logs — 하루 한 건(`@@unique([userId, date])`)이므로 **upsert** 한다.
 * 같은 날 두 번 재면 덮어쓰는 것이 사용자가 기대하는 동작이고, 중복 행이 생기면
 * "그 날짜 이전 최신 체중" 판정이 임의의 한 건에 걸린다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id

  try {
    let parsed: unknown
    try {
      parsed = await request.json()
    } catch {
      throw new InvalidInputError('JSON 본문을 읽을 수 없습니다')
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InvalidInputError('본문은 JSON 객체여야 합니다')
    }
    const body = parsed as Record<string, unknown>

    const today = todayKst()
    const date = body.date === undefined || body.date === null ? today : assertDateString(body.date)
    if (date > today) throw new InvalidInputError('체중 기록 날짜는 미래일 수 없습니다')
    const weightKg = parseWeightKg(body.weightKg)
    const bodyFatPct =
      body.bodyFatPct === undefined || body.bodyFatPct === null
        ? null
        : parseBodyFatPct(body.bodyFatPct)

    const dbDate = toDbDate(date)
    const row = await prisma.bodyLog.upsert({
      where: { userId_date: { userId, date: dbDate } },
      create: { userId, date: dbDate, weightKg, bodyFatPct },
      update: { weightKg, bodyFatPct },
      select: { id: true, date: true, weightKg: true, bodyFatPct: true },
    })

    return ok({ bodyLog: toDto(row), target: await resolveTargetForDate(userId, date) })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/profile/body-logs] POST failed', e)
    return fail(500, '체중을 기록하지 못했습니다')
  }
}
