import { NextResponse } from 'next/server'
import type { MealSlot } from '@/types/api'
import { auth } from '@/lib/auth'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import {
  MEAL_LOG_SELECT,
  deleteMealLog,
  getDaySummary,
  parseMemo,
  parseName,
  parseRating,
  parseSlot,
  toMealLogDto,
} from '@/lib/meals/day'
import { parseMacrosPatch } from '@/lib/nutrition/macros'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * PATCH /api/meals/:id — 기록 수정 시트(S11c).
 *
 * `eaten:false` 는 "먹은 것으로 기록"을 끄는 동작이라 **기록을 지운다**(§7-5 — 끄면
 * 계획만 남는다). 날짜는 바꿀 수 없다: 설계안 §10 의 수정 대상은 이름·끼니·칼로리·
 * 탄단지·먹음뿐이고, 날짜를 옮기면 두 날의 합계가 함께 흔들려 응답 하나에 담기지 않는다.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id
  const { id } = await context.params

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

    if (body.date !== undefined) {
      throw new InvalidInputError('기록의 날짜는 수정할 수 없습니다 — 지우고 다시 기록하세요')
    }
    if (body.eaten !== undefined && typeof body.eaten !== 'boolean') {
      throw new InvalidInputError('eaten 은 true/false 여야 합니다')
    }

    if (body.eaten === false) {
      const removed = await deleteMealLog(userId, id)
      if (removed === null) return fail(404, '기록을 찾을 수 없습니다')
      return ok({ log: null, day: await getDaySummary(userId, removed.date) })
    }

    const data: {
      name?: string
      slot?: MealSlot
      rating?: number | null
      memo?: string | null
      calories?: number
      carbG?: number
      proteinG?: number
      fatG?: number
      items?: Prisma.NullableJsonNullValueInput
    } = { ...parseMacrosPatch(body) }

    // **합계를 손으로 고치면 항목 내역은 더 이상 그 합계를 설명하지 못한다.**
    // 사진으로 저장한 기록(항목 4개·615kcal)에서 칼로리만 700 으로 고치면, 항목을 그대로
    // 두는 순간 두 숫자가 영원히 어긋난 채 남는다(REV-007 HIGH-2 — 이 화면이 아직 항목을
    // 다시 보여 주지 않아 드러나지 않을 뿐이고, 공유 카드가 읽는 순간 잘못된 값이 나간다).
    // 그래서 **합계가 바뀌면 내역을 비운다** — 틀린 내역보다 없는 내역이 낫다.
    if (Object.keys(parseMacrosPatch(body)).length > 0) data.items = Prisma.DbNull
    if (body.name !== undefined) data.name = parseName(body.name)
    if (body.slot !== undefined) data.slot = parseSlot(body.slot)
    if (body.rating !== undefined) data.rating = parseRating(body.rating)
    if (body.memo !== undefined) data.memo = parseMemo(body.memo)

    // 소유자 검사를 `updateMany` 의 where 에 함께 건다 — 조회와 수정으로 나누면 그
    // 사이에 다른 요청이 끼어드는 경로가 생긴다. 0건이면 없거나 남의 것 → 둘 다 404.
    //
    // 바꿀 값이 하나도 없을 때 updateMany 를 부르면 **존재해도 count 가 0 으로 온다**
    // (실측 확인). 그대로 404 로 바꾸면 `{eaten:true}` 만 보낸 요청 — 이미 기록된 끼니를
    // 다시 체크하는, 멱등해야 할 동작 — 이 "기록을 찾을 수 없습니다"로 실패한다.
    if (Object.keys(data).length > 0) {
      const updated = await prisma.mealLog.updateMany({ where: { id, userId }, data })
      if (updated.count === 0) return fail(404, '기록을 찾을 수 없습니다')
    }

    const row = await prisma.mealLog.findFirst({ where: { id, userId }, select: MEAL_LOG_SELECT })
    if (!row) return fail(404, '기록을 찾을 수 없습니다')
    const log = toMealLogDto(row)
    return ok({ log, day: await getDaySummary(userId, log.date) })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals/:id] PATCH failed', e)
    return fail(500, '기록을 수정하지 못했습니다')
  }
}

/** DELETE /api/meals/:id — 남의 기록은 존재를 흘리지 않도록 404 로 수렴시킨다. */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id
  const { id } = await context.params

  try {
    const removed = await deleteMealLog(userId, id)
    if (removed === null) return fail(404, '기록을 찾을 수 없습니다')
    return ok({ day: await getDaySummary(userId, removed.date) })
  } catch (e) {
    console.error('[api/meals/:id] DELETE failed', e)
    return fail(500, '기록을 삭제하지 못했습니다')
  }
}
