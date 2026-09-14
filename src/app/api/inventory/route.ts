import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { readJsonObject } from '@/lib/recipes/dto'
import { createInventoryItem, listInventory, parseInventoryQuery } from '@/lib/inventory/items'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * GET /api/inventory — 재고 목록(`InventoryListDto`).
 *
 * **조회할 때 유통기한 자동 폐기(sweep)가 일어난다**(§7-3, 스케줄러 없는 지연 평가).
 * 그래서 응답이 `autoDiscarded` 로 "이번 조회에서 몇 건이 사라졌는지"를 함께 알려준다 —
 * 말없이 줄어들면 사용자는 재고가 왜 줄었는지 알 수 없다.
 *
 * 파라미터: `location`(FRIDGE|FREEZER|PANTRY|ALL, 기본 ALL) · `sort`(expiry|name|recent).
 * 탭 개수까지 그리려면 `location` 을 생략해 전량을 받는다.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const query = parseInventoryQuery(new URL(request.url).searchParams)
    return ok(await listInventory(session.user.id, query))
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory] GET failed', e)
    return fail(500, '재고를 불러오지 못했습니다')
  }
}

/**
 * POST /api/inventory — 재료 등록(`InventoryMutationDto`).
 *
 * **이름만 넣어도 저장된다**(§7-3 빠른 추가). 금액은 **총액**으로 받아 단가로 환산해
 * 저장한다 — 사용자는 영수증 총액을 알지 단가를 모른다.
 *
 * `nutrition`(task-015)은 **다섯 칸을 함께** 보낸다(`perUnit` 넷 + `basisAmount` +
 * `basisUnit` + `source`). 부분 입력은 **400** 이다 — 기준 없는 숫자는 어느 양 기준인지
 * 알 수 없어 곱할 근거가 없고, 그런 값이 저장되면 레시피 합산·분석·리포트까지 흘러간
 * 뒤에 되돌릴 수 없다(판단 ①). 값은 세 경로 중 하나에서 온다:
 *   · 이름 검색  `POST /api/nutrition/lookup` → `nutritionFromLookup`
 *   · 바코드     `POST /api/barcode/lookup`   → `nutritionFromBarcode`
 *   · 라벨 사진  `POST /api/nutrition/label`  → 응답의 `nutrition` 을 그대로
 */
export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)
    return ok(await createInventoryItem(session.user.id, body), '재료를 추가했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/inventory] POST failed', e)
    return fail(500, '재료를 추가하지 못했습니다')
  }
}
