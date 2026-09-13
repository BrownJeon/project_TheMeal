/**
 * GET /api/files/share/:id — 저장된 공유 산출물(카드 이미지 또는 원본 영상).
 *
 * **남의 것은 404 다**(403 은 그 id 가 존재한다는 것을 알려 준다 — 다른 파일 서빙
 * 엔드포인트와 같은 규칙). 소유자 조건은 **쿼리에 넣는다**: 가져온 뒤 비교하면 한 곳만
 * 빠뜨려도 뚫린다.
 *
 * `SharePost.kind === 'VIDEO'` 인 행은 레시피의 원본 mp4 를 가리킨다 — 그래서 Range 를
 * 지원하는 `serveStoredFile` 을 그대로 쓴다(Leader 판단 ③, 새 서빙 경로를 만들지 않는다).
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { serveStoredFile } from '@/lib/storage/serveFile'
import { findShareAssetPath } from '@/lib/share/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

export async function GET(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const assetPath = await findShareAssetPath(session.user.id, id)
    if (assetPath === null) return fail(404, '공유 기록을 찾을 수 없습니다')

    const res = serveStoredFile(assetPath, request.headers.get('range'))
    // 행은 있는데 파일이 없는 경우다(수동 정리·디스크 사고). 500 이 아니라 404 다 —
    // 사용자에게는 "없음"이고, 재시도해서 될 일이 아니다.
    if (!res) return fail(404, '공유 파일이 없습니다')
    return res
  } catch (e) {
    console.error('[api/files/share/:id] GET failed', e)
    return fail(500, '공유 파일을 불러오지 못했습니다')
  }
}
