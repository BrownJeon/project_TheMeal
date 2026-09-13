/**
 * 동기 추천 경로의 **요청 수명 관리** — 시간 예산과 오류→HTTP 매핑.
 *
 * 두 가지가 한 파일에 있는 이유: 둘 다 "이 요청이 사용자에게 어떻게 끝나는가"를 정하고,
 * 라우트 6개와 서비스 4개가 **같은 답**을 써야 하기 때문이다. 라우트마다 상태 코드를 손으로
 * 고르면 어떤 화면은 재시도하고 어떤 화면은 포기하는 상태가 된다.
 *
 * ── 왜 150초인가 — **재서 정했다** ──────────────────────────────────────────
 * 처음 값은 55초였고 근거는 *"사용자가 손에 든 화면에서 1분을 넘기면 그건 실패다"* 였다.
 * UX 판단으로는 옳지만 **모델을 재 보지 않고 정한 값**이었다. 설계안 §8 의 `추천 카드
 * 10~40초` 추정도 마찬가지였다. 실측(qwen2.5:14b-instruct, 2026-09-12):
 *
 * | 요청 | 실제 | 55초 상한에서 |
 * |------|------|--------------|
 * | 오늘뭐먹지 3장(기본값) | 43.5초 | 겨우 통과 |
 * | 오늘뭐먹지 7장 | 89.9초 | **504** |
 * | 오늘뭐먹지 12장(상한) | 139.6초 | **504** |
 * | 냉장고 털기(8장 요청) | 71.2초 | **504** |
 * | 계획표 14일×4끼니 | 88.5초 | **504** |
 *
 * 즉 55초로는 **기본값 말고는 전부 실패**한다 — 기능이 통째로 고장 난 것처럼 보인다.
 * nginx `proxy_read_timeout` 은 이 vhost 에서 이미 600초라 인프라 변경도 필요 없다.
 *
 * ── 그리고 180초인 진짜 이유: **모델 콜드 스타트** ──────────────────────────
 * 150초로 올린 뒤에도 냉장고 털기가 504 로 죽었다. 같은 요청이 71초에 되던 것이라
 * "게이트웨이 대기열 편차"로 의심했는데, **가장 짧은 프롬프트로 재 보고 답이 나왔다**:
 *
 *   `1+1은?` (응답 토큰 **2개**) → **147.7초**
 *   곧바로 같은 요청 한 번 더      → **0.18초**
 *
 * 즉 느린 것은 생성이 아니라 **14B 모델을 메모리에 올리는 시간**이다. Ollama 가 유휴 상태에서
 * 모델을 내리므로 **한동안 안 쓰다가 처음 부르는 사람이 그 값을 전부 뒤집어쓴다.**
 * 예열된 뒤 같은 냉장고 털기를 다시 재니 **28.6초**였다(카드 2장·부족 0·dropped 0).
 *
 * 그래서 180초는 "생성이 3분 걸린다"는 뜻이 아니라 **콜드 스타트 한 번을 삼킬 수 있는 값**이다.
 * 평소(예열 상태)는 20~90초다. 화면은 `/api/recommend/warmup` 으로 **조건을 고르는 동안**
 * 미리 모델을 깨워 이 비용을 사용자 대기시간 밖으로 밀어낸다.
 *
 * > 근본 해결은 우리 쪽이 아니다 — home-m4-api(Ollama)의 `keep_alive` 를 늘려 모델을 내리지
 * > 않게 하는 것이다. 그 서버는 HOME-SERVER 소관이라 **사용자 조치가 필요**하다.
 * 그래서 화면은 경과 초와 **취소**를 반드시 보여 준다(없으면 멈춘 화면과 구분되지 않는다).
 * 12장처럼 극단적인 요청이 이마저 넘기면 `504` 와 함께 *"카드 수를 줄여 주세요"* 로 끝난다 —
 * 전형적인 사용은 되고 극단만 우아하게 실패한다.
 *
 * > 남은 숙제: 90초 스피너는 **고친 게 아니라 참을 만해진 것**이다. 제대로 된 답은
 * > ① 카드 목록(이름·메타)만 먼저 받고 조리순서는 상세를 열 때 채우거나, ② URL 인제스트처럼
 * > 백그라운드 잡 + 폴링으로 돌리는 것이다. 실사용 피드백 라운드에서 사용자에게 물을 것.
 */
import { InvalidInputError } from '@/lib/dates'
import { JsonSchemaError } from '@/lib/ai/schemaValidate'
import { LlmError, LlmTimeoutError, toUserMessage } from '@/lib/ai/llmClient'

/** 요청 하나에 허용하는 **전체** 시간(재시도 포함). 위 실측표 참조 — 추측값이 아니다. */
export const RECOMMEND_DEADLINE_MS = 180_000

/** 남은 예산이 이보다 적으면 사실상 실패다. 0 을 주면 `setTimeout` 이 즉시 발화한다. */
const MIN_ATTEMPT_MS = 2_000

/**
 * 시도마다 **남은** 예산을 준다.
 *
 * `runJsonAnalysis` 의 재시도(1회)는 원본보다 큰 프롬프트를 보내므로, 시도별로 상한을 따로
 * 주면 최악의 경우 예산이 **두 배**가 되고 사용자는 우리 안내 대신 nginx 504 를 본다.
 * 전체 데드라인이 사용자와의 약속이고, 재시도는 그 **안에서** 하는 것이다.
 */
export function deadlineBudget(startedAt: number = Date.now()): () => number {
  return () => Math.max(MIN_ATTEMPT_MS, RECOMMEND_DEADLINE_MS - (Date.now() - startedAt))
}

/**
 * 사용자에게 보일 문구와 HTTP 상태를 함께 들고 있는 오류.
 * (`IngestError`·`LlmError` 처럼 **로그 원문과 화면 문구를 분리**하는 같은 규약이다.)
 */
export class RecommendError extends Error {
  readonly status: number
  readonly userMessage: string

  constructor(status: number, userMessage: string, logMessage?: string) {
    super(logMessage ?? userMessage)
    this.name = 'RecommendError'
    this.status = status
    this.userMessage = userMessage
  }
}

/**
 * 어떤 오류든 `{status, message}` 로.
 *
 * **원문은 절대 내보내지 않는다** — 내부 주소·스택·게이트웨이 응답이 사용자에게 새고,
 * 사용자는 어차피 못 읽는다(원문은 라우트가 `console.error` 로 따로 남긴다).
 *
 * 상태 코드 규약(화면이 재시도 여부를 판단하는 근거):
 *  - 400 입력이 잘못됐다(고쳐서 다시 보내야 한다)
 *  - 404 대상을 못 찾았다(남의 것도 여기로 수렴한다 — 존재 여부를 흘리지 않는다)
 *  - 502 AI 게이트웨이·외부 도구가 실패했다(그대로 재시도할 만하다)
 *  - 504 우리 시간 예산을 넘겼다(조건을 좁혀 다시 시도해야 한다)
 */
export function recommendFailure(e: unknown, fallback: string): { status: number; message: string } {
  if (e instanceof RecommendError) return { status: e.status, message: e.userMessage }
  if (e instanceof InvalidInputError) return { status: 400, message: e.message }
  if (e instanceof LlmTimeoutError) {
    return {
      status: 504,
      message: '시간이 너무 오래 걸려 중단했습니다. 조건을 좁히거나 카드 수를 줄여 다시 시도해 주세요.',
    }
  }
  if (e instanceof JsonSchemaError || e instanceof LlmError) {
    return { status: 502, message: toUserMessage(e, fallback) }
  }
  return { status: 500, message: fallback }
}
