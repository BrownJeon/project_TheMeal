'use client'

/**
 * 레시피 상세의 **달력에 추가** (설계안 §7-4-5 ⑤).
 *
 * 카드 → 레시피 등록 → **여기**가 Phase 5 흐름의 마지막 칸이다. 카드에서 달력으로
 * 직행하지 않는 이유가 이 시트의 존재 이유이기도 하다: 기록이 **등록된 레시피를 참조**해야
 * 나중에 영양·재료·조리법을 다시 볼 수 있다.
 *
 * **계획(`MealPlan`)만 만든다 — 먹은 기록이 아니다.** 앞으로 먹을 것을 달력에 꽂는 동작이고,
 * 먹었는지는 그날 홈·달력의 체크로 바뀐다(그때 서버가 `MealLog` 를 만든다, §7-5).
 * 그래서 이 시트에는 '먹은 것으로 기록' 토글이 없다 — 기록은 달력 쪽 시트의 일이다.
 *
 * 보내는 것은 **`recipeId` + 제목 + 1인분 칼로리**다.
 *  - 제목을 함께 보내는 이유: `dayRows.planName()` 은 `customName` 이 비면 `'레시피'` 라고만
 *    쓴다(계획 줄에 레시피 제목을 되찾아 올 조회가 없다). 그러면 달력에 `레시피`·`레시피`·
 *    `레시피` 세 줄이 서고 무엇을 먹기로 했는지 알 수 없다.
 *  - 칼로리는 **1인분 기준**이다(저장값이 그렇다). 몇 인분 먹을지는 실제로 먹을 때 정한다.
 */
import { useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Segmented from '@/components/common/Segmented'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { createPlan } from '@/components/common/mealActions'
import { addDays, fmtMonthDay, fmtNum, todayIso } from '@/components/common/format'
import { slotByHour } from '@/components/calendar/mealFlow'
import { MEAL_SLOTS, SLOT_LABEL, type MealSlot, type RecipeDetailDto } from '@/types/api'

const SLOT_OPTIONS = MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))

/** 대부분의 계획은 오늘·내일·모레다 — 그 셋은 한 번에 누르게 두고 나머지는 날짜칸으로. */
const DAY_PRESETS: readonly { days: number; label: string }[] = [
  { days: 0, label: '오늘' },
  { days: 1, label: '내일' },
  { days: 2, label: '모레' },
] as const

export default function AddToCalendarSheet({
  recipe,
  onClose,
  onSaved,
}: {
  recipe: RecipeDetailDto
  onClose: () => void
  onSaved: (message: string) => void
}) {
  // 오늘은 **마운트 시점에 한 번** 정한다(KST). 렌더마다 다시 재면 자정을 넘길 때 고른
  // 날짜와 프리셋의 기준이 어긋난다.
  const [today] = useState(todayIso)
  const [date, setDate] = useState(today)
  const [slot, setSlot] = useState<MealSlot>(() => slotByHour())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function save() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('날짜를 골라 주세요')
      return
    }
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        await createPlan({
          date,
          slot,
          recipeId: recipe.id,
          customName: recipe.title,
          calories: recipe.calories,
        })
        onSaved(`${fmtMonthDay(date)} ${SLOT_LABEL[slot]} 계획에 넣었습니다`)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet open onClose={onClose} title="달력에 추가" subtitle={recipe.title}>
      <div className="mt-3 flex min-w-0 flex-col gap-3">
        <Field label="날짜" htmlFor="cal-date">
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {DAY_PRESETS.map((p) => {
              const iso = addDays(today, p.days)
              const on = iso === date
              return (
                <button
                  key={p.days}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDate(iso)}
                  className={`inline-flex h-11 flex-none items-center rounded-full border px-3.5 text-[13px] ${
                    on
                      ? 'border-accent bg-accent-soft font-semibold text-accent'
                      : 'border-line bg-surface text-ink2'
                  }`}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          {/* 프리셋 밖의 날짜는 기기 날짜 선택기로 받는다 — 달력을 한 벌 더 그리면 월
              그리드가 두 곳이 되고, 두 그리드의 '오늘' 기준이 갈라진다. */}
          <input
            id="cal-date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              if (error) setError(null)
            }}
            className="mt-1.5 h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
          />
        </Field>

        <Field label="끼니">
          <Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} ariaLabel="끼니" />
        </Field>

        {error ? <ErrorBlock message={error} /> : null}
      </div>

      {/* 버튼 순서는 전 화면 **확정 → 취소**(설계안 §11) */}
      <BtnRow>
        <Btn onClick={save} disabled={busy}>
          계획에 넣기
        </Btn>
        <Btn variant="ghost" onClick={onClose} disabled={busy}>
          취소
        </Btn>
      </BtnRow>

      <div className="mt-2.5 text-[11px] leading-relaxed text-ink3">
        {recipe.calories === null ? (
          <>
            이 레시피에 칼로리가 없어 계획에는 <b>칼로리 없이</b> 들어갑니다 — 상세의{' '}
            <b>수정</b>에서 채우면 그날 합계에 반영됩니다.
          </>
        ) : (
          <>
            <b>1인분 {fmtNum(recipe.calories)}kcal</b> 로 넣습니다. 아직 <b>먹은 기록이
            아니라 계획</b>이라 홈·달력에서 체크해야 그날 합계에 들어갑니다.
          </>
        )}
      </div>
    </Sheet>
  )
}
