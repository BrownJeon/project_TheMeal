import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { setRecipeFavorite } from '@/lib/recipes/service'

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
 * PUT /api/recipes/:id/favorite — 즐겨찾기 토글(설계안 §10 · §7-1(5)).
 *
 * 본문 `{ favorite }`. 토글이 아니라 **원하는 상태를 그대로 받는다** — 서버가 뒤집으면
 * 같은 요청을 두 번 보낸 경우(느린 네트워크에서 흔하다) 결과가 원래대로 돌아온다.
 */
export async function PUT(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    if (body.favorite === undefined) throw new InvalidInputError('favorite 을 보내야 합니다')
    const recipe = await setRecipeFavorite(session.user.id, id, body.favorite)
    if (recipe === null) return fail(404, '레시피를 찾을 수 없습니다')
    return ok({ recipe }, recipe.favorite ? '즐겨찾기에 추가했습니다' : '즐겨찾기에서 뺐습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/recipes/:id/favorite] PUT failed', e)
    return fail(500, '즐겨찾기를 바꾸지 못했습니다')
  }
}
