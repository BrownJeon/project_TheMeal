/**
 * 이름으로 영양을 찾는 **공용 기본요소** — 달력(사진·주문내역)과 레시피(재료)가 함께 쓴다.
 *
 * ── 왜 여기로 옮겼나 (task-014, 2026-09-14) ─────────────────────────────────
 * 이 조각들은 원래 `calendar/photoActions.ts` 와 `calendar/orderItems.ts` 에 흩어져 있었다.
 * 사진 탭이 처음 만든 것이라 그 자리가 자연스러웠는데, 이제 **레시피 재료**도 같은 검색을
 * 쓴다. 그대로 두면 `components/recipes/` 가 `components/calendar/` 를 import 하게 되고,
 * 그건 "달력을 고치면 레시피가 깨질 수 있다"는 뜻이다 — 두 화면은 서로 모르는 사이여야 한다.
 *
 * `mealActions.ts` 머리말이 같은 이유로 같은 선택을 했다:
 * *"두 화면이 각자 엔드포인트를 부르면 한쪽만 고쳤을 때 조용히 어긋난다."*
 *
 * **재수출로 다리를 놓는다.** `photoActions.ts`·`orderItems.ts` 는 자기 소비자들을 위해
 * 여기 것을 그대로 내보낸다 — 진실은 한 곳(여기)이고, 기존 import 경로는 그대로 산다.
 */
import { ApiError, apiPost, type ApiOptions } from './api'
import type { NutritionLookupDto } from '@/types/api'

/** 서버 상한 90초 + 재시도 1회(최악 180초) + 여유 15초. `lib/analysis/lookup.ts` 와 같은 근거. */
export const LOOKUP_TIMEOUT_MS = 195_000

/**
 * 취소와 시간 초과를 **구분할 수 있게** 묶은 `AbortController`.
 *
 * 둘 다 `AbortError` 로 도착하므로 플래그 없이는 나눌 수 없다 — 앞은 조용히 돌아가야 하고
 * 뒤는 이유를 말해야 한다.
 */
export interface Deadline {
  signal: AbortSignal
  /** 사용자가 누른 취소. `timedOut()` 은 계속 false 라 오류 문구를 띄우지 않는다. */
  cancel: () => void
  timedOut: () => boolean
  /** 성공·실패와 무관하게 반드시 부른다 — 타이머가 남으면 다음 호출을 끊는다. */
  dispose: () => void
}

export function startDeadline(ms: number): Deadline {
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

/** 이름으로 영양정보 찾기. **못 찾으면 404** 이고 그건 오류가 아니다(§8-1). */
export const lookupNutrition = (name: string, opts?: ApiOptions): Promise<NutritionLookupDto> =>
  apiPost<NutritionLookupDto>('/api/nutrition/lookup', { name }, opts)

/** 404 = **찾지 못함**. 오류로 처리하지 말고 입력값을 그대로 둔다. */
export const isNotFound = (e: unknown): boolean => e instanceof ApiError && e.status === 404

/**
 * 503 = **AI 도구 로그인 만료**. 서버 문구를 그대로 띄우고 **재시도 버튼을 걸지 않는다** —
 * 다시 눌러도 안 되는 일이고, 재시도를 권하면 사용자는 몇 번이고 누른다.
 */
export const isToolUnavailable = (e: unknown): boolean => e instanceof ApiError && e.status === 503

// ── 항목별 채우기의 진행 상태 ────────────────────────────────────────────────

/**
 * 한 항목의 영양 채우기 상태.
 *
 * `found` 일 때는 항목이 `source` 를 들고 있으므로 화면이 **출처 줄**을 띄운다(계약이 못
 * 박은 요구). 나머지 다섯은 값이 없거나 없을 예정이라는 뜻이고, 각각 사용자가 해야 할 일이
 * 다르다 — 그래서 하나로 뭉치지 않는다.
 */
export type FillStatus =
  /** 차례를 기다리는 중(아직 요청을 보내지 않았다) */
  | 'pending'
  /** 지금 이 항목을 찾는 중 */
  | 'searching'
  /** 채웠다 — 출처는 호출부가 말한다 */
  | 'found'
  /** 404. **오류가 아니라 '못 찾음'** 이고 입력값을 덮어쓰지 않았다(§8-1) */
  | 'notfound'
  /** 그 밖의 실패(시간 초과·서버 오류) */
  | 'failed'
  /** 사용자가 멈췄거나 도구가 죽어 **보내 보지도 못했다** */
  | 'canceled'

export type FillStatusMap = Readonly<Record<string, FillStatus>>

export interface FillCounts {
  /** **값이 실제로 들어간** 줄. 응답을 받은 줄이 아니다 — 아래 `mismatch` 를 보라. */
  found: number
  notfound: number
  failed: number
  skipped: number
  /**
   * 응답은 받았지만 **값을 넣지 못한** 줄 — 검색 결과의 기준 단위를 그 줄의 단위로
   * 바꿀 수 없었다(`100g` 기준 값 ↔ `개` 수량).
   *
   * 🔴 이것을 `found` 로 세면 **요약이 거짓말을 한다.** 2026-09-15 에 아무것도 안 채워진
   * 화면 위로 `3개 중 2개를 채웠어요` 가 떴다 — 줄마다 붙은 `단위를 바꾼 뒤 다시 찾으세요`
   * 와 정면으로 어긋나서, 사용자는 어느 쪽이 사실인지 알 수 없었다.
   */
  mismatch: number
}

/** `3개 중 2번째 찾는 중…` — 몇 개가 남았는지 모르면 취소할지 기다릴지 정할 수 없다. */
export const fillProgressLabel = (index: number, total: number, name: string): string =>
  `${total}개 중 ${index}번째 찾는 중 · ${name}`

/**
 * 검색이 끝난 뒤 **딱 한 번** 띄우는 요약.
 *
 * 항목마다 토스트를 띄우지 않는 이유: 12개가 연달아 실패하면 토스트 12개가 쌓인다(도구
 * 로그인이 만료되면 실제로 전부 실패한다). 개별 결과는 이미 항목마다 글자로 붙어 있으므로
 * 여기서는 **한 줄 요약**만 말한다.
 */
export function fillSummaryMessage(counts: FillCounts): string {
  const total = counts.found + counts.notfound + counts.failed + counts.skipped + counts.mismatch
  if (total === 0) return '영양을 찾을 항목이 없어요'
  const rest: string[] = []
  if (counts.notfound > 0) rest.push(`못 찾음 ${counts.notfound}개`)
  // 못 찾은 것과 **다른 사건**이라 따로 적는다 — 이쪽은 값이 있는데 못 쓴 것이고,
  // 사용자가 할 일도 다르다(이름 고치기가 아니라 단위 고치기).
  if (counts.mismatch > 0) rest.push(`단위 안 맞음 ${counts.mismatch}개`)
  if (counts.failed > 0) rest.push(`실패 ${counts.failed}개`)
  if (counts.skipped > 0) rest.push(`건너뜀 ${counts.skipped}개`)
  const head = `${total}개 중 ${counts.found}개를 채웠어요`
  return rest.length === 0 ? head : `${head} · ${rest.join(' · ')}`
}
