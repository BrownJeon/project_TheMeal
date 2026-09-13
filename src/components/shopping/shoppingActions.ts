/**
 * 장보기 API 호출 — **목록·항목·완료가 같은 함수를 쓴다.**
 *
 * 목록 응답은 계약이 `ShoppingListsDto`(`{ items }`)로 못 박았다(Leader 2026-09-12 보강).
 *
 * ⚠️ **아직 계약에 없는 모양이 둘 남았다.** Leader 소유 파일이라 고치지 않고 여기서
 * 관용적으로 받아 둔다. 확정되면 `unwrapList` 를 지운다.
 *   ① `POST /api/shopping` 의 본문(레시피에서 만들 때 무엇을 보내는지)
 *   ② `GET /api/shopping/:id` 가 `{list}` 봉투인지 bare 인지
 * 레시피 쪽에서도 같은 일이 있었고(`recipeActions.unwrapRecipe`), 배포 중 새 화면이 옛
 * 서버를 만나는 순간에 화면이 통째로 안 뜨는 것보다 관용이 낫다는 결론이었다.
 */
import { apiDelete, apiGet, apiPatch, apiPost } from '@/components/common/api'
import type { SubstituteSuggestionsDto } from '@/types/api'
import type {
  ShoppingCompleteDto,
  ShoppingItemInput,
  ShoppingItemPatch,
  ShoppingListDto,
  ShoppingListMutationDto,
  ShoppingListsDto,
} from '@/types/api'

type ListEnvelope = ShoppingListMutationDto | ShoppingListDto

function unwrapList(payload: ListEnvelope): ShoppingListDto {
  if (payload && typeof payload === 'object' && 'list' in payload) {
    return (payload as ShoppingListMutationDto).list
  }
  return payload as ShoppingListDto
}

/**
 * 레시피에서 장보기 목록 만들기 — **부족한 재료만 담기는 것은 서버가 판정한다.**
 * 화면이 `owned` 를 보고 골라 보내면, 보내는 사이 재고가 바뀌었을 때 이미 산 것이 또 담긴다.
 */
export interface ShoppingListCreateInput {
  recipeId?: string | null
  title?: string
}

export const createShoppingList = async (
  input: ShoppingListCreateInput,
): Promise<ShoppingListDto> => unwrapList(await apiPost<ListEnvelope>('/api/shopping', input))

export const fetchShoppingList = async (id: string): Promise<ShoppingListDto> =>
  unwrapList(await apiGet<ListEnvelope>(`/api/shopping/${encodeURIComponent(id)}`))

export const fetchShoppingLists = async (): Promise<ShoppingListDto[]> =>
  (await apiGet<ShoppingListsDto>('/api/shopping')).items

/**
 * 아직 완료하지 않은 장보기 하나 — 냉장고 앱바의 바로가기가 쓴다.
 *
 * 완료한 목록은 되돌리기 위해 다시 열 수 있지만(멱등), 바로가기는 **지금 사야 할 것**을
 * 가리켜야 하므로 `completedAt` 이 있는 것은 고르지 않는다. 없으면 `null` — 그때 바로가기는
 * 아예 그리지 않는다(빈 칩은 "0개 담김"으로 읽힌다).
 */
export const fetchOpenShoppingList = async (): Promise<ShoppingListDto | null> => {
  const lists = await fetchShoppingLists()
  return lists.find((l) => l.completedAt === null) ?? null
}

export const addShoppingItem = async (
  listId: string,
  input: ShoppingItemInput,
): Promise<ShoppingListDto> =>
  unwrapList(await apiPost<ListEnvelope>(`/api/shopping/${encodeURIComponent(listId)}/items`, input))

export const patchShoppingItem = async (
  listId: string,
  itemId: string,
  patch: ShoppingItemPatch,
): Promise<ShoppingListDto> =>
  unwrapList(
    await apiPatch<ListEnvelope>(
      `/api/shopping/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
      patch,
    ),
  )

export const deleteShoppingItem = async (
  listId: string,
  itemId: string,
): Promise<ShoppingListDto> =>
  unwrapList(
    await apiDelete<ListEnvelope>(
      `/api/shopping/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
    ),
  )

/**
 * **장보기 취소** — 목록을 지운다(피드백 2-1).
 *
 * 되돌릴 수 없다. 이미 완료 반영된 목록이면 서버가 **반영을 먼저 되돌린 뒤** 지운다 —
 * 그냥 지우면 재고만 남고 되돌릴 근거가 사라진다. `undone` 은 되돌린 항목 수다.
 */
export const deleteShoppingList = (listId: string) =>
  apiDelete<{ id: string; undone: number }>(`/api/shopping/${encodeURIComponent(listId)}`)

/**
 * 대체 재료 제안(피드백 2-4). **제안은 저장되지 않는다** — 사용자가 고른 순간에만
 * `patchShoppingItem(..., { substitute })` 로 저장된다.
 *
 * 캐시가 비어 있으면 서버가 LLM 을 부르므로 수 초~수십 초 걸릴 수 있다. 호출부는
 * **화면을 막지 말고** 결과가 오면 채워 넣는다. 실패해도 빈 목록이 온다.
 */
export const fetchSubstituteSuggestions = (listId: string) =>
  apiPost<SubstituteSuggestionsDto>(`/api/shopping/${encodeURIComponent(listId)}/substitutes`)

/**
 * 완료 — 체크된 항목을 재고에 반영한다.
 *
 * **두 번 눌러도 결과가 같다**(멱등). 체크를 모두 풀고 다시 완료하면 재고·단가가 장보기
 * 이전 값으로 돌아간다 — 서버가 "이전에 반영한 것"을 먼저 되돌린 뒤 지금 체크 상태로
 * 새로 반영하기 때문이다(계약 `ShoppingCompleteDto`).
 */
export const completeShopping = (listId: string) =>
  apiPost<ShoppingCompleteDto>(`/api/shopping/${encodeURIComponent(listId)}/complete`)
