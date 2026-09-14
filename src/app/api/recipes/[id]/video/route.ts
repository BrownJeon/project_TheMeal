/**
 * 레시피 영상 (task-014).
 *
 *   POST   — `multipart/form-data` 의 `file` 을 저장하고 `videoPath` 를 갈아 끼운다
 *   DELETE — 지운다(없어도 200)
 *
 * 상한은 **URL 인제스트와 같은 `MAX_VIDEO_MB`·`MAX_VIDEO_SEC`** 다 — 같은 자리에 같은
 * 규약(`videoPath`)으로 쌓이는 파일이라 상한이 둘이면 어느 쪽이 맞는지 알 수 없다.
 * 화면은 이 숫자를 스스로 정하지 말고 **413 응답 문구를 그대로 보여 준다.**
 *
 * **남의 레시피는 404 다**(403 은 존재를 알려 준다).
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { DataPathError } from '@/lib/ai/visionClient'
import {
  clearRecipeVideo,
  declaredTooLarge,
  recipeVideoMaxBytes,
  setRecipeVideo,
} from '@/lib/recipes/media'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

const NOT_FOUND = '레시피를 찾을 수 없습니다'

export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  // **본문을 읽기 전에** 자른다. `formData()` 가 멀티파트를 먼저 버퍼링하므로 파싱 뒤에
  // 거절하면 상한을 넘는 바이트가 이미 다 메모리에 올라간 뒤다 — 영상은 그 크기가 크다.
  const maxBytes = recipeVideoMaxBytes()
  if (declaredTooLarge(request, maxBytes)) {
    return fail(413, `영상은 ${Math.round(maxBytes / (1024 * 1024))}MB 이하여야 합니다`)
  }

  try {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw new InvalidInputError('영상 파일을 읽을 수 없습니다')
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new InvalidInputError('file 필드에 영상을 담아 보내 주세요')

    const recipe = await setRecipeVideo(session.user.id, id, file)
    if (recipe === null) return fail(404, NOT_FOUND)
    return ok({ recipe }, '영상을 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    if (e instanceof DataPathError) return fail(400, e.userMessage)
    console.error('[api/recipes/:id/video] POST failed', e)
    return fail(500, '영상을 저장하지 못했습니다')
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const recipe = await clearRecipeVideo(session.user.id, id)
    if (recipe === null) return fail(404, NOT_FOUND)
    return ok({ recipe }, '영상을 지웠습니다')
  } catch (e) {
    console.error('[api/recipes/:id/video] DELETE failed', e)
    return fail(500, '영상을 지우지 못했습니다')
  }
}
