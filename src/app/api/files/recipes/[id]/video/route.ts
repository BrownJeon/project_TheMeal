/**
 * GET /api/files/recipes/:id/video — 저장된 레시피 영상(Range 지원).
 *
 * **남의 레시피는 404 다**(403 은 그 id 가 존재한다는 것을 알려 준다 — 다른 레시피
 * 엔드포인트와 같은 규칙).
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { serveStoredFile } from '@/lib/storage/serveFile'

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
    // 소유자 조건을 **쿼리에 넣는다** — 가져온 뒤 비교하면 한 곳만 빠뜨려도 뚫린다.
    const recipe = await prisma.recipe.findFirst({
      where: { id, userId: session.user.id },
      select: { videoPath: true },
    })
    if (!recipe) return fail(404, '레시피를 찾을 수 없습니다')

    const res = serveStoredFile(recipe.videoPath, request.headers.get('range'))
    if (!res) return fail(404, '영상이 없습니다')
    return res
  } catch (e) {
    console.error('[api/files/recipes/:id/video] GET failed', e)
    return fail(500, '영상을 불러오지 못했습니다')
  }
}
