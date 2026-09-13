import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { analysisFailure } from '@/lib/analysis/http'
import { lookupNutrition } from '@/lib/analysis/lookup'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/nutrition/lookup — 이름으로 영양정보를 찾는다(`NutritionLookupDto`, §8-1).
 *
 * 사진 추정 결과 수정과 직접 입력 두 곳이 **같은 엔드포인트**를 쓴다.
 *
 * - **못 찾으면 404** 다. 화면은 이것을 "오류"가 아니라 *"찾지 못했습니다"* 로 보여주고
 *   **입력값을 그대로 둔다** — 빈 값·추측값으로 덮어쓰지 않는 것이 이 기능의 규약이다.
 * - 찾으면 `source` 를 **반드시 화면에 표시한다.** 사이트마다 편차가 커 사용자가 어디
 *   기준인지 알아야 고칠지 판단할 수 있다.
 * - `cached:true` 는 저장된 값이라는 뜻이다(웹검색을 새로 돌지 않았다) — 화면은 "저장된 값"과
 *   "방금 검색"을 구분해 보여준다.
 *
 * ⚠️ **수 초~수십 초 걸린다.** 캐시에 있으면 즉시, 없으면 Claude 웹검색을 타는데 같은 방식의
 * 바코드 조회가 **실측 40초대**였다. 서버 상한은 90초이고 재시도까지 겹치면 최악 180초다 —
 * 화면은 검색 중 상태와 취소를 반드시 보여 주고, **타임아웃을 서버보다 짧게 잡지 마라.**
 *
 * ⛔ Claude CLI 인증이 만료되면 **503 + 재인증 안내 문구**가 나간다("잠시 후 다시 시도"가
 * 아니다 — 다시 눌러도 안 되는 일이라 그렇게 말하면 안 된다).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const data = await lookupNutrition(body.name)
    return ok(data)
  } catch (e) {
    const { status, message } = analysisFailure(e, '영양정보를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/nutrition/lookup] POST failed', e)
    return fail(status, message)
  }
}
