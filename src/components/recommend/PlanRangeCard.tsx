'use client'

/**
 * S9b 기간·끼니 설정 카드 (데모 827~841행).
 *
 * ── 날짜 클램프는 **화면에서도** 한다 ───────────────────────────────────────
 * 서버도 자르지만(클라이언트 값을 믿지 않는다) 화면이 먼저 잘라야 사용자가 **누르기 전에**
 * 무엇이 만들어질지 본다. 규칙은 데모 2153행과 같다: `to < from` → `to = from`,
 * 14일 초과 → `to = from + 13` + 토스트.
 *
 * ── `<input type="date">` 두 칸에 `min-w-0` 은 **필수**다 ───────────────────
 * `<select>`·`<input>` 은 flex 기본 `min-width:auto` 라 축소를 거부하고, 그게 페이지 전체를
 * 잘라먹은 그 사고다([[mobile-viewport-checklist]]).
 */
import { Card, Field } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import ChipRow from '@/components/recipes/ChipRow'
import ToggleChip from './ToggleChip'
import { PLAN_MAX_DAYS, PLAN_PRESETS, type PlanPreset } from './recommendView'
import { MEAL_SLOTS, SLOT_LABEL, type MealSlot } from '@/types/api'

/** 날짜를 손으로 고치면 어떤 프리셋도 켜져 있지 않다 — 옵션에 없는 값이라 아무 칩도 안 켜진다. */
export type PresetValue = PlanPreset | 'custom'

const PRESET_OPTIONS: readonly { value: PresetValue; label: string }[] = PLAN_PRESETS

const DATE_INPUT =
  'h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-[13.5px] outline-none focus:border-accent'

export default function PlanRangeCard({
  from,
  to,
  slots,
  preset,
  target,
  onPreset,
  onFrom,
  onTo,
  onToggleSlot,
}: {
  from: string
  to: string
  slots: ReadonlySet<MealSlot>
  preset: PresetValue
  /** `null` 이면 프로필이 비어 있다 — **숫자를 지어내지 않는다.** */
  target: number | null
  onPreset: (p: PlanPreset) => void
  onFrom: (iso: string) => void
  onTo: (iso: string) => void
  onToggleSlot: (slot: MealSlot) => void
}) {
  return (
    <Card className="mt-1.5">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <b className="text-[13.5px]">기간</b>
        <span className="flex-none text-xs text-ink3">최대 {PLAN_MAX_DAYS}일</span>
      </div>

      <div className="mt-2">
        <ChipRow
          options={PRESET_OPTIONS}
          value={preset}
          onChange={(v) => {
            if (v !== 'custom') onPreset(v)
          }}
          ariaLabel="기간 프리셋"
          bleed={false}
        />
      </div>

      <div className="mt-2.5 flex min-w-0 gap-2">
        <Field label="시작" htmlFor="plan-from" className="flex-1">
          <input
            id="plan-from"
            type="date"
            value={from}
            onChange={(e) => onFrom(e.target.value)}
            className={DATE_INPUT}
          />
        </Field>
        <Field label="종료" htmlFor="plan-to" className="flex-1">
          <input
            id="plan-to"
            type="date"
            value={to}
            onChange={(e) => onTo(e.target.value)}
            className={DATE_INPUT}
          />
        </Field>
      </div>

      <div className="mt-2.5">
        <Field label="끼니 (복수 선택)">
          <div className="flex min-w-0 flex-wrap gap-2">
            {MEAL_SLOTS.map((slot) => (
              <ToggleChip key={slot} on={slots.has(slot)} onToggle={() => onToggleSlot(slot)}>
                {SLOT_LABEL[slot]}
              </ToggleChip>
            ))}
          </div>
        </Field>
      </div>

      <div className="mt-2.5 min-w-0 text-[13px] text-ink2">
        {target === null ? (
          // 문장 속 인라인 링크는 글자 높이(15px)가 그대로 터치 타겟이 된다 —
          // 줄을 나눠 44px 짜리 링크로 둔다(새로 만드는 요소는 전부 44px).
          <span className="block break-keep">
            프로필에 키·체중을 넣으면 하루 목표에 맞춰 짭니다.
            <a
              href="/profile"
              className="mt-0.5 flex h-11 items-center text-[13px] font-medium text-accent"
            >
              프로필로 이동 ›
            </a>
          </span>
        ) : (
          <span className="flex min-w-0 items-baseline justify-between gap-2">
            <span className="flex-none">하루 목표</span>
            <span className="min-w-0 truncate text-right">
              <b className="tabular-nums">{fmtNum(target)}</b> kcal{' '}
              <span className="text-xs text-ink3">· 프로필 연동</span>
            </span>
          </span>
        )}
      </div>
    </Card>
  )
}
