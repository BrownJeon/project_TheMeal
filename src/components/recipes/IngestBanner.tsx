'use client'

/**
 * 목록 위 **진행 중 분석 배너**.
 *
 * 등록 시트를 닫아도 잡은 서버에서 계속 돈다. 배너가 없으면 사용자는 분석이 죽은 줄 알고
 * 같은 링크를 다시 넣는다(그러면 서버가 기존 잡을 돌려주지만, 그걸 알 길이 없다).
 *
 * 완료·실패를 **스스로 지우지 않는다** — 결과를 본 사람이 닫는다. 조용히 사라지면
 * "언제 끝났는지" 알 수 없다.
 */
import { ProgressBar } from './IngestProgress'
import { ingestPercent } from './ingestView'
import { INGEST_STATUS_LABEL, isIngestActive, type IngestJobDto } from '@/types/api'

export default function IngestBanner({
  job,
  onOpen,
  onDismiss,
}: {
  job: IngestJobDto
  /** 진행 화면으로 — 시트를 URL 탭 + 이 잡으로 연다 */
  onOpen: () => void
  onDismiss: () => void
}) {
  const active = isIngestActive(job.status)
  const failed = job.status === 'FAILED'
  const percent = ingestPercent(job.progress, job.status)
  const title = job.meta?.title?.trim()

  return (
    <div
      className={`mt-2 min-w-0 rounded-[14px] border px-3.5 py-3 ${
        failed ? 'border-bad-soft bg-bad-soft' : 'border-line bg-surface'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {active ? (
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 flex-none animate-spin rounded-full border-2 border-line border-t-accent motion-reduce:animate-none"
          />
        ) : null}
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left"
          aria-label="분석 진행 화면 열기"
        >
          <span
            className={`block max-w-full truncate text-[13px] font-semibold ${
              failed ? 'text-bad' : ''
            }`}
          >
            {/* 문구는 서버 것만 쓴다 — `stage` 가 있으면 그것, 없으면 계약의 단계 이름 */}
            {failed
              ? (job.error ?? INGEST_STATUS_LABEL.FAILED)
              : (job.stage?.trim() || INGEST_STATUS_LABEL[job.status])}
          </span>
          {/* 영상 제목은 외부 문자열이라 한 줄로 자른다 */}
          <span className="mt-0.5 block max-w-full truncate text-[11.5px] text-ink3" dir="ltr">
            {title || job.url}
          </span>
        </button>
        {active ? (
          <span className="flex-none text-[12px] tabular-nums text-ink3">{percent}%</span>
        ) : (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="배너 닫기"
            className="-mr-2 grid h-11 w-11 flex-none place-items-center rounded-full text-ink3"
          >
            ✕
          </button>
        )}
      </div>
      {active ? <ProgressBar percent={percent} /> : null}
      {job.status === 'DONE' && job.recipeId ? (
        <div className="mt-2 text-[12px]">
          <button type="button" onClick={onOpen} className="font-semibold text-accent">
            분석이 끝났습니다 — 레시피 보기
          </button>
        </div>
      ) : null}
    </div>
  )
}
