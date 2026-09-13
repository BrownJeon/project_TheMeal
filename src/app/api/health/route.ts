import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 의존성별 상태를 **개별적으로** 보고한다 — 하나가 미설정이어도 부팅은 되고,
 * 무엇이 빠졌는지 한눈에 보이게 한다(Phase 0 완료 기준).
 * 값 자체(비밀키·토큰)는 절대 응답에 싣지 않고 설정 여부만 노출한다.
 */
export async function GET() {
  const checks: Record<string, { ok: boolean; detail?: string }> = {}

  checks.env_database = { ok: Boolean(process.env.DATABASE_URL) }
  checks.env_jwt = { ok: Boolean(process.env.JWT_SECRET) }
  checks.env_google_oauth = {
    ok: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  }
  checks.env_ai_api = { ok: Boolean(process.env.AI_API_BASE && process.env.AI_API_KEY) }
  // 경로 자체는 싣지 않는다 — 이 엔드포인트는 인증이 없어 서버 디렉토리 구조를 흘리면
  // 경로 기반 공격의 사전 정보가 된다(reviewer REV-001 Medium). 설정 여부만 노출한다.
  checks.env_data_root = { ok: Boolean(process.env.DATA_ROOT) }

  const degraded = Object.entries(checks)
    .filter(([, v]) => !v.ok)
    .map(([k]) => k)

  return NextResponse.json(
    {
      success: true,
      data: {
        app: 'themeal',
        status: degraded.length === 0 ? 'ok' : 'degraded',
        degraded,
        checks,
        now: new Date().toISOString(),
      },
      message: null,
    },
    { status: 200 },
  )
}
