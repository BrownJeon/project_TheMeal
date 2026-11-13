'use client'

/**
 * 재료 영양 **합계 카드** (task-014 가이드 §6 · Leader 판단 ①③).
 *
 * ── 총량과 1인분을 **나란히** 보여 준다 ────────────────────────────────────
 * 재료를 더한 값은 레시피 **한 판 전체**고, `Recipe.calories` 는 **1인분**이다. 둘을 섞으면
 * 저장값이 조용히 배수로 틀어지고 저장된 뒤에는 어느 쪽이었는지 알 방법이 없다. 그래서
 * 접거나 토글하지 않고 두 줄을 동시에 둔다(`nutritionScale.ts` 머리말과 같은 경계).
 *
 * ── `6/10` 만으로는 부족하다 ───────────────────────────────────────────────
 * 빠진 4개가 `소금·후추·참기름` 이면 합계는 사실상 맞고, `삼겹살 300g` 이 빠졌으면 반토막이다.
 * 같은 `6/10` 인데 사용자가 내려야 할 판단이 정반대다 — 그래서 **못 센 재료 이름**과,
 * `영양 못 찾음`/`수량 비었음` **두 갈래**를 나눠 적는다(할 일이 다르다: 돋보기 / 수량 입력).
 *
 * ── 값은 화면이 더하지 않는다 ──────────────────────────────────────────────
 * 전부 `summarizeIngredientNutrition`(`lib/recipes/nutrition.ts`)이 준 것이다 — **서버가
 * 저장할 때 부르는 바로 그 함수**다. 반올림 자리수가 한 곳만 달라도 "화면이 보여준 값"과
 * "저장된 값"이 갈라지고, 저장된 뒤에는 못 되돌린다.
 */
import ConfirmButton from '@/components/common/ConfirmButton'
import { Badge, Btn, Card } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import type { Macros, RecipeNutritionSummaryDto } from '@/types/api'

/** 탄단지 점 — AI 편집의 비교 줄(task-019)도 **같은 색·같은 순서**를 쓴다. */
export const MACRO_LEGEND = [
  { key: 'carbG', label: '탄', color: 'var(--carb)' },
  { key: 'proteinG', label: '단', color: 'var(--protein)' },
  { key: 'fatG', label: '지', color: 'var(--fat)' },
] as const

/**
 * 그램은 **소수 1자리까지 그대로** 보여 준다(`fmtNum` 은 정수로 접는다).
 *
 * 서버가 저장하는 값이 `roundMacros` 로 소수 1자리이고, 아래 영양 입력칸도 그 값을 그대로
 * 띄운다 — 카드만 `28`, 250px 아래 입력칸은 `27.5` 로 보이면 **같은 값이 두 숫자로** 읽힌다.
 * 칼로리는 서버가 이미 정수로 접으므로 `fmtNum` 그대로다.
 */
export const fmtGram = (n: number): string =>
  n.toLocaleString('ko-KR', { maximumFractionDigits: 1 })

/** `소금 · 후추 · 참기름 외 2개` — 이름을 보면 무시해도 되는지 사용자가 안다. */
export function namesText(names: readonly string[], max = 3): string {
  const head = names.slice(0, max).join(' · ')
  const rest = names.length - Math.min(names.length, max)
  return rest > 0 ? `${head} 외 ${rest}개` : head
}

// ── 덮어쓰기 문구 (두 화면이 **같은 문장**을 쓴다) ────────────────────────────
//
// task-019 의 AI 편집도 "재료 합계로 영양 네 칸을 덮는" 같은 일을 한다(결정 ③-A). 문구를
// 그쪽에 다시 적으면 한쪽만 고쳐졌을 때 **같은 동작이 두 가지 말로** 설명된다 — 사용자는
// 어느 쪽이 사실인지 알 수 없다. 그래서 문장을 만드는 함수를 여기서 내보낸다.

/** **누르기 전에** 보여 주는 차이. 누른 뒤에 알리면 되돌릴 길을 요구하게 된다. */
export function nutritionApplyDiffLine(current: number | null, next: number): string {
  return current === null
    ? `영양칸이 비어 있습니다 — ${fmtNum(next)}kcal 가 들어갑니다`
    : `지금 영양칸 ${fmtNum(current)}kcal → ${fmtNum(next)}kcal 로 바뀝니다`
}

/**
 * 한 번 더 묻는 문구. **부분합이면 분모를 말한다** — `8개 중 5개만 더한 값`으로 저장값을
 * 덮는 것이 이 확인의 쟁점이다.
 */
export function nutritionApplyConfirmLabel(opts: {
  partial: boolean
  countedCount: number
  current: number | null
  next: number
  hasExistingNutrition: boolean
}): string {
  const { partial, countedCount, current, next, hasExistingNutrition } = opts
  if (partial) {
    return hasExistingNutrition
      ? `${countedCount}개만 더한 값으로 ${fmtNum(current ?? 0)} → ${fmtNum(next)} 을 덮어쓸까요?`
      : `${countedCount}개만 더한 값입니다 — 넣을까요?`
  }
  return `${fmtNum(current ?? 0)} → ${fmtNum(next)} 으로 덮어쓸까요?`
}

function MacroLine({ label, macros }: { label: React.ReactNode; macros: Macros }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="flex-none text-[11.5px] text-ink2">{label}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <b className="text-[15px] tabular-nums">{fmtNum(macros.calories)}</b>
        <span className="text-[11px] text-ink3"> kcal</span>
        {MACRO_LEGEND.map((m) => (
          <span key={m.key} className="ml-2 whitespace-nowrap text-[11.5px] text-ink2">
            <b
              className="mr-1 inline-block h-2 w-2 rounded-[2px] align-[-1px]"
              style={{ background: m.color }}
              aria-hidden="true"
            />
            {m.label} <span className="tabular-nums">{fmtGram(macros[m.key])}</span>
          </span>
        ))}
      </span>
    </div>
  )
}

export default function IngredientSumCard({
  summary,
  missingNames,
  noAmountNames,
  staleCount,
  applied,
  hasExistingNutrition,
  currentCalories,
  undoLabel,
  onApply,
  onUndo,
  disabled = false,
}: {
  summary: RecipeNutritionSummaryDto
  /** 영양을 아직 못 찾은 재료 이름(계약의 요약에는 개수만 있다 — 이름은 화면이 만든다). */
  missingNames: string[]
  /** 영양은 아는데 **수량이 비어** 못 센 재료 이름. */
  noAmountNames: string[]
  staleCount: number
  /** `영양칸에 넣기` 가 켜져 있나 — 켜진 동안 네 칸은 파생값이다. */
  applied: boolean
  /** 지금 영양 네 칸에 값이 하나라도 있나(덮어쓰기 확인이 필요한지). */
  hasExistingNutrition: boolean
  currentCalories: number | null
  /**
   * 되돌리기 링크 문구. `null` 이면 링크를 그리지 않는다.
   *
   * **직전 값이 비어 있었어도 링크는 남아야 한다** — 숫자로만 만들면 "빈 칸이었다"가
   * `null` 과 구분되지 않아, 비어 있던 영양칸에 넣은 사용자는 되돌릴 길이 없어진다.
   */
  undoLabel: string | null
  onApply: () => void
  onUndo: () => void
  disabled?: boolean
}) {
  const { countedCount, ingredientCount, partial, total, perServing, servings } = summary

  // **아무것도 못 셌으면 카드를 그리지 않는다** — `0 kcal 짜리 레시피` 로 읽힌다.
  if (countedCount === 0) return null

  const next = perServing.calories
  const diffLine = nutritionApplyDiffLine(currentCalories, next)

  // 되돌릴 수 없는 덮어쓰기·부분합은 **두 번 묻는다**. 둘 다 아니면 한 번이다 —
  // 평소에 귀찮게 하면 확인 단계 자체가 무시된다.
  const needsConfirm = partial || hasExistingNutrition
  const confirmLabel = nutritionApplyConfirmLabel({
    partial,
    countedCount,
    current: currentCalories,
    next,
    hasExistingNutrition,
  })

  return (
    <Card flat className="mt-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <b className="flex-none text-[13px]">재료 합계</b>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink2">
          재료 {ingredientCount}개 중 {countedCount}개
        </span>
        {partial ? <Badge tone="warn">부분합</Badge> : null}
      </div>

      <div className="mt-2 flex min-w-0 flex-col gap-1">
        <MacroLine label="총량" macros={total} />
        <MacroLine
          label={servings > 1 ? `1인분(${servings}인분 기준)` : '1인분으로 봅니다'}
          macros={perServing}
        />
      </div>

      {missingNames.length > 0 || noAmountNames.length > 0 || staleCount > 0 ? (
        <div className="mt-2 flex min-w-0 flex-col gap-0.5 text-[11px] leading-relaxed text-ink2 [overflow-wrap:anywhere]">
          {/* 두 갈래를 **나눠** 적는다 — 전자는 돋보기, 후자는 수량 입력이다.
              한 줄로 뭉치면 `소금 약간` 을 몇 번이고 다시 검색하게 된다. */}
          {missingNames.length > 0 ? (
            // **`못 찾은` 이라고 쓰지 않는다** — 아직 찾아 보지도 않은 줄이 대부분이고, 그렇게
            // 쓰면 사용자가 "검색해도 없는 재료" 로 읽고 돋보기를 안 누른다.
            <div>영양이 없어 못 센 재료: {namesText(missingNames)}</div>
          ) : null}
          {noAmountNames.length > 0 ? (
            <div>수량이 비어 못 센 재료: {namesText(noAmountNames)}</div>
          ) : null}
          {staleCount > 0 ? (
            <div>이름이 바뀐 재료 {staleCount}개 — 값은 옛 이름 기준입니다</div>
          ) : null}
        </div>
      ) : null}

      {applied ? (
        <div className="mt-2.5 flex min-w-0 flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 flex-1 text-[11.5px] text-ink2">
            영양칸이 <b>재료 합계</b>를 따라갑니다 — 저장할 때 서버가 재료로 다시 계산합니다.
          </span>
          {undoLabel === null ? null : (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex h-11 flex-none items-center text-[12.5px] font-semibold text-accent"
            >
              {undoLabel}
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2.5 min-w-0">
          {needsConfirm ? (
            <ConfirmButton
              label="아래 영양 (1인분) 칸에 넣기"
              confirmLabel={confirmLabel}
              disabled={disabled}
              onConfirm={onApply}
              className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-accent px-4 text-center text-[13.5px] font-semibold leading-tight text-on-accent disabled:opacity-40"
            />
          ) : (
            <Btn onClick={onApply} disabled={disabled} className="w-full">
              아래 영양 (1인분) 칸에 넣기
            </Btn>
          )}
          {/* **누르기 전에** 차이를 보여 준다 — 누른 뒤에 알리는 UI 는 되돌릴 길을
              요구하지만, 미리 보여 주면 대부분 안 누른다. */}
          <div className="mt-1.5 text-[11px] text-ink3 [overflow-wrap:anywhere]">{diffLine}</div>
        </div>
      )}
    </Card>
  )
}
