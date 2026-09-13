'use client'

/**
 * 영상 찾기 (설계안 §7-2) — **검색 결과가 없거나 부족할 때** 같은 화면에서 유튜브 후보를
 * 받아 보여주고, 고르면 **기존 URL 인제스트로 넘긴다**.
 *
 * 규칙 넷을 이 컴포넌트가 지킨다.
 *
 *  ① **새 파이프라인을 만들지 않는다.** 고른 후보는 `POST /api/recipes/ingest` 로 가고,
 *     진행 상황은 Phase 3 이 만든 배너(`IngestBanner` + `useIngestJob`)가 그대로 맡는다.
 *     여기에 5단계 진행 UI 를 또 만들면 같은 잡을 두 곳에서 폴링하게 된다.
 *  ② **`thumbUrl` 은 외부(YouTube) 주소**다 — `<img>` 로만 쓰고 저장하지 않는다
 *     (`IngestProgress` 의 규칙 ②와 같다). 우리 파일 서버가 아니라 `next/image` 대상도 아니다.
 *  ③ **0건은 오류가 아니다.** 서버가 빈 배열을 준다(실측 1.2초) — 빈 상태로 보여주고
 *     다른 낱말을 권한다. `ErrorBlock` 으로 띄우면 고장으로 읽힌다.
 *  ④ **동기 호출이라 기다리는 시간이 보여야 한다.** 실측 2초지만 회선에 따라 더 걸린다 —
 *     경과 초를 세고 그만둘 길을 남긴다.
 *
 * **호출부는 `key={keyword}` 로 연다**(마운트 = 한 번의 검색). 열림 여부를 prop 으로 받아
 * 효과에서 상태를 되돌리면, 시트를 다시 열 때 앞 낱말의 결과가 한 프레임 보인다.
 *
 * `그만두기` 는 **실제로 요청을 끊는다**(`AbortSignal`). 플래그로 응답만 버리면 화면은
 * 같아 보여도 yt-dlp 프로세스와 연결이 살아 있어, 시트를 여닫을수록 서버에 버려진 작업이
 * 쌓인다. 끊긴 요청의 `AbortError` 는 오류로 띄우지 않는다 — 사용자가 스스로 그만둔 것이다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import { Btn, EmptyBlock, ErrorBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { metaSubline } from './ingestView'
import { searchRecipeVideos, startIngest } from './ingestActions'
import type { IngestJobDto, VideoCandidateDto } from '@/types/api'

export default function VideoSearchSheet({
  keyword,
  onClose,
  onStarted,
}: {
  keyword: string
  onClose: () => void
  /**
   * 인제스트가 시작됐다 — 호출부가 배너를 띄우고 시트를 닫는다.
   * `sameUrl` 이 false 면 서버가 **이미 도는 다른 잡**을 돌려준 것이다(사용자당 동시 1건).
   */
  onStarted: (job: IngestJobDto, sameUrl: boolean) => void
}) {
  const [results, setResults] = useState<VideoCandidateDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [picking, setPicking] = useState<string | null>(null)
  /** '다시 찾기' 는 이 번호만 올린다 — 효과가 그것을 보고 다시 부른다. */
  const [attempt, setAttempt] = useState(0)

  // **효과 안에서 동기 setState 를 하지 않는다**(`react-hooks/set-state-in-effect`).
  // 마운트 직후 상태가 이미 '찾는 중'(results·error 둘 다 null)이라 되돌릴 것이 없고,
  // 다시 찾기의 초기화는 **누른 그 자리**(이벤트 핸들러)에서 한다.
  useEffect(() => {
    const ac = new AbortController()
    void (async () => {
      try {
        const res = await searchRecipeVideos(keyword, ac.signal)
        if (!ac.signal.aborted) setResults(res.results)
      } catch (e) {
        // 내가 끊은 요청이다 — 오류가 아니다(시트는 이미 닫혔거나 다시 찾는 중이다).
        if (!ac.signal.aborted) setError(errorMessage(e))
      }
    })()
    return () => {
      ac.abort()
    }
  }, [keyword, attempt])

  function retry() {
    setResults(null)
    setError(null)
    setElapsed(0)
    setAttempt((n) => n + 1)
  }

  const busy = results === null && error === null

  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setElapsed((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [busy])

  async function pick(c: VideoCandidateDto) {
    setPicking(c.url)
    setError(null)
    try {
      const job = await startIngest(c.url)
      onStarted(job, job.url === c.url)
    } catch (e) {
      setError(errorMessage(e))
      setPicking(null)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="영상에서 찾기"
      subtitle={`'${keyword}' 로 유튜브를 뒤져 옵니다`}
    >
      {busy ? (
        <div className="mt-4 flex min-w-0 flex-col items-center gap-3">
          <div role="status" className="text-[13px] text-ink3">
            영상을 찾는 중이에요 · {elapsed}초
          </div>
          <Btn variant="ghost" onClick={onClose} className="w-full">
            그만두기
          </Btn>
        </div>
      ) : error ? (
        <div className="mt-3">
          <ErrorBlock message={error} onRetry={retry} />
        </div>
      ) : results && results.length ? (
        <>
          <div className="mt-3 flex min-w-0 flex-col">
            {results.map((c) => {
              const sub = metaSubline(c.uploader, c.durationSec)
              return (
                <div
                  key={c.url}
                  className="flex min-w-0 items-center gap-3 border-b border-line py-2.5 last:border-b-0"
                >
                  {c.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 원격 플랫폼 썸네일. 내려받아 저장하지 않고 미리보기로만 쓴다
                    <img
                      src={c.thumbUrl}
                      alt=""
                      className="aspect-[var(--media-ar)] w-14 flex-none rounded-lg bg-surface2 object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="aspect-[var(--media-ar)] w-14 flex-none rounded-lg bg-surface2" />
                  )}
                  <div className="min-w-0 flex-1">
                    {/* 제목은 플랫폼이 준 문자열이라 길이 상한이 없다 — 두 줄에서 자른다. */}
                    <div
                      className="text-[13.5px] font-medium leading-snug [overflow-wrap:anywhere]"
                      style={{
                        display: '-webkit-box',
                        WebkitBoxOrient: 'vertical',
                        WebkitLineClamp: 2,
                        overflow: 'hidden',
                      }}
                      title={c.title}
                    >
                      {c.title}
                    </div>
                    {sub ? (
                      <div className="mt-0.5 truncate text-[11.5px] text-ink3">{sub}</div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void pick(c)}
                    disabled={picking !== null}
                    className="inline-flex h-11 flex-none items-center rounded-xl bg-accent px-3.5 text-[13px] font-semibold text-on-accent disabled:opacity-40"
                  >
                    {picking === c.url ? '시작하는 중…' : '가져오기'}
                  </button>
                </div>
              )
            })}
          </div>
          <div className="mt-3 text-[11px] leading-relaxed text-ink3">
            고르면 <b>URL 링크 분석</b>과 같은 경로로 들어갑니다 — 영상을 내려받아 장면·음성을
            AI 가 정리하고 보통 1~3분 걸립니다. <b>이 시트를 닫아도 계속</b>되고, 진행 상황은
            목록 상단 배너에서 볼 수 있어요.
          </div>
        </>
      ) : (
        <div className="mt-3">
          <EmptyBlock>
            &apos;{keyword}&apos; 로 찾은 영상이 없어요.
            <br />
            다른 낱말로 해보세요.
          </EmptyBlock>
          <Btn variant="ghost" onClick={retry} className="mt-3 w-full">
            다시 찾기
          </Btn>
        </div>
      )}
    </Sheet>
  )
}
