/**
 * 레시피 API 호출을 모아 둔 곳 — **목록·상세·홈 레일이 같은 함수를 쓴다.**
 *
 * 화면마다 `fetch('/api/recipes?...')` 를 조립하면 정렬 기본값이나 파라미터 이름이
 * 조용히 갈라지고, 그러면 홈 레일과 목록이 다른 레시피를 보여준다(설계안 §7-1(2) 가
 * 데모 v13 에서 실제로 겪은 실패).
 */
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  apiUpload,
  type ApiOptions,
} from '@/components/common/api'
import type { RecipeSort } from '@/lib/recipes/taxonomy'
import type {
  BarcodeRegisterInput,
  RecipeDetailDto,
  RecipeInput,
  RecipeListDto,
  RecipeMutationDto,
  RecipePatch,
} from '@/types/api'

/**
 * 레시피 엔드포인트는 **전부 `{ recipe }` 봉투**로 통일돼 있다(GET 포함 — Leader 가 통합
 * 시점에 GET 만 bare DTO 이던 것을 맞췄다). 봉투를 푸는 곳을 하나로 두어 호출부가 모양을
 * 기억하지 않게 한다(Phase 1 에서 화면이 bare DTO 를 가정했다가 세 곳이 어긋났다).
 *
 * 옛 bare 응답도 그대로 받아 넘기는 것은 **의도된 관용**이다 — 배포 중 새 화면이 옛 서버를
 * 만나는 순간이 있고, 그때 상세가 통째로 안 뜨는 것보다 낫다.
 */
function unwrapRecipe(payload: RecipeMutationDto | RecipeDetailDto): RecipeDetailDto {
  if (payload && typeof payload === 'object' && 'recipe' in payload) {
    return (payload as RecipeMutationDto).recipe
  }
  return payload as RecipeDetailDto
}

type RecipeEnvelope = RecipeMutationDto | RecipeDetailDto

/** 수정 시트가 보내는 몸통. 별점·즐겨찾기는 **전용 경로**를 쓴다(아래). */
export type { RecipePatch }

/**
 * 목록 쿼리.
 *
 * 필터 칩의 조건(`chip`)은 `taxonomy.RECIPE_FILTER_CHIPS` 가 주는 **쿼리 그대로** 싣는다.
 * 화면이 `minRating`·`hasVideo` 같은 이름을 다시 적으면 칩 정의와 갈라져 "눌러도 아무
 * 일이 없는 칩"이 생긴다(설계안 §7-1(4)).
 */
export interface RecipeListParams {
  q?: string
  sort?: RecipeSort
  limit?: number
  cursor?: string | null
  chip?: Readonly<Record<string, string>>
}

export function recipeListPath(params: RecipeListParams): string {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(params.chip ?? {})) {
    if (value !== '') p.set(key, value)
  }
  const q = params.q?.trim()
  if (q) p.set('q', q)
  if (params.sort) p.set('sort', params.sort)
  if (params.limit != null) p.set('limit', String(params.limit))
  if (params.cursor) p.set('cursor', params.cursor)
  const qs = p.toString()
  return qs ? `/api/recipes?${qs}` : '/api/recipes'
}

export const fetchRecipes = (params: RecipeListParams) =>
  apiGet<RecipeListDto>(recipeListPath(params))

export const fetchRecipe = async (id: string): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiGet<RecipeEnvelope>(`/api/recipes/${encodeURIComponent(id)}`))

export const createRecipe = async (input: RecipeInput): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiPost<RecipeEnvelope>('/api/recipes', input))

/**
 * 바코드 등록은 **`POST /api/recipes` 가 아니다**. 그 경로는 `sourceType` 을 `MANUAL` 로
 * 고정하므로(클라이언트가 정하면 직접 쓴 레시피에 'Instagram' 배지가 붙는다), 바코드로
 * 넣으면 출처가 `직접 입력` 으로 남고 §7-1(4) 의 바코드 AI 배지가 도달하지 못한다.
 */
export const registerBarcodeRecipe = async (input: BarcodeRegisterInput): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiPost<RecipeEnvelope>('/api/barcode/register', input))

export const updateRecipe = async (id: string, patch: RecipePatch): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiPatch<RecipeEnvelope>(`/api/recipes/${encodeURIComponent(id)}`, patch))

/**
 * 별점 — `PUT /api/recipes/:id/rating` 이 정식 경로다(설계안 §10). `null` 은 '지우기'.
 * 서버가 `ratedAt` 을 함께 갱신하고 상세를 돌려주므로 화면은 그 값으로 다시 그린다.
 */
export const setRecipeRating = async (id: string, rating: number | null): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiPut<RecipeEnvelope>(`/api/recipes/${encodeURIComponent(id)}/rating`, { rating }))

/** 즐겨찾기 — `PUT /api/recipes/:id/favorite`. */
export const setRecipeFavorite = async (id: string, favorite: boolean): Promise<RecipeDetailDto> =>
  unwrapRecipe(
    await apiPut<RecipeEnvelope>(`/api/recipes/${encodeURIComponent(id)}/favorite`, { favorite }),
  )

/** 응답(`{ id }`)은 쓰지 않는다 — 지운 뒤에는 목록으로 돌아가 다시 받는 쪽이 항상 맞다. */
export const deleteRecipe = (id: string) =>
  apiDelete<{ id: string }>(`/api/recipes/${encodeURIComponent(id)}`)

// ── 사진·영상 (task-014) ───────────────────────────────────────────────────
//
// **`POST /api/recipes` 는 JSON 전용이다.** 한 라우트에서 JSON 과 multipart 를 갈라 받으면
// 오류 처리·검증이 두 갈래로 나뉘므로, 계약은 **레시피를 먼저 만들고 그 id 에 붙이는** 쪽을
// 택했다. 그래서 등록 흐름은 `createRecipe` → `uploadRecipePhoto` → `uploadRecipeVideo` 다.
//
// 넷 다 응답이 `{ recipe }`(`RecipeMutationDto`) 라 **상세를 다시 조회하지 않는다** —
// 함께 오는 `updatedAt` 으로 곧바로 `recipeThumbUrl(id, updatedAt)` 을 만들 수 있다.

const mediaPath = (id: string, kind: 'photo' | 'video'): string =>
  `/api/recipes/${encodeURIComponent(id)}/${kind}`

function fileForm(file: File): FormData {
  const form = new FormData()
  // 필드 이름은 계약(`RECIPE_MEDIA_FIELD`)이 정한 `file` 이다.
  form.append('file', file)
  return form
}

export const uploadRecipePhoto = async (
  id: string,
  file: File,
  opts?: ApiOptions,
): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiUpload<RecipeEnvelope>(mediaPath(id, 'photo'), fileForm(file), 'POST', opts))

export const uploadRecipeVideo = async (
  id: string,
  file: File,
  opts?: ApiOptions,
): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiUpload<RecipeEnvelope>(mediaPath(id, 'video'), fileForm(file), 'POST', opts))

export const deleteRecipePhoto = async (id: string): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiDelete<RecipeEnvelope>(mediaPath(id, 'photo')))

export const deleteRecipeVideo = async (id: string): Promise<RecipeDetailDto> =>
  unwrapRecipe(await apiDelete<RecipeEnvelope>(mediaPath(id, 'video')))
