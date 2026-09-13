import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { listActiveIngestJobs, startIngest } from '@/lib/ingest/runner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/recipes/ingest — **진행 중인** 잡 목록(`IngestListDto`).
 *
 * 화면이 새로고침 뒤에도 진행바를 되살릴 수 있어야 한다. 끝난 잡은 목록에 넣지 않는다 —
 * 완료된 잡을 계속 돌려주면 화면이 매번 "분석 완료" 배너를 다시 띄운다.
 */
export async function GET() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    return ok({ items: await listActiveIngestJobs(session.user.id) })
  } catch (e) {
    console.error('[api/recipes/ingest] GET failed', e)
    return fail(500, '분석 상태를 불러오지 못했습니다')
  }
}

/**
 * POST /api/recipes/ingest — URL 인제스트 시작(`IngestJobMutationDto`).
 *
 * **즉시 돌려준다.** 다운로드·분석은 1~3분 걸리므로 응답을 기다리게 하면 프록시 타임아웃에
 * 그대로 날아간다(계약 주석). 화면은 `GET /api/recipes/ingest/:id` 로 폴링한다.
 *
 * **멱등**: 진행 중인 잡이 있으면 새로 만들지 않고 그 잡을 돌려준다(사용자당 동시 1건).
 * 그래서 두 번 눌러도 200 이고 같은 잡 id 가 온다 — 화면은 분기할 필요가 없다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const job = await startIngest(session.user.id, body.url)
    return ok({ job }, '분석을 시작했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes/ingest] POST failed', e)
    return fail(500, '분석을 시작하지 못했습니다')
  }
}
