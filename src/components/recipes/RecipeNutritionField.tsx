'use client'

/**
 * 레시피 등록·수정 시트의 **영양 (1인분) 네 칸** (task-014 가이드 §6-4).
 *
 * ── 이 네 칸은 두 가지 모드를 오간다 ───────────────────────────────────────
 *   `applied === false` — 사용자가 친 값 그대로(지금까지와 완전히 동일)
 *   `applied === true`  — **재료 합계에서 나온 1인분 파생값.** 재료·분량을 고치면 따라온다
 *
 * 파생 모드에서 **한 글자라도 손으로 고치면 플래그를 꺼야 한다** — 안 끄면 서버가
 * `applyIngredientNutrition` 을 보고 재료로 다시 계산해 그 수정을 **조용히 버린다**
 * (계약 `RecipeInput.applyIngredientNutrition`). 그 끄기는 `onEdit` 을 받은 부모가 한다.
 *
 * ── `key` 로 remount 하지 않는 이유 ────────────────────────────────────────
 * `PhotoItemCard` 는 입력칸이 **타이핑 중인 문자열을 로컬 state 로** 들고 있어서, 바깥 값이
 * 바뀌면 `key` 를 갈아 remount 해야 했다. 여기 네 칸은 **부모가 통째로 controlled** 라
 * 파생값을 `value` 로 그냥 내려주면 된다. 오히려 `key` 를 걸면 **첫 타이핑에 플래그가 꺼지며
 * key 가 바뀌어 remount → 포커스가 날아간다**(그 뒤 타자가 아무 데도 안 들어간다).
 */
import UnitInput from '@/components/common/UnitInput'
import { fmtNum } from '@/components/common/format'
import type { MacroValues } from './nutritionScale'

export interface MacroText {
  calories: string
  carb: string
  protein: string
  fat: string
}

export type MacroKey = keyof MacroText

export default function RecipeNutritionField({
  fieldRef,
  shown,
  applied,
  servingCount,
  totals,
  onEdit,
}: {
  /** `영양칸에 넣기` 를 누른 뒤 여기로 스크롤한다(카드에서 250px 쯤 떨어져 있다). */
  fieldRef: React.RefObject<HTMLDivElement | null>
  /** 실제로 보여 줄 네 문자열 — `applied` 면 재료 합계의 1인분, 아니면 사용자 값. */
  shown: MacroText
  applied: boolean
  servingCount: number
  /** 1인분 × 분량. `null` 인 칸은 **0 으로 채우지 않는다**(모르는 값과 0 은 다르다). */
  totals: MacroValues
  onEdit: (key: MacroKey, value: string) => void
}) {
  const totalParts = [
    totals.calories === null ? null : `${fmtNum(totals.calories)}kcal`,
    totals.carbG === null ? null : `탄 ${fmtNum(totals.carbG)}g`,
    totals.proteinG === null ? null : `단 ${fmtNum(totals.proteinG)}g`,
    totals.fatG === null ? null : `지 ${fmtNum(totals.fatG)}g`,
  ].filter((v): v is string => v !== null)

  return (
    <div ref={fieldRef} className="min-w-0">
      <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[12.5px] font-medium text-ink2">영양 (1인분)</span>
        {applied ? (
          <span className="inline-flex h-[22px] flex-none items-center rounded-md bg-accent-soft px-2 text-[11.5px] font-semibold text-accent">
            재료 합계
          </span>
        ) : null}
      </div>
      {/* 360px 에서 4칸을 한 줄에 놓으면 칸당 78px 라 숫자와 단위가 겹친다 —
          Phase 1 기록 시트와 같은 2×2 로 둔다. */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 gap-2">
          <UnitInput
            unit="kcal"
            aria-label="칼로리"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={shown.calories}
            onChange={(e) => onEdit('calories', e.target.value)}
          />
          <UnitInput
            unit="탄 g"
            tight
            aria-label="탄수화물"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={shown.carb}
            onChange={(e) => onEdit('carb', e.target.value)}
          />
        </div>
        <div className="flex min-w-0 gap-2">
          <UnitInput
            unit="단 g"
            tight
            aria-label="단백질"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={shown.protein}
            onChange={(e) => onEdit('protein', e.target.value)}
          />
          <UnitInput
            unit="지 g"
            tight
            aria-label="지방"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={shown.fat}
            onChange={(e) => onEdit('fat', e.target.value)}
          />
        </div>
      </div>
      {/* **기준을 화면이 말해 준다**(피드백 1-6). 이 네 칸은 1인분 값이고, 분량을
          바꾸면 1인분 값은 그대로인 채 아래 총량만 따라온다. 안 적어 두면 사용자는
          자기가 고친 숫자가 총량인지 1인분인지 모른 채 저장하게 된다. */}
      <div className="mt-2 rounded-xl bg-surface2 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink2">
        {applied ? (
          <div>
            위 네 칸은 <b>재료 합계에서 나온 1인분</b> 값입니다 — 저장할 때 서버가 재료로 다시
            계산합니다. 손으로 고치면 그 순간부터 따라오지 않습니다.
          </div>
        ) : (
          <div>
            위 네 칸은 <b>1인분 기준</b>입니다 — 분량을 바꿔도 이 값은 그대로고, 아래 총량이
            따라옵니다.
          </div>
        )}
        {totalParts.length ? (
          <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums">
            <b className="text-ink">{servingCount}인분 총량</b>
            <span className="[overflow-wrap:anywhere]">{totalParts.join(' · ')}</span>
          </div>
        ) : (
          <div className="mt-1 text-ink3">
            모르면 비워 두세요. <b>URL 링크</b>·<b>바코드</b> 탭으로 등록하거나, 재료 줄의
            <b> 돋보기</b>로 영양을 채우면 합계를 만들어 드립니다.
          </div>
        )}
      </div>
    </div>
  )
}
