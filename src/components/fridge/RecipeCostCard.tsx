'use client'

/**
 * 레시피 상세의 **재료 총액** 줄 (데모 S4 `#rd-cost`).
 *
 * 값은 `GET /api/recipes/:id/cost` 가 준 것을 **그대로** 쓴다. 화면이 재고 단가를 다시
 * 곱하면 단위 환산 규칙(같은 계열끼리만)이 두 곳에 생겨 조용히 갈라진다.
 *
 * **아는 만큼만 말한다**(§7-3): 하나라도 빠졌으면 `5,100원~` 이고, 무엇을 왜 뺐는지
 * (`3/7개 기준 · 제외 재고 없음 2·단위 다름 2`)를 함께 보여 준다. 총액만 보여주면
 * 사용자는 그게 전체 비용인 줄 안다.
 *
 * 재고가 비어 있으면 `—` 가 정상이다 — 값을 지어내지 않는다.
 */
import { useEffect, useState } from 'react'
import { Card } from '@/components/common/ui'
import { fetchRecipeCost } from './inventoryActions'
import { recipeCostText } from './fridgeView'
import type { RecipeCostDto } from '@/types/api'

export default function RecipeCostCard({ recipeId }: { recipeId: string }) {
  const [cost, setCost] = useState<RecipeCostDto | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const next = await fetchRecipeCost(recipeId)
        if (alive) setCost(next)
      } catch {
        // 재료비는 **곁들이 정보**다 — 못 받아도 레시피 상세는 그대로 보여야 한다.
        if (alive) setFailed(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [recipeId])

  // 실패하면 자리도 만들지 않는다. 빈 줄을 남기면 "0원"으로 읽힌다.
  if (failed) return null
  if (!cost) {
    return (
      <Card flat className="mt-2">
        <div className="text-[13px] text-ink3">재료 총액 계산 중…</div>
      </Card>
    )
  }

  const { amount, suffix } = recipeCostText(cost)
  return (
    <Card flat className="mt-2">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span className="min-w-0 text-[13px] text-ink2">
          재료 총액{' '}
          <span className="max-w-full text-[11px] text-ink3 [overflow-wrap:anywhere]">
            {cost.note}
          </span>
        </span>
        <span className="flex-none whitespace-nowrap">
          <b className="text-[19px] font-medium tabular-nums">{amount}</b>
          {suffix ? <span className="ml-0.5 text-xs text-ink3">{suffix}</span> : null}
        </span>
      </div>
    </Card>
  )
}
