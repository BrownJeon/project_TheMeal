'use client'

/**
 * 등록 시트의 **URL 탭** (데모 S3 `#pane-url`).
 *
 * 링크를 넣으면 즉시 잡 화면으로 바뀐다 — 분석은 1~3분이라 요청-응답으로 묶을 수 없다
 * (계약의 "왜 잡인가" 참고). 화면을 닫아도 잡은 계속 돌고, 목록 배너로 돌아온다.
 */
import { useState } from 'react'
import { Btn, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import IngestProgress from './IngestProgress'
import { useIngestJob } from './useIngestJob'
import { cancelIngest, startIngest } from './ingestActions'
import { validateIngestUrl } from './ingestUrl'
import type { IngestJobDto } from '@/types/api'

export default function IngestPanel({
  jobId,
  onJobId,
  onStarted,
  onDone,
  onManual,
}: {
  /** 진행 중인 잡(목록 배너에서 되돌아온 경우 포함). `null` 이면 입력 화면 */
  jobId: string | null
  onJobId: (id: string | null) => void
  onStarted: (job: IngestJobDto) => void
  onDone: (recipeId: string, job: IngestJobDto) => void
  /** 직접 입력 탭으로 전환 — 실패했을 때 손으로 이어 적게 한다 */
  onManual: (title: string) => void
}) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { job, error: pollError, loading, reload } = useIngestJob(jobId)

  async function start(raw: string) {
    // 보내기 전에 거른다 — 빈 값·오타로 1~3분짜리 잡 자리를 잡아 둘 이유가 없다.
    const check = validateIngestUrl(raw)
    if (!check.ok) {
      setError(check.message)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const started = await startIngest(check.url)
      // 서버가 **이미 도는 잡**을 돌려줄 수 있다(사용자당 동시 1건·멱등).
      // 화면은 새 잡인지 따지지 않고 받은 것을 따라간다.
      onJobId(started.id)
      onStarted(started)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (jobId) {
    return (
      <IngestProgress
        job={job}
        error={pollError}
        loading={loading}
        onReload={reload}
        onDone={onDone}
        onRetry={(prev) => {
          // 같은 링크로 처음부터 — 입력칸에 되채워 두어야 "무엇을 다시 시도했는지" 보인다.
          setUrl(prev)
          onJobId(null)
          void start(prev)
        }}
        onManual={(title) => {
          onJobId(null)
          onManual(title)
        }}
        onCancel={async (id) => {
          try {
            await cancelIngest(id)
          } finally {
            // **성공·실패 양쪽에서** 다시 읽는다. 응답을 잃어도 서버는 취소에 성공했을 수
            // 있고(A단계 H1 과 같은 모양: 쓰기는 들어갔는데 응답만 유실), 그때 실패로만
            // 처리하면 사용자는 **이미 취소된 분석이 계속 돈다고 오해**한다.
            // `cancelIngest` 는 값을 돌려주지 않는다 — DELETE 응답의 `message` 는 고정
            // 문구라서 끝난 잡에도 "취소했습니다"가 온다(QA-L1). 진실은 이 GET 뿐이다.
            reload()
          }
        }}
      />
    )
  }

  return (
    <div className="mt-3 flex min-w-0 flex-col gap-3">
      <Field label="Instagram · YouTube · TikTok · 블로그 링크" htmlFor="ing-url">
        <input
          id="ing-url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !busy) void start(url)
          }}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          placeholder="https://www.instagram.com/reel/…"
          className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
        />
      </Field>

      {error ? <ErrorBlock message={error} /> : null}

      <Btn onClick={() => void start(url)} disabled={busy} className="w-full">
        {busy ? '시작하는 중…' : 'AI로 분석해서 등록'}
      </Btn>

      <div className="text-[11px] leading-relaxed text-ink3">
        영상을 내려받아 장면을 뽑고 캡션·음성과 함께 AI가 재료·조리순서·영양을 정리합니다.
        보통 1~3분 걸리고, <b>이 시트를 닫아도 계속</b>됩니다. 값은 <b>추정치</b>라 저장한 뒤
        상세에서 고칠 수 있습니다.
        <br />
        비공개 계정의 릴은 프로필 &gt; <b>Instagram 인증</b>에 쿠키를 올려야 받을 수 있습니다.
      </div>
    </div>
  )
}
