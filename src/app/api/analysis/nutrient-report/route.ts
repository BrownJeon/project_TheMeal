import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { readJsonObject } from '@/lib/recipes/dto'
import { analysisFailure } from '@/lib/analysis/http'
import { parseAnalysisRange, parseRangeInput } from '@/lib/analysis/period'
import { readNutrientReport, runNutrientReport } from '@/lib/analysis/report'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/analysis/nutrient-report?from=&to= — **저장본만** 읽는다(`NutrientReportReadDto`).
 *
 * LLM 을 부르지 않는다. 기간을 바꿀 때마다 이걸 부르면 되고, 없으면 `report:null` 이라
 * 화면은 `분석 전` 배지를 띄운다. **자동으로 돌지 않는다**는 §7-6-1 의 규약이 이 분리로
 * 지켜진다 — 읽기와 쓰기가 같은 메서드였다면 화면이 여는 것만으로 돈다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const range = parseAnalysisRange(new URL(request.url).searchParams)
    return ok(await readNutrientReport(session.user.id, range))
  } catch (e) {
    const { status, message } = analysisFailure(e, '리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/analysis/nutrient-report] GET failed', e)
    return fail(status, message)
  }
}

/**
 * POST /api/analysis/nutrient-report — 리포트를 **쓴다**(`NutrientReportDto`).
 *
 * 저장본이 있고 `force` 가 아니면 그대로 돌려준다(LLM 을 부르지 않는다). `다시 분석` 버튼만
 * `force:true` 로 온다.
 *
 * GET 이 아니라 POST 인 이유는 `/api/recommend/today` 와 같다: 이 호출은 **외부 LLM 을
 * 실행한다**(비용·시간). 브라우저·프록시가 조용히 미리 가져가는 경로에 두지 않는다.
 *
 * ⚠️ 시간이 걸린다. home-m4-api 는 유휴 상태에서 모델을 내리므로 **콜드 스타트 한 번이
 * 147초**였던 실측이 있다(`lib/recommend/http.ts` 머리말). 데드라인은 그 파일이 단일
 * 출처이며, **화면 타임아웃은 그보다 길어야 한다** — Phase 5 에서 화면 60초 / 서버 180초
 * 불일치로 서버 안내가 사용자에게 도달하지 못했다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const range = parseRangeInput(body)
    const force = body.force === true
    const report = await runNutrientReport(session.user.id, range, force)
    return ok(report)
  } catch (e) {
    const { status, message } = analysisFailure(e, '리포트를 쓰지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/analysis/nutrient-report] POST failed', e)
    return fail(status, message)
  }
}
