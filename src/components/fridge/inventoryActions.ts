/**
 * 냉장고 API 호출을 모아 둔 곳 — **재고 목록·사용/폐기 시트·이력 화면이 같은 함수를 쓴다.**
 *
 * 화면마다 `fetch('/api/inventory?...')` 를 조립하면 파라미터 이름이 조용히 갈라지고,
 * 그러면 목록과 이력이 서로 다른 기간을 보여준다(레시피 쪽에서 이미 겪은 실패 —
 * `recipeActions.ts` 첫 주석).
 *
 * **변경 응답은 목록을 통째로 준다**(`InventoryMutationDto`, 계약 §냉장고 재고).
 * 호출부는 그 `items` 로 전량 다시 그린다 — 바뀐 행만 갈아 끼우면 되돌리는 경로가 빠진다
 * ([[derived-state-not-incremental]]).
 */
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload, type ApiOptions } from '@/components/common/api'
import type {
  ConsumeInput,
  DiscardInput,
  HistoryDto,
  HistoryFilter,
  HistoryPeriod,
  InventoryInput,
  InventoryListDto,
  InventoryMutationDto,
  InventoryPatch,
  InventorySort,
  NutritionLabelReadDto,
  RecipeCostDto,
  RevertInput,
} from '@/types/api'

/**
 * 레시피 재료 총액(`GET /api/recipes/:id/cost`, 설계안 §10).
 *
 * **주소는 레시피 쪽이지만 값은 재고에서 나온다** — Σ(재고 단가 × 레시피 사용량). 재고가
 * 바뀌면(장보기·추가·사용·폐기) 총액도 같은 경로로 다시 계산되는 파생값이라, 레시피
 * 호출 모음이 아니라 여기에 둔다.
 */
export const fetchRecipeCost = (recipeId: string) =>
  apiGet<RecipeCostDto>(`/api/recipes/${encodeURIComponent(recipeId)}/cost`)

/**
 * 목록 조회는 **항상 `location=ALL`** 이다.
 *
 * ① 탭(냉장·냉동·상온)에 각 칸의 개수를 띄우려면 세 칸을 다 알아야 한다.
 * ② 변경 응답(`InventoryMutationDto.items`)에는 위치·정렬 조건이 없다 — 서버는 사용자가
 *    어느 탭을 보고 있는지 모른다. 조회만 걸러 오면 사용·폐기 직후 목록이 전체로 바뀐다.
 * 그래서 **거르고 정렬하는 일은 화면이 한 번에** 맡는다(`fridgeView.sortItems`).
 */
export function inventoryPath(sort: InventorySort): string {
  const p = new URLSearchParams({ location: 'ALL', sort })
  return `/api/inventory?${p.toString()}`
}

export const fetchInventory = (sort: InventorySort) =>
  apiGet<InventoryListDto>(inventoryPath(sort))

export const createInventoryItem = (input: InventoryInput) =>
  apiPost<InventoryMutationDto>('/api/inventory', input)

export const updateInventoryItem = (id: string, patch: InventoryPatch) =>
  apiPatch<InventoryMutationDto>(`/api/inventory/${encodeURIComponent(id)}`, patch)

/**
 * **폐기와 다르다.** 삭제는 원장에 아무 흔적도 남기지 않는다 — 잘못 등록한 줄을 지우는
 * 용도다. 이것을 폐기로 대신하면 폐기율이 오염돼 "얼마나 버렸나"를 못 읽는다.
 */
export const deleteInventoryItem = (id: string) =>
  apiDelete<InventoryMutationDto>(`/api/inventory/${encodeURIComponent(id)}`)

/** 수량을 비우면 서버가 전량으로 본다(계약 `ConsumeInput`). */
export const consumeInventoryItem = (id: string, input: ConsumeInput) =>
  apiPost<InventoryMutationDto>(`/api/inventory/${encodeURIComponent(id)}/consume`, input)

export const discardInventoryItem = (id: string, input: DiscardInput) =>
  apiPost<InventoryMutationDto>(`/api/inventory/${encodeURIComponent(id)}/discard`, input)

export function historyPath(period: HistoryPeriod, filter: HistoryFilter): string {
  const p = new URLSearchParams({ period, filter })
  return `/api/inventory/events?${p.toString()}`
}

export const fetchHistory = (period: HistoryPeriod, filter: HistoryFilter) =>
  apiGet<HistoryDto>(historyPath(period, filter))

/**
 * 폐기 되돌리기 — **새 유통기한은 생략할 수 없다**(계약 `RevertInput`). 과거 기한 그대로
 * 되살리면 다음 조회의 sweep 에서 또 폐기돼 무한 반복이 된다.
 *
 * 응답은 재고 쪽 변경이므로 `InventoryMutationDto` 로 받는다. 이력 목록은 이 응답에
 * 없으므로 **호출부가 이어서 `fetchHistory` 를 다시 부른다** — 되돌린 행에 `되돌림`
 * 배지가 붙고 폐기율이 다시 계산돼야 하는데, 그 값은 서버만 안다.
 */
export const revertDiscard = (eventId: string, input: RevertInput) =>
  apiPost<InventoryMutationDto>(
    `/api/inventory/events/${encodeURIComponent(eventId)}/revert`,
    input,
  )

// ── 영양성분표 사진 읽기 (task-015) ──────────────────────────────────────
//
// **URL 입력은 만들지 않는다** — Leader 실측으로 막혔다(쿠팡·SSG 403, 컬리는 200 이지만
// HTML 에 영양정보가 0건인 클라이언트 렌더링). 대신 **인쇄된 글자를 읽는다**.
//
// 이름으로 찾는 길(`POST /api/nutrition/lookup`)은 공용 부품이 이미 갖고 있다
// (`components/common/nutritionActions.ts` · `NutritionSearchButton`). 여기 있는 것은
// 라벨 사진 쪽 한 갈래뿐이다.

/**
 * 서버 `PHOTO_MAX_BYTES`(`lib/analysis/photo.ts`)와 같은 값 — 라벨 사진도 같은 `savePhoto`
 * 경로를 탄다. 큰 파일을 올리다 실패하는 왕복을 화면에서 먼저 끊는다.
 */
export const NUTRITION_LABEL_MAX_BYTES = 12 * 1024 * 1024

/**
 * 서버 비전 상한 120초 + 재시도 1회(최악 240초) + 여유 15초.
 *
 * **서버보다 짧게 끊지 마라** — 먼저 끊으면 서버가 준비한 안내(503 재인증 · 504 시간 초과)
 * 대신 밋밋한 실패를 보게 된다(Phase 5 에서 화면 60초 / 서버 180초 불일치로 실제로 겪었다).
 */
export const NUTRITION_LABEL_TIMEOUT_MS = 255_000

/**
 * 영양성분표 사진 한 장을 읽는다.
 *
 * **빈 결과(`found:false`)는 200 이다**(판단 ①) — 라벨이 아닌 사진이거나 기준량이 안 보이면
 * 정상적으로 못 읽은 것이고, 화면은 오류가 아니라 **직접 입력**으로 잇는다.
 * 응답에 사진 경로가 없다 — 서버가 읽고 나서 그 자리에서 지운다.
 */
export const readNutritionLabel = (file: File, opts?: ApiOptions): Promise<NutritionLabelReadDto> => {
  const form = new FormData()
  form.append('file', file)
  return apiUpload<NutritionLabelReadDto>('/api/nutrition/label', form, 'POST', opts)
}
