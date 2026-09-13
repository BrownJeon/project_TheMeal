'use client'

/**
 * S9b 셀 편집 시트 — 레시피로 갈아 끼우거나 직접 입력하거나 비운다.
 *
 * **여기서는 저장하지 않는다.** 고친 값은 초안(`days`)에 들어가고, 달력에 들어가는 것은
 * `달력에 저장` 한 번뿐이다(셀마다 왕복하면 14일×4끼니 = 56 요청이고 중간 실패 시 반만
 * 저장된 계획표가 남는다).
 *
 * 호출부가 `editing !== null` 일 때만 그리므로 **열 때마다 새로 마운트**된다 — 이전 칸의
 * 검색어·선택이 남지 않는다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import { Btn, BtnRow, EmptyBlock, ErrorBlock, Field, LoadingBlock } from '@/components/common/ui'
import UnitInput from '@/components/common/UnitInput'
import { errorMessage } from '@/components/common/api'
import { DOW, fmtNum, parseIso } from '@/components/common/format'
import ChipRow from '@/components/recipes/ChipRow'
import { MediaSurface } from '@/components/recipes/RecipeMedia'
import { fetchRecipes } from '@/components/recipes/recipeActions'
import { SLOT_LABEL, type MealSlot, type RecommendPlanCellDto, type RecipeSummaryDto } from '@/types/api'

const PAGE = 30

type Tab = 'recipe' | 'manual'

const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'recipe', label: '내 레시피에서' },
  { value: 'manual', label: '직접 입력' },
]

function titleOf(date: string, slot: MealSlot): string {
  const d = parseIso(date)
  return `${d.getMonth() + 1}/${d.getDate()} (${DOW[d.getDay()]}) ${SLOT_LABEL[slot]}`
}

export default function PlanCellSheet({
  date,
  slot,
  cell,
  onApply,
  onClear,
  onClose,
}: {
  date: string
  slot: MealSlot
  cell: RecommendPlanCellDto | null
  onApply: (next: RecommendPlanCellDto) => void
  onClear: () => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>('recipe')
  const [name, setName] = useState(cell?.name ?? '')
  const [calories, setCalories] = useState<number | null>(cell?.calories ?? null)
  const [recipeId, setRecipeId] = useState<string | null>(cell?.recipeId ?? null)

  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<RecipeSummaryDto[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  // 타자마다 요청하면 모바일에서 왕복이 쌓인다(목록 화면과 같은 300ms).
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(t)
  }, [qInput])

  useEffect(() => {
    let alive = true
    setLoading(true)
    void (async () => {
      try {
        const res = await fetchRecipes({ q, sort: 'recent', limit: PAGE })
        if (!alive) return
        setItems(res.items)
        setListError(null)
      } catch (e) {
        if (alive) setListError(errorMessage(e))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [q])

  function pick(r: RecipeSummaryDto) {
    setRecipeId(r.id)
    setName(r.title)
    setCalories(r.calories)
  }

  const trimmed = name.trim()

  return (
    <Sheet open onClose={onClose} title={titleOf(date, slot)}>
      <div className="mt-2">
        <ChipRow options={TABS} value={tab} onChange={setTab} ariaLabel="입력 방식" bleed={false} />
      </div>

      {tab === 'recipe' ? (
        <div className="mt-2.5 flex min-w-0 flex-col gap-2">
          <input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="레시피 검색"
            aria-label="레시피 검색"
            className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
          {listError ? (
            <ErrorBlock message={listError} onRetry={() => setQ((v) => v)} />
          ) : loading ? (
            <LoadingBlock />
          ) : items.length === 0 ? (
            <EmptyBlock>
              {q ? `'${q}' 에 맞는 레시피가 없습니다` : '저장된 레시피가 없습니다 — 직접 입력을 쓰세요'}
            </EmptyBlock>
          ) : (
            <div className="min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
              {items.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={recipeId === r.id}
                  onClick={() => pick(r)}
                  className={`flex min-h-[56px] w-full min-w-0 items-center gap-2 border-b border-line py-2 text-left last:border-b-0 ${
                    recipeId === r.id ? 'text-accent' : ''
                  }`}
                >
                  <span className="h-11 w-11 flex-none overflow-hidden rounded-[10px]">
                    <MediaSurface
                      id={r.id}
                      label={r.title.slice(0, 2)}
                      hasThumb={r.hasThumb}
                      ratio={false}
                      radius="rounded-[10px]"
                      labelClass="text-[13px]"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block max-w-full truncate font-medium [overflow-wrap:anywhere]">
                      {r.title}
                    </span>
                    <span className="block max-w-full truncate text-xs text-ink3 tabular-nums">
                      {r.calories === null ? '칼로리 모름' : `${fmtNum(r.calories)} kcal / 1인분`}
                    </span>
                  </span>
                  {recipeId === r.id ? <span className="flex-none text-[13px]">선택됨</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2.5 flex min-w-0 flex-col gap-2.5">
          <Field label="이름" htmlFor="cell-name">
            <input
              id="cell-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                // 이름을 손으로 고치면 더 이상 그 레시피가 아니다 — 연결을 끊는다.
                setRecipeId(null)
              }}
              placeholder="예: 닭가슴살 샐러드"
              className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
            />
          </Field>
          <Field label="칼로리" className="max-w-[190px]">
            <UnitInput
              unit="kcal"
              type="number"
              inputMode="numeric"
              min={0}
              max={5000}
              aria-label="칼로리"
              value={calories === null ? '' : String(calories)}
              onChange={(e) => {
                const raw = e.target.value
                setCalories(raw === '' ? null : Number(raw))
              }}
            />
          </Field>
          <p className="text-[11px] leading-relaxed text-ink3">
            칼로리를 비우면 <b className="font-semibold">모름</b>으로 저장됩니다 — `0` 으로 적지
            마세요(하루 합계가 조용히 낮아집니다).
          </p>
        </div>
      )}

      <BtnRow>
        <Btn
          disabled={trimmed === ''}
          onClick={() =>
            onApply({
              slot,
              name: trimmed,
              calories: calories !== null && Number.isFinite(calories) ? Math.round(calories) : null,
              recipeId,
            })
          }
        >
          이 칸에 넣기
        </Btn>
        <Btn variant="danger" onClick={onClear}>
          이 칸 비우기
        </Btn>
      </BtnRow>
    </Sheet>
  )
}
