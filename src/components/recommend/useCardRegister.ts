'use client'

/**
 * 카드 → 레시피 등록 — **'오늘 뭐먹지'와 '냉장고 털기'가 같은 규칙을 쓴다.**
 *
 * 두 화면이 각자 구현하면 "실패했을 때 카드를 넘기지 않는다" 같은 규칙이 한쪽에만 남는다.
 *
 * ── 성공해도 **달력으로 가지 않는다** ───────────────────────────────────────
 * 카드 → 레시피 등록 → **레시피 상세**다(§7-4-5 ⑤ · Leader 판단 ③). 달력 추가는 상세에서
 * 한다 — 기록이 레시피를 참조해야 나중에 영양·재료·조리법을 다시 볼 수 있다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { errorMessage } from '@/components/common/api'
import { registerRecipeFromCard } from './recommendActions'
import type { RecommendCardDto } from '@/types/api'

/** 토스트를 읽을 시간을 주고 넘어간다(장보기의 `LEAVE_DELAY_MS` 와 같은 방식). */
const LEAVE_DELAY_MS = 800

export function useCardRegister({
  show,
  onRegistered,
}: {
  show: (message: string) => void
  /** 성공했을 때만 부른다 — 덱은 여기서 인덱스를 넘긴다. */
  onRegistered?: (card: RecommendCardDto) => void
}) {
  const router = useRouter()
  const [registering, setRegistering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current)
    },
    [],
  )

  const register = useCallback(
    async (card: RecommendCardDto): Promise<boolean> => {
      setRegistering(true)
      setError(null)
      try {
        const res = await registerRecipeFromCard(card)
        onRegistered?.(card)
        show(`'${card.name}'을(를) 레시피에 등록했어요 · 상세에서 달력에 추가하세요`)
        if (leaveTimer.current) clearTimeout(leaveTimer.current)
        leaveTimer.current = setTimeout(
          () => router.push(`/recipes/${res.recipe.id}`),
          LEAVE_DELAY_MS,
        )
        return true
      } catch (e) {
        // **시트를 유지하고 인덱스도 넘기지 않는다** — 넘기면 실패한 카드가 사라진다.
        setError(errorMessage(e))
        return false
      } finally {
        setRegistering(false)
      }
    },
    [onRegistered, router, show],
  )

  const clearError = useCallback(() => setError(null), [])

  return { registering, error, clearError, register }
}
