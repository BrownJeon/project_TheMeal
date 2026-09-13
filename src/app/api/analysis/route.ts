import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { analysisFailure } from '@/lib/analysis/http'
import { parseAnalysisRange } from '@/lib/analysis/period'
import { getAnalysis } from '@/lib/analysis/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/analysis?from=&to= — 분석 화면이 쓰는 **전부**(`AnalysisDto`).
 *
 * 타일·막대·도넛·식재료·지출을 **한 번에** 준다(Leader 판단 ①). 따로 부르면 기간을 바꿀 때
 * 일부만 갱신된 화면이 생긴다 — Phase 4 에서 "요약 카운트만 바뀌고 배지는 그대로"로 겪은
 * 그 병이다. 리포트만 별도(`/nutrient-report`)인 이유는 그것이 **사용자가 눌러야 도는**
 * 것이기 때문이다.
 *
 * 여기 오는 숫자는 전부 그 자리에서 계산한 **파생값**이다(판단 ②). 저장된 집계가 없으므로
 * 기록을 고치면 다음 조회부터 바로 따라온다.
 *
 * `from`·`to` 가 없으면 **최근 14일**(화면 기본 칩과 같다). LLM 을 타지 않아 빠르다 —
 * 기간 칩을 눌러 댈 때마다 불러도 된다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const range = parseAnalysisRange(new URL(request.url).searchParams)
    return ok(await getAnalysis(session.user.id, range))
  } catch (e) {
    const { status, message } = analysisFailure(e, '분석을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/analysis] GET failed', e)
    return fail(status, message)
  }
}
