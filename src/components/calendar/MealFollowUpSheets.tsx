'use client'

/**
 * 레시피로 끼니를 남긴 뒤 이어지는 **시트 행렬**을 한 곳에서 돌린다.
 *
 * ```
 * 기록 저장 → (450ms) 평가 S11b → (450ms) 재료 차감 제안 S11a → 다음 레시피 …
 * ```
 *
 * **열림 플래그를 시트마다 두지 않는다.** 세 시트가 연달아 뜨는 흐름에서 플래그가 여럿이면
 * 닫기와 열기의 순서가 한 번만 어긋나도 두 개가 겹쳐 보인다. 여기서는 "지금 어떤 시트인지"가
 * `Flow` **값 하나**이고, 전이는 `mealFlow.ts` 의 순수 함수가 정한다(테스트가 순서를 고정한다).
 *
 * 사이 구간(`kind:'wait'`)에는 시트가 없다 — 데모의 `closeSheets() + setTimeout(…,450)` 에
 * 해당한다. 차감으로 넘어가는 구간에서는 **제안을 미리 받아 둔다**: 제안이 비면 시트를 아예
 * 열지 않아야 하는데(빈 시트는 "뭘 하라는 거지"가 된다) 그 사실은 조회해 봐야 안다.
 */
import { useEffect, useRef } from 'react'
import MealRatingSheet from './MealRatingSheet'
import DeductSuggestSheet from './DeductSuggestSheet'
import { fetchDeductSuggestions } from './deductActions'
import { SHEET_GAP_MS, afterDeduct, afterRating, flowPosition, type Flow } from './mealFlow'

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export default function MealFollowUpSheets({
  flow,
  onFlow,
  onToast,
  onChanged,
}: {
  flow: Flow
  onFlow: (next: Flow) => void
  onToast: (message: string) => void
  /** 평가가 `MealLog.rating` 을 바꾸므로 그날 요약을 다시 받게 한다. */
  onChanged: () => void
}) {
  // 콜백을 ref 로 들고 effect 의존성에서 뺀다 — 호출부가 매 렌더마다 새 함수를 넘기면
  // 450ms 타이머가 매번 다시 시작돼 **다음 시트가 영영 안 열린다.**
  const cb = useRef({ onFlow, onToast, onChanged })
  useEffect(() => {
    cb.current = { onFlow, onToast, onChanged }
  })

  useEffect(() => {
    if (flow === null || flow.kind !== 'wait') return
    const waiting = flow
    let cancelled = false

    void (async () => {
      if (waiting.next === 'rating') {
        await delay(SHEET_GAP_MS)
        if (cancelled) return
        cb.current.onFlow({ kind: 'rating', target: waiting.target, rest: waiting.rest })
        return
      }

      // 조회와 간격을 **함께** 돌린다 — 순서대로 하면 450ms + 왕복만큼 빈 화면이 이어진다.
      try {
        const [res] = await Promise.all([
          fetchDeductSuggestions(waiting.target.recipeId, waiting.target.servings),
          delay(SHEET_GAP_MS),
        ])
        if (cancelled) return
        if (res.items.length === 0) {
          cb.current.onFlow(afterDeduct(waiting))
          return
        }
        cb.current.onFlow({
          kind: 'deduct',
          target: waiting.target,
          rest: waiting.rest,
          items: res.items,
        })
      } catch {
        // 제안을 못 받아도 **기록은 이미 남았다.** 여기서 오류를 띄우면 "기록이 실패했나"로
        // 읽힌다 — 조용히 건너뛴다. 차감은 냉장고에서 언제든 할 수 있다.
        if (!cancelled) cb.current.onFlow(afterDeduct(waiting))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [flow])

  if (flow === null || flow.kind === 'wait') return null

  const position = flowPosition(flow)

  if (flow.kind === 'rating') {
    const current = flow
    return (
      <MealRatingSheet
        // 대상이 바뀌면 상태를 새로 시작한다 — 앞 레시피의 별점이 남으면 엉뚱한 점수가 저장된다.
        key={current.target.logId}
        target={current.target}
        position={position}
        onSkip={(message) => {
          if (message) cb.current.onToast(message)
          cb.current.onFlow(afterRating(current))
        }}
        onSaved={(message) => {
          cb.current.onToast(message)
          cb.current.onChanged()
          cb.current.onFlow(afterRating(current))
        }}
      />
    )
  }

  const current = flow
  return (
    <DeductSuggestSheet
      key={current.target.logId}
      target={current.target}
      items={current.items}
      position={position}
      onSkip={(message) => {
        if (message) cb.current.onToast(message)
        cb.current.onFlow(afterDeduct(current))
      }}
      onApplied={(message) => {
        cb.current.onToast(message)
        cb.current.onFlow(afterDeduct(current))
      }}
    />
  )
}
