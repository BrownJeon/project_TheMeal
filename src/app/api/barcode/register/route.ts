/**
 * POST /api/barcode/register — 바코드 조회 결과를 레시피로 저장한다.
 *
 * **왜 `POST /api/recipes` 를 안 쓰나**: 그 경로는 `sourceType` 을 항상 `MANUAL` 로 고정한다
 * (클라이언트가 정하게 두면 직접 쓴 레시피에 'Instagram' 배지가 붙는다). 바코드는 출처가
 * 분명하므로 **서버가 `BARCODE` 로 정하는** 전용 경로를 둔다.
 *
 * 출처를 `summary` 본문에 문자열로 섞어 넣는 임시방편은 쓰지 않는다 — 검색·필터에서
 * 걸러낼 수 없고, 나중에 "바코드로 등록한 것만 보기"를 만들 수 없다.
 */
import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { normalizeBarcode } from '@/lib/ingest/barcode'
import { AI_FILLED_FIELDS, parseRecipeBody, readJsonObject, type AiFilledField } from '@/lib/recipes/dto'
import { createRecipeFromDraft } from '@/lib/recipes/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/** 클라이언트가 보낸 배지 목록을 **알려진 이름으로만** 좁힌다(모르는 이름은 버린다). */
/**
 * 이 바코드의 영양성분이 **제품 표기값**에서 왔는가. 조회(`POST /api/barcode/lookup`)가
 * 캐시에 남겨 둔 값을 본다 — 조회를 건너뛰고 직접 부른 요청이면 캐시가 없고, 그때는
 * 표기값이라고 말할 근거가 없으므로 `false` 다.
 */
async function hasLabelNutrition(barcode: string): Promise<boolean> {
  const row = await prisma.productBarcode.findUnique({
    where: { barcode },
    select: { notFound: true, calories: true },
  })
  return row !== null && !row.notFound && row.calories !== null
}

function readAiFilledInput(value: unknown): AiFilledField[] | undefined {
  if (!Array.isArray(value)) return undefined
  const known = new Set<string>(AI_FILLED_FIELDS)
  const out: AiFilledField[] = []
  for (const raw of value) {
    if (typeof raw === 'string' && known.has(raw) && !out.includes(raw as AiFilledField)) {
      out.push(raw as AiFilledField)
    }
  }
  return out
}

export async function POST(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    const body = await readJsonObject(request)

    // 바코드 자체는 저장하지 않지만(제품 캐시는 이미 서버에 있다) 형식은 검사한다 —
    // 스캔을 거치지 않은 임의 호출로 출처만 `BARCODE` 인 레시피가 생기는 것을 막는다.
    const barcode = normalizeBarcode(body.barcode)
    if (!barcode) return fail(400, '바코드가 올바르지 않습니다')

    const raw = body.recipe
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return fail(400, '레시피 정보가 없습니다')
    }
    const { scalars, ingredients } = parseRecipeBody(raw as Record<string, unknown>, 'create')
    if (!scalars.title) return fail(400, '제품명을 입력하세요')

    const recipe = await createRecipeFromDraft(session.user.id, {
      sourceType: 'BARCODE',
      // 바코드에는 열어 볼 원본 URL 이 없다. 제품 DB 링크를 넣고 싶어질 수 있지만,
      // 그건 출처(`source`)이지 이 레시피의 원본이 아니다.
      sourceUrl: null,
      platform: null,
      videoPath: null,
      thumbPath: null,
      title: scalars.title,
      servings: scalars.servings ?? null,
      cookTimeMin: scalars.cookTimeMin ?? null,
      difficulty: scalars.difficulty ?? null,
      cuisine: scalars.cuisine ?? null,
      method: scalars.method ?? null,
      tags: scalars.tags ?? [],
      calories: scalars.calories ?? null,
      carbG: scalars.carbG ?? null,
      proteinG: scalars.proteinG ?? null,
      fatG: scalars.fatG ?? null,
      summary: scalars.summary ?? null,
      steps: scalars.steps ?? [],
      ingredients: ingredients ?? [],
      aiFilled: readAiFilledInput(body.aiFilled),
      // **`nutritionEstimated` 는 클라이언트 말을 믿지 않는다.** 이 배지는 "이 숫자를
      // 얼마나 믿을 수 있나"를 뜻하는데, 그 판단 근거(제품 DB 에 표기값이 있었는가)는
      // 서버만 안다. 조회 캐시에 칼로리가 있으면 **표기값**이라 추정이 아니고, 없으면
      // 사용자가 손으로 채운 값이므로 추정으로 둔다.
      nutritionEstimated: !(await hasLabelNutrition(barcode)),
    })

    return ok({ recipe }, '레시피를 등록했습니다')
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/barcode/register] POST failed', e)
    return fail(500, '레시피를 등록하지 못했습니다')
  }
}
