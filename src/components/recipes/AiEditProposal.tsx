'use client'

/**
 * AI 편집 **제안 패널** (task-019 · 데모 v2 §6).
 *
 * ## 이 패널이 지켜야 하는 것
 *
 * 1. **연산마다 왜 이 변경인지 적는다**(`reason`) — 읽어야 거부할 수 있다.
 * 2. **못 알아들은 지시를 조용히 넘기지 않는다**(`unresolved`).
 * 3. **보정으로 사라진 연산을 목록에서 지우지 않는다** — 취소선으로 남긴다. 조용히
 *    사라지는 것이 이 기능의 가장 큰 실패다(데모 §10-5).
 * 4. **색만으로 알리지 않는다** — `유지`·`바뀜`·`새로 생김`·`사라짐` 은 **글자가 곧 상태**다.
 * 5. **안 바꾼 것이 안 바뀌었는지 함께 말한다**(`손대지 않은 재료 n개 · 단계 n개`) —
 *    task-013 의 *"한 걸음 고칠 때마다 반대쪽을 재야 한다"*.
 * 6. 체크를 끄고 켜면 영양이 **원본에서 전량 재계산**된다(증분 갱신 금지). 그 계산은 부모가
 *    `applyOperations` 로 하고 이 컴포넌트는 그 결과를 그린다.
 */
import ConfirmButton from '@/components/common/ConfirmButton'
import { Badge, Btn, Card } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import {
  OPERATION_MARK_LABEL,
  RECIPE_EDIT_CHIP,
  RECIPE_EDIT_GROUP_LABEL,
  describeOperation,
  operationFingerprint,
  operationNotes,
  willRewriteNutrition,
  type OperationDiff,
  type OperationMark,
  type RecipeEditGroup,
  type RecipeEditOperation,
  type RecipeEditSource,
  type RecipeEditUnresolved,
  type RecipeEditApplied,
} from '@/lib/recipes/aiEdit'
import type { Macros, RecipeNutritionSummaryDto } from '@/types/api'
import type { AiEditLookup } from './aiEditState'
import {
  MACRO_LEGEND,
  fmtGram,
  namesText,
  nutritionApplyConfirmLabel,
  nutritionApplyDiffLine,
} from './IngredientSumCard'

const GROUPS: readonly RecipeEditGroup[] = ['ingredient', 'step', 'scalar']

/**
 * 기다리는 중. **얼마나 걸리는지 적는다** — 적지 않으면 멈춘 줄 안다(돋보기 버튼의
 * `약 N분` 과 같은 이유). 취소가 **반드시** 있어야 한다.
 */
export function AiEditLoading({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="mt-2.5 min-w-0 rounded-[14px] border border-line bg-surface px-3.5 py-4">
      <div role="status" className="text-center text-[13px] text-ink3">
        레시피를 읽고 바꿀 것을 찾는 중…
      </div>
      <div className="mt-1 text-center text-[11px] text-ink3">
        레시피 1개를 읽는 요청 1회입니다 — 보통 수 초.
      </div>
      <Btn variant="ghost" onClick={onCancel} className="mt-2.5 w-full">
        취소
      </Btn>
    </div>
  )
}

/**
 * 제안 0건. **적용 버튼을 숨기고** `unresolved` 만 보여 준다 — "바꿀 것을 찾지 못했습니다"
 * 로 끝내지 않고 **다시 쓰게** 한다(데모 §10-5).
 */
export function AiEditNothing({
  instruction,
  unresolved,
  onClose,
  onRewrite,
}: {
  instruction: string
  unresolved: readonly RecipeEditUnresolved[]
  onClose: () => void
  onRewrite: () => void
}) {
  return (
    <div className="mt-2.5 min-w-0 overflow-hidden rounded-[14px] border border-accent bg-surface">
      <div className="min-w-0 bg-accent-soft px-3.5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2 text-[13.5px] font-bold text-accent">
          <span>바꿀 것을 찾지 못했습니다</span>
          <Badge tone="warn">제안 0건</Badge>
        </div>
        <div className="mt-1.5 break-keep text-[12px] text-ink2 [overflow-wrap:anywhere]">
          “{instruction}”
        </div>
      </div>
      <div className="min-w-0 px-3.5 pb-3.5 pt-2.5">
        <div className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-[13px] text-ink3">
          적용할 변경이 없습니다
        </div>
        {unresolved.length > 0 ? (
          <div className="mt-3 min-w-0 rounded-r-[10px] border-l-[3px] border-warn bg-warn-soft px-3 py-2.5">
            <div className="text-[12px] font-bold text-warn">
              못 알아들은 지시 {unresolved.length}건
            </div>
            {unresolved.map((item, i) => (
              <div key={`${item.quote}:${i}`} className="min-w-0">
                <div className="mt-1 break-keep text-[12.5px] [overflow-wrap:anywhere]">
                  “{item.quote}”
                </div>
                <div className="mt-0.5 break-keep text-[11px] text-ink2">{item.why}</div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="mt-3 flex min-w-0 gap-2">
          <Btn variant="ghost" onClick={onClose} className="min-w-0 flex-1">
            닫기
          </Btn>
          <Btn onClick={onRewrite} className="min-w-0 flex-1">
            다시 쓰기
          </Btn>
        </div>
      </div>
    </div>
  )
}

/**
 * 400 / 422 / 503.
 *
 * **`다시 시도` 는 다시 눌러서 될 때만 건다**(400 은 안 건다) — 안 되는 일에 재시도를
 * 권하면 사용자는 몇 번이고 누른다(`isToolUnavailable` 과 같은 판단).
 */
/**
 * 돋보기 결과 한 줄(A안 — 신규 재료의 영양).
 *
 * 다섯 상태를 **전부** 말한다: 찾는 중 / 채웠다 / **단위가 다르다** / 못 찾았다 / 쓸 수 없다.
 * 특히 세 번째가 task-016 의 그 자리다 — `100g` 기준 값을 `큰술` 수량에 곱하면
 * 거짓이 저장되므로 **채우지 않고 그 사실을 말한다.**
 *
 * `실측 32.9초` 를 적는 이유: 적지 않으면 멈춘 줄 안다(`영양 전체 검색` 버튼의 `약 N분` 과
 * 같은 판단 — 그 문구가 그 화면에서 가장 중요하다고 적혀 있다).
 */
export function AiEditLookupNote({
  lookup,
  unit,
  onCancel,
}: {
  lookup: AiEditLookup
  /** 대상 재료의 단위 — `찾음` 일 때 `1<단위>당` 으로 적는다. */
  unit: string | null
  onCancel: () => void
}) {
  if (lookup.state === 'searching') {
    return (
      <div
        role="status"
        className="mt-2 flex min-w-0 items-start gap-2 rounded-xl bg-surface2 px-3 py-2.5 text-[12px]"
      >
        <span className="min-w-0 flex-1 break-keep">
          <b>{lookup.name}</b> 영양정보를 웹에서 찾는 중…
          <span className="mt-0.5 block text-[11px] text-ink3">
            실측 <b>32.9초</b>/이름입니다. 서버 상한은 90초예요.
          </span>
        </span>
        <button type="button" onClick={onCancel} className="min-h-[44px] flex-none font-semibold text-accent">
          취소
        </button>
      </div>
    )
  }
  const result = lookup.result
  if (result === null) return null
  if (result.kind === 'found') {
    return (
      <div className="mt-2 min-w-0 break-keep rounded-xl bg-surface2 px-3 py-2.5 text-[12px]">
        <b className="text-good">채웠습니다</b> — {fmtNum(result.perUnit?.calories ?? 0)}kcal / 1
        {unit ?? ''}
        {/* **출처는 반드시 보여 준다**(§8-1 계약) — 사이트마다 편차가 커 판단은 사용자가 한다. */}
        <span className="mt-0.5 block text-[11px] text-ink3">
          출처 {result.nutritionSource === null || result.nutritionSource === '' ? '직접 입력' : result.nutritionSource}
        </span>
      </div>
    )
  }
  if (result.kind === 'mismatch') {
    return (
      <div className="mt-2 min-w-0 break-keep rounded-xl bg-warn-soft px-3 py-2.5 text-[12px] text-warn">
        <b>단위가 다릅니다</b>
        <span className="mt-0.5 block text-[11px]">{result.message}</span>
      </div>
    )
  }
  return (
    <div
      role="alert"
      className="mt-2 min-w-0 break-keep rounded-xl bg-bad-soft px-3 py-2.5 text-[12px] text-bad"
    >
      <b>{result.kind === 'notfound' ? '찾지 못했습니다' : '지금은 쓸 수 없습니다'}</b>
      <span className="mt-0.5 block text-[11px]">{result.message}</span>
    </div>
  )
}

export function AiEditError({
  message,
  retryable,
  onRetry,
  onCancel,
}: {
  message: string
  retryable: boolean
  onRetry: () => void
  onCancel: () => void
}) {
  return (
    <div
      role="alert"
      className="mt-2.5 min-w-0 rounded-xl border border-bad-soft bg-bad-soft px-3.5 py-3 text-[13px] text-bad"
    >
      <div className="break-keep">{message}</div>
      <div className="mt-2 flex min-w-0 flex-wrap gap-x-4 gap-y-1">
        {retryable ? (
          <button type="button" onClick={onRetry} className="inline-flex min-h-[44px] items-center font-semibold underline">
            다시 시도
          </button>
        ) : null}
        <button type="button" onClick={onCancel} className="inline-flex min-h-[44px] items-center font-semibold underline">
          직접 입력
        </button>
      </div>
    </div>
  )
}

/** 배지·줄 칠하기 — 네 상태 모두 **글자**가 함께 나간다(색만으로 알리지 않는다). */
const MARK_TEXT: Readonly<Record<OperationMark | 'gone', string>> = {
  keep: 'text-ink3',
  changed: 'text-accent',
  added: 'text-warn',
  gone: 'text-bad',
}
const MARK_ROW: Readonly<Record<OperationMark | 'gone', string>> = {
  keep: '',
  changed: 'bg-accent-soft px-1.5 rounded-lg',
  added: 'bg-warn-soft px-1.5 rounded-lg',
  gone: 'bg-bad-soft px-1.5 rounded-lg',
}

function MarkBadge({ mark }: { mark: OperationMark | 'gone' }) {
  return (
    <span
      className={`mr-1 inline-flex flex-none items-center rounded-md border px-1.5 text-[10.5px] font-bold ${MARK_TEXT[mark]}`}
    >
      {OPERATION_MARK_LABEL[mark]}
    </span>
  )
}

/** `재료 변경` 같은 칩. */
function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="mr-1 inline-flex flex-none items-center rounded-[5px] bg-surface2 px-1.5 text-[10.5px] font-bold text-ink2">
      {children}
    </span>
  )
}

/**
 * 연산 한 줄의 본문. **HTML 문자열을 받지 않는다** — 재료명·단계 문장은 SNS 캡션에서 온
 * 문자열이라, 서버가 만든 마크업을 그대로 꽂으면 그 자리가 주입 경로가 된다.
 */
function OperationText({
  source,
  op,
}: {
  source: RecipeEditSource
  op: RecipeEditOperation
}) {
  const label = describeOperation(source, op)
  return (
    <>
      {label.lead ? <span>{label.lead} </span> : null}
      {label.before !== null && label.before !== '' ? (
        <>
          <s className="text-ink3">{label.before}</s>
          <span aria-hidden="true"> → </span>
        </>
      ) : null}
      {label.after !== null && label.after !== '' ? <b>{label.after}</b> : null}
      {label.tail !== null && label.tail !== '' ? (
        <span className="text-ink2"> {label.tail}</span>
      ) : null}
    </>
  )
}

function MacroLine({
  label,
  macros,
  dim,
}: {
  label: React.ReactNode
  macros: Macros
  dim: boolean
}) {
  return (
    <div
      className={`flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px] ${
        dim ? 'text-ink3' : ''
      }`}
    >
      <span className="flex-none text-ink2">{label}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <b className="text-[15px] tabular-nums">{fmtNum(macros.calories)}</b>
        <span className="text-[11px] text-ink3"> kcal</span>
        {MACRO_LEGEND.map((m) => (
          <span key={m.key} className="ml-2 whitespace-nowrap text-[11.5px]">
            <b
              className="mr-1 inline-block h-2 w-2 rounded-[2px] align-[-1px]"
              style={{ background: m.color }}
              aria-hidden="true"
            />
            {m.label} <span className="tabular-nums">{fmtGram(macros[m.key])}</span>
          </span>
        ))}
      </span>
    </div>
  )
}

export default function AiEditProposal({
  source,
  operations,
  unresolved,
  selected,
  diff,
  applied,
  current,
  storedCalories,
  instruction,
  lastCorrection,
  correctionCount,
  busy,
  error,
  retryable,
  onToggle,
  onApply,
  onCancel,
  onRetry,
}: {
  source: RecipeEditSource
  operations: readonly RecipeEditOperation[]
  unresolved: readonly RecipeEditUnresolved[]
  selected: readonly string[]
  diff: OperationDiff | null
  /** 켜 둔 연산만 반영한 결과 — 부모가 `applyOperations` 로 만든다. */
  applied: RecipeEditApplied
  /** **지금** 저장된 재료의 합계. 서버가 준 `recipe.nutritionSummary` 를 그대로 쓴다. */
  current: RecipeNutritionSummaryDto
  /** 지금 영양칸에 저장된 1인분 칼로리. */
  storedCalories: number | null
  instruction: string
  lastCorrection: string
  correctionCount: number
  busy: boolean
  error: string | null
  retryable: boolean
  onToggle: (fingerprint: string) => void
  onApply: () => void
  onCancel: () => void
  onRetry: () => void
}) {
  const on = new Set(selected)
  const next = applied.nutrition
  const hasDuplicate = applied.duplicateStepTexts.length > 0
  /**
   * 적용하면 영양 네 칸이 **실제로 바뀌는가**(REV-019-01 High 1). 서버는 셀 수 있는 재료가
   * 하나도 없으면 네 칸을 **건드리지 않는다** — 그때 `0kcal` 을 변경 후로 그리면
   * `640 → 0 으로 바뀝니다` 라고 거짓말을 하고, 적용하면 640 이 그대로다.
   */
  const willRewrite = willRewriteNutrition(applied)
  /** 적용 뒤 네 칸이 실제로 갖게 되는 1인분 칼로리. */
  const shownCalories = willRewrite ? next.perServing.calories : storedCalories

  // 부분합이면 **한 번 더 묻는다.** 문구는 `IngredientSumCard` 와 같은 함수에서 나온다 —
  // 같은 동작을 두 가지 말로 설명하지 않기 위해서다(결정 ③-A).
  const needsConfirm = next.partial
  const confirmLabel = nutritionApplyConfirmLabel({
    partial: next.partial,
    countedCount: next.countedCount,
    current: storedCalories,
    next: next.perServing.calories,
    hasExistingNutrition: storedCalories !== null,
  })
  const applyLabel = `선택한 ${selected.length}건 적용`

  return (
    <div className="mt-2.5 min-w-0 overflow-hidden rounded-[14px] border border-accent bg-surface">
      <div className="min-w-0 bg-accent-soft px-3.5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[13.5px] font-bold text-accent">
          <span>바꿀 것 {operations.length}건을 찾았습니다</span>
          <Badge>
            {operations.length}건 중 {selected.length}건 선택
          </Badge>
          {correctionCount > 0 ? <Badge tone="accent">보정 {correctionCount}회</Badge> : null}
        </div>
        {/* 사용자가 **뭐라고 말했는지**를 줄이지 않고 그대로 보여 준다 — 그 문장이 제안을
            거부할 판단의 근거다(데모 자체 점검에서 남긴 P2: 360px 에서 여섯 줄이 되더라도
            줄이지 않는다). */}
        <div className="mt-1.5 break-keep text-[12px] text-ink2 [overflow-wrap:anywhere]">
          “{instruction}”
        </div>
        {correctionCount > 0 && lastCorrection !== '' ? (
          <div className="mt-1 break-keep text-[12px] font-semibold text-accent [overflow-wrap:anywhere]">
            ↳ 보정: “{lastCorrection}”
          </div>
        ) : null}
      </div>

      <div className="min-w-0 px-3.5 pb-3.5 pt-2.5">
        {/* 한 줄 요약 — 체크가 바뀔 때 **스크린리더가 변화를 읽을** 유일한 자리다. */}
        <p
          role="status"
          aria-live="polite"
          className="mb-2.5 min-w-0 break-keep rounded-[9px] bg-surface2 px-2.5 py-1.5 text-[12px] tabular-nums text-ink2"
        >
          연산 {operations.length}건 중 <b className="text-ink">{selected.length}건</b> 선택 · 1인분{' '}
          <b className="text-ink">{shownCalories === null ? '—' : `${fmtNum(shownCalories)}kcal`}</b>
          {willRewrite && next.partial ? (
            <b className="text-ink">
              {' '}
              ({next.ingredientCount}개 중 {next.countedCount}개 기준)
            </b>
          ) : null}
          {willRewrite ? null : <> · 영양칸은 그대로</>}
          {diff !== null ? (
            <>
              {' '}· 보정 결과 유지 <b className="text-ink">{diff.counts.keep}</b> · 바뀜{' '}
              <b className="text-ink">{diff.counts.changed}</b> · 새로 생김{' '}
              <b className="text-ink">{diff.counts.added}</b> · 사라짐{' '}
              <b className="text-ink">{diff.counts.gone}</b>
            </>
          ) : null}
        </p>

        {/* 보정 결과 — **나빠졌을 때 가장 크게 말한다.** */}
        {diff !== null ? <CorrectionSummary diff={diff} /> : null}

        {error !== null ? (
          <div
            role="alert"
            className="mb-2.5 rounded-xl border border-bad-soft bg-bad-soft px-3 py-2 text-[12.5px] text-bad"
          >
            <div className="break-keep">{error}</div>
            {retryable ? (
              <button type="button" onClick={onRetry} className="mt-0.5 inline-flex min-h-[44px] items-center font-semibold underline">
                다시 시도
              </button>
            ) : null}
          </div>
        ) : null}

        {GROUPS.map((group) => {
          const rows = operations.filter((op) => groupOf(op) === group)
          const goneRows = diff === null ? [] : diff.gone.filter((op) => groupOf(op) === group)
          if (rows.length === 0 && goneRows.length === 0) return null
          const onCount = rows.filter((op) => on.has(operationFingerprint(op))).length
          return (
            <div key={group} className="min-w-0">
              <div className="mb-1 mt-3 flex min-w-0 flex-wrap items-baseline gap-1.5 text-[11.5px] font-bold tracking-wide text-ink3 first:mt-0">
                <span>{RECIPE_EDIT_GROUP_LABEL[group]}</span>
                <Badge>
                  {onCount} / {rows.length}
                </Badge>
                {goneRows.length > 0 ? <Badge tone="bad">사라짐 {goneRows.length}</Badge> : null}
              </div>
              {rows.map((op) => {
                const key = operationFingerprint(op)
                return (
                  <OperationRow
                    key={key}
                    source={source}
                    op={op}
                    checked={on.has(key)}
                    mark={diff?.marks[key] ?? null}
                    hasDuplicate={hasDuplicate}
                    disabled={busy}
                    onToggle={() => onToggle(key)}
                  />
                )
              })}
              {goneRows.map((op) => (
                <GoneRow key={`gone:${operationFingerprint(op)}`} source={source} op={op} />
              ))}
            </div>
          )
        })}

        {unresolved.length > 0 ? (
          <div className="mt-3 min-w-0 rounded-r-[10px] border-l-[3px] border-warn bg-warn-soft px-3 py-2.5">
            <div className="text-[12px] font-bold text-warn">
              못 알아들은 지시 {unresolved.length}건
            </div>
            {unresolved.map((item, i) => (
              <div key={`${item.quote}:${i}`} className="min-w-0">
                <div className="mt-1 break-keep text-[12.5px] [overflow-wrap:anywhere]">
                  “{item.quote}”
                </div>
                <div className="mt-0.5 break-keep text-[11px] text-ink2">{item.why}</div>
              </div>
            ))}
          </div>
        ) : null}

        {/* 같은 문장 두 번 — **파생 판정**이다(결정 ④-A: 스키마에 쌍 식별자를 넣지 않는다). */}
        {hasDuplicate ? (
          <div
            role="alert"
            className="mt-2.5 rounded-xl border border-bad-soft bg-bad-soft px-3 py-2 text-[12.5px] text-bad"
          >
            같은 문장이 <b>2번</b> 들어갑니다 — {namesText(applied.duplicateStepTexts, 1)}
            <div className="mt-0.5 text-[11.5px]">
              순서를 옮기는 지시는 <b>삭제 + 추가 두 연산</b>이라 한쪽만 끄면 이렇게 됩니다.
            </div>
          </div>
        ) : null}

        <div className="mt-2.5 break-keep text-[11.5px] text-ink2">
          손대지 않은 재료 <b>{applied.untouched.ingredients}개</b> · 단계{' '}
          <b>{applied.untouched.steps}개</b> — 그대로 둡니다.
        </div>

        {/* ── 영양: 지금 → 변경 후. 체크가 바뀌면 **원본에서 전량 재계산**된다 ──
            **셀 수 있는 재료가 하나도 없으면 카드를 그리지 않는다**(High 1) — 전부 0 인 카드는
            `0kcal 짜리 레시피` 로 읽히고, 서버도 그때는 네 칸을 건드리지 않는다
            (`IngredientSumCard` 가 같은 이유로 같은 판단을 한다). */}
        {willRewrite ? (
        <Card flat className="mt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <b className="flex-none text-[13px]">재료 합계</b>
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink2">
              재료 {next.ingredientCount}개 중 {next.countedCount}개
            </span>
            {next.partial ? <Badge tone="warn">부분합</Badge> : null}
          </div>

          <div className="mt-2 flex min-w-0 flex-col gap-1">
            <MacroLine label={<>지금 총량</>} macros={current.total} dim />
            <MacroLine
              label={<span className="text-accent">변경 후 총량</span>}
              macros={next.total}
              dim={false}
            />
            <MacroLine label={<>지금 {servingLabel(current.servings)}</>} macros={current.perServing} dim />
            <MacroLine
              label={<span className="text-accent">변경 후 {servingLabel(next.servings)}</span>}
              macros={next.perServing}
              dim={false}
            />
          </div>

          {applied.missingNutritionNames.length > 0 ||
          applied.noAmountNames.length > 0 ||
          applied.renamedCount > 0 ? (
            <div className="mt-2 flex min-w-0 flex-col gap-0.5 text-[11px] leading-relaxed text-ink2 [overflow-wrap:anywhere]">
              {applied.missingNutritionNames.length > 0 ? (
                <div>영양이 없어 못 센 재료: {namesText(applied.missingNutritionNames)}</div>
              ) : null}
              {applied.noAmountNames.length > 0 ? (
                <div>수량이 비어 못 센 재료: {namesText(applied.noAmountNames)}</div>
              ) : null}
              {applied.renamedCount > 0 ? (
                <div>이름이 바뀐 재료 {applied.renamedCount}개 — 값은 옛 이름 기준입니다</div>
              ) : null}
            </div>
          ) : null}

          {/* **누르기 전에** 차이를 보여 준다(`IngredientSumCard` 와 같은 함수·같은 문장). */}
          <div className="mt-2 text-[11px] text-ink3 [overflow-wrap:anywhere]">
            {nutritionApplyDiffLine(storedCalories, next.perServing.calories)}
          </div>
        </Card>
        ) : (
          <Card flat className="mt-3">
            <div className="break-keep text-[11.5px] leading-relaxed text-ink2">
              영양칸은{' '}
              <b className="tabular-nums">
                {storedCalories === null ? '빈 칸' : `${fmtNum(storedCalories)}kcal`}
              </b>{' '}
              그대로입니다 — 이 레시피는 재료별 영양이 없어 칼로리·탄단지를 자동으로 다시
              계산하지 않습니다(돋보기로 재료 영양을 채우면 합계를 만들어 드립니다).
            </div>
          </Card>
        )}

        {/* 버튼 — **§11 확정 → 취소**(`ui.tsx` `BtnRow` 머리말이 코드로 강제하는 순서). 승인 데모는
            순서가 반대였다(designer 의 §11 대조 누락, 2026-11-14 Leader 판정). 바로 옆 입구로 여는
            `ClassifyEditCard`(저장 → 취소)와 순서가 같아야 손이 기억한다. 폭 비율(적용이 더
            넓다)은 데모 그대로다. */}
        <div className="mt-3 flex min-w-0 gap-2">
          {needsConfirm ? (
            <ConfirmButton
              label={applyLabel}
              confirmLabel={confirmLabel}
              disabled={busy || selected.length === 0}
              resetKey={`${selected.length}:${next.perServing.calories}`}
              onConfirm={onApply}
              className="inline-flex h-12 min-w-0 flex-[1.6] items-center justify-center rounded-xl bg-accent px-3 text-center text-[13.5px] font-semibold leading-tight text-on-accent disabled:opacity-40"
            />
          ) : (
            <Btn
              onClick={onApply}
              disabled={busy || selected.length === 0}
              className="min-w-0 flex-[1.6] text-[13.5px]"
            >
              {applyLabel}
            </Btn>
          )}
          <Btn variant="ghost" onClick={onCancel} disabled={busy} className="min-w-0 flex-1">
            취소
          </Btn>
        </div>
        {selected.length === 0 ? (
          <div className="mt-1.5 text-[11px] text-ink3">
            연산을 하나도 고르지 않았습니다 — 적용할 것이 없습니다.
          </div>
        ) : null}
      </div>
    </div>
  )
}

function servingLabel(servings: number): string {
  return servings > 1 ? `1인분(${servings}인분 기준)` : '1인분으로 봅니다'
}

function groupOf(op: RecipeEditOperation): RecipeEditGroup {
  if (op.kind === 'scalar.update') return 'scalar'
  return op.kind.startsWith('ingredient.') ? 'ingredient' : 'step'
}

function CorrectionSummary({ diff }: { diff: OperationDiff }) {
  const { keep, changed, added, gone } = diff.counts
  const worse = gone > 0 || added > 0
  if (worse) {
    return (
      <div
        role="alert"
        className="mb-2.5 rounded-xl border border-bad-soft bg-bad-soft px-3 py-2.5 text-[12.5px] text-bad"
      >
        <div className="break-keep">
          보정하면서 <b>맞았던 연산 {gone}건이 사라지고 {added}건이 새로 생겼습니다.</b>
        </div>
        <div className="mt-1 break-keep text-[11.5px]">
          한 걸음 고칠 때마다 <b>반대쪽을 다시 봐야 합니다</b> — 아래 <b>사라짐</b> 줄을
          확인하고, 아니면 <b>보정 전으로</b> 되돌리세요.
        </div>
      </div>
    )
  }
  return (
    <div className="mb-2.5 rounded-xl border border-good bg-good-soft px-3 py-2.5 text-[12.5px] text-good">
      {changed > 0 ? (
        <>
          <div className="break-keep">
            보정으로 <b>{changed}건이 바뀌고 나머지 {keep}건은 그대로입니다.</b>
          </div>
          <div className="mt-1 break-keep text-[11.5px]">
            켜 두셨던 체크는 <b>그대로 유지</b>했습니다.
          </div>
        </>
      ) : (
        <>
          <div className="break-keep">
            보정으로 <b>바뀐 것이 없습니다.</b>
          </div>
          <div className="mt-1 break-keep text-[11.5px]">
            무엇을 어떻게 바꿀지 적어 주세요 — 재료 이름이나 단계 번호가 들어가면 잘 읽습니다.
          </div>
        </>
      )}
    </div>
  )
}

function OperationRow({
  source,
  op,
  checked,
  mark,
  hasDuplicate,
  disabled,
  onToggle,
}: {
  source: RecipeEditSource
  op: RecipeEditOperation
  checked: boolean
  mark: OperationMark | null
  hasDuplicate: boolean
  disabled: boolean
  onToggle: () => void
}) {
  // 쌍 해제로 같은 문장이 두 번 들어가는 상태에서는 **그 경고만** 띄운다 — 지금 할 일이
  // 그것 하나이기 때문이다(데모 `opRow` 와 같은 규칙).
  const warnings =
    op.kind === 'step.remove' && !checked && hasDuplicate
      ? ['해제하면 같은 문장이 두 번 들어갑니다 — 아래 조리 순서를 보세요']
      : [
          ...operationNotes(source, op),
          ...(mark === 'changed' ? ['보정으로 내용이 바뀌었습니다 — 다시 읽어 보세요'] : []),
          ...(mark === 'added' ? ['보정에서 새로 생겼습니다 — 요청하지 않은 것일 수 있습니다'] : []),
        ]

  return (
    <label
      className={`flex min-h-[52px] min-w-0 cursor-pointer items-start gap-2.5 border-b border-line py-2 last:border-b-0 ${
        mark === null ? '' : MARK_ROW[mark]
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        className="mt-2 h-5 w-5 flex-none accent-[var(--accent)]"
      />
      <span className={`min-w-0 flex-1 ${checked ? '' : 'opacity-45'}`}>
        <span className="block break-keep text-[13px] [overflow-wrap:anywhere]">
          <Chip>{RECIPE_EDIT_CHIP[op.kind]}</Chip>
          {mark === null ? null : <MarkBadge mark={mark} />}
          <OperationText source={source} op={op} />
        </span>
        <span className="mt-0.5 block break-keep text-[11px] text-ink3 [overflow-wrap:anywhere]">
          {op.reason}
        </span>
        {warnings.map((w) => (
          <span
            key={w}
            className="mt-[3px] block break-keep text-[11px] text-warn [overflow-wrap:anywhere]"
          >
            ⚠ {w}
          </span>
        ))}
      </span>
    </label>
  )
}

/**
 * 사라진 연산. **목록에서 지우지 않는다** — 취소선으로 남겨 **무엇을 잃었는지** 보이고,
 * `보정 전으로` 가 바로 아래 입력창에 있다.
 */
function GoneRow({ source, op }: { source: RecipeEditSource; op: RecipeEditOperation }) {
  return (
    <div
      className={`flex min-w-0 items-start gap-2.5 border-b border-line py-2 last:border-b-0 ${MARK_ROW.gone}`}
    >
      <span aria-hidden="true" className="mt-2 w-5 flex-none text-center font-bold text-bad">
        ✕
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-keep text-[13px] line-through decoration-ink3 [overflow-wrap:anywhere]">
          <Chip>{RECIPE_EDIT_CHIP[op.kind]}</Chip>
          <MarkBadge mark="gone" />
          <OperationText source={source} op={op} />
        </span>
        <span className="mt-[3px] block break-keep text-[11px] text-warn [overflow-wrap:anywhere]">
          ⚠ 보정 뒤 제안에서 <b>빠졌습니다</b>. 필요하면 <b>보정 전으로</b> 되돌리세요.
        </span>
      </span>
    </div>
  )
}
