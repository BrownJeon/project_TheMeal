import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { parseFridgeItemIds } from '@/lib/recommend/fridge'
import { recommendFailure } from '@/lib/recommend/http'
import { recommendFridge } from '@/lib/recommend/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/recommend/fridge — 냉장고 털기(`RecommendFridgeDto`).
 *
 * '오늘 뭐먹지?'와 다른 점은 하나다: **고른 재고만으로 만들 수 있는 것만 남는다**(§7-4-2).
 * 모델이 목록 밖 재료를 지어내면 서버가 그 요리를 통째로 버리고(`lib/recommend/fridge.ts`),
 * 버린 수를 `dropped` 로 알린다 — 화면은 "N개는 재고 밖 재료를 써서 제외했습니다"를 띄운다.
 *
 * 남의 재고 id 는 조회 쿼리의 `userId` 조건에 걸려 애초에 나오지 않는다. 하나도 못 찾으면
 * 404 다(그 id 가 존재하는지 여부를 흘리지 않는다).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const itemIds = parseFridgeItemIds(body.itemIds)
    const { data, message } = await recommendFridge(session.user.id, itemIds)
    return ok(data, message)
  } catch (e) {
    const { status, message } = recommendFailure(e, '냉장고 털기 결과를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/recommend/fridge] POST failed', e)
    return fail(status, message)
  }
}
