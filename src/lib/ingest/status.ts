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

// ── 매달린 활성 잡 (task-021 수정 4) ────────────────────────────────────────
//
// 2026-11-11: 실패 기록(`finishFailed`)이 연결 끊김으로 실패해 잡이 **활성 상태로 고정**됐다.
// 기동 정리는 프로세스당 1회(메모이즈)인데 pm2 가 11-02 기동 후 restarts=0 이어서 다시
// 돌지 않았고, `startIngest` 멱등 규약이 그 잡을 계속 돌려주는 바람에 새 분석이 **이틀 넘게**
// 막혔다. 그래서 기동 정리와 별도로 **나이로 거르는** 경로를 둔다.
//
// ── 상한 근거: 한 파이프라인의 **코드상 하드 상한** 합계 ─────────────────────
//   ① 메타      `META_TIMEOUT_MS` 15s
//   ② 다운로드  `DOWNLOAD_TIMEOUT_MS` 180s
//   ③ 프레임    `PROBE_TIMEOUT_MS` 15s + `FRAME_TIMEOUT_MS` 30s × 최대 12장 = 375s
//   ④ 전사      `AUDIO_TIMEOUT_MS` 60s + `TRANSCRIPT_MAX_TIMEOUT_MS` 300s = 360s
//   ⑤ 분석      `CLAUDE_TIMEOUT_MS` 240s(기본) × 2(스키마 위반 1회 재시도) = 480s
//   ⑥ 저장      트랜잭션 20s + 결과 확인 재시도 ~2s + 실패 기록 재시도 ~2.3s ≈ 25s
//   합계 ≈ 1435s ≈ **24분**. `INGEST_CONCURRENCY=1` 이라 앞에 한 건이 서 있을 수 있고
//   `createdAt` 은 **큐에 넣는 시각**이므로 2배(≈48분)까지 정상일 수 있다 → 여유를 더해 60분.
//
// 짧게 잡으면 **돌고 있는 잡을 죽인다** — 그게 11-11 보다 나쁜 사고다(2분 걸린 분석이
// 저장 직전에 FAILED 가 되고, `finishDone` 가드에 걸려 레시피까지 되돌려진다).
export const STALE_ACTIVE_JOB_MS = 60 * 60_000

/** 이 시각보다 **먼저 만들어진** 활성 잡은 매달린 것으로 본다. */
export function staleActiveJobCutoff(now: Date, limitMs: number = STALE_ACTIVE_JOB_MS): Date {
  return new Date(now.getTime() - limitMs)
}

export function isStaleActiveJob(
  createdAt: Date,
  now: Date,
  limitMs: number = STALE_ACTIVE_JOB_MS,
): boolean {
  return createdAt.getTime() <= staleActiveJobCutoff(now, limitMs).getTime()
}

/**
 * 나이 기반 정리의 `where` 절. **`liveIds` 는 반드시 제외한다** — 이 프로세스가 지금 돌리고
 * 있는 잡(큐 대기 포함)을 자기가 죽이면 안 된다. 순수 함수로 꺼내 둔 이유가 그것이다:
 * 제외가 빠졌는지는 DB 없이 테스트로 고정할 수 있어야 한다.
 */
export function staleActiveJobWhere(
  now: Date,
  liveIds: readonly string[],
  limitMs: number = STALE_ACTIVE_JOB_MS,
): {
  status: { in: IngestStatus[] }
  createdAt: { lte: Date }
  id: { notIn: string[] }
} {
  return {
    status: { in: [...INGEST_ACTIVE] },
    createdAt: { lte: staleActiveJobCutoff(now, limitMs) },
    id: { notIn: [...liveIds] },
  }
}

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
