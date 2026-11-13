'use client'

/**
 * AI 편집 API 호출(task-019).
 *
 * **쓰기 경로를 새로 만들지 않는다** — 적용·되돌리기는 둘 다 기존
 * `PATCH /api/recipes/:id` 다. 그래서 이 파일에 있는 새 엔드포인트는 제안 한 개뿐이다.
 */
import { ApiError, apiPatch, apiPost, type ApiOptions } from '@/components/common/api'
import type {
  RecipeAiEditDto,
  RecipeAiEditInput,
  RecipeDetailDto,
  RecipeMutationDto,
} from '@/types/api'

/**
 * 화면이 기다리는 상한.
 *
 * **서버보다 짧게 끊지 않는다.** 서버 상한은 프롬프트 길이에서 유도되고(동기 경로 천장
 * 570초) 계약 위반 시 **재시도 1회**가 더 붙는다. 화면이 먼저 끊으면 서버가 만든 안내
 * (`AI 응답이 시간 상한을 넘겨 중단됐습니다`)가 **사용자에게 도달하지 못한다** — Phase 5 에서
 * 화면 60초 / 서버 180초 불일치로 실제로 겪은 일이다.
 *
 * 그래서 발명값이 아니라 **실제 벽**을 쓴다: nginx `proxy_read_timeout`(600초). 그 너머는
 * 응답이 올 수 없으므로, 이 타이머는 "죽은 소켓이 화면을 영원히 붙잡는 것"만 막는다.
 * 사용자는 그 전에 **취소**로 언제든 빠져나온다.
 *
 * ⚠️ 숫자를 여기 적은 이유: 같은 값이 `lib/ai/llmClient.NGINX_PROXY_READ_TIMEOUT_MS` 에
 * 있지만 그 모듈은 `node:http` 를 쓰는 **서버 전용**이라 화면에서 import 하면 브라우저
 * 번들이 깨진다. 한쪽을 바꾸면 다른 쪽도 바꿔야 한다.
 */
export const AI_EDIT_CLIENT_TIMEOUT_MS = 600_000

/** 제안 요청. 보정도 **같은 엔드포인트**다(선택 필드 2개만 는다). */
export const requestAiEdit = (
  recipeId: string,
  input: RecipeAiEditInput,
  opts?: ApiOptions,
): Promise<RecipeAiEditDto> =>
  apiPost<RecipeAiEditDto>(`/api/recipes/${encodeURIComponent(recipeId)}/ai-edit`, input, opts)

/**
 * 적용·되돌리기 — **기존 PATCH 한 번**.
 *
 * 응답 봉투를 푸는 규칙은 `recipeActions.unwrapRecipe` 와 같다(그쪽은 모듈 안에 숨어 있어
 * 가져올 수 없다). 옛 bare 응답도 그대로 받는 **의도된 관용**까지 같게 둔다 — 배포 중 새
 * 화면이 옛 서버를 만나는 순간이 있고, 그때 적용이 통째로 실패하는 것보다 낫다.
 */
export const saveAiEdit = async (
  recipeId: string,
  body: Record<string, unknown>,
): Promise<RecipeDetailDto> => {
  const payload = await apiPatch<RecipeMutationDto | RecipeDetailDto>(
    `/api/recipes/${encodeURIComponent(recipeId)}`,
    body,
  )
  if (payload && typeof payload === 'object' && 'recipe' in payload) {
    return (payload as RecipeMutationDto).recipe
  }
  return payload as RecipeDetailDto
}

/**
 * 422 = **LLM JSON 계약 위반**. 입력 문제가 아니라 모델이 형식을 어긴 것이므로 **다시 시도
 * 버튼을 건다**(같은 입력으로 다시 부르면 될 수 있다).
 */
export const isContractError = (e: unknown): boolean => e instanceof ApiError && e.status === 422

/** 503 = AI 서버 혼잡·시간 초과. 역시 다시 시도할 가치가 있다. */
export const isAiUnavailable = (e: unknown): boolean => e instanceof ApiError && e.status === 503

/**
 * 400 = 지시문 문제. **다시 시도 버튼을 걸지 않는다** — 같은 입력으로 다시 눌러도 안 되는
 * 일이고, 재시도를 권하면 사용자는 몇 번이고 누른다(`isToolUnavailable` 과 같은 판단).
 */
export const isInputError = (e: unknown): boolean => e instanceof ApiError && e.status === 400
