/**
 * GET /api/meals/:id/photo — 그 끼니에 붙여 둔 사진.
 *
 * `POST /api/meals/photo` 가 사진을 **저장만** 하고(아직 기록이 아니다), 사용자가 저장을 누르면
 * `MealLog.photoPath` 로 이어진다(task-011 판단 ④). 그렇게 남은 사진을 다시 보여 주는 길이 이것이다.
 *
 * ── 경로를 URL 로 내보내지 않는다 ───────────────────────────────────────────
 * `photoPath` 는 `users/<userId>/photos/...` 라 그것이 주소가 되면 **남의 사진 주소를 추측**할 수
 * 있다. 그래서 화면은 `/api/meals/:id/photo` 만 알고 실제 경로는 서버 안에만 있다
 * (레시피 썸네일·영상이 쓰는 규약과 같다).
 *
 * **남의 기록은 404 다** — 403 은 그 id 가 존재한다는 것을 알려 준다. 소유자 조건은
 * **쿼리 안에** 넣는다(가져온 뒤 비교하면 한 곳만 빠뜨려도 뚫린다).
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
    const log = await prisma.mealLog.findFirst({
      where: { id, userId: session.user.id },
      select: { photoPath: true },
    })
    if (!log) return fail(404, '기록을 찾을 수 없습니다')

    // `serveStoredFile` 이 DATA_ROOT 경계·Range 를 함께 본다. 파일이 사라졌으면 null 이다 —
    // 기록은 남고 사진만 없어진 상태가 실제로 생긴다(수동 정리·이관).
    const res = serveStoredFile(log.photoPath, request.headers.get('range'))
    if (!res) return fail(404, '사진이 없습니다')
    return res
  } catch (e) {
    console.error('[api/meals/:id/photo] GET failed', e)
    return fail(500, '사진을 불러오지 못했습니다')
  }
}
