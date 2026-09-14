import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { analysisFailure } from '@/lib/analysis/http'
import { readNutritionLabel } from '@/lib/inventory/label'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * POST /api/nutrition/label — `multipart/form-data` 의 `file`(영양성분표 사진)을 읽는다.
 *
 * **`POST /api/nutrition/lookup` 의 짝이다.** 이름으로 찾는 길(웹검색)과 라벨을 읽는 길이
 * 나란히 있고, 둘 다 **출처가 붙은** 영양값을 같은 모양(`IngredientNutritionDto`)으로 준다.
 * 냉장고 등록 시트와 레시피 재료 시트가 같은 엔드포인트를 쓴다 — 두 화면이 각자 읽으면
 * 같은 라벨에 다른 값이 나온다.
 *
 * **URL 입력은 만들지 않는다**(Leader 실측). 쿠팡·SSG 는 403, 컬리는 200 이지만 HTML 에
 * 영양정보가 0건인 클라이언트 렌더링 페이지다 — 받는 것과 데이터를 얻는 것은 다른 문제다.
 *
 * - **빈 결과(`found:false`)는 200 이다.** 라벨이 아닌 사진이거나 글자가 흐리면 정상적으로
 *   못 읽은 것이고, 404/400 으로 주면 화면이 오류 배너를 띄워 사용자는 "앱이 고장났다"로
 *   읽는다. 실제로는 직접 입력으로 이어 가면 되는 정상 경로다(task-013 과 같은 판단).
 * - 🔴 **기준량을 못 읽으면 숫자도 주지 않는다**(판단 ①). `1회 제공량 30g` 기준을 `100g당`
 *   으로 잘못 읽으면 값이 3배 넘게 틀어지고 그 값이 레시피 합산·분석·리포트까지 간다.
 *   프롬프트·extraCheck·`toLabelReading` 세 군데가 같은 조건을 본다.
 * - 응답에 **사진 경로가 없다.** 읽고 나면 그 자리에서 지운다 — 라벨 사진을 참조하는
 *   기록이 없어 남겨 둘 이유가 없다.
 *
 * **소유자 검사는 경로가 한다** — 요청에서 사용자 id 를 받지 않고 세션의 id 로만 저장
 * 경로를 만든다(`api/meals/photo`·`api/profile/avatar` 와 같은 판단). 저장 위치를 요청이
 * 정할 수 있으면 그 자체가 임의 파일 쓰기다.
 *
 * ⚠️ **시간이 걸린다.** 비전 호출 상한 120초 + 재시도 1회면 최악 240초다 — 화면은 진행
 * 상태와 취소를 보여 주고 **서버보다 짧게 끊지 마라**(Phase 5 에서 화면 60초 / 서버 180초
 * 불일치로 서버 안내가 사용자에게 도달하지 못한 적이 있다).
 *
 * ⛔ Claude CLI 인증이 만료되면 **503 + 재인증 안내 문구**가 나간다.
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw new InvalidInputError('사진 파일을 읽을 수 없습니다')
    }
    const file = form.get('file')
    // `instanceof File` 은 Node 20+ 전역 File 이다(runtime='nodejs').
    if (!(file instanceof File)) throw new InvalidInputError('file 필드에 사진을 담아 보내 주세요')

    const data = await readNutritionLabel(session.user.id, file)
    return ok(
      data,
      data.found
        ? '영양성분표를 읽었습니다 — 기준량과 값을 확인해 주세요'
        : '영양성분표를 읽지 못했습니다 — 기준량(100g당·1회 제공량 등)이 함께 보이게 다시 찍거나 직접 입력해 주세요',
    )
  } catch (e) {
    const { status, message } = analysisFailure(e, '영양성분표를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/nutrition/label] POST failed', e)
    return fail(status, message)
  }
}
