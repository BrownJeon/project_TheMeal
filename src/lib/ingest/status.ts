/**
 * 잡 상태 전이 규칙과 행 → DTO 매핑 — **순수 모듈**(Prisma·node 모듈을 import 하지 않는다).
 *
 * 순수하게 유지하는 이유: 상태 전이는 "되돌아가지 않는다"가 유일한 불변식인데, 그걸
 * 검증하려면 DB 없이 돌릴 수 있어야 한다. 러너 안에 숨어 있으면 테스트가 DB 를 띄워야 한다.
 *
 * ── 불변식 ───────────────────────────────────────────────────────────────────
 *  QUEUED → DOWNLOADING → EXTRACTING → ANALYZING → DONE | FAILED
 *  · 순서를 거스르지 않는다(ANALYZING 중에 DOWNLOADING 으로 돌아가지 않는다).
 *  · **DONE·FAILED 는 종착이다.** 끝난 잡에 뒤늦게 도착한 진행률이 상태를 되살리면,
 *    화면은 완료된 잡을 다시 폴링하기 시작한다.
 *  · 진행률도 되돌아가지 않는다 — 단계마다 구간을 나눠 쓰므로 뒤로 가면 사용자는
 *    "멈췄다가 되감겼다"고 읽는다.
 */
import type { IngestJobDto, IngestMetaDto, IngestStatus } from '@/types/api'
import { INGEST_ACTIVE, INGEST_STATUS_LABEL, isIngestActive } from '@/types/api'

export const INGEST_STATUSES: readonly IngestStatus[] = [
  'QUEUED',
  'DOWNLOADING',
  'EXTRACTING',
  'ANALYZING',
  'DONE',
  'FAILED',
]

/** 정렬용 서열. DONE 과 FAILED 는 같은 높이의 종착점이다. */
export const INGEST_RANK: Readonly<Record<IngestStatus, number>> = {
  QUEUED: 0,
  DOWNLOADING: 1,
  EXTRACTING: 2,
  ANALYZING: 3,
  DONE: 4,
  FAILED: 4,
}

export function isTerminal(status: IngestStatus): boolean {
  return status === 'DONE' || status === 'FAILED'
}

/** `from` 에서 `to` 로 갈 수 있는가. 종착 상태에서는 어디로도 못 간다. */
export function canAdvance(from: IngestStatus, to: IngestStatus): boolean {
  if (isTerminal(from)) return false
  if (isTerminal(to)) return true
  return INGEST_RANK[to] > INGEST_RANK[from]
}

/**
 * `to` 로 전이할 수 있는 출발 상태들 — Prisma `updateMany({ where: { status: { in } } })`
 * 가드에 그대로 쓴다. **읽고-쓰기를 두 문장으로 나누면** 그 사이에 취소가 끼어들어
 * 취소된 잡이 다시 진행 중으로 살아난다.
 */
export function sourceStatesFor(to: IngestStatus): IngestStatus[] {
  return INGEST_STATUSES.filter((s) => canAdvance(s, to))
}

/** 단계별 진행률 구간(설계안의 6단계를 0~100 에 배분). 화면은 이 숫자만 본다. */
export const STAGE_PROGRESS = {
  queued: 0,
  meta: 5,
  downloadStart: 10,
  downloadEnd: 50,
  frames: 70,
  transcript: 78,
  analyze: 85,
  save: 96,
  done: 100,
} as const

/** DB 행(필요한 컬럼만). Prisma 타입을 import 하지 않으려고 구조로만 받는다. */
export interface IngestJobRow {
  id: string
  url: string
  status: IngestStatus
  progress: number
  stage: string | null
  error: string | null
  recipeId: string | null
  meta: unknown
  createdAt: Date
  finishedAt: Date | null
}

/**
 * `IngestJob.meta` JSON 을 읽는다. **저장된 모양을 믿지 않는다** — 스키마가 바뀌거나
 * 손으로 고친 행 하나가 폴링 응답 전체를 500 으로 만들면 안 된다.
 */
export function readIngestMeta(value: unknown): IngestMetaDto | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const m = value as Record<string, unknown>
  const str = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : null)
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null)
  const thumb = str(m.thumbUrl)
  return {
    platform: str(m.platform),
    title: str(m.title),
    uploader: str(m.uploader),
    durationSec: num(m.durationSec),
    // 외부 URL 이라 `<img>` 로만 쓴다 — http(s) 가 아니면 내려보내지 않는다(javascript: 차단).
    thumbUrl: thumb !== null && /^https?:\/\//i.test(thumb) ? thumb : null,
  }
}

/**
 * 행 → 계약 DTO.
 *
 * `stage` 는 **서버가 정한 한국어**다(계약 주석: 화면이 상태값으로 문구를 만들면 두 곳이
 * 갈라진다). 저장된 stage 가 비어 있으면 상태 라벨로 떨어진다.
 * `error` 는 `FAILED` 일 때만 내보낸다 — 성공한 잡에 옛 실패 문구가 남아 있어도 화면에
 * 새어 나가지 않게 한다.
 */
export function toIngestJobDto(row: IngestJobRow): IngestJobDto {
  return {
    id: row.id,
    url: row.url,
    status: row.status,
    progress: clampProgress(row.progress),
    stage: row.stage ?? INGEST_STATUS_LABEL[row.status] ?? null,
    error: row.status === 'FAILED' ? row.error : null,
    recipeId: row.status === 'DONE' ? row.recipeId : null,
    meta: readIngestMeta(row.meta),
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt === null ? null : row.finishedAt.toISOString(),
  }
}

export function clampProgress(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

export { INGEST_ACTIVE, INGEST_STATUS_LABEL, isIngestActive }
