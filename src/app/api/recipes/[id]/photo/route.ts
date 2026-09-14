/**
 * 레시피 사진 (task-014).
 *
 *   POST   — `multipart/form-data` 의 `file` 을 저장하고 `thumbPath` 를 갈아 끼운다
 *   DELETE — 지운다(없어도 200 — 지우기는 몇 번 눌러도 같은 결과여야 한다)
 *
 * 둘 다 응답은 `{ recipe }`(`RecipeMutationDto`) 다 — 화면이 상세를 다시 조회하지 않아도
 * 되고, 함께 오는 `updatedAt` 으로 곧바로 `recipeThumbUrl(id, updatedAt)` 을 만들 수 있다
 * (주소가 그대로라 `?v=` 없이는 한 시간 동안 옛 사진이 보인다).
 *
 * **남의 레시피는 404 다** — 403 은 그 id 가 존재한다는 것을 알려 준다(다른 레시피
 * 엔드포인트와 같은 규칙). 소유자 조건은 서비스가 **쿼리 안에서** 본다.
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { DataPathError } from '@/lib/ai/visionClient'
import {
  RECIPE_PHOTO_MAX_BYTES,
  clearRecipePhoto,
  declaredTooLarge,
  setRecipePhoto,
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

  // **본문을 읽기 전에** 자른다 — `formData()` 가 멀티파트를 먼저 버퍼링하므로, 파싱 뒤에
  // 거절하면 상한을 넘는 바이트가 이미 메모리에 다 올라간 뒤다.
  if (declaredTooLarge(request, RECIPE_PHOTO_MAX_BYTES)) {
    return fail(413, `사진은 ${Math.round(RECIPE_PHOTO_MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
  }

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

    const recipe = await setRecipePhoto(session.user.id, id, file)
    if (recipe === null) return fail(404, NOT_FOUND)
    return ok({ recipe }, '사진을 저장했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    // 경로 검증 실패는 사용자 문구만 내보낸다(서버 경로가 응답에 실리지 않게).
    if (e instanceof DataPathError) return fail(400, e.userMessage)
    console.error('[api/recipes/:id/photo] POST failed', e)
    return fail(500, '사진을 저장하지 못했습니다')
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const recipe = await clearRecipePhoto(session.user.id, id)
    if (recipe === null) return fail(404, NOT_FOUND)
    return ok({ recipe }, '사진을 지웠습니다')
  } catch (e) {
    console.error('[api/recipes/:id/photo] DELETE failed', e)
    return fail(500, '사진을 지우지 못했습니다')
  }
}
