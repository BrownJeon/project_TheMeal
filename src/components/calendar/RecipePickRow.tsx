'use client'

/**
 * 레시피 선택 탭의 한 줄 (데모 S11 `#pick-list .item`).
 *
 * 한 줄에 **썸네일 · 제목 · 1인분 칼로리 · −/+ · 환산 칼로리**가 들어간다. 360px 에서
 * 고정 폭이 204px(썸네일 44 + −/+ 144 + 간격)이라 **제목은 반드시 줄어야 한다** — 그래서
 * `min-w-0 flex-1` + `max-w-full` + `overflow-wrap:anywhere` + 줄임을 함께 건다
 * ([[mobile-viewport-checklist]] — 셋 중 하나라도 빠지면 띄어쓰기 없는 긴 제목이 프레임을
 * 뚫는다. Phase 2 에서 실제로 1,101px 까지 늘어났다).
 *
 * −/+ 는 44px 를 지킨다(모바일 UI 원칙). 데모의 `chip sm`(30px)을 그대로 옮기면 배수를
 * 한 번에 못 맞춰 여러 번 누르게 되는데, 이 버튼은 여러 번 누르는 것이 정상 동작이라
 * 특히 크기가 중요하다.
 */
import { MediaSurface } from '@/components/recipes/RecipeMedia'
import { fmtNum } from '@/components/common/format'
import { MAX_SERVINGS, fmtServings, stepServings } from './mealFlow'
import type { RecipeSummaryDto } from '@/types/api'

const STEP_BTN =
  'grid h-11 w-11 flex-none place-items-center rounded-[10px] border border-line bg-surface text-[17px] leading-none text-ink2 disabled:opacity-40'

export default function RecipePickRow({
  recipe,
  servings,
  /** `1인분 칼로리 × 배수`. 모르면 null — `0 kcal` 로 적으면 "0칼로리"가 된다. */
  scaledCalories,
  onServings,
}: {
  recipe: RecipeSummaryDto
  servings: number
  scaledCalories: number | null
  onServings: (next: number) => void
}) {
  return (
    <div className="flex min-h-[56px] min-w-0 items-center gap-2 border-b border-line py-2 last:border-b-0">
      <div className="h-11 w-11 flex-none overflow-hidden rounded-[10px]">
        <MediaSurface
          id={recipe.id}
          label={recipe.title.slice(0, 2)}
          hasThumb={recipe.hasThumb}
          ratio={false}
          radius="rounded-[10px]"
          labelClass="text-[13px]"
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className="max-w-full truncate font-medium [overflow-wrap:anywhere]">
          {recipe.title}
        </div>
        <div className="max-w-full truncate text-xs text-ink3 tabular-nums">
          {recipe.calories === null ? '칼로리 모름' : `${fmtNum(recipe.calories)} kcal / 1인분`}
        </div>
      </div>

      <div className="flex-none text-right">
        <div className="flex flex-none items-center gap-1">
          <button
            type="button"
            aria-label={`${recipe.title} 줄이기`}
            disabled={servings <= 0}
            onClick={() => onServings(stepServings(servings, -1))}
            className={STEP_BTN}
          >
            −
          </button>
          <span className="w-[52px] text-center text-[13px] font-medium tabular-nums">
            {fmtServings(servings)}
          </span>
          <button
            type="button"
            aria-label={`${recipe.title} 늘리기`}
            disabled={servings >= MAX_SERVINGS}
            onClick={() => onServings(stepServings(servings, 1))}
            className={STEP_BTN}
          >
            +
          </button>
        </div>
        <div className={`mt-0.5 text-xs tabular-nums ${servings > 0 ? 'text-ink2' : 'text-ink3'}`}>
          = {scaledCalories === null ? '—' : fmtNum(scaledCalories)} kcal
        </div>
      </div>
    </div>
  )
}
