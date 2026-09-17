'use client'

/**
 * 항목 목록의 영양을 **한 번에 하나씩** 채우는 훅 (task-013 · Leader 판단 ①-정정).
 *
 * ── 🔴 왜 병렬이 아닌가 ─────────────────────────────────────────────────────
 * `src/lib/ai/claudeCli.ts` 는 **동시성 1의 직렬 큐**를 둔다(프로세스 하나가 수백 MB를 쓴다).
 * `nutrition/lookup` 도 `meals/photo` 도 같은 `interactive` 레인이라 **화면이 동시에 쏴도
 * 서버에서 줄을 선다** — 빨라지지 않는다. 더 나쁜 것은 **없는 실패를 만든다**는 점이다:
 * 화면의 마감시한(`LOOKUP_TIMEOUT_MS` 195초)은 **요청을 보낸 순간부터** 흐르는데, 5번째
 * 항목은 앞의 네 개가 끝나기를 큐에서 기다린다. 앞에서 한 번이라도 재시도(90+90초)가
 * 붙으면 뒤 항목은 **자기 차례가 오기도 전에** 시간 초과 문구를 띄운다.
 *
 * 그래서 한 번에 하나씩 보내고, 각 항목의 마감시한은 **그 항목을 실제로 보낼 때** 시작한다.
 * 총 시간은 어차피 같고(서버가 직렬이다) 사용자는 진행을 보며 **나머지를 취소**할 수 있다.
 *
 * ── 이름은 **보낼 때** 읽는다 ───────────────────────────────────────────────
 * 시작 시점의 이름을 복사해 두지 않고 `nameOf(id)` 로 그때그때 묻는다. 사용자가 뒤쪽 항목의
 * 잘못 읽힌 이름을 고치는 사이에 차례가 오면 **고친 이름으로** 찾는 것이 맞다(판단 ①).
 *
 * ── 🔴 그런데 **첫 항목은 화면이 아직 모른다** ──────────────────────────────
 * `start()` 는 `setItems(...)` 바로 뒤에 불린다 — React 는 아직 커밋 전이라 `nameOf` 가
 * 옛 목록(빈 배열)을 본다. 그래서 `nameOf` 가 **`null`(= 그런 id 를 모른다)** 을 돌려주면
 * 읽어온 이름(`FillTarget.name`)으로 떨어진다. 화면이 그 id 를 알면서 이름이 비었으면
 * `''` 를 돌려주고, 그건 **지워졌거나 이름을 비운 것**이라 건너뛴다. 이 구분이 없으면
 * 캐시가 0.01초에 답하는 경우까지 포함해 앞쪽 항목이 통째로 검색을 건너뛴다.
 *
 * ── 토스트는 끝에 한 번뿐이다 ───────────────────────────────────────────────
 * 항목마다 띄우면 도구 로그인이 만료됐을 때 실패 토스트 12개가 쌓인다. 개별 결과는 이미
 * 항목마다 글자로 붙어 있으므로(`ORDER_FILL_NOTE`) 여기서는 한 줄 요약만 말한다.
 */
import { useEffect, useRef, useState } from 'react'
import { errorMessage, isAbort } from '@/components/common/api'
import type { NutritionLookupDto } from '@/types/api'
import {
  LOOKUP_TIMEOUT_MS,
  isNotFound,
  isToolUnavailable,
  lookupNutrition,
  startDeadline,
  type Deadline as PhotoDeadline,
} from './nutritionActions'
import { fillSummaryMessage, type FillCounts, type FillStatus as OrderFillStatus } from './nutritionActions'

export interface FillRunState {
  /** 1부터 센 **지금 순서**(`3개 중 2번째`). */
  index: number
  total: number
  /** 지금 찾고 있는 이름 — 무엇을 기다리는지 안 보이면 취소할지 판단할 수 없다. */
  name: string
}

/** 찾을 대상. `name` 은 **읽어온 이름**이고, 화면이 고친 이름이 있으면 그쪽이 이긴다. */
export interface FillTarget {
  id: string
  name: string
}

export interface NutritionFillHandlers {
  /**
   * 지금 화면에 있는 이름. **`null` = 그런 id 를 모른다**(아직 커밋 전) → 씨앗 이름을 쓴다.
   * **`''` = 알지만 이름이 없다**(지웠거나 비웠다) → 건너뛴다.
   */
  nameOf: (id: string) => string | null
  onStatus: (id: string, status: OrderFillStatus) => void
  /**
   * 값을 줄에 적용한다. **`'mismatch'` 를 돌려주면 "받았지만 못 넣었다"** 는 뜻이고,
   * 요약은 그 줄을 `채웠어요` 에서 뺀다(`FillCounts.mismatch`). 아무것도 안 돌려주면
   * 넣은 것으로 본다 — 달력 사진 항목처럼 못 넣을 일이 없는 화면을 위한 기본값이다.
   */
  onFound: (id: string, dto: NutritionLookupDto) => void | 'found' | 'mismatch'
  /** 전부 끝났을 때 **한 번** 호출된다. */
  onDone: (message: string, counts: FillCounts) => void
}

interface Session {
  canceled: boolean
  deadline: PhotoDeadline | null
}

export function useNutritionFill(handlers: NutritionFillHandlers): {
  run: FillRunState | null
  start: (targets: readonly FillTarget[]) => void
  cancel: () => void
} {
  const [run, setRun] = useState<FillRunState | null>(null)
  const sessionRef = useRef<Session | null>(null)
  // 콜백은 매 렌더 새로 만들어진다 — 30초씩 기다리는 루프가 **옛 항목 목록**에 값을 쓰지
  // 않도록 ref 로 최신본만 본다. 렌더 중 대입은 동시성 모드에서 안전하지 않아 effect 에서 한다.
  const ref = useRef(handlers)
  useEffect(() => {
    ref.current = handlers
  })

  useEffect(
    () => () => {
      const s = sessionRef.current
      if (s) {
        s.canceled = true
        s.deadline?.cancel()
      }
    },
    [],
  )

  function cancel() {
    const s = sessionRef.current
    if (!s) return
    s.canceled = true
    // 지금 날아가 있는 요청도 끊는다 — 어차피 서버 큐를 비워 주는 편이 다음 사람에게 낫다.
    s.deadline?.cancel()
    // **여기서 바로 자리를 비운다** — 끝나기를 기다리면 새 스크린샷을 읽어 와도 `start` 가
    // 조용히 되돌아가 항목이 영원히 `대기 중` 으로 남는다. 끝나는 루프는 아래에서 자기가
    // 아직 현재 세션인지 확인하고 정리한다.
    sessionRef.current = null
    setRun(null)
  }

  function start(targets: readonly FillTarget[]) {
    if (sessionRef.current) return
    const queue = [...targets]
    if (queue.length === 0) return
    const session: Session = { canceled: false, deadline: null }
    sessionRef.current = session

    void (async () => {
      const counts: FillCounts = { found: 0, notfound: 0, failed: 0, skipped: 0, mismatch: 0 }
      /** 503(도구 로그인 만료)처럼 **나머지도 전부 실패할 것이 확실한** 이유. */
      let stopped: string | null = null

      /** 새 세션이 이미 시작됐는가 — 그렇다면 이 루프의 결과를 화면에 쓰면 안 된다. */
      const superseded = () => sessionRef.current !== null && sessionRef.current !== session

      for (let i = 0; i < queue.length; i += 1) {
        const { id, name: seedName } = queue[i]
        const known = ref.current.nameOf(id)
        const name = (known ?? seedName).trim()
        // 지워졌거나 이름이 빈 항목 — 셈에도 넣지 않는다(하지도 않은 일을 요약에 적지 않는다).
        if (name === '') continue
        if (superseded()) break

        if (session.canceled || stopped !== null) {
          counts.skipped += 1
          ref.current.onStatus(id, 'canceled')
          continue
        }

        setRun({ index: i + 1, total: queue.length, name })
        ref.current.onStatus(id, 'searching')
        // 마감시한은 **여기서** 시작한다 — 큐에서 기다린 시간은 이 항목의 잘못이 아니다.
        const deadline = startDeadline(LOOKUP_TIMEOUT_MS)
        session.deadline = deadline
        try {
          const dto = await lookupNutrition(name, { signal: deadline.signal })
          // **적용이 성공했는지는 화면만 안다** — 단위를 못 바꾸면 값이 버려진다.
          // 그 줄까지 `found` 로 세면 요약이 "채웠어요" 라고 거짓말한다(2026-09-15 실측).
          const applied = ref.current.onFound(id, dto)
          ref.current.onStatus(id, 'found')
          if (applied === 'mismatch') counts.mismatch += 1
          else counts.found += 1
        } catch (e) {
          if (isNotFound(e)) {
            // 404 는 오류가 아니라 **못 찾음**이다 — 값을 덮어쓰지 않고 그대로 둔다(§8-1).
            counts.notfound += 1
            ref.current.onStatus(id, 'notfound')
          } else if (isAbort(e)) {
            if (deadline.timedOut()) {
              counts.failed += 1
              ref.current.onStatus(id, 'failed')
            } else {
              // 사용자가 누른 취소 — 이 항목도 값 없이 남는다.
              session.canceled = true
              counts.skipped += 1
              ref.current.onStatus(id, 'canceled')
            }
          } else if (isToolUnavailable(e)) {
            // 503 = AI 도구 로그인 만료. **나머지도 전부 503 이다** — 12번 더 부르지 않는다.
            counts.failed += 1
            ref.current.onStatus(id, 'failed')
            stopped = errorMessage(e)
          } else {
            counts.failed += 1
            ref.current.onStatus(id, 'failed')
          }
        } finally {
          deadline.dispose()
          session.deadline = null
        }
      }

      if (sessionRef.current === session) {
        sessionRef.current = null
        setRun(null)
      }
      const summary = fillSummaryMessage(counts)
      ref.current.onDone(stopped === null ? summary : `${stopped} · ${summary}`, counts)
    })()
  }

  return { run, start, cancel }
}
