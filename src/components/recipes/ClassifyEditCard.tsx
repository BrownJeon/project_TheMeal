'use client'

/**
 * 상세에서 **분류를 그 자리에서 고치는** 카드 (설계안 §7-1(4)).
 *
 * URL·바코드로 등록하면 나라·난이도·시간·칼로리를 AI 가 채운다. 고치려고 전체 수정 시트를
 * 열어야 한다면 아무도 안 고치고, 그러면 틀린 값으로 추천에 걸린다.
 *
 * 접었을 때 **높이를 쓰지 않는다** — 칩 줄 끝의 버튼 하나로 열린다. 상세 화면은 이미
 * 4:5 미디어 때문에 본문이 접히는 선에 빠듯하다([[mobile-viewport-checklist]] §3).
 *
 * 배지는 **서버가 준 `aiFilled` 만** 보고 붙인다. 저장하면 서버가 그 필드를 목록에서 빼고
 * 돌려주므로 배지는 자동으로 사라진다 — 화면이 직접 지우지 않는다.
 */
import { useState } from 'react'
import { Btn, BtnRow, Card } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import ClassifyBlock from './ClassifyBlock'
import { CLASSIFY_FIELDS, anyAiFilled, classifyAiSet } from './aiFilled'
import { fromNum, toPositive } from './numText'
import { updateRecipe } from './recipeActions'
import { DEFAULT_CUISINE } from '@/lib/recipes/taxonomy'
import type { Difficulty, RecipeDetailDto } from '@/types/api'

export default function ClassifyEditCard({
  recipe,
  onSaved,
  onError,
  onClose,
}: {
  recipe: RecipeDetailDto
  onSaved: (next: RecipeDetailDto) => void
  onError: (message: string) => void
  onClose: () => void
}) {
  // 열 때의 레시피 값으로 시작한다. 시트와 달리 이 카드는 열릴 때 새로 마운트되므로
  // (부모가 `editing` 일 때만 렌더한다) 되채우는 효과가 필요 없다 — 효과로 폼을 되돌리면
  // 저장 직후 서버 값이 사용자가 친 값을 덮는 경합이 생긴다.
  const [cuisine, setCuisine] = useState<string>(recipe.cuisine ?? DEFAULT_CUISINE)
  const [difficulty, setDifficulty] = useState<Difficulty>(recipe.difficulty)
  const [cookTime, setCookTime] = useState(fromNum(recipe.cookTimeMin))
  const [calories, setCalories] = useState(fromNum(recipe.calories))
  const [busy, setBusy] = useState(false)

  function save() {
    const time = toPositive(cookTime)
    const kcal = toPositive(calories)
    if (!time || !kcal) {
      onError('조리 시간과 칼로리를 채워야 추천 조건에 걸립니다')
      return
    }
    setBusy(true)
    void (async () => {
      try {
        // 분류 네 값만 보낸다 — 손대지 않은 필드를 되보내면 서버가 "사용자가 고쳤다"고 보고
        // 그 필드의 `AI가 채운 값` 배지까지 지울 수 있다.
        const next = await updateRecipe(recipe.id, {
          cuisine,
          difficulty,
          cookTimeMin: time,
          calories: kcal,
        })
        onSaved(next)
      } catch (e) {
        onError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <Card className="mt-2.5">
      <ClassifyBlock
        cuisine={cuisine}
        onCuisine={setCuisine}
        difficulty={difficulty}
        onDifficulty={setDifficulty}
        cookTime={cookTime}
        onCookTime={setCookTime}
        calories={calories}
        onCalories={setCalories}
        aiNote={anyAiFilled(recipe.aiFilled, CLASSIFY_FIELDS)}
        aiFields={classifyAiSet(recipe.aiFilled)}
        disabled={busy}
      />
      {/* 확정 → 취소 순서(§11). 확정 동작이라 `size="sm"`(38px)을 쓰지 않는다 —
          터치 타겟 44px 규칙([[mobile-viewport-checklist]]) */}
      <BtnRow>
        <Btn onClick={save} disabled={busy}>
          분류 저장
        </Btn>
        <Btn variant="ghost" onClick={onClose} disabled={busy}>
          취소
        </Btn>
      </BtnRow>
    </Card>
  )
}
