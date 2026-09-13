import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { cancelIngestJob, getIngestJob } from '@/lib/ingest/runner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** 남의 잡은 **404** 다 — 403 으로 답하면 "그 id 는 존재한다"가 드러난다(레시피와 같은 규약). */
const NOT_FOUND = '분석 작업을 찾을 수 없습니다'

/**
 * GET /api/recipes/ingest/:id — 폴링(`IngestJobMutationDto`).
 *
 * 화면은 `isIngestActive(job.status)` 로만 계속 폴링할지 판단한다(계약 주석: 판단 기준을
 * 한 곳에 둔다). 여기서는 상태를 그대로 내보내기만 한다.
 */
export async function GET(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const job = await getIngestJob(session.user.id, id)
    if (job === null) return fail(404, NOT_FOUND)
    return ok({ job })
  } catch (e) {
    console.error('[api/recipes/ingest/:id] GET failed', e)
    return fail(500, '분석 상태를 불러오지 못했습니다')
  }
}

/**
 * DELETE /api/recipes/ingest/:id — 취소.
 *
 * 응답은 지운 id 가 아니라 **취소된 잡**(`IngestJobMutationDto`)이다. 잡 행은 남는다 —
 * 사용자가 "왜 멈췄지?"를 확인할 수 있어야 하고, 이력이 사라지면 취소인지 실패인지 구분이
 * 안 된다. 진행 중이면 돌고 있는 외부 프로세스도 함께 죽인다.
 *
 * **몇 번 눌러도 같은 결과다** — 이미 끝난 잡은 그 상태 그대로 돌려준다.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const job = await cancelIngestJob(session.user.id, id)
    if (job === null) return fail(404, NOT_FOUND)
    return ok({ job }, '분석을 취소했습니다')
  } catch (e) {
    console.error('[api/recipes/ingest/:id] DELETE failed', e)
    return fail(500, '분석을 취소하지 못했습니다')
  }
}
