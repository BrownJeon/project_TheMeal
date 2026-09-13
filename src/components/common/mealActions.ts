/**
 * 식사 기록·계획을 바꾸는 호출을 모아 둔 곳. **홈과 달력이 같은 함수를 쓴다** —
 * 두 화면이 각자 엔드포인트를 부르면 한쪽만 고쳤을 때 조용히 어긋난다.
 *
 * 모든 변경 응답에는 **그날 전체 요약(`day`)** 이 실려 온다(API 계약, task-004 [dev-api]).
 * 화면은 그 값을 그대로 그린다 — 기록 하나를 받아 자기 합계에 더하면 삭제·수정 경로에서
 * 되돌리기를 빠뜨린다(`derived-state-not-incremental`).
 */
import { apiDelete, apiPatch, apiPost, apiPut } from './api'
import type {
  DayMutationDto,
  DaySummaryDto,
  MealLogInput,
  MealLogPatch,
  MealMutationDto,
  MealPlanInput,
  MealSlot,
  PlanMutationDto,
} from '@/types/api'
import type { SlotRow } from './dayRows'

/** `PATCH /api/meals/:id {eaten:false}` 는 기록을 지우므로 `log` 가 null 로 온다. */
// 변경 응답 타입은 계약(`@/types/api`)에 있다 — 여기서 다시 정의하면 서버와 갈라진다.
export type MealMutation = MealMutationDto
export type PlanMutation = PlanMutationDto
export type DayMutation = DayMutationDto

export const createLog = (input: MealLogInput) => apiPost<MealMutation>('/api/meals', input)

/**
 * 이름·끼니·칼로리·탄단지만 고친다. **`date` 는 보내지 않는다** — 서버가 거부한다
 * (날짜를 옮기면 두 날의 합계가 함께 흔들려 응답 하나에 담기지 않는다).
 */
export type { MealLogPatch }
export const updateLog = (id: string, patch: MealLogPatch) =>
  apiPatch<MealMutation>(`/api/meals/${encodeURIComponent(id)}`, patch)

export const deleteLog = (id: string) => apiDelete<DayMutation>(`/api/meals/${encodeURIComponent(id)}`)

/** 먹음 끄기 = 기록 삭제(설계안 §7-5 — 끄면 계획만 남는다). 계획의 체크도 서버가 함께 푼다. */
export const clearLogEaten = (id: string) =>
  apiPatch<MealMutation>(`/api/meals/${encodeURIComponent(id)}`, { eaten: false })

export const setPlanEaten = (planId: string, eaten: boolean) =>
  apiPatch<PlanMutation>(`/api/meals/plans/${encodeURIComponent(planId)}`, { eaten })

export type { MealPlanInput }
export const deletePlan = (planId: string) =>
  apiDelete<DayMutationDto>(`/api/meals/plans/${encodeURIComponent(planId)}`)

export const createPlan = (input: MealPlanInput) => apiPost<PlanMutation>('/api/meals/plans', input)

/**
 * 줄의 **먹음 토글**. 바뀐 하루치를 돌려주므로 호출부는 그것으로 다시 그린다.
 *
 * - 계획에서 나온 줄이면 `PATCH /api/meals/plans/:id` 하나로 끝난다 — 서버가 그 계획의
 *   `MealLog` 를 만들거나(켤 때) 지운다(끌 때).
 * - 계획 없이 바로 남긴 기록을 끄면 **기록 자체가 사라진다**(돌아갈 계획이 없다).
 *   호출부가 그 차이를 안내 문구에 반영한다.
 */
export async function setRowEaten(row: SlotRow, next: boolean): Promise<DaySummaryDto | null> {
  if (row.plan) return (await setPlanEaten(row.plan.id, next)).day
  if (!row.log || next) return null // 계획도 기록도 없는 줄은 존재하지 않는다
  return (await clearLogEaten(row.log.id)).day
}

/**
 * 끼니 평가(§7-1(5) S11b). **`PUT /api/meals/:id/rating` 한 번이면 끝난다.**
 *
 * 예전에는 화면이 `PATCH /api/meals/:id` 와 `PUT /api/recipes/:id/rating` 을 잇달아 불렀는데,
 * 둘째가 실패하면 **끼니 점수만 남는 중간 상태**가 됐다 — 목록 타일 크기·정렬·즐겨찾기가
 * 전부 `Recipe.rating` 에서 파생되므로 사용자에게는 "별점을 줬는데 목록이 그대로"로 보인다.
 * 서버가 한 트랜잭션으로 묶는다.
 */
export const rateLog = async (logId: string, rating: number | null): Promise<MealMutationDto> =>
  apiPut<MealMutationDto>(`/api/meals/${encodeURIComponent(logId)}/rating`, { rating })
