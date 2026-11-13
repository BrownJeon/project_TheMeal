import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { LlmError, toUserMessage } from '@/lib/ai/llmClient'
import { JsonSchemaError } from '@/lib/ai/schemaValidate'
import { readJsonObject } from '@/lib/recipes/dto'
import { requestRecipeAiEdit } from '@/lib/recipes/aiEditService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** 남의 레시피는 **404** 다 — 403 으로 답하면 "그 id 는 존재한다"가 드러난다. */
const NOT_FOUND = '레시피를 찾을 수 없습니다'

/**
 * POST /api/recipes/:id/ai-edit — 자연어 지시문 → **변경 연산 제안**(task-019).
 *
 * `{ instruction, correction?, previousOperations? }` → `{ operations, unresolved, preview }`.
 *
 * ## 🔴 아무것도 저장하지 않는다
 * 제안만 돌려준다. 저장은 사용자가 확인한 뒤 기존 `PATCH /api/recipes/:id`
 * (`applyIngredientNutrition: true`) **한 번**이다 — 새 쓰기 경로를 만들지 않는다.
 * 레시피에는 별점·즐겨찾기·장보기·달력 계획이 매달려 있어, 지시 한 문장의 오해로 재료가
 * 통째로 바뀌면 되돌릴 곳이 없다.
 *
 * ## GET 이 아니라 POST 인 이유
 * 캐시가 없고 **외부 LLM 을 실행한다**(비용·시간). 브라우저·프록시가 조용히 미리 가져가는
 * 경로에 두지 않는다(`shopping/:id/substitutes` 와 같은 판단).
 *
 * ## 상태코드
 * | 상황 | 코드 | 왜 |
 * |---|---|---|
 * | 비로그인 | 401 | |
 * | 남의 레시피·없는 레시피 | **404** | 403 이면 존재 여부가 드러난다 |
 * | 빈 지시문·500자 초과·형식 위반 | 400 | 사용자가 고칠 수 있는 입력 문제 |
 * | LLM JSON 계약 위반(재시도 1회 후) | **422** | 입력 문제가 아니다 — 다시 시도하면 될 수 있다 |
 * | LLM 혼잡·시간 초과·인증 | **503** | 서버 쪽 사정. 문구는 `toUserMessage` 가 만든다 |
 *
 * 422·503 을 500 으로 뭉치지 않는 이유: 화면이 **다시 시도** 버튼을 걸지 말지 가른다.
 */
export async function POST(request: Request, context: RouteContext) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const { id } = await context.params

  try {
    const body = await readJsonObject(request)
    const result = await requestRecipeAiEdit(session.user.id, id, body)
    if (result === null) return fail(404, NOT_FOUND)
    return ok(result)
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    if (e instanceof JsonSchemaError) {
      // 원문(모델이 실제로 뱉은 것)은 **서버 로그에만** 남긴다 — 화면에 내보내면 내부
      // 프롬프트 구조가 새고, 사용자가 읽을 수도 없다.
      console.error('[api/recipes/:id/ai-edit] LLM JSON 계약 위반', e.violations, e.raw.slice(0, 500))
      return fail(422, toUserMessage(e))
    }
    if (e instanceof LlmError) {
      console.error('[api/recipes/:id/ai-edit] LLM 호출 실패', e)
      return fail(503, toUserMessage(e))
    }
    console.error('[api/recipes/:id/ai-edit] POST failed', e)
    return fail(500, '바꿀 것을 찾지 못했습니다')
  }
}
