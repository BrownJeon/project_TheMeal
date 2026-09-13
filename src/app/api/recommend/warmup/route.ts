/**
 * `POST /api/recommend/warmup` — **모델을 미리 깨운다.**
 *
 * 왜 필요한가(실측 2026-09-13): home-m4-api 뒤의 Ollama 는 유휴 상태에서 14B 모델을 메모리에서
 * 내린다. 그래서 **한동안 아무도 안 쓴 뒤 처음 부르는 사람**이 모델 적재 비용을 전부 뒤집어쓴다.
 *
 *   `1+1은?` (응답 토큰 2개) → **147.7초**
 *   곧바로 한 번 더           → **0.18초**
 *
 * 추천은 조건을 고르고 나서 부르는 기능이다. 그 **고르는 시간**(나라·시간·난이도·칼로리·장수를
 * 누르는 20~60초)이 마침 모델을 올리기에 알맞은 창이다. 그래서 조건 화면이 열릴 때 이 라우트를
 * 한 번 두드려 두면, 사용자가 `추천 받기` 를 누를 즈음엔 모델이 이미 올라와 있다.
 *
 * ── 이 라우트가 **하지 않는 것** ────────────────────────────────────────────
 * - **기다리지 않는다.** 호출을 띄우고 곧바로 `202` 를 돌려준다. 예열은 성공해도 사용자에게
 *   보여 줄 것이 없고, 실패해도 사용자가 할 일이 없다(진짜 요청이 그때 제대로 실패한다).
 * - **실패를 전파하지 않는다.** 예열이 안 되면 그냥 원래대로 느릴 뿐이다. 부가 동작이 화면을
 *   빨간 오류로 덮으면 안 된다(장보기 대체 재료 제안과 같은 규약).
 * - **비용을 키우지 않는다.** 토큰 몇 개짜리 프롬프트다. 생성이 목적이 아니라 **적재**가 목적이다.
 *
 * > 이것은 우회로다. 근본 해결은 home-m4-api(Ollama)의 `keep_alive` 를 늘려 모델을 안 내리게
 * > 하는 것이고, 그 서버는 HOME-SERVER 소관이라 사용자 조치가 필요하다.
 */
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { chatMessages } from '@/lib/ai/llmClient'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** 적재만 시키면 되므로 생성은 최소로 — 답이 무엇이든 쓰지 않는다. */
const WARMUP_TIMEOUT_MS = 180_000

export async function POST() {
  // 로그인 검사는 남긴다 — 인증 없이 외부에서 이 주소를 두드려 게이트웨이를 돌릴 수 있으면
  // 그 자체가 비용이다(예열이 가벼운 것과 무관하게, 열린 문은 열린 문이다).
  const session = await auth()
  if (!session) {
    return NextResponse.json(
      { success: false, data: null, message: '로그인이 필요합니다' },
      { status: 401 },
    )
  }

  // **await 하지 않는다.** 응답은 즉시 나가고 적재는 뒤에서 계속된다.
  void chatMessages(
    [
      { role: 'system', content: '너는 간결한 조수다.' },
      { role: 'user', content: '준비됐으면 1만 출력하라.' },
    ],
    { timeoutMs: WARMUP_TIMEOUT_MS },
  ).catch(() => {
    // 조용히 버린다 — 예열 실패는 사용자에게 알릴 일이 아니다. 진짜 요청이 대신 말한다.
  })

  return NextResponse.json(
    { success: true, data: { started: true }, message: null },
    { status: 202 },
  )
}
