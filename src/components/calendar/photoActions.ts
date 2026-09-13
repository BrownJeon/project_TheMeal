/**
 * 사진 칼로리·영양 검색 호출 (설계안 §7-5 · §8-1).
 *
 * ── 둘 다 **동기 호출**이고 오래 걸린다 ─────────────────────────────────────
 * 잡이 아니라 한 번의 POST 다. 서버 상한은 사진 **120초** · 영양 검색 **90초**이고,
 * 둘 다 실패 시 재시도가 1회 붙어 최악은 그 두 배다(`lib/analysis/{photo,lookup}.ts`).
 * 그래서 화면은 **경과 시간과 취소**를 반드시 보여 주고, 마감시한은 서버보다 **길게** 잡는다 —
 * 먼저 끊으면 서버가 준비한 안내(503 재인증·504 시간 초과) 대신 밋밋한 실패를 보게 된다
 * (Phase 5 에서 화면 60초 / 서버 180초 불일치로 실제로 겪었다).
 *
 * ⚠️ `src/lib/analysis/**` 는 서버 전용이다(node:fs·Prisma 가 딸려 온다). 상수는 값만 옮겨
 * 적고 출처를 주석에 남긴다 — 서버 값을 고치면 여기도 같이 고쳐라.
 */
import { ApiError, apiPost, apiUpload, type ApiOptions } from '@/components/common/api'
import type { NutritionLookupDto, OrderScreenshotReadDto, PhotoEstimateDto } from '@/types/api'

/** 서버 `PHOTO_MAX_BYTES`(`lib/analysis/photo.ts`)와 같은 값. 큰 파일을 올리다 실패하는 왕복을 없앤다. */
export const PHOTO_MAX_BYTES = 12 * 1024 * 1024

/** 서버 상한 120초 + 재시도 1회(최악 240초) + 여유 15초. */
export const PHOTO_TIMEOUT_MS = 255_000
/** 서버 상한 90초 + 재시도 1회(최악 180초) + 여유 15초. */
export const LOOKUP_TIMEOUT_MS = 195_000

export const PHOTO_TIMEOUT_MESSAGE =
  '시간이 너무 걸려 멈췄어요. 사진을 다시 찍거나 직접 입력으로 기록해 주세요.'

/**
 * 취소와 시간 초과를 **구분할 수 있게** 묶은 `AbortController`.
 *
 * 둘 다 `AbortError` 로 도착하므로 플래그 없이는 나눌 수 없다 — 앞은 조용히 돌아가야 하고
 * 뒤는 이유를 말해야 한다. Phase 5 추천이 같은 장치를 쓴다(`recommend/recommendActions.ts`의
 * `startDeadline`). **그 파일을 import 하지 않는 이유**: 추천 모듈은 레시피 목록까지 끌고 와
 * 달력 시트가 쓸 이유가 없는 의존을 만든다. 장치가 12줄이라 여기 둔다.
 */
export interface PhotoDeadline {
  signal: AbortSignal
  /** 사용자가 누른 취소. `timedOut()` 은 계속 false 라 오류 문구를 띄우지 않는다. */
  cancel: () => void
  timedOut: () => boolean
  /** 성공·실패와 무관하게 반드시 부른다 — 타이머가 남으면 다음 호출을 끊는다. */
  dispose: () => void
}

export function startDeadline(ms: number): PhotoDeadline {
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

/** 사진 저장 + 비전 추정. **아직 `MealLog` 가 아니다** — 저장을 눌러야 기록이 된다(판단 ④). */
export const estimatePhoto = (file: File, signal?: AbortSignal): Promise<PhotoEstimateDto> => {
  const form = new FormData()
  form.append('file', file)
  // `apiUpload` 가 `signal` 을 받는다(Leader 가 `common/api.ts` 에 추가) — 임시 래퍼를 지웠다.
  // 공용 경로로 돌아오면서 **401 자동 로그인 이동**도 함께 살아난다.
  return apiUpload<PhotoEstimateDto>('/api/meals/photo', form, 'POST', { signal })
}

/**
 * 배달 **주문내역 스크린샷**에서 메뉴명·수량 읽기 (task-013).
 *
 * **같은 라우트의 다른 모드다** — 업로드·저장·소유자 검사·형식 판정이 이미 거기 있으므로
 * 새 경로를 만들지 않고 `mode=order` 한 필드로 가른다(계약 `MealPhotoMode`).
 *
 * 응답에는 **숫자가 `quantity` 뿐**이다. 주문내역에 영양정보가 인쇄돼 있지 않아 모델에게
 * 묻지 않았기 때문이고, 영양은 화면이 항목마다 `lookupNutrition` 으로 따로 채운다.
 * 마감시한은 `estimatePhoto` 와 같다 — 서버가 같은 비전 상한(120초)을 쓴다.
 *
 * **빈 결과(`items: []`)는 200 이다**(판단 ④). 오류로 다루지 말고 직접 입력으로 이어라.
 */
export const readOrderScreenshot = (
  file: File,
  signal?: AbortSignal,
): Promise<OrderScreenshotReadDto> => {
  const form = new FormData()
  form.append('file', file)
  form.append('mode', 'order')
  return apiUpload<OrderScreenshotReadDto>('/api/meals/photo', form, 'POST', { signal })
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
