'use client'

/**
 * 장보기 항목 **추가·수정** 시트 (데모 S7 `+ 항목 추가`).
 *
 * 추가로 넣은 것은 **`직접 추가`** 로 남는다(계약 `ShoppingItemSource`) — 레시피 부족분과
 * 섞여도 왜 목록에 있는지 바로 알 수 있어야 하기 때문이다. 그 판정은 서버가 한다.
 *
 * ── 목록에서 옮겨 온 것들 (피드백 라운드1 후속) ────────────────────────────
 * 목록 줄은 **재료명·수량·금액 세 가지만** 보여주고 금액만 받는다. 나머지는 전부 여기다.
 *   · 이름 · 수량 · 단위 — 구매량 유추(`purchaseUnits.ts`)가 못 채운 빈칸을 메우는 자리
 *   · **대체 재료** 세 갈래(`원래대로` / `제안(AI)` / `직접 입력`)
 *   · **삭제**(두 번 묻는다)
 * 줄 안에 칸을 더 밀어 넣지 않는 이유는 360px 에서 한 줄이 이미 꽉 차서다.
 *
 * ── 대체 재료는 **저장 버튼을 누를 때만** 저장된다 ─────────────────────────
 * `substituteName` 은 "실제로 산 것"이고 완료 반영이 **그 이름으로 재고를 만든다.**
 * 그래서 AI 제안을 미리 써 넣으면 원래 재료를 샀는데 제안품이 냉장고에 들어간다.
 * 여기서 제안은 **칩을 누른 사용자만** 값으로 옮길 수 있고, 그 값도 `저장` 전까지는
 * 시트 안에만 있다. 시트를 닫으면 없던 일이 된다.
 *
 * 금액은 **총액**이고 입력란에 천단위 콤마를 넣지 않는다(숫자 키패드 수정 방해).
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import UnitInput from '@/components/common/UnitInput'
import ConfirmButton from '@/components/common/ConfirmButton'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { toNum, toPositive } from '@/components/recipes/numText'
import { DEFAULT_UNIT, UNITS, isKnownUnit } from '@/lib/recipes/taxonomy'
import { PURCHASE_UNITS, classifyPurchase } from '@/lib/recipes/purchaseUnits'
import { choiceOf, type SubstituteChoice } from './shoppingView'
import { addShoppingItem, deleteShoppingItem, patchShoppingItem } from './shoppingActions'
import type { ShoppingItemDto, ShoppingListDto, SubstituteSuggestionDto } from '@/types/api'

/**
 * 단위 선택지 = 냉장고와 공유하는 `UNITS` + **장보기에서만 쓰는 포장 단위**(병·통·봉).
 * `taxonomy.UNITS` 를 건드리지 않는 이유: 그 목록은 재고 등록 폼과 공유하는 단일 출처이고,
 * `1통` 은 재고 쪽에서 환산이 불가능한 단위라 거기 기본 선택지로 올릴 값이 아니다.
 */
const UNIT_OPTIONS: readonly string[] = [...UNITS, ...PURCHASE_UNITS]
const isOfferedUnit = (u: string) => isKnownUnit(u) || (PURCHASE_UNITS as readonly string[]).includes(u)

/** 수량을 비우면 `null` 로 저장된다 — `0` 이 아니다("아직 안 정함"과 "0개"는 다르다). */
const numText = (v: number | null): string => (v === null ? '' : String(v))

/** 대체 재료 칩. 시트 안이라 히트영역을 줄일 이유가 없어 **그대로 44px**. */
const CHIP =
  'inline-flex h-11 max-w-full flex-none items-center truncate rounded-xl border px-3 text-[13px]'
const CHIP_ON = 'border-accent bg-accent-soft font-semibold text-accent'
const CHIP_OFF = 'border-line bg-surface text-ink2'

export default function ShoppingItemSheet({
  listId,
  open,
  item = null,
  suggestion = null,
  onClose,
  onSaved,
}: {
  listId: string
  open: boolean
  /** 주면 **수정**, 없으면 추가. */
  item?: ShoppingItemDto | null
  /** AI 대체 재료 제안(없으면 null). **저장된 값이 아니다** — 화면이 들고 있는 후보다. */
  suggestion?: SubstituteSuggestionDto | null
  onClose: () => void
  /** 저장·삭제 뒤 갱신된 목록. 호출부가 시트를 닫고 목록을 통째로 갈아 끼운다. */
  onSaved: (list: ShoppingListDto, message: string) => void
}) {
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState<string>(DEFAULT_UNIT)
  const [price, setPrice] = useState('')
  /** 대체 재료로 저장할 값. 빈 문자열이면 `원래대로`(= `null` 로 저장). */
  const [substitute, setSubstitute] = useState('')
  /** 사용자가 `직접 입력` 칩을 눌렀는가 — 저장값만으로는 "빈 칸을 펴 둔 상태"를 알 수 없다. */
  const [custom, setCustom] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const editing = item !== null

  useEffect(() => {
    if (!open) return
    setName(item?.name ?? '')
    setQuantity(numText(item?.quantity ?? null))
    // 수정할 때는 **저장된 단위를 그대로** 보여준다. 비어 있으면 기본값을 넣지 않고 빈
    // 선택지로 둔다 — 유추가 안 돼 비워 둔 값을 `개` 로 조용히 바꾸면 지어낸 값이 된다.
    setUnit(item ? (item.unit ?? '') : DEFAULT_UNIT)
    setPrice(numText(item?.totalPrice ?? null))
    // **제안이 아니라 저장값에서 시작한다.** 여기에 제안을 넣으면 사용자가 아무것도 안
    // 고르고 `저장`만 눌러도 제안품이 저장돼 냉장고로 들어간다.
    setSubstitute(item?.substitute ?? '')
    setCustom(false)
    setError(null)
    setBusy(false)
  }, [open, item])

  if (!open) return null

  const suggested = suggestion?.substitute ?? null
  /**
   * 지금 무엇이 골라져 있는지는 **값에서 유도**한다 — 선택 상태를 따로 저장하면 언젠가
   * 값과 갈라져, 칩은 `연두부` 가 눌려 있는데 저장되는 이름은 다른 것이 된다
   * ([[derived-state-not-incremental]]). 유도로 알 수 없는 것은 "빈 칸을 펴 둔 상태"
   * 하나뿐이라 그것만 `custom` 으로 든다.
   */
  const choice: SubstituteChoice = custom ? 'CUSTOM' : choiceOf(substitute.trim() || null, suggested)

  function pick(next: SubstituteChoice) {
    if (next === 'ORIGINAL') {
      setSubstitute('')
      setCustom(false)
      return
    }
    if (next === 'SUGGESTED') {
      setSubstitute(suggested ?? '')
      setCustom(false)
      return
    }
    setCustom(true)
  }

  /** 저장·삭제가 같은 뒷정리를 쓴다 — 실패는 토스트가 아니라 시트 안에 띄운다(시트가 덮고 있다). */
  function run(action: () => Promise<ShoppingListDto>, message: string) {
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        onSaved(await action(), message)
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  function save() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('살 것의 이름을 입력해 주세요')
      return
    }
    const payload = {
      name: trimmed,
      // `0` 은 `null`(미정)로 접는다 — 서버는 수량 0 을 400 으로 막는데, 사용자가
      // 칸을 비우려다 `0` 을 남기는 일이 흔하다.
      quantity: toPositive(quantity),
      // 빈 단위는 `null` 로 보낸다(서버가 `개` 로 채우지 않는다).
      unit: unit.trim() === '' ? null : unit,
      totalPrice: toNum(price),
      // 빈 문자열은 `null` 이다 — 빈 값을 저장하면 `원래대로` 와 구분이 사라진다.
      substitute: substitute.trim() || null,
    }
    run(
      () => (item ? patchShoppingItem(listId, item.id, payload) : addShoppingItem(listId, payload)),
      item ? `'${trimmed}' 을(를) 고쳤습니다` : `'${trimmed}' 을(를) 목록에 넣었습니다`,
    )
  }

  function remove() {
    if (!item) return
    run(() => deleteShoppingItem(listId, item.id), `'${item.name}' 을(를) 목록에서 뺐습니다`)
  }

  const seasoning = editing && classifyPurchase(name) === 'SEASONING'

  return (
    <Sheet
      open
      onClose={onClose}
      title={editing ? '항목 수정' : '항목 추가'}
      subtitle={editing ? '실제로 살 양을 적어 주세요' : '레시피 재료가 아니어도 됩니다'}
    >
      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="이름" htmlFor="si-name">
          <input
            id="si-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 현미"
            className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
        </Field>

        <div className="flex min-w-0 items-end gap-2">
          <Field label="수량" htmlFor="si-qty" className="flex-[1.3]">
            <input
              id="si-qty"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="1"
              className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-right tabular-nums outline-none focus:border-accent"
            />
          </Field>
          <Field label="단위" htmlFor="si-unit" className="flex-1">
            <select
              id="si-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"
            >
              <option value="">(미정)</option>
              {isOfferedUnit(unit) || unit === '' ? null : <option value={unit}>{unit}</option>}
              {UNIT_OPTIONS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {seasoning ? (
          <p className="max-w-full break-keep text-[11.5px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
            <b>양념</b>은 한 번 사서 오래 쓰는 재료라 레시피 사용량(<b>1큰술</b>)이 아니라{' '}
            <b>포장 단위</b>(병·통·봉)로 채워 뒀습니다. 실제로 산 용량이 다르면 고쳐 주세요.
          </p>
        ) : null}

        <Field label="금액 (선택 · 총액)" htmlFor="si-price">
          <UnitInput
            id="si-price"
            unit="원"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder="예: 7200"
          />
        </Field>

        {/* `editing` 이 아니라 `item` 으로 분기한다 — 아래에서 `item.name`·`item.id` 를
            쓰기 때문에 별칭 boolean 에 좁히기를 맡기지 않는다(TS 별칭 좁히기는 되지만,
            조건과 역참조가 눈으로 이어지는 쪽이 나중에 깨지지 않는다). */}
        {item ? (
          <div className="min-w-0">
            <div className="mb-1.5 text-[12.5px] font-medium text-ink2">대체 재료 (선택)</div>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => pick('ORIGINAL')}
                className={`${CHIP} ${choice === 'ORIGINAL' ? CHIP_ON : CHIP_OFF}`}
              >
                원래대로
              </button>
              {suggested ? (
                <button
                  type="button"
                  onClick={() => pick('SUGGESTED')}
                  title={suggestion?.note ?? undefined}
                  className={`${CHIP} ${choice === 'SUGGESTED' ? CHIP_ON : CHIP_OFF}`}
                >
                  {suggested}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => pick('CUSTOM')}
                className={`${CHIP} ${choice === 'CUSTOM' ? CHIP_ON : CHIP_OFF}`}
              >
                직접 입력
              </button>
            </div>

            {choice === 'CUSTOM' ? (
              <input
                value={substitute}
                // 치기 시작하면 `custom` 을 세운다. 저장값이 `연두부` 라 유도로 CUSTOM 이
                // 된 상태에서 **다 지우면** 유도값이 ORIGINAL 로 돌아가 입력칸이 사라지고
                // 커서가 날아간다 — 지우고 다시 치는 것은 가장 흔한 수정 동작이다.
                onChange={(e) => {
                  setCustom(true)
                  setSubstitute(e.target.value)
                }}
                placeholder="실제로 산 것 (예: 삼겹살)"
                aria-label={`${item.name} 대체 재료`}
                className="mt-2 h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
              />
            ) : null}

            <p className="mt-1.5 max-w-full break-keep text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
              {choice === 'SUGGESTED' && suggestion?.note ? (
                <>AI 제안 · {suggestion.note}</>
              ) : (
                <>
                  <b>{item.name}</b> 대신 다른 것을 샀다면 여기서 골라 주세요 — 완료하면{' '}
                  <b>고른 이름</b>으로 냉장고에 들어갑니다.
                </>
              )}
            </p>
          </div>
        ) : null}

        {error ? <ErrorBlock message={error} /> : null}

        {/* 확정이 왼쪽, 되돌릴 수 없는 동작이 오른쪽(설계안 §11). 삭제는 채워진 버튼이
            아니라 테두리만 있는 `text-bad` 라 저장과 눈으로 갈린다 — 재고 등록 시트와
            같은 모양이라 손이 한 배치만 기억하면 된다. */}
        <BtnRow>
          <Btn onClick={save} disabled={busy}>
            {editing ? '저장' : '추가'}
          </Btn>
          {item ? (
            <ConfirmButton
              label="목록에서 빼기"
              // 피드백 2-2: 확인 문구는 `삭제?` 가 아니라 `삭제`.
              confirmLabel="삭제"
              disabled={busy}
              resetKey={item.id}
              onArm={() => setError('한 번 더 누르면 이 항목이 목록에서 빠집니다')}
              onConfirm={remove}
              className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-3 text-[15px] font-semibold text-bad disabled:opacity-40"
            />
          ) : null}
        </BtnRow>
      </div>
    </Sheet>
  )
}
