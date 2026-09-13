/**
 * 분석 API 호출 — 화면 조각들이 **같은 함수**를 쓰게 모아 둔다(다른 화면과 같은 관용구).
 *
 * ── 두 호출의 성격이 다르다 ─────────────────────────────────────────────
 * `GET /api/analysis` 는 **LLM 을 타지 않는다** — 기간 칩을 눌러 댈 때마다 불러도 된다.
 * `POST /api/analysis/nutrient-report` 는 외부 LLM 을 돌린다 — **사용자가 버튼을 누를
 * 때만** 부르고, 저장본 조회는 `GET .../nutrient-report`(LLM 없음)로 따로 한다.
 * 이 분리가 §7-6-1 의 *"자동으로 돌지 않는다"* 를 지키는 장치다.
 *
 * ⚠️ `src/lib/analysis/**` 는 서버 전용이다(`PrismaClient` 가 딸려 온다). 여기서는
 * `@/types/api` 의 DTO 타입만 import 한다.
 */
import { apiGet, apiPost, type ApiOptions } from '@/components/common/api'
import { startDeadline, type Deadline } from '@/components/recommend/recommendActions'
import type { AnalysisDto, NutrientReportDto, NutrientReportReadDto } from '@/types/api'

/**
 * 리포트 클라이언트 타임아웃 — **서버 예산(180초)보다 길어야 한다.**
 *
 * Phase 5 에서 화면 60초 / 서버 180초 불일치로 서버가 준비한 안내가 사용자에게 도달하지
 * 못했다(서버 인계 메모 ①). 콜드 스타트 147초를 삼키는 값이라 줄이지 마라.
 * 취소·마감시한 장치(`startDeadline`)는 추천과 같은 것을 쓴다 — 둘이 갈라지면 "취소"와
 * "시간 초과"를 구분하는 규칙이 화면마다 달라진다.
 */
export const REPORT_TIMEOUT_MS = 195_000

export const REPORT_TIMEOUT_MESSAGE =
  '시간이 너무 걸려 멈췄어요. 기간을 좁혀 다시 시도해 주세요.'

export { startDeadline }
export type { Deadline }

const rangeQuery = (from: string, to: string) =>
  `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`

/** 타일·막대·도넛·식재료·지출을 **한 번에** 받는다(Leader 판단 ①). */
export const fetchAnalysis = (from: string, to: string, opts?: ApiOptions) =>
  apiGet<AnalysisDto>(`/api/analysis?${rangeQuery(from, to)}`, opts)

/** **저장본만** 읽는다 — 없으면 `report: null`(정상이다, 오류가 아니다). */
export const fetchNutrientReport = (from: string, to: string, opts?: ApiOptions) =>
  apiGet<NutrientReportReadDto>(`/api/analysis/nutrient-report?${rangeQuery(from, to)}`, opts)

/** 리포트를 **쓴다**. `force` 는 `다시 분석` 을 눌렀을 때만 true. */
export const runNutrientReport = (
  from: string,
  to: string,
  force: boolean,
  opts?: ApiOptions,
) => apiPost<NutrientReportDto>('/api/analysis/nutrient-report', { from, to, force }, opts)
