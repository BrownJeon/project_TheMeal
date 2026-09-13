/**
 * 분석 계열의 **오류 → HTTP 매핑**.
 *
 * 상태 코드 규약과 시간 예산은 `lib/recommend/http.ts` 가 **단일 출처**다 — 여기에 값을
 * 다시 적으면 한쪽만 고쳐져 화면의 재시도 판단이 갈라진다(그 파일 머리말의 실측표 참조).
 * 이 파일은 그 위에 **분석에서만 나는 실패 두 가지**를 얹는다.
 *
 * ── ① Claude CLI 인증 만료 (2026-09-13 Leader 실측) ─────────────────────────
 * `claudeCli.ts` 가 `ANTHROPIC_API_KEY` 를 일부러 지워 CLI 가 **구독 인증만** 쓰게 한다.
 * 즉 OAuth 세션이 유일한 인증 수단이고 **폴백이 없다.** 세션이 만료되면 CLI 가
 *
 *   `Failed to authenticate: OAuth session expired and could not be refreshed`
 *
 * 를 뱉고 종료하는데, 그대로 두면 `ClaudeCliExecError` 의 기본 문구인
 * *"AI 분석에 실패했습니다. 잠시 후 다시 시도해 주세요."* 가 나간다. 그러면 사용자는
 * **몇 번이고 다시 누른다** — 잠시 후 다시 시도해서 될 일이 아닌데도. 그래서 여기서
 * 알아보고 "관리자 재인증이 필요하다"고 분명히 말한다(상태도 502가 아니라 **503**:
 * 지금 재시도할 일이 아니라는 뜻).
 *
 * 문구를 `claudeCli.ts` 가 아니라 여기에 두는 이유: 그 파일은 이번 task 의 담당 범위 밖이고,
 * 매핑은 원래 이 계층의 일이다. → **Leader 보고 항목**(인제스트·바코드도 같은 실패를
 * 겪으므로 `claudeCli.ts` 에 올려 공용화하는 편이 낫다).
 *
 * ── ② 사진·검색이 "아무것도 못 찾음"으로 끝나는 경우 ─────────────────────────
 * 실패가 아니라 **결과**다. `AnalysisError` 로 상태와 문구를 함께 들고 다닌다.
 */
import { InvalidInputError } from '@/lib/dates'
import { DataPathError } from '@/lib/ai/visionClient'
import { recommendFailure } from '@/lib/recommend/http'

export { deadlineBudget, RECOMMEND_DEADLINE_MS as ANALYSIS_LLM_DEADLINE_MS } from '@/lib/recommend/http'

/** 사용자에게 보일 문구와 HTTP 상태를 함께 들고 있는 오류(`RecommendError` 와 같은 규약). */
export class AnalysisError extends Error {
  readonly status: number
  readonly userMessage: string

  constructor(status: number, userMessage: string, logMessage?: string) {
    super(logMessage ?? userMessage)
    this.name = 'AnalysisError'
    this.status = status
    this.userMessage = userMessage
  }
}

/**
 * Claude CLI 가 **인증 때문에** 죽었는가.
 *
 * stderr 원문으로 판정한다 — CLI 가 종료 코드로 인증 실패를 구분해 주지 않는다.
 * 문구가 바뀌면 이 검사는 조용히 빗나가고, 그때는 예전처럼 "잠시 후 다시 시도" 로
 * 돌아간다(더 나빠지지는 않는다). 그래서 패턴을 넓게 잡는다.
 */
const AUTH_PATTERNS = [
  /failed to authenticate/i,
  /oauth session expired/i,
  /session expired/i,
  /not authenticated/i,
  /please run\s+\/login/i,
  /invalid api key/i,
  /authentication_error/i,
]

export function isClaudeAuthExpired(e: unknown): boolean {
  // `cause` 사슬까지 훑는다 — 래핑된 오류의 원문이 거기 있는 경우가 있다. 깊이를 4로
  // 제한하는 이유는 순환 참조(자기 자신을 cause 로 가진 오류)에서 멈추지 않기 때문이다.
  let cursor: unknown = e
  for (let depth = 0; depth < 4; depth += 1) {
    if (!(cursor instanceof Error)) return false
    const text = cursor.message
    if (AUTH_PATTERNS.some((p) => p.test(text))) return true
    cursor = (cursor as { cause?: unknown }).cause
  }
  return false
}

/**
 * **인증 만료 안내 문구.** 화면은 이 문장을 그대로 띄우고 **재시도 버튼을 걸지 않는다.**
 * 사용자가 고칠 수 있는 일이 아니므로 무엇이 막혔는지와 누가 고쳐야 하는지를 적는다.
 */
export const CLAUDE_AUTH_EXPIRED_MESSAGE =
  'AI 이미지·웹검색 도구의 로그인이 만료돼 지금은 쓸 수 없습니다. 관리자 재인증이 필요합니다 — 그동안 영양값은 직접 입력해 주세요.'

/** 어떤 오류든 `{status, message}` 로. **원문은 내보내지 않는다**(라우트가 따로 로그에 남긴다). */
export function analysisFailure(e: unknown, fallback: string): { status: number; message: string } {
  if (e instanceof AnalysisError) return { status: e.status, message: e.userMessage }
  if (isClaudeAuthExpired(e)) return { status: 503, message: CLAUDE_AUTH_EXPIRED_MESSAGE }
  if (e instanceof InvalidInputError) return { status: 400, message: e.message }
  // 경로 오류는 우리 쪽 버그이거나 조작 시도다 — 어느 쪽이든 사용자에게는 400 이 맞다
  // (500 으로 주면 화면이 "서버 장애"로 안내하고, 사용자는 다른 사진으로 시도하지 않는다).
  if (e instanceof DataPathError) return { status: 400, message: e.userMessage }
  return recommendFailure(e, fallback)
}
