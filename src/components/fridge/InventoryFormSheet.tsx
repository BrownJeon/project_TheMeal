'use client'

/**
 * 냉장고 재료 등록·수정 시트 (데모 S6b).
 *
 * 규칙 세 가지가 이 화면의 전부다(설계안 §7-3):
 *  ① **이름만 넣어도 저장된다.** 수량·기한은 나중에 채운다 — 장 보고 와서 열 줄을 넣는
 *     동작이라, 한 줄마다 다섯 칸을 채우게 하면 아무도 안 쓴다.
 *  ② **금액은 총액으로 받는다.** 사용자는 영수증 총액을 알지 단가를 모른다. 단가 환산은
 *     서버가 하고(계약 `InventoryInput.totalPrice`), 화면은 치는 동안 **환산 결과만 미리
 *     보여 준다** — 자릿수 실수(30000 vs 3000)는 저장 뒤에 되짚기 어렵다.
 *  ③ **금액 입력란에 천단위 콤마를 넣지 않는다.** 숫자 키패드에서 커서·백스페이스가
 *     망가진다. 콤마는 아래 환산 안내처럼 **표시**에만 쓴다.
 *
 * 수정 모드는 데모에 없지만 `PATCH`·`DELETE /api/inventory/:id`(설계안 §10)를 여기서
 * 쓴다. **삭제는 폐기가 아니다** — 잘못 친 줄을 지우는 것이라 원장에 남기지 않는다.
 * 폐기로 대신하면 폐기율이 오염된다.
 *
 * ── 영양 입력 (task-015) ────────────────────────────────────────────────────
 * 입구가 셋이다 — 이름 칸 옆 **돋보기**(웹검색) · **영양성분표 사진** · **직접 입력**.
 * **URL 입력은 없다**(실측으로 막힌 길이라 화면에 흔적도 남기지 않는다).
 * 값 규칙은 전부 `inventoryNutrition.ts`(순수)에 있고, 저장 직전에 `readDraft` 가
 * **기준량 없는 숫자를 막는다**(판단 ①) — 규칙 ①("이름만 넣어도 저장된다")은 그대로다.
 */
import { useEffect, useRef, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Segmented from '@/components/common/Segmented'
import UnitInput from '@/components/common/UnitInput'
import ConfirmButton from '@/components/common/ConfirmButton'
import NutritionSearchButton from '@/components/common/NutritionSearchButton'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { toNum } from '@/components/recipes/numText'
import { DEFAULT_UNIT, UNITS, isKnownUnit } from '@/lib/recipes/taxonomy'
import {
  DEFAULT_EXPIRY_DAYS,
  EXPIRY_PRESETS,
  expiryFromPreset,
  unitPriceHint,
} from './fridgeView'
import {
  createInventoryItem,
  deleteInventoryItem,
  updateInventoryItem,
} from './inventoryActions'
import InventoryNutritionField from './InventoryNutritionField'
import {
  EMPTY_NUTRITION_DRAFT,
  draftFromDto,
  draftFromLookup,
  readDraft,
  savedNutritionSuffix,
  type NutritionDraft,
} from './inventoryNutrition'
import {
  STORAGE_LABEL,
  STORAGE_LOCATIONS,
  type InventoryItemDto,
  type InventoryMutationDto,
  type StorageLocation,
} from '@/types/api'

export type InventoryFormTarget =
  | { kind: 'create'; location: StorageLocation }
  | { kind: 'edit'; item: InventoryItemDto }

const LOCATION_OPTIONS = STORAGE_LOCATIONS.map((v) => ({ value: v, label: STORAGE_LABEL[v] }))

/** 프리셋 칩의 키. 날짜를 직접 고치면 어떤 프리셋도 켜지 않는다. */
type PresetKey = string
const presetKey = (days: number | null): PresetKey => (days === null ? 'none' : String(days))
const CUSTOM: PresetKey = 'custom'

export default function InventoryFormSheet({
  target,
  onClose,
  onSaved,
  onToast,
}: {
  target: InventoryFormTarget | null
  onClose: () => void
  /** 변경 응답을 **그대로** 넘긴다 — 목록은 부모가 통째로 다시 그린다. */
  onSaved: (result: InventoryMutationDto, message: string) => void
  /**
   * 영양 검색·라벨 읽기의 결과 안내. **`setError` 로 대신하지 않는다** — 못 찾음은
   * 오류가 아니고(§8-1), 오류 블록에 띄우면 사용자는 저장이 막힌 줄 안다.
   */
  onToast: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState<string>(DEFAULT_UNIT)
  const [price, setPrice] = useState('')
  const [location, setLocation] = useState<StorageLocation>('FRIDGE')
  const [preset, setPreset] = useState<PresetKey>(presetKey(DEFAULT_EXPIRY_DAYS))
  const [expiry, setExpiry] = useState('')
  const [memo, setMemo] = useState('')
  const [nutrition, setNutrition] = useState<NutritionDraft>(EMPTY_NUTRITION_DRAFT)
  /** 라벨을 읽는 동안 저장을 막는다 — 저장하고 닫히면 기다리던 결과가 통째로 사라진다. */
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /**
   * 방금 검색이 **아무것도 안 채웠는가**. `NutritionSearchButton` 은 `onFound` 직후 곧바로
   * `'X' 영양정보를 채웠습니다` 를 띄우는데, 기준량이 없어 채우지 못한 경우에는 그게
   * 거짓말이다. 두 호출이 같은 클릭 안에서 연달아 일어나므로 ref 하나로 가른다
   * (공용 부품은 읽기 전용이라 프롭을 늘릴 수 없다 — `IngredientRows` 와 같은 장치).
   */
  const suppressToast = useRef(false)

  // 시트를 열 때마다 대상 값으로 되채운다. 앞서 연 재료의 값이 남아 있으면 엉뚱한 줄을
  // 덮어쓴다(레시피 시트와 같은 이유). 의존성이 `target` 하나인 것은 의도다 — 열려 있는
  // 동안 사용자가 친 값을 이 효과가 되돌리면 안 된다.
  useEffect(() => {
    if (!target) return
    setError(null)
    setBusy(false)
    setReading(false)
    if (target.kind === 'create') {
      setName('')
      setQuantity('')
      setUnit(DEFAULT_UNIT)
      setPrice('')
      setLocation(target.location)
      setPreset(presetKey(DEFAULT_EXPIRY_DAYS))
      setExpiry(expiryFromPreset(DEFAULT_EXPIRY_DAYS))
      setMemo('')
      setNutrition(EMPTY_NUTRITION_DRAFT)
      return
    }
    const it = target.item
    setName(it.name)
    setQuantity(String(it.quantity))
    setUnit(it.unit || DEFAULT_UNIT)
    // 저장된 것은 단가지만 입력은 총액이다 — 서버가 준 `totalPrice` 를 되돌려 보여 준다.
    // 수량을 고치면 총액 ÷ 새 수량으로 단가가 다시 잡힌다(사용자가 뜻하는 바 그대로).
    setPrice(it.totalPrice === null ? '' : String(it.totalPrice))
    setLocation(it.location)
    setPreset(CUSTOM)
    setExpiry(it.expiresAt ?? '')
    setMemo(it.memo ?? '')
    // 서버는 이 키를 **언제나** 보낸다(값이 null 일 뿐이다) — 계약이 그렇게 못 박았다.
    setNutrition(draftFromDto(it.nutrition))
  }, [target])

  if (!target) return null

  const editing = target.kind === 'edit' ? target.item : null
  const qtyNum = toNum(quantity)
  const priceNum = toNum(price)

  function run(action: () => Promise<InventoryMutationDto>, message: string) {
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

  function onSave() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('재료 이름을 입력해 주세요')
      return
    }
    // 총액만 있고 수량이 없으면 단가를 낼 수 없다. 1 로 가정해 저장하면 `30,000원/개` 가
    // 조용히 박히므로, **저장하지 않고 무엇이 빠졌는지 말한다.**
    if (priceNum !== null && priceNum > 0 && (qtyNum === null || qtyNum <= 0)) {
      setError('금액을 넣었으면 수량도 함께 넣어 주세요 — 단가를 계산할 수 없습니다')
      return
    }
    // 🔴 **기준량 없는 숫자는 저장하지 않는다**(판단 ①). 조용히 빼면 사용자는 자기가 넣은
    // 영양이 왜 사라졌는지 알 수 없고, 그대로 보내면 서버가 400 을 내 저장 자체가 막힌다.
    const nutritionResult = readDraft(nutrition)
    if (nutritionResult.kind === 'invalid') {
      setError(`영양정보 — ${nutritionResult.message}`)
      return
    }

    const body = {
      name: trimmed,
      // 비워 두면 보내지 않는다. 서버 기본값(1)을 화면이 다시 정하지 않는다.
      ...(qtyNum !== null && qtyNum > 0 ? { quantity: qtyNum } : {}),
      unit,
      location,
      expiresAt: expiry || null,
      memo: memo.trim() || null,
      // 0 원은 "공짜"가 아니라 "모름"으로 다뤄야 한다 — 빈 값과 같이 null 로 보낸다.
      totalPrice: priceNum !== null && priceNum > 0 ? priceNum : null,
      // **항상 보낸다.** 생략하면 서버가 손대지 않으므로(계약), 수정에서 비운 영양이
      // 그대로 남는다 — `null` 이 곧 "지운다"다.
      nutrition: nutritionResult.kind === 'ok' ? nutritionResult.nutrition : null,
    }
    const nutritionLabel = savedNutritionSuffix(nutrition)

    if (editing) {
      run(() => updateInventoryItem(editing.id, body), `'${trimmed}' 을(를) 고쳤습니다${nutritionLabel}`)
      return
    }
    const qtyLabel = qtyNum !== null && qtyNum > 0 ? ` ${qtyNum}${unit}` : ''
    run(() => createInventoryItem(body), `${trimmed}${qtyLabel} 담았습니다${nutritionLabel}`)
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={editing ? '재료 수정' : '재료 추가'}
      subtitle={
        editing ? undefined : '이름만 넣고 저장해도 됩니다. 수량·유통기한은 나중에 채울 수 있어요.'
      }
    >
      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="이름" htmlFor="fr-name">
          {/* 돋보기를 이름 옆에 두는 이유: **검색어가 곧 이 이름**이다(레시피 재료 줄과 같은
              자리·같은 부품). 줄어드는 칸은 입력 하나뿐이라 360px 에서 어디가 좁아질지가
              예측 가능하다 — 돋보기는 `flex-none` 44×44 고 히트영역을 넓히지 않는다. */}
          <div className="flex min-w-0 items-center gap-1.5">
            <input
              id="fr-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 두부"
              className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
            />
            <NutritionSearchButton
              name={name}
              disabled={busy || reading}
              onFound={(dto) => {
                const next = draftFromLookup(dto)
                // **기준량이 없으면 채우지 않는다**(판단 ①) — 404 와 같은 취급이다.
                // 기존 값을 덮어쓰지 않는 것이 이 규약의 존재 이유다(§8-1).
                suppressToast.current = next === null
                if (next === null) {
                  onToast(
                    `'${dto.name}' 은(는) 기준량을 알 수 없어 채우지 않았어요 — 기존 값을 그대로 둡니다`,
                  )
                  return
                }
                setNutrition(next)
              }}
              onToast={(m) => {
                if (suppressToast.current) {
                  suppressToast.current = false
                  return
                }
                onToast(m)
              }}
            />
          </div>
        </Field>

        <div className="flex min-w-0 items-end gap-2">
          <Field label="수량" htmlFor="fr-qty" className="flex-[1.3]">
            <input
              id="fr-qty"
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
          <Field label="단위" htmlFor="fr-unit" className="flex-1">
            <select
              id="fr-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              // `min-w-0` 이 없으면 select 의 min-content 가 페이지 전체 최소폭이 되어
              // 화면 오른쪽이 통째로 잘린다([[mobile-viewport-checklist]] 최대 함정).
              className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"
            >
              {/* 저장된 단위가 목록 밖이면 그 값을 옵션으로 얹는다 — 안 그러면 빈 칸으로
                  보여 "단위를 안 정한 재료"처럼 읽히고, 그대로 저장돼 매칭에서 빠진다. */}
              {isKnownUnit(unit) ? null : <option value={unit}>{unit || '(단위 없음)'}</option>}
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="구매 금액 (선택 · 총액)" htmlFor="fr-price">
          <UnitInput
            id="fr-price"
            unit="원"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder="예: 3000"
          />
          <p className="max-w-full text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
            {unitPriceHint(priceNum, qtyNum, unit)}
          </p>
        </Field>

        <Field label="보관 위치">
          <Segmented
            options={LOCATION_OPTIONS}
            value={location}
            onChange={setLocation}
            ariaLabel="보관 위치"
          />
        </Field>

        <Field label="유통기한" htmlFor="fr-exp">
          <div
            role="radiogroup"
            aria-label="유통기한 프리셋"
            className="flex gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {EXPIRY_PRESETS.map((p) => {
              const key = presetKey(p.days)
              const on = preset === key
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setPreset(key)
                    setExpiry(expiryFromPreset(p.days))
                  }}
                  // 44px — 시트 안의 다른 프리셋 칩(폐기 사유·되돌리기 기한)과 같은 높이다.
                  // 목록 필터 칩(34px)보다 큰 것은 의도다: 시트는 한 번에 정확히 눌러야 한다.
                  className={`inline-flex h-11 flex-none items-center whitespace-nowrap rounded-full border px-[13px] text-[13px] ${
                    on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'
                  }`}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          <input
            id="fr-exp"
            value={expiry}
            onChange={(e) => {
              setExpiry(e.target.value)
              setPreset(CUSTOM)
            }}
            type="date"
            // `min` 을 오늘로 막지 않는다 — 이미 지난 기한을 그대로 적어 두는 일이 있고
            // (냉장고를 정리하며 뒤늦게 등록), 그러면 다음 조회의 자동 폐기가 제 일을 한다.
            className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
        </Field>

        <Field label="메모 (선택)" htmlFor="fr-memo">
          <input
            id="fr-memo"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="예: 반 개만 남음"
            className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
        </Field>

        {/* 영양은 **선택**이다 — 규칙 ①("이름만 넣어도 저장된다")을 깨지 않도록 값이 없으면
            입력칸을 접어 두고 입구(촬영·앨범·직접 입력)만 보여 준다. */}
        <InventoryNutritionField
          draft={nutrition}
          onDraft={setNutrition}
          onToast={onToast}
          onBusy={setReading}
          disabled={busy}
        />

        {error ? <ErrorBlock message={error} /> : null}

        {/* 확정이 왼쪽, 되돌릴 수 없는 동작이 오른쪽(설계안 §11). */}
        <BtnRow>
          <Btn onClick={onSave} disabled={busy || reading}>
            {editing ? '저장' : '추가'}
          </Btn>
          {editing ? (
            <ConfirmButton
              label="삭제"
              confirmLabel="정말 지울까요?"
              disabled={busy || reading}
              resetKey={editing.id}
              onArm={() => setError('한 번 더 누르면 지워집니다 — 폐기 이력에는 남지 않습니다')}
              onConfirm={() =>
                run(() => deleteInventoryItem(editing.id), `'${editing.name}' 을(를) 지웠습니다`)
              }
              className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
            />
          ) : null}
        </BtnRow>
      </div>
    </Sheet>
  )
}
