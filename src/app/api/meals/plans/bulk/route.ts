import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { saveMealPlansBulk } from '@/lib/recommend/bulk'
import { recommendFailure } from '@/lib/recommend/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/meals/plans/bulk — 식단 계획표 **일괄 저장**(`MealPlanBulkDto`).
 *
 * 셀마다 `POST /api/meals/plans` 를 부르면 14일×4끼니 = 56 요청이고, 중간에 하나가 실패하면
 * **반만 저장된 계획표**가 남는다. 한 트랜잭션으로 그 구간·그 끼니를 통째로 갈아 끼운다.
 *
 * **멱등**: 같은 초안을 두 번 저장해도 계획이 두 배가 되지 않는다(그 구간·그 끼니의 기존
 * 계획을 먼저 지운다). 선택하지 않은 끼니는 건드리지 않는다.
 *
 * **이미 먹은 칸은 건너뛴다** — 그 계획에는 `MealLog` 가 매달려 있어 지우면 그날 합계가
 * 두 번 세어진다. 건너뛴 칸 수는 `keptEaten` 과 봉투 `message` 로 알린다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const { data, message } = await saveMealPlansBulk(session.user.id, body)
    return ok(data, message)
  } catch (e) {
    const { status, message } = recommendFailure(e, '식단 계획을 저장하지 못했습니다')
    if (status >= 500) console.error('[api/meals/plans/bulk] POST failed', e)
    return fail(status, message)
  }
}
