'use client'

/**
 * 잡 진행 화면 (데모 S3 `#steps` + `#prog`).
 *
 * 규칙 셋을 이 컴포넌트가 지킨다.
 *  ① **문구는 서버 것**: 단계 이름은 `INGEST_STATUS_LABEL`, 지금 무엇을 하는지는 `stage`,
 *     실패 사유는 `error`(이미 한국어다). 화면이 상태값으로 문장을 만들지 않는다.
 *  ② **`meta.thumbUrl` 은 외부 URL**이라 `<img>` 로만 쓰고 저장하지 않는다.
 *  ③ **실패는 막다른 길이 아니다**: 다시 시도 / 직접 입력으로 전환 두 길을 준다.
 */
import { useEffect, useRef } from 'react'
import { Badge, Btn, BtnRow, Card } from '@/components/common/ui'
import { INGEST_STEPS, ingestPercent, ingestStepStates, metaSubline } from './ingestView'
import { INGEST_STATUS_LABEL, isIngestActive, type IngestJobDto } from '@/types/api'

/** 진행 막대 — 데모의 `.progress`. */
export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div
      className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface2"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label="분석 진행률"
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

function Stepper({ job }: { job: IngestJobDto }) {
  const states = ingestStepStates(job.status)
  return (
    <ol className="mt-3.5 flex min-w-0 list-none flex-col gap-2.5">
      {INGEST_STEPS.map((status, i) => {
        const state = states[i]
        const active = state === 'active'
        return (
          <li key={status} className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className={`grid h-[26px] w-[26px] flex-none place-items-center rounded-full border-[1.5px] text-[13px] tabular-nums ${
                state === 'done'
                  ? 'border-good bg-good text-white'
                  : active
                    ? 'border-accent text-accent'
                    : 'border-line text-ink3'
              }`}
            >
              {state === 'done' ? '✓' : i + 1}
            </span>
            {/* 단계 이름·부가 문구 모두 서버 소유 문자열이다 — 길어져도 프레임을 뚫지 않게
                `min-w-0` 위에 `max-w-full` + anywhere 줄바꿈 + 2줄 제한을 건다. */}
            <span
              className={`min-w-0 flex-1 text-[13.5px] ${
                active ? 'font-semibold text-ink' : state === 'done' ? 'text-ink2' : 'text-ink3'
              }`}
            >
              <span className="block max-w-full truncate">{INGEST_STATUS_LABEL[status]}</span>
              {active && job.stage ? (
                <span
                  className="mt-0.5 block max-w-full text-[11.5px] font-normal text-ink3 [overflow-wrap:anywhere]"
                  style={{
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: 2,
                    overflow: 'hidden',
                  }}
                >
                  {job.stage}
                </span>
              ) : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * 메타 카드 — yt-dlp 가 ①단계에서 읽어 온 값. **분석이 끝나기 전에도 보여준다**:
 * 1~3분 동안 아무것도 안 보이면 링크를 잘못 넣은 것인지 알 수 없다.
 */
function MetaCard({ job }: { job: IngestJobDto }) {
  const meta = job.meta
  if (!meta) return null
  const sub = metaSubline(meta.uploader, meta.durationSec)
  return (
    <Card flat className="mt-3">
      <div className="flex min-w-0 items-start gap-3">
        {meta.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- 원격 플랫폼 썸네일. 내려받아 저장하지 않고 미리보기로만 쓴다
          <img
            src={meta.thumbUrl}
            alt=""
            className="aspect-[var(--media-ar)] w-14 flex-none rounded-lg bg-surface2 object-cover"
            referrerPolicy="no-referrer"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          {/* 영상 제목·업로더는 **외부 문자열**이다(띄어쓰기 없는 해시태그 덩어리가 흔하다).
              max-w-full + anywhere + 줄수 제한 셋이 다 있어야 360px 을 안 뚫는다. */}
          <div
            className="max-w-full text-[13.5px] font-semibold leading-snug [overflow-wrap:anywhere]"
            style={{
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 2,
              overflow: 'hidden',
            }}
          >
            {meta.title?.trim() || '제목 없음'}
          </div>
          {sub ? (
            <div className="mt-0.5 max-w-full truncate text-[11.5px] text-ink3">{sub}</div>
          ) : null}
          {meta.platform ? (
            <div className="mt-1.5">
              <Badge tone="accent">{meta.platform}</Badge>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  )
}

export default function IngestProgress({
  job,
  error,
  loading,
  onReload,
  onDone,
  onRetry,
  onManual,
}: {
  job: IngestJobDto | null
  /** 폴링 자체가 실패한 것(네트워크). 잡의 실패(`job.error`)와 다르다. */
  error: string | null
  loading: boolean
  onReload: () => void
  /** 성공 — 부모가 시트를 닫고 상세로 보낸다 */
  onDone: (recipeId: string, job: IngestJobDto) => void
  /** 같은 링크로 다시 시도 */
  onRetry: (url: string) => void
  /** 직접 입력 탭으로 전환(제목만 들고 간다) */
  onManual: (title: string) => void
}) {
  // 완료 통보는 **잡 하나당 한 번**이다. 폴링이 멎기 전에 한 번 더 렌더되면 상세로 두 번
  // 밀어 넣게 되고, 뒤로가기가 고장 난 것처럼 보인다.
  const notified = useRef<string | null>(null)
  useEffect(() => {
    if (!job || job.status !== 'DONE' || !job.recipeId) return
    if (notified.current === job.id) return
    notified.current = job.id
    onDone(job.recipeId, job)
  }, [job, onDone])

  if (!job) {
    return (
      <div className="mt-4">
        {error ? (
          <>
            <div
              role="alert"
              className="rounded-xl border border-bad-soft bg-bad-soft px-3.5 py-3 text-[13px] text-bad"
            >
              {error}
            </div>
            <BtnRow>
              <Btn onClick={onReload}>다시 불러오기</Btn>
              <Btn variant="ghost" onClick={() => onManual('')}>
                직접 입력으로
              </Btn>
            </BtnRow>
          </>
        ) : (
          <div role="status" className="py-6 text-center text-[13px] text-ink3">
            {loading ? '분석 상태를 확인하는 중…' : '진행 중인 분석이 없습니다'}
          </div>
        )}
      </div>
    )
  }

  const failed = job.status === 'FAILED'
  const active = isIngestActive(job.status)
  const percent = ingestPercent(job.progress, job.status)
  const metaTitle = job.meta?.title?.trim() ?? ''

  return (
    <div className="mt-3 min-w-0">
      {/* 어떤 링크를 분석 중인지 — 여러 번 붙여넣고 헷갈리는 경우가 실제로 있다 */}
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex-none text-[11.5px] font-semibold text-ink3">링크</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink2" dir="ltr">
          {job.url}
        </span>
      </div>

      <MetaCard job={job} />

      {failed ? (
        <>
          <div
            role="alert"
            className="mt-3 rounded-xl border border-bad-soft bg-bad-soft px-3.5 py-3 text-[13px] leading-relaxed text-bad"
          >
            {/* `error` 는 서버가 만든 **사용자용 한국어**다. 화면이 다시 쓰지 않는다. */}
            <div className="max-w-full break-keep [overflow-wrap:anywhere]">
              {job.error ?? '분석하지 못했습니다'}
            </div>
          </div>
          {/* 확정(다시 시도) → 취소(직접 입력) 순서. 전 화면 공통 규약(§11) */}
          <BtnRow>
            <Btn onClick={() => onRetry(job.url)}>다시 시도</Btn>
            <Btn variant="ghost" onClick={() => onManual(metaTitle)}>
              직접 입력으로
            </Btn>
          </BtnRow>
          <div className="mt-2 text-[11px] leading-relaxed text-ink3">
            비공개 계정의 릴은 프로필 &gt; <b>Instagram 인증</b>에 쿠키를 올려야 받을 수
            있습니다.
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 flex min-w-0 items-center gap-2">
            {active ? (
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 flex-none animate-spin rounded-full border-2 border-line border-t-accent motion-reduce:animate-none"
              />
            ) : null}
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {/* 세부 문구(`stage`)가 있으면 그것을, 없으면 계약의 단계 이름을 쓴다 */}
              {job.stage?.trim() || INGEST_STATUS_LABEL[job.status]}
            </span>
            <span className="flex-none text-[13px] tabular-nums text-ink3">{percent}%</span>
          </div>
          <ProgressBar percent={percent} />
          <Stepper job={job} />

          {error ? (
            // 잡은 살아 있는데 **폴링만** 실패한 경우 — 잡을 실패로 오해하게 두지 않는다.
            <div className="mt-3 rounded-xl bg-surface2 px-3 py-2 text-[11.5px] text-ink2">
              상태를 확인하지 못했습니다({error}). 분석은 서버에서 계속됩니다.{' '}
              <button type="button" onClick={onReload} className="font-semibold underline">
                다시 확인
              </button>
            </div>
          ) : null}

          <div className="mt-3 text-[11px] leading-relaxed text-ink3">
            보통 1~3분 걸립니다. <b>이 화면을 닫아도 분석은 계속</b>되고, 레시피 목록 위
            배너로 돌아올 수 있습니다.
          </div>
        </>
      )}
    </div>
  )
}
