'use client'

/**
 * 기록 시트의 **레시피 선택** 탭 (데모 S11 `#pane-pick`).
 *
 * −/+ 는 "몇 인분 먹었는지"를 고르는 것이다 — 레시피에 저장된 **1인분 영양값 × 인분 배수**
 * 로 기록된다(설계안 §7-5). `0인분` 은 고르지 않은 것이고, **하나도 안 골랐으면 저장을
 * 막는다**(데모: `먹은 양을 0.5인분 이상으로 정해 주세요`).
 *
 * 저장하면 `POST /api/meals` 에 `recipeId` 를 실어 보낸다 — **`source` 는 보내지 않는다.**
 * 서버가 `recipeId` 만 있고 계획이 없으면 `RECIPE` 로 정한다(라우트 주석 참조). 화면이
 * 정하게 두면 직접 입력 레시피에 엉뚱한 출처 배지가 붙는 부류의 사고가 난다.
 *
 * **목록 응답에는 탄·단·지가 없다**(`RecipeSummaryDto` 는 `calories` 뿐). 그래서 배수를
 * 0 보다 크게 올린 레시피만 상세를 받아 둔다 — 목록 전체의 상세를 미리 받으면 시트를 열
 * 때마다 수십 번 왕복한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Btn, BtnRow, Card, EmptyBlock, ErrorBlock, Field, LoadingBlock } from '@/components/common/ui'
import Segmented from '@/components/common/Segmented'
import RecipePickRow from './RecipePickRow'
import { createLog } from '@/components/common/mealActions'
import { fetchRecipe, fetchRecipes } from '@/components/recipes/recipeActions'
import { errorMessage } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import {
  PICK_MIN_MESSAGE,
  macroInput,
  pickTotals,
  scaleMacros,
  type PerServing,
  type RecipeMealTarget,
} from './mealFlow'
import { MEAL_SLOTS, SLOT_LABEL, type MealSlot, type RecipeDetailDto, type RecipeSummaryDto } from '@/types/api'

const PAGE = 30

const SLOT_OPTIONS = MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))

const MACRO_LEGEND = [
  { key: 'carbG', label: '탄', color: 'var(--carb)' },
  { key: 'proteinG', label: '단', color: 'var(--protein)' },
  { key: 'fatG', label: '지', color: 'var(--fat)' },
] as const

const perServingOf = (d: RecipeDetailDto): PerServing => ({
  calories: d.calories,
  carbG: d.carbG,
  proteinG: d.proteinG,
  fatG: d.fatG,
})

/** 상세를 아직 못 받았으면 목록의 칼로리만 안다 — 탄·단·지는 `null`(모름)이다. */
const perServingOfSummary = (r: RecipeSummaryDto): PerServing => ({
  calories: r.calories,
  carbG: null,
  proteinG: null,
  fatG: null,
})

export default function RecipePickPane({
  date,
  slot,
  onSlot,
  onClose,
  onSaved,
}: {
  date: string
  /** 끼니는 시트가 들고 있는 값이다 — 탭을 오가도 고른 끼니가 유지된다. */
  slot: MealSlot
  onSlot: (slot: MealSlot) => void
  onClose: () => void
  /** 저장된 끼니들 — 호출부가 평가 → 차감 제안 순으로 이어 간다. */
  onSaved: (targets: RecipeMealTarget[], message: string) => void
}) {
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<RecipeSummaryDto[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [mult, setMult] = useState<Record<string, number>>({})
  const [details, setDetails] = useState<Record<string, RecipeDetailDto>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** 같은 레시피를 두 번 받지 않기 위한 진행 중 표시 — 화면을 다시 그릴 필요가 없어 ref 다. */
  const inFlight = useRef<Set<string>>(new Set())

  // 타자마다 요청하면 모바일에서 왕복이 쌓인다(목록 화면과 같은 300ms).
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(t)
  }, [qInput])

  const load = useCallback(async (keyword: string) => {
    setLoading(true)
    try {
      const res = await fetchRecipes({ q: keyword, sort: 'recent', limit: PAGE })
      setItems(res.items)
      setListError(null)
    } catch (e) {
      setListError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(q)
  }, [q, load])

  /** 배수를 0 보다 크게 올린 레시피 중 아직 상세가 없는 것. */
  const needDetail = useMemo(
    () => items.filter((r) => (mult[r.id] ?? 0) > 0 && details[r.id] === undefined).map((r) => r.id),
    [items, mult, details],
  )

  useEffect(() => {
    if (needDetail.length === 0) return
    void (async () => {
      for (const id of needDetail) {
        if (inFlight.current.has(id)) continue
        inFlight.current.add(id)
        try {
          const d = await fetchRecipe(id)
          setDetails((m) => ({ ...m, [id]: d }))
        } catch {
          // 조용히 넘긴다 — 합계에서 탄·단·지만 빠지고, 저장할 때 다시 부르며 그때 알린다.
        } finally {
          inFlight.current.delete(id)
        }
      }
    })()
  }, [needDetail])

  const chosen = useMemo(
    () => items.filter((r) => (mult[r.id] ?? 0) > 0),
    [items, mult],
  )

  const totals = useMemo(
    () =>
      pickTotals(
        chosen.map((r) => ({
          per: details[r.id] ? perServingOf(details[r.id]) : perServingOfSummary(r),
          servings: mult[r.id] ?? 0,
        })),
      ),
    [chosen, details, mult],
  )

  function setServings(id: string, next: number) {
    setError(null)
    setMult((m) => ({ ...m, [id]: next }))
  }

  function save() {
    if (chosen.length === 0) {
      setError(PICK_MIN_MESSAGE)
      return
    }
    setBusy(true)
    setError(null)
    void (async () => {
      const targets: RecipeMealTarget[] = []
      let kcal = 0
      try {
        // **한 건씩 차례로** 보낸다. 병렬로 쏘면 실패했을 때 무엇이 저장됐는지 알 수 없고,
        // 이어지는 평가·차감도 순서가 뒤엉킨다.
        for (const r of chosen) {
          const d = details[r.id] ?? (await fetchRecipe(r.id))
          const servings = mult[r.id] ?? 0
          const scaled = scaleMacros(perServingOf(d), servings)
          const res = await createLog({
            date,
            slot,
            name: d.title,
            recipeId: d.id,
            ...macroInput(scaled),
          })
          kcal += scaled.calories ?? 0
          if (res.log) {
            targets.push({
              recipeId: d.id,
              title: d.title,
              servings,
              logId: res.log.id,
              rating: d.rating,
            })
          }
        }
      } catch (e) {
        setBusy(false)
        // 하나도 못 남겼으면 시트를 열어 둔 채 알린다(다시 누르면 된다). 일부라도 남았으면
        // **그 상태가 진짜**이므로 시트를 닫고 그만큼으로 이어 간다 — 열어 두면 다시 눌렀을 때
        // 같은 레시피가 두 번 기록된다.
        if (targets.length === 0) {
          setError(errorMessage(e))
          return
        }
        onSaved(targets, `${targets.length}개만 기록했습니다 — ${errorMessage(e)}`)
        return
      }
      onSaved(targets, `${targets.length}개 레시피 · ${fmtNum(kcal)} kcal로 기록했습니다`)
    })()
  }

  return (
    <div className="mt-3 flex min-w-0 flex-col gap-2.5">
      {/* 끼니는 직접 입력 탭에도 있다 — 같은 상태를 두 탭이 나눠 쓰므로 탭을 오가도 유지된다. */}
      <Field label="끼니">
        <Segmented options={SLOT_OPTIONS} value={slot} onChange={onSlot} ariaLabel="끼니" />
      </Field>

      <input
        value={qInput}
        onChange={(e) => setQInput(e.target.value)}
        placeholder="레시피 검색"
        aria-label="레시피 검색"
        className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
      />

      <p className="max-w-full text-xs leading-relaxed text-ink2">
        <b className="font-semibold">먹은 양</b>을 인분 단위로 고르세요 — 레시피의{' '}
        <b className="font-semibold">1인분 영양값 × 인분</b>으로 기록됩니다. 0인분이면 기록에서
        빠집니다.
      </p>

      {listError ? (
        <ErrorBlock message={listError} onRetry={() => void load(q)} />
      ) : loading ? (
        <LoadingBlock />
      ) : items.length === 0 ? (
        <EmptyBlock>
          {q ? `'${q}' 에 맞는 레시피가 없습니다` : '저장된 레시피가 없습니다 — 레시피 탭에서 먼저 등록해 주세요'}
        </EmptyBlock>
      ) : (
        <div className="min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
          {items.map((r) => {
            const servings = mult[r.id] ?? 0
            const per = details[r.id] ? perServingOf(details[r.id]) : perServingOfSummary(r)
            return (
              <RecipePickRow
                key={r.id}
                recipe={r}
                servings={servings}
                scaledCalories={scaleMacros(per, servings).calories}
                onServings={(next) => setServings(r.id, next)}
              />
            )
          })}
        </div>
      )}

      <Card flat className="mt-0.5">
        <div className="flex min-w-0 items-baseline justify-between gap-2">
          <span className="text-ink2">합계</span>
          <span className="min-w-0">
            <b className="text-xl tabular-nums">{fmtNum(totals.calories)}</b>{' '}
            <span className="text-xs text-ink3">kcal</span>
          </span>
        </div>
        {/* 범례 색·모양은 `MacroTargetBars` 와 같은 토큰(`--carb`/`--protein`/`--fat`)을 쓴다 —
            같은 탄·단·지가 화면마다 다른 색이면 무엇이 무엇인지 매번 다시 읽어야 한다. */}
        <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink2">
          {MACRO_LEGEND.map((m) => (
            <span key={m.key} className="whitespace-nowrap">
              <b
                className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]"
                style={{ background: m.color }}
                aria-hidden="true"
              />
              {m.label} <span className="tabular-nums">{totals[m.key]}</span>g
            </span>
          ))}
        </div>
        {totals.unknown > 0 ? (
          <div className="mt-1.5 text-[11px] leading-relaxed text-ink3">
            영양값이 없는 레시피 {totals.unknown}개는 합계에서 빠졌습니다 — 0 으로 기록됩니다.
          </div>
        ) : null}
      </Card>

      {error ? <ErrorBlock message={error} /> : null}

      <BtnRow>
        <Btn onClick={save} disabled={busy}>
          기록 저장
        </Btn>
        <Btn variant="ghost" onClick={onClose} disabled={busy}>
          취소
        </Btn>
      </BtnRow>

      <div className="text-[11px] leading-relaxed text-ink3">
        저장하면 <b className="font-semibold">맛 평가</b>와{' '}
        <b className="font-semibold">재료 차감 제안</b>이 차례로 뜹니다. 둘 다 건너뛸 수 있어요.
      </div>
    </div>
  )
}
