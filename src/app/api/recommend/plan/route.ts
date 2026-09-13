import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { recommendFailure } from '@/lib/recommend/http'
import { recommendPlan } from '@/lib/recommend/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/recommend/plan — 식단 계획표 **초안**(`RecommendPlanDto`).
 *
 * **DB 를 한 줄도 쓰지 않는다**(Leader 판단 ⑤). 초안은 사용자가 셀을 고친 뒤
 * `POST /api/meals/plans/bulk` 를 눌러야 `MealPlan` 이 된다 — 화면에 띄우기만 한 표가
 * 달력에 이미 들어가 있으면, 사용자는 "고르지도 않은 계획"을 지우러 다녀야 한다.
 *
 * 기간은 **서버가 14일로 클램프**한다(클라이언트 값을 믿지 않는다). 잘랐으면 응답의
 * `clamped`·`endDate` 와 봉투 `message` 로 알린다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const { data, message } = await recommendPlan(session.user.id, {
      startDate: body.startDate,
      endDate: body.endDate,
      slots: body.slots,
    })
    return ok(data, message)
  } catch (e) {
    const { status, message } = recommendFailure(e, '식단 계획표를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/recommend/plan] POST failed', e)
    return fail(status, message)
  }
}
