import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { createRecipeFromCard, parseCardInput } from '@/lib/recommend/fromCard'
import { recommendFailure } from '@/lib/recommend/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/recipes/from-card — 추천 카드 하나 → 전체 레시피 저장(`RecipeMutationDto`).
 *
 * 카드에는 재료 이름과 조리 요약뿐이라 그대로 저장하면 냉장고 대조·재료비·장보기가 성립하지
 * 않는다. 여기서 **분량·단위·조리 단계 전문·영양 4종**을 LLM 으로 채워 `Recipe` 로 만든다.
 *
 * 분류 4종(나라·난이도·조리시간·칼로리)은 **카드 값을 그대로** 쓰고 `aiFilled` 배지를 단다 —
 * 사용자는 그 네 값을 보고 카드를 골랐고, 등록했더니 값이 바뀌어 있으면 고른 이유가 사라진다.
 *
 * 저장 뒤 화면은 그 레시피 상세로 이동하고, 달력 추가는 **거기서** 한다(Leader 판단 ③ —
 * 카드에서 달력으로 직행하지 않는다).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const card = parseCardInput(body)
    const recipe = await createRecipeFromCard(session.user.id, card)
    return ok({ recipe }, '레시피로 등록했습니다')
  } catch (e) {
    const { status, message } = recommendFailure(e, '레시피를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/recipes/from-card] POST failed', e)
    return fail(status, message)
  }
}
