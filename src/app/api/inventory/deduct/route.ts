import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import {
  applyDeduction,
  parseDeductBody,
  parseServingMultiplier,
  suggestDeduction,
} from '@/lib/inventory/deduct'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/inventory/deduct?recipeId=&servings= — 재료 차감 **제안**(§7-5).
 *
 * 레시피로 식사를 기록한 직후 띄우는 확인 시트의 재료다. 재고에 있는 재료만 올리고
 * 수량은 `레시피 사용량 × 인분 배수`(재고 전량으로 클램프)로 미리 채운다.
 *
 * **단위가 다르면 수량을 비우고 체크를 풀어 둔다** — `다진 마늘 1큰술` 을 재고 `1통` 에
 * 그대로 넣으면 통째로 차감된다(데모 v11 에서 실제로 발생).
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const params = new URL(request.url).searchParams
    const recipeId = params.get('recipeId')
    if (recipeId === null || recipeId === '') throw new InvalidInputError('recipeId 가 필요합니다')
    const servings = parseServingMultiplier(params.get('servings'))
    const result = await suggestDeduction(session.user.id, recipeId, servings)
    if (result === null) return fail(404, '레시피를 찾을 수 없습니다')
    return ok(result)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/deduct] GET failed', e)
    return fail(500, '차감 제안을 만들지 못했습니다')
  }
}

/**
 * POST /api/inventory/deduct — 확인된 항목을 일괄 `CONSUME`(`InventoryMutationDto`).
 *
 * 본문 `{ items: [{ itemId, quantity }] }`. **확인 없이 자동 차감하지 않는다** — 재료를
 * 일부만 썼거나 다른 것으로 대체한 경우 재고가 실제와 조용히 어긋나기 때문이다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const entries = parseDeductBody(body)
    return ok(await applyDeduction(session.user.id, entries), '재료를 사용 처리했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory/deduct] POST failed', e)
    return fail(500, '재료를 차감하지 못했습니다')
  }
}
