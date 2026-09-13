'use client'

/**
 * 레시피 재료 입력 줄 (데모 S3 직접 입력).
 *
 * - **단위 목록은 냉장고와 같은 것 하나**를 쓴다(설계안 §7-1(1)). 두 화면이 다른 단위를
 *   쓰면 재고 매칭(`보유/부족`)이 어긋난다 — 그래서 `taxonomy` 에서 읽는다.
 * - 수량은 **숫자만** 받고 단위는 옆 선택으로 뗀다. 값에 단위를 섞으면 숫자 키패드
 *   입력·수정이 망가진다.
 * - **보유/부족 배지는 여기에 두지 않는다.** 설계안 §7-1(1)은 이름을 치는 즉시 재고와
 *   대조하라고 하지만, 재고를 조회하는 경로가 아직 계약에 없다(냉장고는 Phase 4).
 *   화면이 임의로 판정하면 거짓 '보유'가 되므로, 저장 후 상세에서 **서버가 준 `owned`**
 *   를 보여주는 쪽만 남겼다.
 */
import { DEFAULT_UNIT, UNITS, isKnownUnit } from '@/lib/recipes/taxonomy'

export type IngredientRow = { name: string; amount: string; unit: string }

export const emptyIngredient = (): IngredientRow => ({ name: '', amount: '', unit: DEFAULT_UNIT })

export default function IngredientRows({
  rows,
  onRows,
}: {
  rows: IngredientRow[]
  onRows: (next: IngredientRow[]) => void
}) {
  const patch = (i: number, part: Partial<IngredientRow>) =>
    onRows(rows.map((r, idx) => (idx === i ? { ...r, ...part } : r)))

  const remove = (i: number) => {
    const next = rows.filter((_, idx) => idx !== i)
    onRows(next.length ? next : [emptyIngredient()])
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {rows.map((row, i) => (
        <div key={i} className="flex min-w-0 items-center gap-1.5">
          <input
            value={row.name}
            onChange={(e) => patch(i, { name: e.target.value })}
            placeholder="재료 이름"
            aria-label={`재료 ${i + 1} 이름`}
            className="h-[46px] min-w-0 flex-[1.7] rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
          />
          <input
            value={row.amount}
            onChange={(e) => patch(i, { amount: e.target.value })}
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            placeholder="수량"
            aria-label={`재료 ${i + 1} 수량`}
            className="h-[46px] min-w-0 flex-[0.9] rounded-xl border border-line bg-surface px-2 text-right tabular-nums outline-none focus:border-accent"
          />
          <select
            value={row.unit}
            onChange={(e) => patch(i, { unit: e.target.value })}
            aria-label={`재료 ${i + 1} 단위`}
            className={`h-[46px] min-w-0 flex-[1.1] rounded-xl border bg-surface px-2 text-[13px] outline-none focus:border-accent ${
              isKnownUnit(row.unit) ? 'border-line' : 'border-warn'
            }`}
          >
            {/* 저장된 단위가 목록에 없으면 **그 값을 옵션으로 얹는다.** 그러지 않으면
                controlled select 가 빈 칸으로 보여 "단위를 안 정한 재료"처럼 읽히고,
                사용자가 건드리지 않으면 그대로 저장돼 냉장고 매칭에서 영영 빠진다.
                URL 분석이 `스푼`·`작은스푼` 처럼 목록 밖 낱말을 낼 수 있다
                (Leader 실측 → [[ingest-toolchain-budgets]]). 테두리를 warn 으로 물들여
                고쳐야 할 칸임을 보이게 한다. */}
            {isKnownUnit(row.unit) ? null : (
              <option value={row.unit}>{row.unit || '(단위 없음)'} — 목록에 없음</option>
            )}
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`재료 ${i + 1} 삭제`}
            className="grid h-11 w-9 flex-none place-items-center rounded-lg text-ink3"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onRows([...rows, emptyIngredient()])}
        className="self-start py-1.5 text-[13px] font-medium text-accent"
      >
        + 재료 추가
      </button>
    </div>
  )
}
