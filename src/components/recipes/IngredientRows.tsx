'use client'

/**
 * 레시피 재료 입력 줄 (데모 S3 직접 입력 · task-014 가이드 §4).
 *
 * - **단위 목록은 냉장고와 같은 것 하나**를 쓴다(설계안 §7-1(1)). 두 화면이 다른 단위를
 *   쓰면 재고 매칭(`보유/부족`)이 어긋난다 — 그래서 `taxonomy` 에서 읽는다.
 * - 수량은 **숫자만** 받고 단위는 옆 선택으로 뗀다. 값에 단위를 섞으면 숫자 키패드
 *   입력·수정이 망가진다.
 * - **보유/부족 배지는 여기에 두지 않는다.** 그 자리를 이번에 **돋보기**가 가져갔다 —
 *   보유/부족은 상세(S4)에서 서버가 준 `owned` 로만 보여 준다.
 *
 * ── 🔴 폭은 비율이 아니라 고정값이다 (가이드 §4-1) ──────────────────────────
 * 예전에는 `flex-[1.7]/[0.9]/[1.1]` 비율 배분이었다. 돋보기가 들어오면 360px 에서
 * `<select>` 가 자기 `min-content`(가장 긴 `<option>`) 아래로 안 줄어 **줄 전체가 프레임을
 * 넘는다**([[mobile-viewport-checklist]] 가 "가장 크게 물린 함정"으로 적어 둔 경로).
 * 그래서 줄어드는 칸을 **이름 하나**로 몰았다 — 나머지는 전부 `flex-none` 이라 좁아질 때
 * 어디가 깨질지가 예측 가능하다.
 *
 *   이름 `flex-1` · 수량 56 · 단위 74 · 돋보기 44 · 삭제 36 · gap 6×4
 *   → 360px 에서 이름 칸 94px (입력칸은 스크롤되므로 값은 잃지 않는다)
 *
 * ── 🔴 히트영역을 `::before` 로 넓히지 마라 (가이드 §4-3) ───────────────────
 * 행 높이 46 · 누르는 요소 44 · 행 간격 8 → **이웃 버튼과의 실제 거리가 10px 뿐**이다.
 * 이 코드베이스의 관용 확장(`Check.inRow` 의 `before:-inset-2.5`, 사방 10px)을 여기 쓰면
 * 위아래로 정확히 겹쳐서, DOM 상 뒤에 오는 요소가 hit-test 를 이긴다 —
 * **위 줄의 ✕ 아래쪽을 눌렀는데 아래 줄이 지워진다.** 달력에서 실제로 났던 결함이고
 * 눈으로는 절대 안 보인다. 44px 은 **요소 자신의 높이**로 만든다.
 */
import { useRef } from 'react'
import NutritionSearchButton from '@/components/common/NutritionSearchButton'
import { UNITS, isKnownUnit } from '@/lib/recipes/taxonomy'
import {
  emptyIngredient,
  isInherited,
  noteOf,
  type IngredientFillStatus,
  type IngredientRow,
} from './ingredientNutrition'
import type { NutritionLookupDto } from '@/types/api'

// 값 규칙은 `ingredientNutrition.ts` 한 곳에 있다. 기존 import 경로(`./IngredientRows`)를
// 쓰던 호출부를 위해 여기서 다시 내보낸다 — 진실은 여전히 한 곳이다.
export type { IngredientRow }
export { emptyIngredient }

export default function IngredientRows({
  rows,
  onRows,
  statusOf,
  mismatchOf,
  onFound,
  onUnit,
  onToast,
  searchLocked = false,
  trailing,
}: {
  rows: IngredientRow[]
  onRows: (next: IngredientRow[]) => void
  statusOf: (id: string) => IngredientFillStatus | undefined
  /** `unitMismatch` 일 때 줄에 띄울 구체 문구(어떤 기준량이었는지). */
  mismatchOf: (id: string) => string | null
  /**
   * 검색 결과 적용 — **부모가 한다.** 여기서 하면 상태 맵(`fillStatus`)과 값이 갈라진다.
   * 돌려주는 값으로 "채웠다" 토스트를 띄울지 정한다(단위가 안 맞으면 아무것도 안 채웠다).
   */
  onFound: (id: string, dto: NutritionLookupDto) => 'found' | 'mismatch'
  /** 단위 변경 — 계열이 바뀌면 영양을 비워야 해서 부모가 처리한다(토스트 포함). */
  onUnit: (id: string, unit: string) => void
  onToast: (message: string) => void
  /** 전체 검색이 도는 동안 개별 돋보기를 막는다(서버가 동시성 1의 직렬 큐다). */
  searchLocked?: boolean
  /** `+ 재료 추가` 와 같은 줄 오른쪽에 놓을 것(전체 검색 버튼). */
  trailing?: React.ReactNode
}) {
  /**
   * 방금 적용이 `mismatch` 였는가. `NutritionSearchButton` 은 `onFound` 직후 곧바로
   * `'X' 영양정보를 채웠습니다` 를 띄우는데, 단위가 안 맞아 **아무것도 안 채운** 경우에는
   * 그게 거짓말이다. 두 호출이 같은 클릭 안에서 연달아 일어나므로 ref 하나로 가른다
   * (공용 부품은 읽기 전용이라 프롭을 늘릴 수 없다 — Leader 확인 항목).
   */
  const suppressToast = useRef(false)

  const patch = (id: string, part: Partial<IngredientRow>) =>
    onRows(rows.map((r) => (r.id === id ? { ...r, ...part } : r)))

  const remove = (id: string) => {
    const next = rows.filter((r) => r.id !== id)
    onRows(next.length ? next : [emptyIngredient()])
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {rows.map((row, i) => {
        const note = noteOf(row, statusOf(row.id), mismatchOf(row.id))
        return (
          // 한 재료 = column. 상태 줄이 `items-center` 안에 들어가면 버튼들이 줄 전체 기준으로
          // 다시 가운데 정렬돼 아래로 흘러내린다.
          <div key={row.id} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <input
                value={row.name}
                onChange={(e) => patch(row.id, { name: e.target.value })}
                placeholder="재료 이름"
                aria-label={`재료 ${i + 1} 이름`}
                className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
              />
              <input
                value={row.amount}
                onChange={(e) => patch(row.id, { amount: e.target.value })}
                type="number"
                inputMode="decimal"
                step="0.5"
                min="0"
                placeholder="수량"
                aria-label={`재료 ${i + 1} 수량`}
                className="h-[46px] w-14 flex-none rounded-xl border border-line bg-surface px-2 text-right tabular-nums outline-none focus:border-accent"
              />
              <select
                value={row.unit}
                onChange={(e) => onUnit(row.id, e.target.value)}
                aria-label={`재료 ${i + 1} 단위`}
                // **`min-w-0` 을 빼지 마라** — 가장 긴 `<option>` 이 줄 전체의 최소 폭이 된다.
                className={`h-[46px] w-[74px] min-w-0 flex-none rounded-xl border bg-surface px-2 text-[13px] outline-none focus:border-accent ${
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
              {/* 전체 검색이 도는 동안에는 **막되 이유를 말한다.** `disabled` 만 걸면 눌러도
                  아무 일이 없어 고장으로 읽힌다 — 같은 44×44 자리에 덮개 버튼을 얹어
                  토스트만 띄운다(자리·크기가 같아 히트영역이 달라지지 않는다). */}
              <div className="relative flex-none">
                <NutritionSearchButton
                  name={row.name}
                  disabled={searchLocked}
                  onFound={(dto) => {
                    suppressToast.current = onFound(row.id, dto) === 'mismatch'
                  }}
                  onToast={(m) => {
                    if (suppressToast.current) {
                      suppressToast.current = false
                      return
                    }
                    onToast(m)
                  }}
                />
                {searchLocked ? (
                  <button
                    type="button"
                    aria-label={`재료 ${i + 1} 영양정보 검색 (전체 검색 중)`}
                    onClick={() =>
                      onToast('순서를 기다리는 중이에요 — 전체 검색이 곧 이 재료도 찾습니다')
                    }
                    className="absolute inset-0 rounded-[10px]"
                  />
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => remove(row.id)}
                aria-label={`재료 ${i + 1} 삭제`}
                className="grid h-11 w-9 flex-none place-items-center rounded-lg text-ink3"
              >
                ✕
              </button>
            </div>
            {note.warn || note.source ? (
              // 최대 2줄. 출처 문자열이 길어도 재료 10줄짜리 화면이 무너지지 않는다.
              <div className="line-clamp-2 text-[11px] leading-relaxed [overflow-wrap:anywhere]">
                {note.warn ? <span className="text-warn">{note.warn}</span> : null}
                {note.warn && note.source ? <span className="text-ink3"> · </span> : null}
                {/* **냉장고에서 물려받은 값은 눈에 띄게 둔다**(task-015 판단 ⑤) — 사용자가
                    적은 적이 없는 값이라, 회색 글씨로 묻히면 어디서 왔는지 보지 않고 저장한다. */}
                {note.source ? (
                  <span className={isInherited(row) ? 'text-accent' : 'text-ink3'}>
                    {note.source}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
      {/* 좁은 폭에서 두 버튼이 한 줄에 못 들어가면 **줄을 바꾼다** — 넘치는 것보다 낫다. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onRows([...rows, emptyIngredient()])}
          // 예전엔 `py-1.5`(≈32px)라 터치 타겟 미달이었다 — 44px 은 요소 자신의 높이로.
          className="inline-flex h-11 flex-none items-center text-[13px] font-medium text-accent"
        >
          + 재료 추가
        </button>
        {trailing}
      </div>
    </div>
  )
}
