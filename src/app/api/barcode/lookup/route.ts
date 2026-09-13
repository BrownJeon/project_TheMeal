import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { lookupBarcode, readBarcodeLookup } from '@/lib/ingest/barcode'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/barcode/lookup — 바코드 → 제품 영양정보(`BarcodeLookupDto`).
 *
 * **`found:false` 도 200 이다.** 못 찾은 것은 오류가 아니라 정상 결과이고(국내 밀키트는
 * 공개 DB 커버리지가 낮다), 화면은 그때 직접 입력으로 넘긴다. 404 로 답하면 화면이
 * "네트워크 오류"와 "제품 없음"을 구분하지 못한다.
 *
 * 조회는 사용자별이 아니지만(`ProductBarcode` 는 전역 캐시) **로그인은 요구한다** —
 * 웹검색 LLM 호출이 걸려 있어 공개 엔드포인트로 두면 비용이 밖에서 소모된다.
 *
 * **웹검색까지 기다리지 않는다**(피드백 1-7). 캐시·공개 DB 에서 나오면 즉시 결과를,
 * 안 나오면 웹검색(실측 40초대)을 백그라운드로 시작하고 `pending:true` 로 바로 답한다.
 * 그 다음은 화면이 `GET` 으로 폴링한다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    const result = await lookupBarcode(body.barcode)
    return ok(result, result.message)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/barcode/lookup] POST failed', e)
    return fail(500, '제품 정보를 조회하지 못했습니다')
  }
}

/**
 * GET /api/barcode/lookup?barcode=… — 백그라운드 조회 폴링(피드백 1-7).
 *
 * **부작용이 없다.** 2초마다 오는 요청이 조회를 다시 시작하면 40초짜리 웹검색이 끝없이
 * 겹친다 — 다시 시도는 사용자가 `POST` 를 부를 때만 일어난다.
 *
 * `POST` 와 **같은 `BarcodeLookupDto`** 를 돌려준다. 폴링용 응답 모양을 따로 만들면
 * 화면이 결과를 두 벌로 다뤄야 하고, 그러면 한쪽에만 고친 버그가 남는다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const barcode = new URL(request.url).searchParams.get('barcode')
    const result = await readBarcodeLookup(barcode)
    return ok(result, result.message)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/barcode/lookup] GET failed', e)
    return fail(500, '제품 정보를 조회하지 못했습니다')
  }
}
