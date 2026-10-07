'use client'

/**
 * 사진 추정 결과의 **항목 한 장** (데모 1937~1965행).
 *
 * ── 입력 칸이 로컬 초안(draft)을 드는 이유 ──────────────────────────────────
 * 표시값은 `round(perUnit × amount)` 라는 **파생값**이다. 그 값을 그대로 `value` 로 물리면
 * `1.` 이나 `0.5` 를 치는 도중에 `1` 로 되감기고, 빈 칸으로 지우면 `0` 이 박혀 커서가 튄다.
 * 그래서 각 칸은 타이핑 중인 문자열을 스스로 들고, **바깥에서 값이 통째로 바뀌었을 때만**
 * 다시 만든다 — 그 시점을 `key` 로 표현한다:
 *   · 양 칸  : `item.rev`            (단위 변경 · 영양 검색)
 *   · 영양 칸: `item.rev + amount`   (위 둘 + **양 변경**)
 * `useEffect` 로 되돌려 쓰지 않는 이유는 그 순서가 타이핑과 경쟁하기 때문이다 —
 * remount 는 경쟁하지 않는다.
 */
import { useState } from 'react'
import UnitInput from '@/components/common/UnitInput'
import { Card, Field } from '@/components/common/ui'
import { UNITS } from '@/lib/recipes/taxonomy'
import type { NutritionLookupDto } from '@/types/api'
import NutritionSearchButton from '@/components/common/NutritionSearchButton'
import {
  changeUnit,
  crossUnitMessage,
  itemValue,
  sourceLabelOf,
  withAmount,
  withLookup,
  withMacro,
  withName,
  type MacroKey,
  type PhotoEditItem,
} from './photoItems'

const MACRO_FIELDS: { key: MacroKey; label: string; unit: string; tight: boolean }[] = [
  { key: 'carbG', label: '탄수화물', unit: 'g', tight: true },
  { key: 'proteinG', label: '단백질', unit: 'g', tight: true },
  { key: 'fatG', label: '지방', unit: 'g', tight: true },
]

export const SELECT_CLASS =
  'h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[13.5px] outline-none focus:border-accent'

/**
 * 숫자 칸 하나 — 자기 초안만 들고, 커밋은 즉시 위로 올린다(합계가 타이핑을 따라와야 한다).
 *
 * `unit === null` 은 **양 칸**이다. 단위가 옆 `<select>` 로 따로 있어 칸 안에 또 붙이면
 * 같은 정보가 두 번 나온다(데모도 양 칸만 맨 입력이다).
 */
export function NumberField({
  id,
  label,
  unit,
  tight = false,
  initial,
  decimal = false,
  blankZero = false,
  className,
  onCommit,
}: {
  id: string
  label: string
  unit: string | null
  tight?: boolean
  initial: number
  decimal?: boolean
  /**
   * 0 을 빈 칸(placeholder `0`)으로 시작한다. 기록 추가·수정 폼처럼 **비워 두면 0** 인 자리용 —
   * `0` 이 미리 박혀 있으면 모바일에서 `5` 를 쳐도 `05` 가 된다. 사진 탭은 기본값(false) 그대로다.
   */
  blankZero?: boolean
  className: string
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(() => (blankZero && initial === 0 ? '' : String(initial)))
  const common = {
    id,
    type: 'number' as const,
    inputMode: decimal ? ('decimal' as const) : ('numeric' as const),
    step: decimal ? 0.5 : 1,
    min: 0,
    placeholder: '0',
    value: draft,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setDraft(e.target.value)
      // 빈 칸은 0 으로 커밋한다 — 합계가 옛 값을 붙들고 있으면 화면이 거짓말을 한다.
      onCommit(Number(e.target.value))
    },
  }
  return (
    <Field label={label} htmlFor={id} className={className}>
      {unit === null ? (
        <input
          {...common}
          className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-right tabular-nums outline-none focus:border-accent"
        />
      ) : (
        <UnitInput {...common} unit={unit} tight={tight} />
      )}
    </Field>
  )
}

export default function PhotoItemCard({
  item,
  index,
  onChange,
  onRemove,
  onToast,
  autoFocus = false,
  applyLookup = withLookup,
  note = null,
  searchDisabled = false,
}: {
  item: PhotoEditItem
  /** 입력 id 를 항목마다 다르게 만들기 위한 값 — `<label for>` 이 첫 항목만 가리키면 안 된다. */
  index: number
  onChange: (next: PhotoEditItem) => void
  onRemove: () => void
  onToast: (message: string) => void
  /** `+ 항목 추가` 로 방금 생긴 카드인가 — 마운트하면서 이름 칸으로 커서가 간다. */
  autoFocus?: boolean
  /**
   * 검색 결과를 항목에 넣는 규칙. 기본은 `withLookup`(사진 탭) 이고, 주문내역 탭은
   * **주문 수량을 곱하는** `withOrderLookup` 을 넘긴다 — 돋보기로 다시 찾았을 때도 자동
   * 채우기와 **같은 규칙**이어야 `콜라 ×2` 가 한 캔으로 줄어드는 일이 안 생긴다.
   */
  applyLookup?: (item: PhotoEditItem, dto: NutritionLookupDto) => PhotoEditItem
  /**
   * 출처 줄 자리에 대신 띄울 한 줄(주문내역 탭의 `찾는 중`·`못 찾음`).
   *
   * **"아직 안 찾음"과 "0kcal 로 추정됨"을 값으로는 구분할 수 없다** — 둘 다 0 이다.
   * 그 구분을 글자로 보여 주는 자리가 여기다. 채워진 뒤에는 출처가 그 자리를 차지한다.
   */
  note?: React.ReactNode
  /** 자동 채우기가 이 항목을 찾고 있는 동안 돋보기를 잠근다(같은 이름을 두 번 찾지 않게). */
  searchDisabled?: boolean
}) {
  const idp = `pi${index}`
  const source = sourceLabelOf(item)

  return (
    <Card className="mt-2">
      <div className="flex min-w-0 items-center gap-2">
        <input
          // `+ 항목 추가` 가 새 줄의 이름 칸으로 커서를 옮길 때 쓰는 손잡이(`PhotoPane.addItem`).
          data-item-name
          // 사용자가 `+ 항목 추가` 를 눌러 **방금 만든** 칸이라 커서를 여기로 옮기는 것이 맞다.
          autoFocus={autoFocus}
          value={item.name}
          onChange={(e) => onChange(withName(item, e.target.value))}
          placeholder="음식 이름"
          aria-label="음식 이름"
          className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
        />
        <NutritionSearchButton
          name={item.name}
          onFound={(dto) => onChange(applyLookup(item, dto))}
          onToast={onToast}
          disabled={searchDisabled}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${item.name.trim() || '이름 없는'} 항목 삭제`}
          className="grid h-11 w-11 flex-none place-items-center rounded-[10px] text-lg text-ink3"
        >
          ✕
        </button>
      </div>

      {/* 출처는 **반드시 보여 준다**(계약 `NutritionLookupDto.source`) — 사이트마다 편차가
          커서, 고칠지 말지는 어디 기준인지를 봐야 판단할 수 있다.
          아직 채워지지 않았을 때만 상태 문구(`note`)가 그 자리를 쓴다 — 두 줄을 함께
          띄우면 "못 찾음" 아래에 출처가 남아 어느 쪽이 지금 값인지 알 수 없다. */}
      {(source ?? note) ? (
        <div className="mt-1.5 text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
          {source ?? note}
        </div>
      ) : null}

      <div className="mt-2 flex min-w-0 gap-2">
        <NumberField
          key={`amt-${item.rev}`}
          id={`${idp}-amt`}
          label="양"
          unit={null}
          decimal
          initial={item.amount}
          className="flex-[1.1]"
          onCommit={(v) => onChange(withAmount(item, v))}
        />
        <Field label="단위" htmlFor={`${idp}-unit`} className="flex-1">
          <select
            id={`${idp}-unit`}
            value={item.unit}
            onChange={(e) => {
              const { item: next, crossed } = changeUnit(item, e.target.value)
              onChange(next)
              if (crossed) onToast(crossUnitMessage(next))
            }}
            className={SELECT_CLASS}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </Field>
        <NumberField
          key={`kcal-${item.rev}-${item.amount}`}
          id={`${idp}-kcal`}
          label="칼로리"
          unit="kcal"
          tight
          initial={itemValue(item, 'calories')}
          className="flex-[1.2]"
          onCommit={(v) => onChange(withMacro(item, 'calories', v))}
        />
      </div>

      <div className="mt-2 flex min-w-0 gap-2">
        {MACRO_FIELDS.map((f) => (
          <NumberField
            key={`${f.key}-${item.rev}-${item.amount}`}
            id={`${idp}-${f.key}`}
            label={f.label}
            unit={f.unit}
            tight={f.tight}
            initial={itemValue(item, f.key)}
            className="flex-1"
            onCommit={(v) => onChange(withMacro(item, f.key, v))}
          />
        ))}
      </div>
    </Card>
  )
}
