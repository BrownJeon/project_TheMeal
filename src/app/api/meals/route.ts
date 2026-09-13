import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { assertOwnedPhotoPath } from '@/lib/analysis/photo'
import { DataPathError } from '@/lib/ai/visionClient'
import {
  InvalidInputError,
  assertDateString,
  assertRange,
  fromDbDate,
  todayKst,
  toDbDate,
} from '@/lib/dates'
import {
  getDaySummary,
  macrosFromItems,
  MEAL_LOG_SELECT,
  parseItemsInput,
  parseMemo,
  parseName,
  parseRating,
  parseSlot,
  parseSource,
  toMealLogDto,
} from '@/lib/meals/day'
import { getDayDots } from '@/lib/meals/month'
import { parseMacrosInput } from '@/lib/nutrition/macros'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/meals
 * - `?date=` (기본 오늘) → `DaySummaryDto` — **홈과 달력 일 상세가 이 응답 하나를 공유한다.**
 * - `?from=&to=` → `DayDotDto[]` — 월 그리드의 점.
 *
 * 두 화면이 각자 합계를 내지 않도록 합계·남은 칼로리·점 색 판정을 전부 서버가 낸다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const params = new URL(request.url).searchParams
    const from = params.get('from')
    const to = params.get('to')

    if (from !== null || to !== null) {
      if (from === null || to === null) {
        throw new InvalidInputError('from 과 to 는 함께 보내야 합니다')
      }
      assertRange(from, to)
      return ok(await getDayDots(session.user.id, from, to))
    }

    const raw = params.get('date')
    const date = raw === null ? todayKst() : assertDateString(raw)
    return ok(await getDaySummary(session.user.id, date))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/meals] GET failed', e)
    return fail(500, '식사 기록을 불러오지 못했습니다')
  }
}

/**
 * POST /api/meals — 식사 기록 생성.
 *
 * 응답은 `{ log, day }` 다: 새 기록의 id 와 **그날 전체 요약**을 함께 준다. 화면이
 * 기록 하나를 받아 자기 합계에 더하는 방식이면 삭제·수정 경로에서 되돌리기를 빠뜨린다.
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

    const date = assertDateString(body.date)
    const slot = parseSlot(body.slot)
    const name = parseName(body.name)
    const rawMacros = parseMacrosInput(body)
    const rating = body.rating === undefined ? null : parseRating(body.rating)
    const memo = body.memo === undefined ? null : parseMemo(body.memo)
    // 사진 경로는 **클라이언트 말을 믿지 않는다** — 남의 `users/<id>/photos/...` 를 실어
    // 보내면 그 사진이 내 기록에 붙는다. 소유자 검사는 서버가 다시 한다(§금기 사항).
    const photoPath =
      body.photoPath === undefined || body.photoPath === null
        ? null
        : assertOwnedPhotoPath(userId, body.photoPath)
    const items = parseItemsInput(body.items)
    // **항목이 있으면 항목이 진실이다**(REV-007 HIGH-2). 클라이언트가 보낸 합계를 그대로
    // 믿으면 "항목으로 보면 615kcal 인데 합계는 700kcal" 인 기록이 저장된다 — 같은 화면이
    // 두 숫자를 다르게 보여 주게 된다. 합계는 항목에서 나온 **파생값**으로 덮어쓴다.
    const macros = items === undefined ? rawMacros : macrosFromItems(items)

    const recipeId =
      body.recipeId === undefined || body.recipeId === null ? null : String(body.recipeId)
    const mealPlanId =
      body.mealPlanId === undefined || body.mealPlanId === null ? null : String(body.mealPlanId)
    const source =
      body.source === undefined || body.source === null
        ? mealPlanId !== null
          ? 'PLAN'
          : recipeId !== null
            ? 'RECIPE'
            : 'MANUAL'
        : parseSource(body.source)

    // 참조하는 레시피·계획은 **본인 것이어야 한다**. 남의 id 로 기록을 엮으면
    // 그 리소스의 존재가 드러나므로 없는 것처럼 404 로 답한다.
    if (recipeId !== null) {
      const recipe = await prisma.recipe.findFirst({
        where: { id: recipeId, userId },
        select: { id: true },
      })
      if (!recipe) return fail(404, '요청한 레시피를 찾을 수 없습니다')
    }

    const created = await prisma.$transaction(async (tx) => {
      if (mealPlanId !== null) {
        const plan = await tx.mealPlan.findFirst({
          where: { id: mealPlanId, userId },
          select: { id: true, date: true, slot: true },
        })
        if (!plan) return { notFound: true as const }
        // **계획과 기록의 날짜가 같아야 한다.** 계약상 `date` 와 `mealPlanId` 가 독립 필드라
        // 다른 날짜의 계획 id 를 보낼 수 있는데, 그러면 그 계획은 `eaten:true` 로 확정되지만
        // 로그는 다른 날짜에 생겨 원래 날짜에서는 계속 "안 먹음"으로 보이고, 조건부 UPDATE
        // (`eaten:false → true`)가 이미 true 라 다시 토글되지도 않는 고착 상태가 된다
        // (REV-002 HIGH-2). 정상 UI 는 같은 날짜만 넘기므로 이 검사에 걸리지 않는다.
        if (fromDbDate(plan.date) !== date) return { dateMismatch: true as const }
        if (plan.slot !== slot) return { slotMismatch: true as const }
        // 계획 하나에 기록은 하나뿐이다 — `eaten:false → true` 전이를 이긴 요청만 만든다.
        const claimed = await tx.mealPlan.updateMany({
          where: { id: mealPlanId, userId, eaten: false },
          data: { eaten: true },
        })
        if (claimed.count === 0) return { conflict: true as const }
      }
      const row = await tx.mealLog.create({
        data: {
          userId,
          date: toDbDate(date),
          slot,
          name,
          source,
          recipeId,
          mealPlanId,
          photoPath,
          // `undefined` 면 컬럼을 건드리지 않는다(Prisma 규약) — 항목 없는 기록은 `null` 그대로.
          // 캐스팅이 필요한 이유: Prisma 의 `Json` 입력 타입은 인터페이스를 그대로 받지 않는다
          // (인덱스 시그니처가 없어서다). 값은 `parseItemsInput` 이 이미 원시 타입만 남도록
          // 검증했으므로 직렬화가 안전하다.
          items: items === undefined ? undefined : (items as unknown as Prisma.InputJsonValue),
          rating,
          memo,
          ...macros,
        },
        select: MEAL_LOG_SELECT,
      })
      return { row }
    })

    if ('notFound' in created) return fail(404, '요청한 계획을 찾을 수 없습니다')
    if ('dateMismatch' in created) return fail(400, '계획과 기록의 날짜가 다릅니다')
    if ('slotMismatch' in created) return fail(400, '계획과 기록의 끼니가 다릅니다')
    if ('conflict' in created) return fail(409, '이미 먹음으로 기록된 계획입니다')

    return ok({ log: toMealLogDto(created.row), day: await getDaySummary(userId, date) })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    // 남의 사진 경로·`..` 탈출·없는 파일은 **입력이 잘못된 것**이지 서버 장애가 아니다.
    // 500 으로 내보내면 사용자는 "우리 쪽 고장"으로 읽고 같은 요청을 계속 재시도한다.
    // 원문(어떤 경로였는지)은 로그에만 남기고 화면에는 `userMessage` 만 보낸다.
    if (e instanceof DataPathError) {
      console.warn('[api/meals] POST rejected photoPath', e.message)
      return fail(400, e.userMessage)
    }
    console.error('[api/meals] POST failed', e)
    return fail(500, '식사 기록을 저장하지 못했습니다')
  }
}
