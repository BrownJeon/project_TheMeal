'use client'

/**
 * 재료 차감 **제안** 시트 (데모 S11a/S6d · 설계안 §7-5).
 *
 * 평가 시트 **다음**에 뜬다. 레시피의 재료 중 **냉장고에 있는 것만** 올라오고, 수량은
 * `레시피 사용량 × 인분 배수`로 서버가 미리 채운다(재고보다 많으면 재고 전량으로 클램프).
 *
 * ⚠️ **자동 차감이 아니라 제안이다.** 재료를 일부만 썼거나 다른 것으로 대체했을 수 있어,
 * 확인 없이 빼면 재고가 실제와 조용히 어긋난다. 사용자가 고른 항목만 보낸다.
 *
 * ⚠️ **단위가 다른 항목의 수량을 화면이 채우지 않는다.** 서버가 `quantity=null` ·
 * `checked=false` · `note` 를 주면 칸을 비워 두고 `note` 를 그대로 보여 준다 — 데모 v11 에서
 * `다진 마늘 1큰술` 이 재고 `1통` 을 통째로 차감한 결함이 실제로 있었다. `1큰술` 이 `1통` 의
 * 몇 분의 일인지는 알 수 없으므로 **추정하지 않고 사용자가 넣는다.**
 *
 * 제안이 하나도 없으면 이 시트는 **열리지 않는다**(호출부가 조회 결과를 보고 건너뛴다) —
 * 빈 시트는 "뭘 하라는 거지"가 된다.
 *
 * **위치**: 재고를 건드리지만 진입점이 식사기록 흐름뿐이라 `calendar/` 에 둔다. 두 번째
 * 진입점(추천·홈)이 생기면 `components/fridge/` 로 옮기는 것이 맞다.
 */
import { useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Check from '@/components/common/Check'
import { Btn, BtnRow, ErrorBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtQty, qtyUnit } from '@/components/fridge/fridgeView'
import { applyDeduction } from './deductActions'
import {
  deductDrafts,
  deductPayload,
  draftOnQuantity,
  exceedsStock,
  fmtServings,
  type DeductDraft,
  type RecipeMealTarget,
} from './mealFlow'
import type { DeductSuggestionDto } from '@/types/api'

export default function DeductSuggestSheet({
  target,
  items,
  position,
  onSkip,
  onApplied,
}: {
  target: RecipeMealTarget
  /** 서버 제안. **비어 있으면 호출부가 이 시트를 만들지 않는다.** */
  items: DeductSuggestionDto[]
  position: { index: number; total: number } | null
  onSkip: (message: string | null) => void
  onApplied: (message: string) => void
}) {
  // 호출부가 **끼니마다 새로 마운트**한다(`key={logId}`) — 앞 레시피의 입력이 남을 수 없다.
  // 되채우는 effect 를 두면 사용자가 고친 수량이 재렌더에 되돌아가는 반대쪽 사고가 생긴다.
  const [drafts, setDrafts] = useState<Record<string, DeductDraft>>(() => deductDrafts(items))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function toggle(itemId: string) {
    setError(null)
    setDrafts((m) => {
      const cur = m[itemId]
      if (!cur) return m
      return { ...m, [itemId]: { ...cur, checked: !cur.checked } }
    })
  }

  function setQuantity(itemId: string, raw: string) {
    setError(null)
    setDrafts((m) => ({ ...m, [itemId]: draftOnQuantity(raw) }))
  }

  function save() {
    const payload = deductPayload(items, drafts)
    if (payload.length === 0) {
      setError('차감할 항목을 골라 주세요')
      return
    }
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        await applyDeduction({ items: payload })
        onApplied(`재료 ${payload.length}개를 사용 처리했습니다 · 냉장고 이력에 남았어요`)
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet
      open
      onClose={() => onSkip(null)}
      title="사용한 재료를 차감할까요?"
      // **레시피 제목을 부제에 넣지 않는다.** `Sheet` 의 부제는 줄수 제한이 없어서, 띄어쓰기
      // 없는 긴 제목이 오면 360px 에서 8줄로 번져 시트를 통째로 밀어낸다(2026-09-12 3폭 실측
      // 에서 실제로 발생). 제목은 아래에 **한 줄로 잘라서** 보여 준다(평가 시트와 같은 모양).
      subtitle={
        position
          ? `${fmtServings(target.servings)} · ${position.total}개 중 ${position.index}번째`
          : fmtServings(target.servings)
      }
    >
      <p className="mt-1 max-w-full truncate text-[13px] font-semibold [overflow-wrap:anywhere]">
        {target.title}
      </p>

      <p className="mt-1.5 max-w-full text-xs leading-relaxed text-ink2">
        기록한 레시피의 재료 중 <b className="font-semibold">냉장고에 있는 것만</b> 골라 왔습니다.
        양은 인분 배수로 미리 채웠고, 재고보다 많으면 재고만큼만 잡았습니다.
      </p>

      <div className="mt-3 min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
        {items.map((it) => {
          const draft = drafts[it.itemId] ?? { quantity: '', checked: false }
          const over = exceedsStock(draft.quantity, it.stock)
          return (
            <div
              key={it.itemId}
              className="flex min-h-[56px] min-w-0 items-center gap-2 border-b border-line py-2 last:border-b-0"
            >
              <Check
                inRow
                checked={draft.checked}
                disabled={busy}
                onToggle={() => toggle(it.itemId)}
                label={`${it.name} 차감`}
              />
              {/* 재료 이름은 사용자·AI 가 넣은 문자열이다 — 셋을 함께 걸어야 360px 을 안 뚫는다. */}
              <div className="min-w-0 flex-1">
                <div className="max-w-full truncate font-medium [overflow-wrap:anywhere]">
                  {it.name}
                </div>
                <div
                  className={`max-w-full truncate text-xs [overflow-wrap:anywhere] ${
                    over ? 'text-warn' : 'text-ink3'
                  }`}
                >
                  {`재고 ${qtyUnit(it.stock, it.unit)}`}
                  {over
                    ? ' · 재고보다 많습니다 — 재고만큼만 차감됩니다'
                    : it.note
                      ? ` · ${it.note}`
                      : ''}
                </div>
              </div>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                disabled={busy}
                value={draft.quantity}
                onChange={(e) => setQuantity(it.itemId, e.target.value)}
                aria-label={`${it.name} 차감할 양`}
                placeholder={it.unitMismatch ? '직접' : fmtQty(it.stock)}
                className={`h-11 w-[84px] flex-none rounded-xl border bg-surface px-2.5 text-right tabular-nums outline-none focus:border-accent ${
                  over ? 'border-warn' : 'border-line'
                }`}
              />
              <span className="max-w-[56px] flex-none truncate text-xs text-ink3">{it.unit}</span>
            </div>
          )
        })}
      </div>

      {error ? (
        <div className="mt-3">
          <ErrorBlock message={error} />
        </div>
      ) : null}

      <BtnRow>
        <Btn onClick={save} disabled={busy}>
          선택 항목 차감
        </Btn>
        <Btn variant="ghost" onClick={() => onSkip(null)} disabled={busy}>
          차감 안 함
        </Btn>
      </BtnRow>

      <div className="mt-2.5 text-[11px] leading-relaxed text-ink3">
        차감하면 냉장고 <b className="font-semibold">사용 이력</b>에 남고, 레시피의 보유/부족
        배지가 다시 판정됩니다. <b className="font-semibold">단위가 다른 재료</b>는 양을 추정하지
        않으니 직접 넣어 주세요.
      </div>
    </Sheet>
  )
}
