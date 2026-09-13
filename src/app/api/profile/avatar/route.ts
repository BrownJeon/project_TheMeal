/**
 * 프로필 사진 (피드백 3-3).
 *
 *   GET    — 저장된 사진을 내보낸다(없으면 404)
 *   POST   — `multipart/form-data` 의 `file` 을 저장한다
 *   DELETE — 지운다(없어도 200)
 *
 * **소유자 검사는 경로가 한다** — 세션의 userId 로만 파일 경로를 만들고, 요청에서 사용자
 * id 를 받지 않는다. `DATA_ROOT` 를 정적 서빙하지 않는 이유는 바로 옆 `cookies/` 에 남의
 * Instagram 로그인 자격이 있기 때문이다(`lib/storage/avatar.ts` 머리말).
 *
 * ⚠️ 응답 타입(`{ avatar: { present, updatedAt } }`)이 계약(`src/types/api.ts`)에 아직 없다
 * — Leader 소유 파일이라 여기와 `lib/storage/avatar.ts` 에 두고 보고한다. `ProfileDto` 에
 * 사진 필드가 없어 화면은 **`<img>` 가 뜨는지로** 유무를 판단한다(없으면 이니셜 폴백).
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { serveStoredFile } from '@/lib/storage/serveFile'
import { deleteAvatar, readAvatarPath, readAvatarState, saveAvatar } from '@/lib/storage/avatar'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const stored = await readAvatarPath(session.user.id)
    const res = serveStoredFile(stored, request.headers.get('range'))
    if (!res) return fail(404, '프로필 사진이 없습니다')

    // `serveStoredFile` 은 한 시간 캐시를 건다(영상·썸네일은 내용이 안 바뀐다). 프로필
    // 사진은 **같은 주소로 내용이 바뀌므로** 매번 확인하게 한다 — 안 그러면 사진을 바꾸고도
    // 한 시간 동안 옛 사진이 보인다.
    const headers = new Headers(res.headers)
    headers.set('Cache-Control', 'private, no-cache')
    return new Response(res.body, { status: res.status, headers })
  } catch (e) {
    console.error('[api/profile/avatar] GET failed', e)
    return fail(500, '프로필 사진을 불러오지 못했습니다')
  }
}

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

    const avatar = await saveAvatar(session.user.id, file)
    return ok({ avatar }, '프로필 사진을 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/profile/avatar] POST failed', e)
    return fail(500, '프로필 사진을 저장하지 못했습니다')
  }
}

export async function DELETE() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    await deleteAvatar(session.user.id)
    return ok({ avatar: await readAvatarState(session.user.id) }, '프로필 사진을 지웠습니다')
  } catch (e) {
    console.error('[api/profile/avatar] DELETE failed', e)
    return fail(500, '프로필 사진을 지우지 못했습니다')
  }
}
