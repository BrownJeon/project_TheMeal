/**
 * 잡 진행 화면의 **표시 계산**만 모아 둔 곳 — 순수 함수라 테스트가 된다.
 *
 * ⚠️ **단계 문구를 여기서 만들지 않는다.** 계약(`src/types/api.ts`)이 정한 대로 문구는
 * 서버가 준 `stage` 와 `INGEST_STATUS_LABEL` 에서만 온다. 화면이 상태값으로 문장을
 * 지어내면 서버가 단계를 늘렸을 때 두 곳이 조용히 갈라진다.
 */
import { INGEST_ACTIVE, type IngestStatus } from '@/types/api'

/** 스테퍼에 그릴 단계 순서 — **계약의 `INGEST_ACTIVE` 배열 그대로**다. */
export const INGEST_STEPS: readonly IngestStatus[] = INGEST_ACTIVE

export type StepState = 'done' | 'active' | 'todo'

/**
 * 각 단계의 상태.
 *
 * `FAILED` 는 **어디서 멈췄는지 계약에 없다** — 마지막 단계까지 갔던 것처럼 그리면
 * 거짓말이 된다. 그래서 전부 `todo` 로 돌려주고, 호출부는 스테퍼 대신 오류를 보여준다.
 */
export function ingestStepStates(status: IngestStatus): StepState[] {
  if (status === 'DONE') return INGEST_STEPS.map(() => 'done')
  if (status === 'FAILED') return INGEST_STEPS.map(() => 'todo')
  const at = INGEST_STEPS.indexOf(status)
  return INGEST_STEPS.map((_, i) => (i < at ? 'done' : i === at ? 'active' : 'todo'))
}

/**
 * 진행 막대 퍼센트. 서버 값을 0~100 으로 자르고, 완료는 서버가 무엇을 보냈든 100 이다
 * (`DONE` 인데 막대가 88% 에서 멈춰 있으면 끝난 줄 모른다).
 */
export function ingestPercent(progress: number, status: IngestStatus): number {
  if (status === 'DONE') return 100
  if (!Number.isFinite(progress)) return 0
  return Math.max(0, Math.min(100, Math.round(progress)))
}

/** 초 → `3:07` / `1:02:30`. 영상 길이 표시용. */
export function fmtDurationSec(sec: number | null | undefined): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return null
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

/**
 * 메타 두 번째 줄(`업로더 · 3:07`). 값이 없으면 그 항목을 빼고, 전부 없으면 `null` —
 * `· 3:07` 처럼 앞이 빈 줄이 남지 않게 한다.
 */
export function metaSubline(uploader: string | null, durationSec: number | null): string | null {
  const parts = [uploader?.trim() || null, fmtDurationSec(durationSec)].filter(
    (v): v is string => !!v,
  )
  return parts.length ? parts.join(' · ') : null
}
