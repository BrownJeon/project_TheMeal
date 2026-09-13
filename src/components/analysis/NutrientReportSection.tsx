'use client'

/**
 * 부족 영양소 리포트 (§7-6-1 · 가이드 §5).
 *
 * ── **자동으로 돌지 않는다** ─────────────────────────────────────────────
 * 화면 진입·기간 변경에는 `GET`(저장본만 읽는다, LLM 없음)을 부르고, `POST`(LLM 실행)는
 * **사용자가 `분석`/`다시 분석` 을 누를 때만** 부른다. 읽기와 쓰기가 갈라져 있는 것이
 * 그 규약을 지키는 장치다 — 하나였다면 기간 칩을 누를 때마다 모델이 돌았을 것이다.
 *
 * 기록이 바뀌면 서버가 `stale:true` 로 알린다. 화면은 **낡음을 드러내되 자동으로 다시
 * 쓰지 않는다** — 저장된 집계의 유일한 예외이고, 그래서 배지가 필요하다.
 *
 * ⚠️ 기록 0건에서도 **버튼을 비활성으로 두지 않는다**(Leader 판단 ⑥). 눌러서 토스트로
 * 이유를 말한다 — 데모가 화면 합의 기준이고, 비활성 버튼은 왜 못 누르는지 말하지 않는다.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import GeneratingBlock from '@/components/recommend/GeneratingBlock'
import { ApiError, errorMessage, isAbort } from '@/components/common/api'
import { Badge, Btn, Card, ErrorBlock } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import type { NutrientReportDto } from '@/types/api'
import HelpToggle from './HelpToggle'
import { fmtStamp } from './analysisView'
import {
  REPORT_TIMEOUT_MESSAGE,
  REPORT_TIMEOUT_MS,
  fetchNutrientReport,
  runNutrientReport,
  startDeadline,
  type Deadline,
} from './analysisActions'

const NO_LOG_TOAST = '이 기간에는 식사 기록이 없습니다'

/** 기간에 묶인 상태 — 키가 다르면 **없는 것으로 본다.** */
interface Keyed<T> {
  key: string
  value: T
}

interface Failure {
  message: string
  /** 503(AI 도구 로그인 만료)은 다시 눌러도 안 되는 일이라 재시도를 걸지 않는다. */
  retryable: boolean
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-1.5 flex flex-col gap-1">
      {items.map((text, i) => (
        <li key={i} className="flex min-w-0 gap-1.5 text-[13.5px] leading-relaxed">
          <span aria-hidden="true" className="flex-none text-ink3">
            •
          </span>
          <span className="min-w-0 break-keep">{text}</span>
        </li>
      ))}
    </ul>
  )
}

export default function NutrientReportSection({
  from,
  to,
  logCount,
  onToast,
}: {
  from: string
  to: string
  /** 지금 기간의 기록 수(분석 응답) — `stale` 차이와 안내 문구가 같은 값을 본다 */
  logCount: number
  onToast: (message: string) => void
}) {
  const helpId = useId()
  const basisId = useId()
  // 기간에 **묶어서** 들고 표시 직전에 대조한다 — effect 로 비우면 이전 기간의 본문이
  // 한 프레임 남고, 늦게 도착한 응답이 새 기간 위에 얹힐 수 있다(화면 본체와 같은 규칙).
  const periodKey = `${from}_${to}`
  const [loaded, setLoaded] = useState<Keyed<NutrientReportDto | null> | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<Keyed<Failure> | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [basis, setBasis] = useState<Keyed<boolean>>({ key: '', value: false })
  const deadlineRef = useRef<Deadline | null>(null)

  const report = loaded?.key === periodKey ? loaded.value : null
  const error = failed?.key === periodKey ? failed.value : null
  const basisOpen = basis.key === periodKey && basis.value

  // 기간이 바뀌면 **저장본을 다시 물어본다**(LLM 을 타지 않는 GET 이다).
  useEffect(() => {
    const controller = new AbortController()
    const key = `${from}_${to}`
    fetchNutrientReport(from, to, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setLoaded({ key, value: data.report })
      })
      .catch((e) => {
        if (isAbort(e)) return
        setFailed({ key, value: { message: errorMessage(e), retryable: true } })
      })
    return () => controller.abort()
  }, [from, to])

  const cancel = useCallback(() => {
    deadlineRef.current?.cancel()
  }, [])

  const run = async () => {
    if (busy) return
    if (logCount === 0) {
      onToast(NO_LOG_TOAST)
      return
    }
    const deadline = startDeadline(REPORT_TIMEOUT_MS)
    deadlineRef.current = deadline
    setBusy(true)
    setFailed(null)
    try {
      // 저장본이 있는데 `force` 없이 부르면 서버가 그대로 돌려준다 — `다시 분석` 이
      // 아무 일도 안 한 것처럼 보인다. 버튼의 뜻이 곧 `force` 다.
      const next = await runNutrientReport(from, to, report !== null, { signal: deadline.signal })
      setLoaded({ key: periodKey, value: next })
      setBasis({ key: periodKey, value: false })
      onToast('리포트를 새로 썼습니다')
    } catch (e) {
      if (deadline.timedOut()) {
        setFailed({ key: periodKey, value: { message: REPORT_TIMEOUT_MESSAGE, retryable: true } })
      } else if (isAbort(e)) {
        // 사용자가 누른 취소 — 오류가 아니다. 문구를 띄우지 않는다.
      } else {
        // 503 은 **AI 도구 로그인 만료**다. 다시 눌러도 안 되는 일이라 재시도를 걸지 않는다
        // (서버 인계 메모 ④). 문구는 서버가 정한 것을 그대로 쓴다.
        const status = e instanceof ApiError ? e.status : 0
        setFailed({ key: periodKey, value: { message: errorMessage(e), retryable: status !== 503 } })
      }
    } finally {
      deadline.dispose()
      deadlineRef.current = null
      setBusy(false)
    }
  }

  const staleDelta = report === null ? 0 : Math.abs(logCount - report.logCount)
  const badge: { tone: 'neutral' | 'warn'; text: string } = busy
    ? { tone: 'neutral', text: '분석 중…' }
    : report === null
      ? { tone: 'neutral', text: '분석 전' }
      : report.stale
        ? { tone: 'warn', text: '기록이 바뀜' }
        : { tone: 'neutral', text: 'AI 자문' }

  return (
    <section className="mt-[18px] min-w-0">
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
        <h3 className="min-w-0 flex-1 break-keep text-[15px] font-semibold">
          부족 영양소 리포트
          <HelpToggle
            open={helpOpen}
            controls={helpId}
            label="무엇을 보고 쓰나요?"
            onToggle={() => setHelpOpen((v) => !v)}
          />
        </h3>
        <span className="flex flex-none items-center gap-1.5">
          <Badge tone={badge.tone}>{badge.text}</Badge>
          {/*
            ⚠️ `size="sm"` 은 `h-[38px]` 이라 **44px 에 못 미친다.** 가이드가 적은
            `className="h-11"` 로는 못 덮는다 — Tailwind v4 가 표준 유틸(`.h-11`)을
            임의값(`.h-[38px]`)보다 **먼저** 내보내서 나중에 온 `h-[38px]` 이 이긴다
            (생성 CSS 500행 vs 536행, 2026-09-13 실측). 임의값끼리는 숫자 오름차순이라
            `h-[44px]` 이 뒤에 와서 이긴다 — 실측 44px 확인.
          */}
          <Btn size="sm" onClick={run} disabled={busy} className="h-[44px] px-3.5">
            {report === null ? '분석' : '다시 분석'}
          </Btn>
        </span>
      </div>

      {helpOpen ? (
        <div
          id={helpId}
          className="mb-2 rounded-r-[10px] border-l-[3px] border-line bg-surface2 px-3 py-2.5 text-xs leading-relaxed text-ink2"
        >
          <p className="break-keep">
            <b>재료</b> — 선택한 기간의 <b>식사 기록</b>(음식 이름 · 끼니 · 칼로리 · 탄단지)과{' '}
            <b>냉장고 사용·폐기 이력</b>입니다. 식품 성분 DB 가 아니라 <b>기록된 음식 이름</b>을
            보고 판단하므로 추정값입니다.
          </p>
          <p className="mt-1.5 break-keep">
            <b>주기</b> — 자동으로 돌지 않습니다. 기간마다 결과를 저장해 두고 같은 기간을 다시
            열면 그대로 보여줍니다. 그 사이 기록이 바뀌면 <b>‘기록이 바뀜’</b> 표시가 뜨고,{' '}
            <b>다시 분석</b>을 눌러야 다시 씁니다.
          </p>
          <p className="mt-1.5 break-keep">
            <b>왜 자동이 아닌가</b> — 볼 때마다 돌리면 같은 화면에서 매번 다른 조언이 나오고,
            비용도 기록 수만큼 늘어납니다.
          </p>
        </div>
      ) : null}

      {busy ? (
        <GeneratingBlock
          label={`기록 ${fmtNum(logCount)}건을 읽는 중…`}
          hint="보통 20~60초 걸립니다. 모델을 처음 깨우는 경우 2분을 넘길 수 있어요."
          onCancel={cancel}
        />
      ) : error !== null ? (
        <ErrorBlock message={error.message} onRetry={error.retryable ? run : undefined} />
      ) : report === null ? (
        <Card flat className="leading-relaxed">
          <p className="break-keep text-[13.5px] text-ink2">
            {logCount === 0
              ? '이 기간에는 식사 기록이 없어 리포트를 쓸 수 없습니다. 달력에서 기록을 추가해 보세요.'
              : `이 기간은 아직 분석하지 않았습니다. 분석을 누르면 기록 ${fmtNum(logCount)}건을 읽고 리포트를 씁니다.`}
          </p>
        </Card>
      ) : (
        <Card flat className="leading-relaxed">
          <p className="break-keep text-[13.5px]">{report.summary}</p>

          {report.findings.length > 0 ? <Bullets items={report.findings} /> : null}

          {report.advice.length > 0 ? (
            <div className="mt-3">
              <div className="text-[12.5px] font-semibold text-ink2">이렇게 해보세요</div>
              <Bullets items={report.advice} />
            </div>
          ) : null}

          {report.basis.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => setBasis({ key: periodKey, value: !basisOpen })}
                aria-expanded={basisOpen}
                aria-controls={basisId}
                className="mt-2 flex h-11 w-full items-center gap-1 text-[13px] font-medium text-ink2"
              >
                근거 보기 <span aria-hidden="true">{basisOpen ? '▴' : '▾'}</span>
              </button>
              {basisOpen ? (
                <div id={basisId} className="rounded-xl bg-surface px-3 py-2.5">
                  <Bullets items={report.basis} />
                </div>
              ) : null}
            </>
          ) : null}

          {report.stale ? (
            <p className="mt-2 break-keep text-[11px] leading-relaxed text-warn">
              이 리포트를 쓴 뒤 기록이 {fmtNum(staleDelta)}건 바뀌었습니다 — 다시 분석하면 최신
              기록으로 씁니다.
            </p>
          ) : null}

          <p className="mt-2 break-keep text-[11px] leading-relaxed text-ink3">
            {fmtStamp(report.createdAt)} 작성 · 이 리포트는 참고용 자문입니다 — 식품 성분 DB 가
            아니라 기록된 음식 이름을 보고 쓴 추정이라, 진단이나 처방으로 쓸 수 없습니다.
          </p>
        </Card>
      )}
    </section>
  )
}
