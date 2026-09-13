import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { suggestSubstitutes } from '@/lib/inventory/substitutes'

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
 * POST /api/shopping/:id/substitutes — 항목별 **대체 재료 제안**(피드백 2-4).
 *
 * 제안은 **저장하지 않는다.** 사용자가 고른 순간에만
 * `PATCH /api/shopping/:id/items/:itemId { substitute }` 로 저장된다 — `substituteName` 은
 * "실제로 대신 산 것"이고 완료 반영이 그 이름으로 재고를 만들기 때문이다(§7-3).
 *
 * GET 이 아니라 POST 인 이유: 이 호출은 캐시가 비면 **외부 LLM 을 실행한다**(부작용·비용).
 * 브라우저·프록시가 조용히 미리 가져가는 경로에 두지 않는다.
 *
 * AI 실패는 **500 이 아니라 빈 목록**이다 — 제안은 부가 기능이라 장보기 화면이 오류로
 * 덮이면 안 된다(원문은 서버 로그). 남의 목록은 404.
 *
 * ⚠️ 응답 타입(`SubstituteSuggestionsDto`)이 계약(`src/types/api.ts`)에 아직 없다 —
 * Leader 소유 파일이라 `lib/inventory/substitutes.ts` 에 두고 보고한다.
 */
export async function POST(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const result = await suggestSubstitutes(session.user.id, id)
    if (result === null) return fail(404, '장보기 목록을 찾을 수 없습니다')
    return ok(result)
  } catch (e) {
    console.error('[api/shopping/:id/substitutes] POST failed', e)
    return fail(500, '대체 재료를 제안하지 못했습니다')
  }
}
