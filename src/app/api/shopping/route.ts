import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { createShoppingList, listShoppingLists } from '@/lib/inventory/shopping'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/shopping — 장보기 목록들.
 *
 * ⚠️ 계약(`src/types/api.ts`)에 목록-의-목록 DTO 가 없어 집 규약대로 `{ items }` 로
 * 감쌌다(`InventoryListDto`·`RecipeListDto`·`IngestListDto` 와 같은 모양).
 * → Leader 보고 항목.
 */
export async function GET() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    return ok(await listShoppingLists(session.user.id))
  } catch (e) {
    console.error('[api/shopping] GET failed', e)
    return fail(500, '장보기 목록을 불러오지 못했습니다')
  }
}

/**
 * POST /api/shopping — 목록 생성(`ShoppingListMutationDto`).
 *
 * 본문 `{ title?, recipeId?, items? }`. **`recipeId` 만 주면 그 레시피의 부족 재료가
 * 자동으로 담긴다**(보유분 제외, §7-3). 보유/부족 판정은 레시피 상세와 같은 함수를
 * 쓰므로 "상세에서는 부족인데 장보기에는 안 담기는" 어긋남이 생기지 않는다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const list = await createShoppingList(session.user.id, body)
    return ok({ list }, '장보기 목록을 만들었습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/shopping] POST failed', e)
    return fail(500, '장보기 목록을 만들지 못했습니다')
  }
}
