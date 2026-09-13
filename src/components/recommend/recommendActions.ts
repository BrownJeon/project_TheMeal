/**
 * 추천 API 호출을 모아 둔 곳 — **세 화면이 같은 함수를 쓴다**(레시피·냉장고 쪽과 같은 관용구).
 *
 * ── 추천은 **동기 호출**이다(Leader 판단 ①) ────────────────────────────────
 * 잡이 아니라 한 번의 POST 이고 **서버 상한이 180초**다(`lib/recommend/http.ts` 의 실측표).
 * 그래서 이 모듈은 API 래퍼와 함께 **취소·마감시한 장치**를 준다 — 취소 버튼과 abort 가
 * 없으면 사용자는 화면을 떠나는 수밖에 없다(가이드 §6-12).
 *
 * ⚠️ `src/lib/recommend/**` 는 서버 전용이다(`PrismaClient` 가 딸려 온다). 여기서는
 * `@/types/api` 의 DTO 타입만 import 한다.
 */
import { apiGet, apiPost, type ApiOptions } from '@/components/common/api'
import { fetchRecipes } from '@/components/recipes/recipeActions'
import type {
  MealPlanBulkDto,
  MealPlanBulkInput,
  RecipeMutationDto,
  RecommendCardDto,
  RecommendCardsDto,
  RecommendFridgeDto,
  RecommendPlanDto,
  RecommendPlanInput,
  RecommendTodayInput,
  TargetDto,
} from '@/types/api'

/**
 * 서버 예산보다 **조금 길게** 잡는다 — 서버가 먼저 504 로 *이유*를 말할 기회를 준다.
 * 클라이언트가 먼저 끊으면 사용자는 우리가 준비한 안내 대신 밋밋한 취소 화면을 본다.
 *
 * ⚠️ 이 값은 `RECOMMEND_DEADLINE_MS`(서버, 180초)를 **따라다녀야 한다.** 서버 예산이 55초
 * 이던 시절의 60초가 그대로 남아 있었는데, 그 조합이면 카드 7장(실측 90초)·계획표
 * 14일(88.5초)이 **매번 클라이언트에서 먼저 끊긴다** — 서버는 정상인데 화면만 실패한다.
 * 서버 값을 고치면 여기도 같이 고쳐라.
 */
export const RECOMMEND_TIMEOUT_MS = 195_000

export const TIMEOUT_MESSAGE =
  '시간이 너무 걸려 멈췄어요. 조건을 좁히거나 카드 장수를 줄여 보세요.'

export interface Deadline {
  signal: AbortSignal
  /** 사용자가 누른 취소. `timedOut()` 은 계속 false 라 오류 문구를 띄우지 않는다. */
  cancel: () => void
  timedOut: () => boolean
  /** 성공·실패와 무관하게 반드시 부른다 — 타이머가 남으면 다음 호출을 끊는다. */
  dispose: () => void
}

/**
 * 취소와 시간 초과를 **구분할 수 있게** 묶은 AbortController.
 *
 * 둘 다 `AbortError` 로 도착하므로 플래그 없이는 "사용자가 취소했다"와 "시간이 다 됐다"를
 * 나눌 수 없다 — 앞은 조용히 폼으로 돌아가야 하고 뒤는 이유를 말해야 한다.
 */
export function startDeadline(ms: number = RECOMMEND_TIMEOUT_MS): Deadline {
  const controller = new AbortController()
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    controller.abort()
  }, ms)
  return {
    signal: controller.signal,
    cancel: () => controller.abort(),
    timedOut: () => expired,
    dispose: () => clearTimeout(timer),
  }
}

// ── 추천 3종 (전부 POST — 외부 LLM 을 실행하므로 프록시가 미리 가져가면 안 된다) ──

export const requestTodayCards = (input: RecommendTodayInput, opts?: ApiOptions) =>
  apiPost<RecommendCardsDto>('/api/recommend/today', input, opts)

export const requestFridgeCards = (itemIds: readonly string[], opts?: ApiOptions) =>
  apiPost<RecommendFridgeDto>('/api/recommend/fridge', { itemIds: [...itemIds] }, opts)

export const requestPlanDraft = (input: RecommendPlanInput, opts?: ApiOptions) =>
  apiPost<RecommendPlanDto>('/api/recommend/plan', input, opts)

/**
 * 카드 → 전체 레시피. 카드 DTO 를 **통째로** 보낸다(서버 인계 메모 7).
 * 응답의 `recipe.id` 로 상세 화면에 간다 — **달력 추가는 거기서** 한다(판단 ③).
 */
export const registerRecipeFromCard = (card: RecommendCardDto, opts?: ApiOptions) =>
  apiPost<RecipeMutationDto>('/api/recipes/from-card', { card }, opts)

/** 계획표 저장은 **한 번**이다. 셀마다 부르면 56 요청 + 반만 저장되는 실패가 남는다. */
export const savePlansBulk = (input: MealPlanBulkInput, opts?: ApiOptions) =>
  apiPost<MealPlanBulkDto>('/api/meals/plans/bulk', input, opts)

// ── 곁다리 조회 ──────────────────────────────────────────────────────────────

export const fetchTarget = (date: string, opts?: ApiOptions) =>
  apiGet<TargetDto>(`/api/profile/target?date=${encodeURIComponent(date)}`, opts)

/**
 * 허브의 즐겨찾기 배지 — 목록을 한 건만 받아 `total` 만 쓴다.
 * **실패하면 배지를 아예 그리지 않는다**(`0` 으로 표시하면 거짓말이다).
 */
export async function fetchFavoriteCount(): Promise<number> {
  const res = await fetchRecipes({ chip: { favorite: '1' }, limit: 1 })
  return res.total
}

// ── 모델 예열 ────────────────────────────────────────────────────────────────

/**
 * 조건을 고르는 동안 **미리 모델을 깨운다**(`POST /api/recommend/warmup`).
 *
 * 실측(2026-09-13): 한동안 쓰지 않으면 Ollama 가 14B 모델을 내려서, 그 뒤 **첫 요청 하나가
 * 147.7초**를 뒤집어쓴다(응답 토큰 2개짜리 프롬프트로 잰 값이다 — 생성이 아니라 **적재**가
 * 느린 것이다). 바로 다음 요청은 0.18초였다.
 *
 * 추천은 조건을 다 고르고 나서 부르는 기능이라, 그 고르는 20~60초가 마침 모델을 올리기에
 * 알맞은 창이다. 여기서 한 번 두드려 두면 사용자가 기다리는 시간 **밖으로** 밀어낼 수 있다.
 *
 * **실패를 무시하는 것이 의도다.** 예열은 부가 동작이고, 안 되면 그냥 원래대로 느릴 뿐이다.
 */
export function warmUpModel(): void {
  void apiPost('/api/recommend/warmup').catch(() => {
    // 조용히 버린다 — 진짜 요청이 실패하면 그때 제대로 말한다.
  })
}
