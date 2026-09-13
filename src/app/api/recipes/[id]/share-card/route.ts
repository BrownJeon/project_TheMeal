/**
 * POST /api/recipes/:id/share-card — 공유 산출물 보관 + `SharePost` 기록(설계안 §10 · §7-1(6)).
 *
 * **`multipart/form-data` 하나로 두 갈래를 받는다**(Leader 판단 ③):
 *   IMAGE : `file`(PNG|JPEG) [+ `kind=IMAGE`] [+ `caption`]
 *   VIDEO : `kind=VIDEO` [+ `caption`]   ← **파일이 없다.** 영상은 이미 서버에 있으므로
 *           그 레시피의 `videoPath` 를 기록한다(새 미디어 파이프라인을 만들지 않는다).
 * 엔드포인트를 둘로 쪼개면 `SharePost` 기록 로직이 두 벌이 된다.
 *
 * 화면은 **공유가 끝난 뒤 백그라운드로** 이 라우트를 부른다(가이드 §7). 순서를 뒤집으면
 * 업로드 왕복이 사용자 제스처를 소진해 `navigator.share` 가 거절되고, 시트에서 취소했는데도
 * "내보냈다"는 기록이 남는다. 그래서 여기 실패는 **공유 자체의 실패가 아니다** — 화면은
 * 조용한 토스트로만 알린다.
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { DataPathError } from '@/lib/ai/visionClient'
import { createSharePost, findShareTarget, parseCaption, parseShareKind } from '@/lib/share/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    // **본문을 읽기 전에** 소유자부터 본다 — 남의 레시피 id 로 8MB 를 받아 메모리에 올린
    // 다음 404 를 낼 이유가 없다. (`createSharePost` 가 같은 검사를 다시 한다: 검사의
    // 단일 출처는 그쪽이고 여기는 버퍼링을 아끼는 선별기다.)
    if ((await findShareTarget(session.user.id, id)) === null) {
      return fail(404, '레시피를 찾을 수 없습니다')
    }

    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw new InvalidInputError('요청을 읽을 수 없습니다 — multipart/form-data 로 보내 주세요')
    }

    const fileField = form.get('file')
    // `instanceof File` 은 Node 20+ 전역 File 이다(runtime='nodejs'). 텍스트 필드가
    // `file` 이름으로 오면 파일이 아니라 문자열이 잡히므로 여기서 걸러야 한다.
    if (fileField !== null && !(fileField instanceof File)) {
      throw new InvalidInputError('file 필드에는 이미지 파일을 담아 주세요')
    }

    const post = await createSharePost(session.user.id, id, {
      kind: parseShareKind(form.get('kind')),
      caption: parseCaption(form.get('caption')),
      file: fileField,
    })
    // 위에서 걸렀지만, 그 사이 삭제됐을 수 있다(검사와 쓰기 사이의 틈). 404 로 끝낸다.
    if (post === null) return fail(404, '레시피를 찾을 수 없습니다')

    return ok(post, '공유 기록을 남겼습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    // 경로가 `DATA_ROOT` 밖으로 나갔다는 뜻이다 — 사용자에게는 원문 대신 준비된 문구만 준다.
    if (e instanceof DataPathError) return fail(400, e.userMessage)
    console.error('[api/recipes/:id/share-card] POST failed', e)
    return fail(500, '공유 기록을 남기지 못했습니다')
  }
}
