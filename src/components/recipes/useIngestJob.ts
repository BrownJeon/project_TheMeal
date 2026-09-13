'use client'

/**
 * 잡 폴링 훅 — **계속할지 판단은 `isIngestActive()` 한 곳**에서만 한다(계약).
 * 상태값을 직접 비교하면 서버가 단계를 늘렸을 때 화면이 먼저 멈춘다.
 *
 * 두 가지가 설계 판단이다.
 *
 * ① **`setInterval` 이 아니라 응답을 받고 나서 다음 타이머를 거는 체인**이다. 모바일 회선이
 *    느려 응답이 2초보다 오래 걸리면 interval 은 요청을 겹쳐 쌓고, 그러면 늦게 도착한 옛
 *    응답이 새 응답을 덮어써 진행률이 뒤로 간다.
 *
 * ② **잡이 바뀌었을 때의 초기화는 렌더 중 파생**이다. 효과에서 `setState` 로 되돌리면 한
 *    프레임 동안 앞 잡의 진행률이 남아 "다 된 잡"처럼 보이고 렌더가 한 번 더 돈다
 *    (`react-hooks/set-state-in-effect` 가 잡아내는 바로 그 형태다).
 */
import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '@/components/common/api'
import { fetchIngestJob } from './ingestActions'
import { isIngestActive, type IngestJobDto } from '@/types/api'

const POLL_MS = 2000
/** 오류가 났을 때의 간격 — 서버가 잠깐 막힌 것일 수 있어 바로 포기하지 않는다. */
const RETRY_MS = 5000
/** 연속 실패 한도. 넘으면 멈추고 사용자에게 다시 시도 버튼을 준다(무한 재요청 금지). */
const MAX_FAILS = 5

interface JobState {
  /** 이 상태가 어느 잡의 것인지 — 렌더 중 파생 판단의 기준 */
  id: string | null
  job: IngestJobDto | null
  error: string | null
  loading: boolean
}

export interface IngestJobState {
  job: IngestJobDto | null
  /** 폴링 자체의 실패(네트워크). 잡의 실패(`job.error`)와 다르다. */
  error: string | null
  /** 아직 한 번도 못 받아 본 상태 — 진행 화면이 뼈대만 그릴지 판단한다 */
  loading: boolean
  reload: () => void
}

const blank = (id: string | null): JobState => ({
  id,
  job: null,
  error: null,
  loading: id !== null,
})

export function useIngestJob(jobId: string | null): IngestJobState {
  const [state, setState] = useState<JobState>(() => blank(jobId))
  const [nonce, setNonce] = useState(0)

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!jobId) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let fails = 0

    // 상태 갱신은 전부 **await 뒤**(마이크로태스크)에서 일어난다 — 효과가 동기적으로
    // setState 하지 않으므로 연쇄 렌더가 생기지 않는다.
    const tick = async () => {
      try {
        const next = await fetchIngestJob(jobId)
        if (cancelled) return
        fails = 0
        setState({ id: jobId, job: next, error: null, loading: false })
        if (isIngestActive(next.status)) timer = setTimeout(() => void tick(), POLL_MS)
      } catch (e) {
        if (cancelled) return
        fails += 1
        // 잡 자체는 살아 있을 수 있으므로 **앞서 받은 잡을 지우지 않는다** — 지우면
        // 네트워크가 한 번 끊겼을 때 진행 화면이 통째로 빈 칸이 된다.
        setState((prev) => ({
          id: jobId,
          job: prev.id === jobId ? prev.job : null,
          error: errorMessage(e),
          loading: false,
        }))
        if (fails < MAX_FAILS) timer = setTimeout(() => void tick(), RETRY_MS)
      }
    }

    void tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [jobId, nonce])

  // 아직 새 잡의 첫 응답이 안 왔으면 **빈 상태**를 돌려준다(앞 잡의 값을 보여주지 않는다).
  const current = state.id === jobId ? state : blank(jobId)
  return { job: current.job, error: current.error, loading: current.loading, reload }
}
