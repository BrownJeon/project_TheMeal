import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { parseTodayInput } from '@/lib/recommend/cards'
import { recommendFailure } from '@/lib/recommend/http'
import { recommendToday } from '@/lib/recommend/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/recommend/today — '오늘 뭐먹지?' 카드 생성(`RecommendCardsDto`).
 *
 * **동기 호출이다**(Leader 판단 ①). 잡으로 만들지 않는 대신 `lib/recommend/service.ts` 가
 * 전체 데드라인을 걸어 nginx 504 전에 우리 안내가 나가게 한다. 예산 값과 그 근거(실측표·
 * 모델 콜드 스타트)는 **`lib/recommend/http.ts` 한 곳에만** 적는다 — 여기 숫자를 적어 두면
 * 한쪽만 고쳐져 다음 세션이 예산을 되돌린다(설계안 §8 의 `10~40초` 추정이 실제와 달랐다).
 * 화면은 로딩 상태와 취소(`AbortController`)를 반드시 갖는다.
 *
 * GET 이 아니라 POST 인 이유: 이 호출은 **외부 LLM 을 실행한다**(비용·시간). 브라우저·프록시가
 * 조용히 미리 가져가는 경로에 두지 않는다(`/api/shopping/:id/substitutes` 와 같은 판단).
 *
 * 조건에 맞는 카드가 요청 장수보다 적으면 `short:true` 와 함께 봉투 `message` 로 이유가 온다 —
 * 장수를 채우려고 조건 밖 카드를 남기지 않는다(§7-4-5 ②).
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const input = parseTodayInput(body)
    const { data, message } = await recommendToday(session.user.id, input)
    return ok(data, message)
  } catch (e) {
    const { status, message } = recommendFailure(e, '추천을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/recommend/today] POST failed', e)
    return fail(status, message)
  }
}
