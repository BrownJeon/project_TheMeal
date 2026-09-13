import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { addShoppingItem } from '@/lib/inventory/shopping'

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
 * POST /api/shopping/:id/items — 항목 직접 추가(`{ list }`).
 *
 * 여기로 들어온 항목은 출처가 `직접 추가` 다(레시피 부족분 자동 담김과 배지로 구분된다) —
 * 목록에 레시피 재료가 아닌 항목이 섞여도 왜 있는지 바로 알 수 있어야 한다(§7-3).
 */
export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const list = await addShoppingItem(session.user.id, id, body)
    if (list === null) return fail(404, '장보기 목록을 찾을 수 없습니다')
    return ok({ list }, '항목을 추가했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping/:id/items] POST failed', e)
    return fail(500, '항목을 추가하지 못했습니다')
  }
}
