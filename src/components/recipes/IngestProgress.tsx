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
import { useEffect, useRef, useState } from 'react'
import { Badge, Btn, BtnRow, Card } from '@/components/common/ui'
import ConfirmButton from '@/components/common/ConfirmButton'
import { errorMessage } from '@/components/common/api'
import { INGEST_STEPS, ingestPercent, ingestStepStates, metaSubline } from './ingestView'
import { INGEST_STATUS_LABEL, isIngestActive, type IngestJobDto } from '@/types/api'

/**
 * `ConfirmButton` 의 `ARM_MS` 와 **같은 값**이어야 한다. 그쪽은 4초 뒤 스스로 무장을 풀면서
 * 알려 주지 않으므로, 안내 문구를 같은 시각에 거두려면 여기서도 재어야 한다 — 어긋나면
 * 버튼은 평상인데 "한 번 더 누르면 취소합니다"가 남는다(`useEatenToggle` 과 같은 결합).
 */
const ARM_MS = 4000

const CANCEL_ARMED_HINT =
  '한 번 더 누르면 분석을 취소합니다. 지금까지 받은 영상·장면·AI 분석이 버려지고, 다시 분석하면 처음부터 1~3분 걸립니다.'
const CANCEL_BUSY_HINT = '분석을 취소하는 중입니다. 잠시만 기다려 주세요.'
const CANCEL_DONE_HINT = '분석을 취소했습니다.'

/** 진행 중 블록의 취소 버튼 모양 — `Btn variant="ghost"` 와 같은 값에 폭 100%·48px. */
const CANCEL_BTN_CLASS =
  'inline-flex h-12 w-full min-w-0 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold disabled:opacity-40'

/**
 * 🔴 **서버 구현에 결합된 문자열이다**(REV-021B L1). 서버가 취소를 기록할 때 쓰는 `stage` 값이고,
 * 2026-11-13 기준 `src/lib/ingest/runner.ts` 의 **두 곳**에서만 나온다:
 *   · `cancelIngestJob`(583) — 사용자가 누른 취소
 *   · `handleFailure`(825) — 파이프라인이 `IngestCancelledError` 로 끝난 경우
 * 다른 종착 stage 는 `'완료'` · `'중단됨'`(기동·나이 정리) · `` `${stage} 실패` `` 다.
 *
 * **서버가 이 문구를 바꾸면 이 분기는 조용히 죽는다** — 죽는 방향이 "중립 톤을 포기하고
 * 평범한 실패 블록으로 떨어진다"라서 안전하다(거짓 안심보다 낫다). `ARM_MS` 복제와 같은
 * 성격의 결합이므로 같은 수준으로 명시해 둔다.
 */
const CANCELLED_STAGE = '취소됨'

/** 중립 블록의 첫 버튼 id — 취소 버튼이 사라진 뒤 포커스를 여기로 옮긴다(L2). */
export const CANCELLED_RETRY_BTN_ID = 'ingest-cancelled-retry'

/**
 * **이 화면에서 내가 취소해서 끝난 것인가.** 중립 톤(②-B)을 보일 조건 — 순수 함수라
 * 렌더 없이 테스트할 수 있다.
 *
 * ── 왜 `stage` 까지 보는가 (REV-021B L1) ─────────────────────────────────────
 * "취소 요청이 성공했다"만으로 판정하면, 그 직후 잡이 **다른 사유로 FAILED** 가 된 경합에서도
 * 「분석을 취소했습니다」를 띄우며 **진짜 오류 문구를 가린다.** 이 task 전체가 *"결과를
 * 단정해 사용자에게 거짓을 보여 준 사고"* 를 고치는 작업인데(저장 catch 의 단정 · 재시도의
 * 0행 단정 · DELETE 의 고정 문구), 화면에 같은 모양을 새로 남길 수는 없다.
 *
 * 그래서 **확실히 취소로 끝났을 때만** 중립 톤이고, 애매하면 평범한 실패 블록으로 떨어진다
 * (A단계 `unverified` 와 같은 판단 방향 — 모르면 안전한 쪽).
 */
export function showsCancelledHere(
  job: Pick<IngestJobDto, 'id' | 'status' | 'stage'> | null,
  mark: { jobId: string; doneHere: boolean } | null,
): boolean {
  if (job === null || mark === null) return false
  if (mark.jobId !== job.id || !mark.doneHere) return false
  return job.status === 'FAILED' && job.stage === CANCELLED_STAGE
}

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
  onCancel,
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
  /**
   * 진행 중 취소. **던지면 "서버가 취소하지 못했다"는 뜻이 아니다** — 응답만 잃었을 수도
   * 있다(A단계 H1 과 같은 모양). 그래서 부모는 성공·실패 양쪽에서 다시 읽고, 여기서는
   * 버튼을 평상으로 되돌려 **다시 누를 수 있게**만 한다(서버가 멱등이다).
   */
  onCancel?: (jobId: string) => Promise<void>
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

  // ── 취소 상태 ───────────────────────────────────────────────────────────────
  //
  // **잡 id 를 함께 들고 있고, 현재 잡과 맞을 때만 쓴다.** 잡이 바뀌면 자동으로 무효가 되므로
  // "prop 이 바뀌면 state 를 리셋하는" 효과를 둘 필요가 없다(파생상태 원칙 — 되돌리는 경로를
  // 빠뜨리지 않는다).
  const [cancel, setCancel] = useState<{
    jobId: string
    busy: boolean
    err: string | null
    doneHere: boolean
  } | null>(null)
  const [armedFor, setArmedFor] = useState<string | null>(null)
  // `disabled` 만으로는 **같은 틱의 두 번째 탭**을 막지 못한다(상태 반영 전에 핸들러가 두 번
  // 돈다). 함수 입구에서 ref 로 되돌리는 것이 두 번째 겹이다.
  const inflight = useRef(false)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current) }, [])

  /** 중립 톤 조건. 훅보다 뒤에서 쓰려면 여기서 계산해야 한다(아래 포커스 효과가 쓴다). */
  const cancelledHere = showsCancelledHere(job, cancel)

  // ── 포커스 이동 (REV-021B L2 · 구현 가이드 §7) ──────────────────────────────
  //
  // 취소가 끝나면 **방금 누른 버튼이 사라진다.** 그대로 두면 포커스가 문서 처음으로
  // 떨어져, 키보드·스크린리더 사용자는 자기가 어디에 있는지 잃는다(실기기 없이도 재현된다).
  // 종착 블록의 첫 버튼으로 옮긴다.
  useEffect(() => {
    if (!cancelledHere) return
    document.getElementById(CANCELLED_RETRY_BTN_ID)?.focus()
  }, [cancelledHere])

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

  // 전부 **파생값**이다 — 잡이 바뀌면 저장된 상태가 그대로여도 전부 꺼진다.
  const mine = cancel !== null && cancel.jobId === job.id ? cancel : null
  const armed = armedFor === job.id
  const cancelBusy = mine?.busy === true
  /**
   * 취소 실패 안내는 **잡이 아직 살아 있을 때만** 띄운다. 응답만 잃고 서버는 취소에
   * 성공했던 경우, 다시 읽은 잡은 이미 종착이다 — 그때까지 "취소하지 못했습니다"를 남겨
   * 두면 `취소했습니다.` 와 **서로 반대되는 말**이 한 화면에 같이 뜬다.
   */
  const cancelErr = active ? (mine?.err ?? null) : null

  const cancelHint = cancelBusy ? CANCEL_BUSY_HINT : armed ? CANCEL_ARMED_HINT : ''

  function disarm() {
    if (armTimer.current) clearTimeout(armTimer.current)
    setArmedFor(null)
  }

  async function runCancel() {
    if (!job || onCancel === undefined || inflight.current) return
    inflight.current = true
    disarm()
    setCancel({ jobId: job.id, busy: true, err: null, doneHere: false })
    try {
      await onCancel(job.id)
      setCancel({ jobId: job.id, busy: false, err: null, doneHere: true })
    } catch (e) {
      // **막다른 길이 아니다.** 잡이 계속 돌고 있을 수도, 서버는 이미 취소했을 수도 있다.
      // 어느 쪽이든 부모가 다시 읽었으므로 평상으로 되돌려 다시 누를 수 있게 한다.
      setCancel({ jobId: job.id, busy: false, err: errorMessage(e), doneHere: false })
    } finally {
      inflight.current = false
    }
  }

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

      {cancelledHere ? (
        /* ②-B: **이 화면에서 취소했을 때만** 중립 톤이다. 내가 그만둔 것은 고장이 아니라
           빨간 경고 블록으로 받을 일이 아니다. 계약(`IngestJobDto`)은 그대로이므로 시트를
           닫았다 배너로 다시 들어오면 평범한 실패 블록이다(알려진 한계, 데모에 명시). */
        <>
          <div className="mt-3 rounded-xl bg-surface2 px-3.5 py-3 text-[13px] leading-relaxed text-ink2">
            {/* 취소 완료는 **여기서** 알린다 — 진행 중 블록이 사라지면서 그쪽 status 줄도
                함께 사라지기 때문이다. */}
            <div role="status" className="max-w-full break-keep">
              {CANCEL_DONE_HINT}
            </div>
          </div>
          {/* 확정(다시 분석) → 취소(직접 입력) 순서. 전 화면 공통 규약(§11) */}
          <BtnRow>
            {/* 취소 버튼이 사라지면서 잃은 포커스가 여기로 온다(위 효과, L2) */}
            <Btn id={CANCELLED_RETRY_BTN_ID} onClick={() => onRetry(job.url)}>
              다시 분석
            </Btn>
            <Btn variant="ghost" onClick={() => onManual(metaTitle)}>
              직접 입력으로
            </Btn>
          </BtnRow>
          {/* 쿠키 안내는 **띄우지 않는다** — 받지 못한 것이 아니라 내가 그만둔 것이다. */}
        </>
      ) : failed ? (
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

          {/* ── 취소 (수정 5) ────────────────────────────────────────────────
              자리는 Stepper·폴링 오류 안내 **아래**, 안내문 **위**다 — 412px + 오류 안내
              2개 조건에서 스크롤 없이 보이는 자리(데모 §7 실측).
              버튼은 `active` 일 때만 그린다(`!failed` 가 아니다 — `DONE` 이 되는 순간
              번쩍인다). */}
          {active && onCancel ? (
            <div className="mt-3">
              {/* **항상 렌더하고 글자만 바꾼다.** 조건부로 끼웠다 빼면 스크린리더가 새로
                  생긴 요소를 읽지 못한다. 빈 문자열일 때만 시각적으로 감춘다. */}
              <p
                role="status"
                className={
                  cancelHint
                    ? `mb-2 max-w-full break-keep rounded-xl px-3 py-2 text-[12px] leading-relaxed ${
                        armed ? 'bg-accent-soft text-ink' : 'bg-surface2 text-ink2'
                      }`
                    : 'sr-only'
                }
              >
                {cancelHint}
              </p>
              {/* 두 번 탭 — 2분 걸린 분석을 한 번 탭으로 버리게 하지 않는다. 기존
                  `ConfirmButton`(4초 자동 해제·`resetKey`) 을 그대로 쓴다.
                  `danger`(빨간 글자)로 두지 않는 이유: 정상으로 끝나는 동안에도 1~3분
                  떠 있는 버튼이라 상시 빨강은 고장으로 읽힌다. 파괴성은 무장 라벨과
                  위 status 줄이 진다.
                  **취소 중 버튼에 읽을 정보를 싣지 않는다** — `disabled:opacity-40` 이
                  글자 명암비를 2.4:1 로 떨어뜨린다. 읽을 내용은 status 줄에 있다. */}
              <ConfirmButton
                label="분석 취소"
                confirmLabel="정말 취소할까요?"
                resetKey={job.id}
                disabled={cancelBusy}
                onArm={() => {
                  if (armTimer.current) clearTimeout(armTimer.current)
                  setArmedFor(job.id)
                  armTimer.current = setTimeout(() => setArmedFor(null), ARM_MS)
                }}
                onConfirm={() => void runCancel()}
                className={CANCEL_BTN_CLASS}
              />
              {cancelErr ? (
                <div
                  role="alert"
                  className="mt-2 rounded-xl border border-bad-soft bg-bad-soft px-3 py-2 text-[12px] leading-relaxed text-bad"
                >
                  <div className="max-w-full break-keep [overflow-wrap:anywhere]">
                    취소하지 못했습니다({cancelErr}). <b>분석은 계속됩니다</b> — 다시 누르면
                    한 번 더 시도합니다.
                  </div>
                </div>
              ) : null}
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
