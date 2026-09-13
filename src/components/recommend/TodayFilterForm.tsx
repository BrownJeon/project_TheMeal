'use client'

/**
 * S9 조건 입력 (데모 777~796행).
 *
 * ── 성격이 다른 축은 **그룹을 나눈다**(§7-4-5 ①) ────────────────────────────
 * 한 줄에 섞으면 배타(라디오)인지 아닌지 알 수 없다. 나라·조리시간·난이도·칼로리·카드
 * 장수는 단일 선택(`ChipRow`)이고, `그 밖의 조건`만 복수 선택이다.
 *
 * ── 칩 낱말을 손으로 적지 않는다 ────────────────────────────────────────────
 * 나라·난이도는 `taxonomy.ts` 에서 그려 낸다(`recommendView` 의 옵션 배열). 등록 화면과
 * 필터가 각자 목록을 들면 **등록한 레시피가 어떤 조건으로도 안 걸린다**(§7-1(4)).
 *
 * ── 직접입력 칸의 폭을 더하기로 잡지 않는다 ─────────────────────────────────
 * `UnitInput` 이 `ResizeObserver` 로 단위 폭을 실측한다. 고정 padding 으로는 `750` 과
 * `kcal 이하` 가 겹친다(2026-09-11 실기기).
 *
 * ⚠️ 이 화면은 접히는 선(780px)에서 **여유가 28px 뿐**이다 — 직접입력 3칸을 모두 열면
 * `카드 생성` 하단이 ≈752px 이다(가이드 §1). 조건 그룹 사이 여백을 키우지 마라.
 */
import { Btn, Field } from '@/components/common/ui'
import UnitInput from '@/components/common/UnitInput'
import ChipRow from '@/components/recipes/ChipRow'
import ToggleChip from './ToggleChip'
import {
  COUNT_MAX,
  COUNT_MIN,
  COUNT_OPTIONS,
  CUISINE_OPTIONS,
  DIFFICULTY_OPTIONS,
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_MIN,
  KCAL_OPTIONS,
  TIME_CUSTOM_MAX,
  TIME_CUSTOM_MIN,
  TIME_OPTIONS,
  type TodayFilters,
} from './recommendView'

/** 빈 칸을 `0` 으로 보이게 하지 않는다 — 지우는 중에는 빈 칸이고, 제출 때 기본값으로 수렴한다. */
const numValue = (n: number) => (Number.isFinite(n) ? String(n) : '')
const numParse = (raw: string) => (raw === '' ? Number.NaN : Number(raw))

export default function TodayFilterForm({
  value,
  onChange,
  onSubmit,
}: {
  value: TodayFilters
  onChange: (next: TodayFilters) => void
  onSubmit: () => void
}) {
  const set = (patch: Partial<TodayFilters>) => onChange({ ...value, ...patch })

  return (
    <div className="flex min-w-0 flex-col gap-3 pt-2">
      <Field label="나라">
        <ChipRow
          options={CUISINE_OPTIONS}
          value={value.cuisine}
          onChange={(v) => set({ cuisine: v })}
          ariaLabel="나라"
        />
      </Field>

      <Field label="조리 시간">
        <ChipRow
          options={TIME_OPTIONS}
          value={value.timeChip}
          onChange={(v) => set({ timeChip: v })}
          ariaLabel="조리 시간"
        />
        {value.timeChip === 'custom' ? (
          <div className="mt-2 max-w-[170px]">
            <UnitInput
              unit="분 이내"
              type="number"
              inputMode="numeric"
              min={TIME_CUSTOM_MIN}
              max={TIME_CUSTOM_MAX}
              aria-label="조리 시간 상한"
              value={numValue(value.timeCustom)}
              onChange={(e) => set({ timeCustom: numParse(e.target.value) })}
            />
          </div>
        ) : null}
      </Field>

      <Field label="난이도">
        <ChipRow
          options={DIFFICULTY_OPTIONS}
          value={value.difficulty}
          onChange={(v) => set({ difficulty: v })}
          ariaLabel="난이도"
        />
      </Field>

      <Field label="칼로리">
        <ChipRow
          options={KCAL_OPTIONS}
          value={value.kcalChip}
          onChange={(v) => set({ kcalChip: v })}
          ariaLabel="칼로리"
        />
        {value.kcalChip === 'custom' ? (
          <div className="mt-2 max-w-[190px]">
            <UnitInput
              unit="kcal 이하"
              type="number"
              inputMode="numeric"
              min={KCAL_CUSTOM_MIN}
              max={KCAL_CUSTOM_MAX}
              step={50}
              aria-label="칼로리 상한"
              value={numValue(value.kcalCustom)}
              onChange={(e) => set({ kcalCustom: numParse(e.target.value) })}
            />
          </div>
        ) : null}
      </Field>

      <Field label="그 밖의 조건 (복수 선택)">
        <div className="flex min-w-0 flex-wrap gap-2">
          <ToggleChip
            on={value.preferInventory}
            onToggle={() => set({ preferInventory: !value.preferInventory })}
          >
            냉장고 재료 우선
          </ToggleChip>
          <ToggleChip
            on={value.budgetUnder10k}
            onToggle={() => set({ budgetUnder10k: !value.budgetUnder10k })}
          >
            1만원 이하
          </ToggleChip>
        </div>
        {value.budgetUnder10k ? (
          // 재료비를 **모르는 카드는 제외된다**(계약 `budgetUnder10k` 주석). 냉장고에 단가가
          // 하나도 없으면 결과가 0장이 될 수 있어 미리 말한다.
          <p className="text-[11px] leading-relaxed text-ink3">
            재료비는 냉장고 단가로 계산합니다 — 단가를 모르는 요리는 제외돼요.
          </p>
        ) : null}
      </Field>

      <Field label="카드 장수">
        <ChipRow
          options={COUNT_OPTIONS}
          value={value.countChip}
          onChange={(v) => set({ countChip: v })}
          ariaLabel="카드 장수"
        />
        {value.countChip === 'custom' ? (
          <div className="mt-2 max-w-[150px]">
            <UnitInput
              unit="장"
              type="number"
              inputMode="numeric"
              min={COUNT_MIN}
              max={COUNT_MAX}
              aria-label="카드 장수"
              value={numValue(value.countCustom)}
              onChange={(e) => set({ countCustom: numParse(e.target.value) })}
            />
          </div>
        ) : null}
      </Field>

      {/* 높이는 인라인으로 준다 — `h-12`(Btn 기본)와 `h-[54px]` 을 클래스로 겹치면
          어느 쪽이 이길지 CSS 출력 순서에 달려 있어 화면마다 달라진다. */}
      <Btn onClick={onSubmit} className="mt-2 w-full text-[16px]" style={{ height: 54 }}>
        카드 생성
      </Btn>
      <p className="text-center text-xs leading-relaxed text-ink3 break-keep">
        조건에 맞는 음식을 AI가 탐색해 카드로 만듭니다. 마음에 드는 카드를 위로 밀면 레시피로
        등록돼요.
      </p>
    </div>
  )
}
