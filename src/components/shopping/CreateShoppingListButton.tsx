'use client'

/**
 * 레시피 상세 → **장보기 목록 만들기** (데모 S4 액션 · 설계안 §7-3).
 *
 * **부족한 재료만 담는 판정은 서버가 한다.** 화면이 `owned` 를 보고 골라 보내면, 보내는
 * 사이 재고가 바뀌었을 때 이미 산 것이 또 담긴다 — 보유/부족은 저장된 플래그가 아니라
 * 조회 시점에 재고를 대조한 파생값이기 때문이다.
 *
 * 만든 뒤에는 `?from=recipe&recipeId=…` 를 달고 장보기로 간다. **완료 후 돌아올 곳**을
 * 알려 주기 위해서다 — 장보기는 냉장고·레시피 상세·추천 세 곳에서 들어오므로 복귀 대상을
 * 한 곳으로 고정하면 안 된다.
 */
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Btn } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { createShoppingList } from './shoppingActions'

export default function CreateShoppingListButton({
  recipeId,
  onError,
}: {
  recipeId: string
  onError: (message: string) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  return (
    <Btn
      variant="ghost"
      className="w-full"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void (async () => {
          try {
            const list = await createShoppingList({ recipeId })
            const q = new URLSearchParams({ from: 'recipe', recipeId })
            router.push(`/fridge/shopping/${encodeURIComponent(list.id)}?${q.toString()}`)
          } catch (e) {
            onError(errorMessage(e))
            setBusy(false)
          }
        })()
      }}
    >
      {busy ? '만드는 중…' : '장보기 목록 만들기'}
    </Btn>
  )
}
