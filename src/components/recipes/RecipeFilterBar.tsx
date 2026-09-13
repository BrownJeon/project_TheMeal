'use client'

/**
 * 검색 + 필터 칩 (데모 S2).
 *
 * 칩 정의는 **`taxonomy.RECIPE_FILTER_CHIPS` 하나**에서 온다 — 칩 낱말과 실제 쿼리가
 * 다른 곳에 적히면 "눌러도 아무것도 안 나오는 칩"이 생긴다(설계안 §7-1(4)).
 * 한 번에 하나만 선택되는 라디오 방식이고, 복수 조건은 검색어와 조합한다(§7-1(2)).
 */
import ChipRow, { type ChipOption } from './ChipRow'
import { RECIPE_FILTER_CHIPS } from '@/lib/recipes/taxonomy'

export type FilterKey = string
export const DEFAULT_FILTER: FilterKey = RECIPE_FILTER_CHIPS[0].key

export const filterOf = (key: FilterKey) =>
  RECIPE_FILTER_CHIPS.find((c) => c.key === key) ?? RECIPE_FILTER_CHIPS[0]

const FILTER_OPTIONS: ChipOption<string>[] = RECIPE_FILTER_CHIPS.map((c) => ({
  value: c.key,
  label: c.label,
}))

export default function RecipeFilterBar({
  q,
  onQ,
  filter,
  onFilter,
}: {
  q: string
  onQ: (v: string) => void
  filter: FilterKey
  onFilter: (v: FilterKey) => void
}) {
  return (
    <div className="min-w-0">
      <input
        value={q}
        onChange={(e) => onQ(e.target.value)}
        type="search"
        aria-label="레시피 검색"
        placeholder="음식 · 식재료 · 태그 검색 (예: 두부, 매운, 15분)"
        className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
      />
      <div className="mt-2.5">
        <ChipRow
          options={FILTER_OPTIONS}
          value={filter}
          onChange={onFilter}
          ariaLabel="레시피 필터"
        />
      </div>
    </div>
  )
}
