'use client'

/**
 * 냉장고 재료 등록·수정 시트의 **영양 입력 블록** (task-015).
 *
 * ── 입구는 셋이다 ───────────────────────────────────────────────────────────
 *   ① **제품 검색**  — 이름 칸 옆 돋보기(`NutritionSearchButton`, 부모가 그린다)
 *   ② **영양성분표 사진** — 여기. 촬영·앨범 두 입구로 `POST /api/nutrition/label`
 *   ③ **직접 입력** — 아래 여섯 칸
 * **URL 입력은 없다.** 실측으로 막힌 길이라 화면에 흔적도 남기지 않는다(Leader, task-015).
 *
 * ── 🔴 기준량과 숫자를 떼어 놓지 않는다 (판단 ①) ────────────────────────────
 * `350kcal` 만 띄우면 의미가 없다 — `100g당` 인지 `1회 제공량 30g` 인지에 따라 값이 3배
 * 넘게 달라진다. 그래서 이 블록은 **기준량 칸을 숫자 칸보다 먼저** 놓고, 아래 요약 줄이
 * 늘 `100g 기준 · 350kcal · …` 로 함께 적는다. 기준이 없으면 요약 줄 자체가 사라지고
 * (`noteOfDraft().summary === null`) 저장이 막힌다.
 *
 * ── 라벨을 못 읽은 것은 **오류가 아니다** ───────────────────────────────────
 * `found=false` 는 200 이다. 오류 배너를 띄우면 사용자는 "앱이 고장났다"로 읽는다 —
 * 서버 문구를 그대로 안내하고 **직접 입력 칸을 열어 준다**(task-013 주문내역과 같은 판단).
 *
 * ── 앱/웹 분기를 두지 않는다 ────────────────────────────────────────────────
 * `PhotoPane`·`ProfileAvatar`·`BarcodeScanner` 가 이미 세 번 "분기 없음"을 택했고 그게
 * 맞다 — 안드로이드 WebView 도 같은 Chromium 이라 `<input type="file">` 이 그대로 돈다.
 * 다만 `capture` 를 붙이면 **갤러리 선택지가 사라지므로** 입구를 촬영·앨범 둘로 나눈다.
 * `@capacitor/*` 를 import 하지 마라.
 */
import { useEffect, useRef, useState } from 'react'
import GeneratingBlock from '@/components/recommend/GeneratingBlock'
import { Btn, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { isToolUnavailable, startDeadline, type Deadline } from '@/components/common/nutritionActions'
import UnitInput from '@/components/common/UnitInput'
import { UNITS, isKnownUnit } from '@/lib/recipes/taxonomy'
import {
  NUTRITION_LABEL_MAX_BYTES,
  NUTRITION_LABEL_TIMEOUT_MS,
  readNutritionLabel,
} from './inventoryActions'
import {
  EMPTY_NUTRITION_DRAFT,
  basisTextOf,
  draftFromLabel,
  isDraftEmpty,
  noteOfDraft,
  withBasis,
  withMacro,
  type MacroKey,
  type NutritionDraft,
} from './inventoryNutrition'

type Stage =
  | { kind: 'idle' }
  | { kind: 'reading' }
  /** `retryable:false` 는 **다시 눌러도 안 되는 일**이다(503 = AI 도구 로그인 만료). */
  | { kind: 'error'; message: string; retryable: boolean }

const LABEL_FALLBACK_MISS =
  '영양성분표를 읽지 못했어요 — 기준량(100g당·1회 제공량 등)이 함께 보이게 다시 찍거나 직접 입력해 주세요'

export default function InventoryNutritionField({
  draft,
  onDraft,
  onToast,
  onBusy,
  disabled = false,
}: {
  draft: NutritionDraft
  onDraft: (next: NutritionDraft) => void
  onToast: (message: string) => void
  /** 라벨을 읽는 동안 부모가 저장을 막는다 — 저장하고 닫히면 읽던 결과가 통째로 사라진다. */
  onBusy: (busy: boolean) => void
  disabled?: boolean
}) {
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  /** 사용자가 `직접 입력` 을 눌렀는가. 값이 있으면 이 값과 무관하게 칸이 열린다. */
  const [manualOpen, setManualOpen] = useState(false)
  /**
   * 입구(촬영·앨범·직접 입력)를 펼쳤는가.
   *
   * **기본은 접힘이다.** 이 시트의 규칙 ①은 "이름만 넣어도 저장된다"이고, 냉장고는 장 보고
   * 와서 열 줄을 넣는 화면이다. 입구를 늘 펼쳐 두면 블록이 250px 을 먹어 `추가` 버튼이
   * 첫 화면에서 300px 넘게 밀린다(412px 실측) — 영양을 안 넣는 대부분의 등록이 그만큼 느려진다.
   */
  const [entriesOpen, setEntriesOpen] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const albumRef = useRef<HTMLInputElement>(null)
  const deadlineRef = useRef<Deadline | null>(null)
  /** `다시 시도` 가 같은 사진으로 돌 수 있게 들고 있는다 — 실패하면 서버가 파일을 지운다. */
  const fileRef = useRef<File | null>(null)

  // 시트가 닫히면 날아가 있는 요청을 끊는다. 안 끊으면 사라진 화면에 값을 채우려다
  // React 경고가 나고, 서버는 쓸모없는 비전 호출을 끝까지 태운다.
  useEffect(() => () => deadlineRef.current?.cancel(), [])

  const note = noteOfDraft(draft)
  const filled = !isDraftEmpty(draft)
  /** 숫자 칸을 보일까 — 값이 있거나 사용자가 직접 입력을 골랐을 때만. */
  const expanded = filled || manualOpen
  /** 블록 전체를 보일까 — 값이 있거나, 입구를 펼쳤거나, 읽는 중이거나, 실패를 말하는 중. */
  const open = expanded || entriesOpen || stage.kind !== 'idle'
  const busy = stage.kind === 'reading'
  const locked = disabled || busy

  function read(file: File) {
    if (file.size > NUTRITION_LABEL_MAX_BYTES) {
      onToast(`사진은 ${Math.round(NUTRITION_LABEL_MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
      return
    }
    fileRef.current = file
    const deadline = startDeadline(NUTRITION_LABEL_TIMEOUT_MS)
    deadlineRef.current = deadline
    setStage({ kind: 'reading' })
    onBusy(true)
    void (async () => {
      // 못 읽었을 때의 안내는 **서버 문구를 그대로** 쓴다(무엇을 다시 찍어야 하는지까지
      // 서버가 적어 보낸다). 화면이 따로 적으면 두 문구가 조용히 갈라진다.
      const server: { message: string | null } = { message: null }
      try {
        const dto = await readNutritionLabel(file, {
          signal: deadline.signal,
          onMessage: (m) => {
            server.message = m
          },
        })
        setStage({ kind: 'idle' })
        const next = draftFromLabel(dto)
        if (next === null) {
          // **빈 결과는 오류가 아니다**(판단 ①) — 숫자를 채우지 않고 직접 입력으로 잇는다.
          setManualOpen(true)
          onToast(server.message ?? LABEL_FALLBACK_MISS)
          return
        }
        onDraft(next)
        const basis = basisTextOf(next)
        onToast(basis === null ? '영양성분표를 읽었습니다' : `${basis}으로 읽었습니다 — 값을 확인해 주세요`)
      } catch (e) {
        if (isAbort(e)) {
          // 시간 초과만 말한다. 사용자가 누른 취소는 아무 문구 없이 되돌린다.
          setStage(
            deadline.timedOut()
              ? {
                  kind: 'error',
                  message: '영양성분표를 읽는 데 너무 오래 걸려 멈췄어요 — 다시 찍거나 직접 입력해 주세요',
                  retryable: true,
                }
              : { kind: 'idle' },
          )
          return
        }
        // 503(AI 도구 로그인 만료)은 **다시 눌러도 안 되는 일**이라 재시도를 권하지 않는다.
        setStage({ kind: 'error', message: errorMessage(e), retryable: !isToolUnavailable(e) })
      } finally {
        deadline.dispose()
        deadlineRef.current = null
        onBusy(false)
      }
    })()
  }

  /** 같은 파일을 다시 고를 수 있게 비운다 — 안 비우면 두 번째 선택에서 `change` 가 안 뜬다. */
  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) read(file)
  }

  function clear() {
    onDraft(EMPTY_NUTRITION_DRAFT)
    setManualOpen(false)
    // 입구는 펼친 채로 둔다 — 비운 직후는 대개 **다시 채우려는** 순간이고, 여기서 접으면
    // 방금 쓰던 버튼들이 사라져 한 번 더 눌러야 한다.
    setEntriesOpen(true)
    setStage({ kind: 'idle' })
    onToast('영양정보를 비웠습니다')
  }

  if (!open) {
    return (
      // 접힘 상태는 **한 줄 44px** 이다. 이 시트는 "이름만 넣고 저장"이 주된 쓰임이라
      // 안 쓰는 기능이 첫 화면을 밀어내면 안 된다.
      <button
        type="button"
        onClick={() => setEntriesOpen(true)}
        disabled={disabled}
        className="inline-flex h-11 min-w-0 items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 text-left disabled:opacity-40"
      >
        <span className="min-w-0 truncate text-[13px] font-medium text-ink2">영양정보 (선택)</span>
        <span className="flex-none text-[12px] text-ink3">라벨 사진 · 직접 입력</span>
      </button>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={albumRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink2">
          영양정보 (선택)
        </span>
        {filled ? (
          // 44px 은 **요소 자신의 높이**로 만든다 — `::before` 로 넓히면 위아래 줄과 겹쳐
          // 위를 노려도 아래가 눌린다(달력에서 실제로 났던 결함).
          <button
            type="button"
            onClick={clear}
            disabled={locked}
            className="inline-flex h-11 flex-none items-center px-1 text-[13px] font-medium text-ink3 disabled:opacity-40"
          >
            비우기
          </button>
        ) : null}
      </div>

      {expanded ? (
        <>
          {/* 🔴 **기준량이 먼저다.** 숫자 칸부터 채우게 두면 기준 없는 값이 그대로 저장된다. */}
          <div className="flex min-w-0 items-end gap-2">
            <Field label="기준량" htmlFor="fr-basis-amt" className="flex-[1.3]">
              <input
                id="fr-basis-amt"
                value={draft.basisAmount}
                onChange={(e) => onDraft(withBasis(draft, { basisAmount: e.target.value }))}
                disabled={locked}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder="100"
                className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-right tabular-nums outline-none focus:border-accent disabled:opacity-60"
              />
            </Field>
            <Field label="기준 단위" htmlFor="fr-basis-unit" className="flex-1">
              <select
                id="fr-basis-unit"
                value={draft.basisUnit}
                onChange={(e) => onDraft(withBasis(draft, { basisUnit: e.target.value }))}
                disabled={locked}
                // `min-w-0` 이 없으면 select 의 min-content(가장 긴 option)가 페이지 전체
                // 최소폭이 되어 화면 오른쪽이 통째로 잘린다([[mobile-viewport-checklist]]).
                className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent disabled:opacity-60"
              >
                {/* 라벨이 목록 밖 단위를 낼 수 있다(`컵`·`인분`). 그 값을 옵션으로 얹지 않으면
                    controlled select 가 빈 칸으로 보여 "기준을 안 정한 값"처럼 읽히고,
                    사용자가 건드리지 않으면 그대로 저장된다. */}
                {draft.basisUnit === '' ? <option value="">고르세요</option> : null}
                {draft.basisUnit !== '' && !isKnownUnit(draft.basisUnit) ? (
                  <option value={draft.basisUnit}>{draft.basisUnit} — 목록에 없음</option>
                ) : null}
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {/* 360px 에서 네 칸을 한 줄에 놓으면 칸당 78px 라 숫자와 단위가 겹친다 —
              기록 시트·레시피 영양칸과 같은 2×2 로 둔다. */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 gap-2">
              <MacroBox
                unit="kcal"
                label="칼로리"
                value={draft.calories}
                field="calories"
                draft={draft}
                onDraft={onDraft}
                disabled={locked}
              />
              <MacroBox
                unit="탄 g"
                tight
                label="탄수화물"
                value={draft.carbG}
                field="carbG"
                draft={draft}
                onDraft={onDraft}
                disabled={locked}
              />
            </div>
            <div className="flex min-w-0 gap-2">
              <MacroBox
                unit="단 g"
                tight
                label="단백질"
                value={draft.proteinG}
                field="proteinG"
                draft={draft}
                onDraft={onDraft}
                disabled={locked}
              />
              <MacroBox
                unit="지 g"
                tight
                label="지방"
                value={draft.fatG}
                field="fatG"
                draft={draft}
                onDraft={onDraft}
                disabled={locked}
              />
            </div>
          </div>
        </>
      ) : null}

      {/* 🔴 **기준과 숫자는 늘 함께 그린다.** 기준이 없으면 요약 줄이 통째로 사라지고
          대신 무엇이 빠졌는지(`warn`)가 나온다 — 숫자만 남는 상태를 만들지 않는다. */}
      {note.summary || note.warn || note.source ? (
        <div className="rounded-xl bg-surface2 px-3 py-2.5 text-[11.5px] leading-relaxed">
          {note.summary ? (
            <div className="min-w-0 tabular-nums text-ink [overflow-wrap:anywhere]">
              {note.summary}
            </div>
          ) : null}
          {note.warn ? (
            <div className="min-w-0 text-warn [overflow-wrap:anywhere]">{note.warn}</div>
          ) : null}
          {note.source ? (
            // 출처는 **반드시 보인다**(§8-1) — 라벨값·웹검색값·물려받은 값은 신뢰도가 달라서
            // 고칠지 말지를 사용자가 판단해야 한다.
            <div className="mt-0.5 min-w-0 text-ink3 [overflow-wrap:anywhere]">
              출처 · {note.source}
            </div>
          ) : null}
        </div>
      ) : null}

      {stage.kind === 'reading' ? (
        <GeneratingBlock
          label="영양성분표 읽는 중…"
          hint="보통 15~40초 걸립니다. 기준량(100g당·1회 제공량)이 함께 찍혀 있어야 읽을 수 있어요."
          onCancel={() => deadlineRef.current?.cancel()}
        />
      ) : null}

      {stage.kind === 'error' ? (
        <>
          <ErrorBlock message={stage.message} />
          <div className="flex min-w-0 gap-2 [&>*]:min-w-0 [&>*]:flex-1">
            {stage.retryable ? (
              <Btn onClick={() => fileRef.current && read(fileRef.current)}>다시 시도</Btn>
            ) : null}
            {/* 재시도가 없는 실패에서는 이것이 **유일한 길**이다 — ghost 로 두면 흰 바탕에
                테두리만 남아 길이 있다는 것이 안 보인다. */}
            <Btn
              variant={stage.retryable ? 'ghost' : 'primary'}
              onClick={() => {
                setManualOpen(true)
                setStage({ kind: 'idle' })
              }}
            >
              직접 입력으로
            </Btn>
          </div>
        </>
      ) : null}

      {stage.kind === 'reading' ? null : (
        <>
          {/* 두 입구를 나란히 놓지 않고 **쌓는다** — 360px 에서 `앨범에서 고르기` 가 잘린다.
              `capture` 를 붙인 쪽은 카메라만 열리므로 앨범 입구가 따로 있어야 한다. */}
          <div className="grid gap-2">
            <Btn variant="ghost" onClick={() => cameraRef.current?.click()} disabled={locked}>
              영양성분표 촬영
            </Btn>
            <Btn variant="ghost" onClick={() => albumRef.current?.click()} disabled={locked}>
              앨범에서 고르기
            </Btn>
          </div>
          {expanded ? null : (
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              disabled={locked}
              className="inline-flex h-11 items-center self-start px-0.5 text-[13px] font-semibold text-accent disabled:opacity-40"
            >
              직접 입력
            </button>
          )}
          <p className="text-[11px] leading-relaxed text-ink3">
            이름 옆 <b>돋보기</b>로 웹에서 찾거나, 영양성분표를 찍어 읽을 수 있어요.{' '}
            <b>기준량(100g당·1회 제공량)</b>을 못 읽으면 숫자를 채우지 않습니다 — 그때는 직접
            입력해 주세요.
          </p>
        </>
      )}
    </div>
  )
}

/**
 * 숫자 한 칸. `Field` 로 감싸 **라벨을 눈에 보이게** 두지 않는 이유: 2×2 격자에 라벨을
 * 넣으면 블록 높이가 88px 늘어 시트 첫 화면을 벗어난다. 단위 표기(`탄 g`)가 무슨 칸인지
 * 말해 주고, 스크린리더에는 `aria-label` 로 온전한 이름을 준다.
 */
function MacroBox({
  unit,
  label,
  value,
  field,
  draft,
  onDraft,
  tight = false,
  disabled = false,
}: {
  unit: string
  label: string
  value: string
  field: MacroKey
  draft: NutritionDraft
  onDraft: (next: NutritionDraft) => void
  tight?: boolean
  disabled?: boolean
}) {
  return (
    <UnitInput
      unit={unit}
      tight={tight}
      aria-label={label}
      type="number"
      inputMode="decimal"
      step="any"
      min={0}
      placeholder="0"
      value={value}
      disabled={disabled}
      onChange={(e) => onDraft(withMacro(draft, field, e.target.value))}
    />
  )
}
