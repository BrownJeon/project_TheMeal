import { NextResponse } from 'next/server'

import type { MealPhotoMode } from '@/types/api'
import { auth } from '@/lib/auth'
import { InvalidInputError } from '@/lib/dates'
import { analysisFailure } from '@/lib/analysis/http'
import { estimatePhoto, readOrderScreenshot } from '@/lib/analysis/photo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

/**
 * `mode` 필드 → 분석 모드. **없으면 `food`** — 기본 동작은 바뀌지 않는다(기존 화면은 이
 * 필드를 보내지 않는다).
 *
 * 모르는 값은 **400 으로 되받는다.** 조용히 `food` 로 접으면 화면은 주문내역을 읽어 달라고
 * 보냈는데 `PhotoEstimateDto`(모양이 다르다)가 돌아오고, 그 어긋남은 화면 쪽 파싱 오류로만
 * 드러나 원인을 한참 못 찾는다.
 */
function parseMode(raw: FormDataEntryValue | null): MealPhotoMode {
  if (raw === null) return 'food'
  if (typeof raw !== 'string') throw new InvalidInputError('mode 는 food 또는 order 여야 합니다')
  const value = raw.trim()
  if (value === '' || value === 'food') return 'food'
  if (value === 'order') return 'order'
  throw new InvalidInputError('mode 는 food 또는 order 여야 합니다')
}

/**
 * POST /api/meals/photo — `multipart/form-data` 의 `file` 을 저장하고 분석한다.
 *
 * **모드 두 가지** — 업로드·저장·소유자 검사·형식 판정은 **하나의 경로를 공유한다**
 * (`savePhoto`). 새 라우트를 만들지 않는 이유가 그것이다.
 *
 *   `mode` 없음 · `food` → `PhotoEstimateDto`        음식 사진에서 **양과 영양을 추정**(§7-5)
 *   `mode=order`         → `OrderScreenshotReadDto`  배달 주문내역에서 **메뉴명·수량만 읽음**(task-013)
 *
 * `order` 는 **칼로리를 묻지 않는다.** 주문내역에는 영양정보가 인쇄돼 있지 않으므로 물으면
 * 그건 읽기가 아니라 지어내기다 — 영양은 화면이 항목마다 `POST /api/nutrition/lookup`
 * (웹검색 · 출처가 붙는다)으로 따로 채운다. 그래서 `order` 응답에는 숫자가 `quantity` 뿐이다.
 *
 * **아직 `MealLog` 가 아니다.** 사진을 `users/<userId>/photos/` 에 저장하고 추정 결과만
 * 돌려준다 — 추정을 바로 기록으로 만들면 사용자가 항목을 고치기도 전에 달력에 남는다.
 * 기록이 되는 것은 사용자가 저장을 누를 때다.
 *
 * **소유자 검사는 경로가 한다** — 요청에서 사용자 id 를 받지 않고 세션의 id 로만 경로를
 * 만든다(`api/profile/avatar` 와 같은 판단). 저장 위치를 요청이 정할 수 있으면 그 자체가
 * 임의 파일 쓰기다.
 *
 * ⚠️ **시간이 걸린다.** 설계안 §8 은 `10~30초` 로 잡았지만 그런 추정이 Phase 5 에서 실제와
 * 크게 달랐다(추천 `10~40초` 추정 → 실제 43~140초). 서버 상한은 120초이고 재시도까지
 * 겹치면 최악 240초다 — 화면은 진행 상태와 취소를 보여 주고 **서버보다 짧게 끊지 마라.**
 *
 * ⛔ Claude CLI 인증이 만료되면 **503 + 재인증 안내 문구**가 나간다. 그때 사진 파일은
 * 지워지므로(참조할 수 없는 파일을 남기지 않는다) 사용자는 다시 찍어야 한다.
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
    const mode = parseMode(form.get('mode'))

    if (mode === 'order') {
      const data = await readOrderScreenshot(session.user.id, file)
      // **빈 결과는 실패가 아니다**(판단 ④) — 200 으로 주고 문구로만 알린다. 400/404 로 주면
      // 화면이 오류 배너를 띄우고, 사용자는 "앱이 고장났다"로 읽는다. 실제로는 직접 입력으로
      // 이어 가면 되는 정상 경로다.
      return ok(
        data,
        data.items.length === 0
          ? '주문내역에서 메뉴를 찾지 못했습니다 — 직접 입력해 주세요'
          // ⚠️ **화면이 실제로 하는 일과 맞춰 둔다**(Leader, 2026-09-13). 처음엔 *"이름을
          //    확인한 뒤 영양정보를 찾아 주세요"* 라고 시켰는데, 화면은 읽자마자 **알아서
          //    순차로 채운다.** 시키지도 않은 일을 시키는 문구는 사용자가 "내가 뭘 더
          //    해야 하나" 하고 멈추게 만든다 — 안내는 **다음에 일어날 일**을 말해야 한다.
          : '주문내역에서 메뉴를 읽었습니다 — 이어서 영양정보를 찾습니다',
      )
    }

    const data = await estimatePhoto(session.user.id, file)
    return ok(data, '사진에서 추정한 값입니다 — 항목과 양을 확인하고 고쳐 주세요')
  } catch (e) {
    const { status, message } = analysisFailure(e, '사진을 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    if (status >= 500) console.error('[api/meals/photo] POST failed', e)
    return fail(status, message)
  }
}
