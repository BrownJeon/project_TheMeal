import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { recommendFailure } from '@/lib/recommend/http'
import { searchRecipeVideos } from '@/lib/recommend/videoSearch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/recipes/video-search — 검색 결과가 없을 때 후보 영상 5개(`VideoSearchDto`).
 *
 * 고르면 **기존 URL 인제스트**(`POST /api/recipes/ingest`)로 넘긴다 — 이 엔드포인트는
 * 후보를 보여 주는 데서 끝나고, 아무것도 저장하지 않는다.
 *
 * GET 이 아니라 POST 인 이유: 외부 프로세스(yt-dlp)를 실행하므로 브라우저·프록시가 조용히
 * 미리 가져가는 경로에 두지 않는다. 결과가 없으면 **빈 배열 + 200** 이다(오류가 아니다).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const data = await searchRecipeVideos(body.keyword)
    return ok(data, data.results.length === 0 ? '검색 결과가 없습니다. 다른 낱말로 찾아보세요.' : null)
  } catch (e) {
    const { status, message } = recommendFailure(e, '영상을 찾지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/recipes/video-search] POST failed', e)
    return fail(status, message)
  }
}
