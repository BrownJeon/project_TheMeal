'use client'

/**
 * 기록 추가·수정 시트 (데모 S11 · S11c 기록 수정).
 *
 * 세 가지 모드를 한 시트가 맡는다 — 화면이 갈라지면 같은 규칙(단위 표기·버튼 순서·
 * 삭제 두 번 묻기)을 두 번 관리하게 된다.
 *   create   : 빈 칸에서 새로 만든다. `먹은 것으로 기록` 을 끄면 계획만 남는다.
 *   fromPlan : 계획에서 기록을 남긴다(값을 고칠 수 있다). 계획 자체를 고치는 엔드포인트는
 *              아직 계약에 없어 이 모드에는 먹음 토글을 두지 않는다 — 줄의 체크박스가 그 역할이다.
 *   edit     : 기존 기록을 고친다. 하단은 **저장 · 삭제** 둘뿐이고(취소를 같이 두면 셋이
 *              되어 각각이 좁아진다) 닫기는 우측 상단 ✕ 다.
 *
 * **`create` 모드에만 탭이 있다**(데모 `#meal-seg`): `사진 촬영` · `레시피 선택` · `직접 입력`.
 * 순서와 기본 탭(**사진 촬영**)은 데모 864행 그대로다 — Phase 6 에서 사진 칼로리가 들어오며
 * 맨 앞에 붙었다. 계획만 만드는 경로는 예전대로 직접 입력 탭 안의 `먹은 것으로 기록` 토글이다.
 *
 * **영양정보 돋보기는 세 자리가 같은 부품을 쓴다**(Leader 판단 ⑧ · 데모 883·921·1942행):
 * 사진 탭 항목 카드 · 여기 직접 입력 · 여기 기록 수정. `NutritionSearchButton` 하나다.
 *
 * **고치면 홈 요약·달력 점이 함께 바뀐다** — 저장된 집계가 아니라 이 기록에서 파생되기
 * 때문이다. 저장 후 호출부가 하루치를 다시 받는다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Check from '@/components/common/Check'
import Segmented from '@/components/common/Segmented'
import ConfirmButton from '@/components/common/ConfirmButton'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import {
  clearLogEaten,
  createLog,
  createPlan,
  deleteLog,
  deletePlan,
  updateLog,
} from '@/components/common/mealActions'
import { errorMessage } from '@/components/common/api'
import { fmtMonthDay } from '@/components/common/format'
import {
  MEAL_SLOTS,
  SLOT_LABEL,
  type MealPlanDto,
  type MealLogDto,
  type MealSlot,
  type NutritionLookupDto,
} from '@/types/api'
import { SOURCE_LABEL } from '@/components/common/dayRows'
import RecipePickPane from './RecipePickPane'
import PhotoPane from './PhotoPane'
import NutritionSearchButton from '@/components/common/NutritionSearchButton'
import { UNITS } from '@/lib/recipes/taxonomy'
import { NumberField, SELECT_CLASS } from './PhotoItemCard'
import {
  changeUnit,
  crossUnitMessage,
  itemFromMacros,
  itemMacros,
  itemValue,
  sourceLabelOf,
  withAmount,
  withLookup,
  withMacro,
  type PhotoEditItem,
} from './photoItems'
import type { RecipeMealTarget } from './mealFlow'

export type SheetTarget =
  | { kind: 'create'; date: string; slot: MealSlot }
  | { kind: 'fromPlan'; date: string; slot: MealSlot; plan: MealPlanDto }
  | { kind: 'edit'; date: string; log: MealLogDto }

const SLOT_OPTIONS = MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))

type Tab = 'photo' | 'recipe' | 'manual'
const TAB_OPTIONS: { value: Tab; label: string }[] = [
  { value: 'photo', label: '사진 촬영' },
  { value: 'recipe', label: '레시피 선택' },
  { value: 'manual', label: '직접 입력' },
]

/**
 * 영양 칸은 **`양 × 1단위당 값`** 에서 파생되는 값이다(`photoItems.ts` — 사진 탭과 같은 모델).
 * 그래서 이 폼은 칸마다 문자열 state 를 두지 않고 **항목 하나(`item`)** 만 들고, 양·단위를 바꾸면
 * 네 칸이 함께 다시 계산된다. 칸을 손으로 고치면 그 값이 새 기준이 된다.
 *
 * 빈 칸은 **서버에서 0 으로 저장된다**(`parseMacrosInput` 이 `EMPTY_MACROS` 로 채움).
 * 화면이 "모름으로 남는다"고 안내하면 사실과 다르다(REV-002 Medium) — 스키마의 영양소가
 * non-null 이라 "모름"을 표현할 자리가 없다. 그래서 항목의 0 은 그대로 0 으로 보내고,
 * 입력 칸에서는 빈 칸으로 보여 준다(`NumberField` 의 `blankZero`).
 *
 * ⚠️ 양·단위는 **계산용**이다. 저장은 합계 네 칸뿐이고(서버가 합계를 고치면 항목 내역을
 * 비운다 — `PATCH /api/meals/:id`), 수정 시트는 저장된 내역을 다시 보여 주지 않으므로
 * 다시 열면 `1 인분` 기준으로 돌아온다.
 */
/** 검색 결과의 단위가 목록에 없어도(`컵` 등 서버가 돌려준 값) 선택값이 사라지지 않게 한다. */
const unitOptions = (current: string): readonly string[] =>
  (UNITS as readonly string[]).includes(current) ? UNITS : [current, ...UNITS]

export default function MealLogSheet({
  target,
  onClose,
  onSaved,
  onRecipeSaved,
}: {
  target: SheetTarget | null
  onClose: () => void
  onSaved: (message: string) => void
  /**
   * 레시피 선택 탭으로 저장했을 때 — 저장된 끼니 목록을 함께 준다. 호출부가 이어서
   * **평가(S11b) → 재료 차감 제안(S11a)** 을 띄운다. 직접 입력·계획 저장에는 레시피가
   * 없으므로 그 경로는 평가를 묻지 않는다(설계안 §7-1(5)).
   */
  onRecipeSaved: (targets: RecipeMealTarget[], message: string) => void
}) {
  const [tab, setTab] = useState<Tab>('photo')
  const [name, setName] = useState('')
  const [slot, setSlot] = useState<MealSlot>('BREAKFAST')
  const [item, setItem] = useState<PhotoEditItem>(() => itemFromMacros({}))
  const [eaten, setEaten] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 사진 파일이 사라진 기록 — 빈 칸을 남기지 않고 접는다. */
  const [photoBroken, setPhotoBroken] = useState(false)
  /** 시트 안에서 뜨는 알림(출처·못 찾음·단위 교차). 시트가 z-40, 토스트가 z-50 이라 위에 뜬다. */
  const { message, show } = useToast()

  // 시트를 열 때마다 대상 값으로 되채운다 — 앞서 연 기록의 값이 남아 있으면 엉뚱한 기록을 덮어쓴다.
  useEffect(() => {
    if (!target) return
    setError(null)
    setBusy(false)
    setPhotoBroken(false)
    // `create` 의 기본 탭은 **사진 촬영**(데모 864행). `edit`·`fromPlan` 은 탭이 없으므로
    // 이 값이 화면에 쓰이지 않는다 — 다음에 `create` 로 열릴 때를 위해 되돌려 둔다.
    setTab('photo')
    if (target.kind === 'edit') {
      const l = target.log
      setName(l.name)
      setSlot(l.slot)
      setItem(itemFromMacros(l))
      setEaten(true)
      return
    }
    if (target.kind === 'fromPlan') {
      setName(target.plan.customName?.trim() || '')
      setSlot(target.slot)
      setItem(itemFromMacros({ calories: target.plan.calories }))
      setEaten(true)
      return
    }
    setName('')
    setSlot(target.slot)
    setItem(itemFromMacros({}))
    setEaten(true)
  }, [target])

  if (!target) return null

  const t = target
  const isEdit = t.kind === 'edit'
  /** 탭이 있는 것은 `create` 뿐이다 — 나머지 두 모드는 늘 직접 입력 폼을 쓴다. */
  const pane: Tab = t.kind === 'create' ? tab : 'manual'
  const date = t.date
  /**
   * `create` 는 **고른 탭이 곧 출처**다 — 탭이 셋이 된 뒤로 늘 `직접 입력 기록` 이라고 적으면
   * 사진 탭을 열어 둔 채로 "직접 입력"이라고 말하는 화면이 된다(412px 스크린샷에서 발견).
   */
  const sourceLabel =
    t.kind === 'create'
      ? (TAB_OPTIONS.find((o) => o.value === tab)?.label ?? '직접 입력')
      : t.kind === 'edit'
        ? (SOURCE_LABEL[t.log.source] ?? '직접 입력')
        : '직접 입력'
  const title = isEdit ? '기록 수정' : t.kind === 'fromPlan' ? '기록 남기기' : '기록 추가'
  /** 저장하는 네 수치 = 화면에 보이는 네 칸(`양 × 1단위당 값`을 반올림한 것). */
  const macros = itemMacros(item)

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onSaved(message)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function onSave() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('음식 이름을 입력해 주세요')
      return
    }

    if (t.kind === 'create') {
      if (!eaten) {
        void run(
          () => createPlan({
              date,
              slot,
              customName: trimmed,
              // 칼로리를 안 넣은 계획은 '모름'(null)이다 — 0kcal 계획과 구분한다.
              calories: macros.calories > 0 ? macros.calories : null,
            }),
          `'${trimmed}' 계획을 추가했습니다`,
        )
        return
      }
      void run(
        () => createLog({ date, slot, name: trimmed, source: 'MANUAL', ...macros }),
        `'${trimmed}' 기록을 저장했습니다`,
      )
      return
    }

    if (t.kind === 'fromPlan') {
      const planId = t.plan.id
      void run(
        () => createLog({ date, slot, name: trimmed, source: 'PLAN', mealPlanId: planId, ...macros }),
        `'${trimmed}' 먹은 것으로 기록했어요`,
      )
      return
    }

    const log = t.log
    void run(
      async () => {
        // `date` 는 보내지 않는다(서버가 거부한다). 먹음을 끄면 기록이 사라지므로
        // 값 수정을 먼저 반영하고 나서 끈다 — 계획이 있으면 그 계획이 다시 드러난다.
        await updateLog(log.id, { slot, name: trimmed, ...macros })
        if (!eaten) await clearLogEaten(log.id)
      },
      eaten
        ? `'${trimmed}' 기록을 고쳤습니다`
        : log.mealPlanId
          ? `'${trimmed}' 기록을 해제했어요 · 계획만 남습니다`
          : `'${trimmed}' 기록을 지웠습니다 — 돌아갈 계획이 없습니다`,
    )
  }

  function onDelete() {
    if (t.kind !== 'edit') return
    const log = t.log
    void run(() => deleteLog(log.id), `'${log.name}' 기록을 지웠습니다`)
  }

  /**
   * 계획 삭제 — 잘못 만든 계획을 지우는 **유일한 경로**다(QA LOW-4: 만들 수는 있는데
   * 지울 수가 없었다). 이미 먹은 기록은 남는다(서버가 `mealPlanId` 만 끊는다).
   */
  function onDeletePlan() {
    if (t.kind !== 'fromPlan') return
    const plan = t.plan
    const label = plan.customName?.trim() || '계획'
    void run(() => deletePlan(plan.id), `'${label}' 계획을 지웠습니다`)
  }

  /**
   * 영양 검색 결과를 직접 입력·기록 수정 폼에 채운다.
   *
   * 응답의 네 수치는 **`amount` `unit` 기준값**이다(계약 `NutritionLookupDto`). `withLookup` 이
   * 그 기준을 양·단위 칸에 그대로 올리고 1단위당 값으로 환산해 두므로, 사용자는 양을 자기 양에
   * 맞게 고치기만 하면 네 칸이 따라온다(사진 탭 항목 카드와 같은 규칙).
   *
   * **함수형 갱신**이다 — 검색은 수십 초 걸리고 그동안 사용자가 이름·양을 고칠 수 있다.
   * 호출 시점의 `item` 을 붙들고 있으면 그 사이의 수정이 결과로 덮어써진다.
   */
  function fillFromLookup(dto: NutritionLookupDto) {
    setItem((cur) => withLookup(cur, dto))
  }

  function onUnitChange(next: string) {
    const changed = changeUnit(item, next)
    setItem(changed.item)
    // 질량·부피 ↔ 개수 계열을 넘으면 기준을 다시 잡았다는 사실을 반드시 말한다.
    if (changed.crossed) show(crossUnitMessage(changed.item))
  }

  return (
    <>
    <Sheet
      open
      onClose={onClose}
      title={title}
      subtitle={`${fmtMonthDay(date)} · ${sourceLabel} 기록`}
    >
      {t.kind === 'create' ? (
        <div className="mt-3">
          <Segmented options={TAB_OPTIONS} value={tab} onChange={setTab} ariaLabel="기록 방법" />
        </div>
      ) : null}

      {/**
       * 사진 탭만 **감추고 살려 둔다**(다른 탭은 조건부 렌더 그대로).
       *
       * 언마운트하면 탭을 한 번 잘못 눌렀을 때 **수십 초~2분 걸려 받은 추정 결과와 사용자가
       * 고친 값이 통째로 사라진다.** 레시피 탭의 인분 배수가 사라지는 것과는 값이 다르다.
       * 사진을 일부러 버리는 길은 `직접 입력으로`(§8-7) 하나뿐이어야 한다.
       * `hidden` 이 먹는 근거: Tailwind v4 preflight 의 `[hidden]{display:none!important}`.
       */}
      {t.kind === 'create' ? (
        <div hidden={pane !== 'photo'}>
          <PhotoPane
            date={date}
            slot={slot}
            onSlot={setSlot}
            onClose={onClose}
            onSaved={onSaved}
            onManual={() => setTab('manual')}
            onToast={show}
          />
        </div>
      ) : null}

      {pane === 'recipe' ? (
        <RecipePickPane
          date={date}
          slot={slot}
          onSlot={setSlot}
          onClose={onClose}
          onSaved={onRecipeSaved}
        />
      ) : null}

      {pane === 'manual' ? (
        <>
      <div className="mt-3 flex flex-col gap-3">
        {/* 사진이 붙은 기록은 그 사진을 보여 준다 — 경로(`photoPath`)를 주소로 쓰지 않고
            `GET /api/meals/:id/photo` 만 안다(남의 사진 주소를 추측할 수 없게). */}
        {isEdit && t.log.photoPath && !photoBroken ? (
          /* eslint-disable-next-line @next/next/no-img-element -- 쿠키 인증 라우트라 next/image 프록시를 태울 수 없다 */
          <img
            src={`/api/meals/${encodeURIComponent(t.log.id)}/photo`}
            alt=""
            // 높이를 120px 로 묶는다. 4:3 그대로면 285px, 180px 로 줄여도 **저장 버튼이
            // 883px 에 놓여 접히는 선(892) 밖**이었다(412px 실측). 120px 이면 823px 로 들어온다.
            // 여기서 사진은 "이 기록이 맞나"를 확인하는 정보이지 주인공이 아니다.
            className="block max-h-[120px] w-full rounded-[14px] object-cover"
            // 기록은 남고 파일만 사라진 상태가 실제로 생긴다(수동 정리·이관) — 그때
            // 빈 4:3 구멍을 남기지 않고 칸을 통째로 접는다(`ProfileAvatar` 와 같은 판단).
            onError={() => setPhotoBroken(true)}
          />
        ) : null}

        <Field label="음식 이름" htmlFor="ml-name">
          <div className="flex min-w-0 items-center gap-2">
            <input
              id="ml-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 편의점 삼각김밥"
              className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
            />
            <NutritionSearchButton name={name} onFound={fillFromLookup} onToast={show} />
          </div>
          <div className="text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
            {/* `source` 는 반드시 보여 준다(계약이 못 박았다). 기준량은 아래 양·단위 칸이 말한다. */}
            {sourceLabelOf(item) ??
              '이름을 넣고 돋보기를 누르면 웹에서 영양정보를 찾아 양·단위 기준으로 아래를 채웁니다. 양을 바꾸면 영양이 다시 계산돼요.'}
          </div>
        </Field>

        {/* 양·단위 — 사진 탭 항목 카드와 같은 부품이다. 질량·부피(g·kg·ml·L) 안에서는 환산하고,
            개수 계열을 넘나들면 총량을 유지한 채 기준을 다시 잡는다(토스트로 알린다). */}
        <div className="flex min-w-0 gap-2">
          <NumberField
            key={`${item.id}-amt-${item.rev}`}
            id="ml-amount"
            label="양"
            unit={null}
            decimal
            initial={item.amount}
            className="flex-[1.1]"
            onCommit={(v) => setItem((cur) => withAmount(cur, v))}
          />
          <Field label="단위" htmlFor="ml-unit" className="flex-1">
            <select
              id="ml-unit"
              value={item.unit}
              onChange={(e) => onUnitChange(e.target.value)}
              className={SELECT_CLASS}
            >
              {unitOptions(item.unit).map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="끼니">
          <Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} ariaLabel="끼니" />
        </Field>

        {/* 네 칸은 `양 × 1단위당 값` 에서 파생된다. 칸을 손으로 고치면 그 값이 새 기준이 된다.
            양·단위·검색으로 값이 통째로 바뀔 때만 칸을 다시 만든다(타이핑 중 되감기 방지) — key 규칙은
            `PhotoItemCard` 머리말과 같다. */}
        <div className="flex min-w-0 gap-2">
          <NumberField
            key={`${item.id}-kcal-${item.rev}-${item.amount}`}
            id="ml-kcal"
            label="칼로리"
            unit="kcal"
            blankZero
            initial={itemValue(item, 'calories')}
            className="flex-[1.2]"
            onCommit={(v) => setItem((cur) => withMacro(cur, 'calories', v))}
          />
          <NumberField
            key={`${item.id}-carbG-${item.rev}-${item.amount}`}
            id="ml-carb"
            label="탄수화물"
            unit="g"
            tight
            blankZero
            initial={itemValue(item, 'carbG')}
            className="flex-1"
            onCommit={(v) => setItem((cur) => withMacro(cur, 'carbG', v))}
          />
        </div>

        <div className="flex min-w-0 gap-2">
          <NumberField
            key={`${item.id}-proteinG-${item.rev}-${item.amount}`}
            id="ml-protein"
            label="단백질"
            unit="g"
            tight
            blankZero
            initial={itemValue(item, 'proteinG')}
            className="flex-1"
            onCommit={(v) => setItem((cur) => withMacro(cur, 'proteinG', v))}
          />
          <NumberField
            key={`${item.id}-fatG-${item.rev}-${item.amount}`}
            id="ml-fat"
            label="지방"
            unit="g"
            tight
            blankZero
            initial={itemValue(item, 'fatG')}
            className="flex-1"
            onCommit={(v) => setItem((cur) => withMacro(cur, 'fatG', v))}
          />
        </div>

        {/* 글자를 눌러도 토글되게 줄 전체가 클릭을 받는다 — Check 가 자기 클릭을 멈추므로
            두 번 토글되지 않는다. */}
        {t.kind === 'fromPlan' ? null : (
          <div
            className="flex min-h-[44px] cursor-pointer items-center gap-2.5"
            onClick={() => setEaten((v) => !v)}
          >
            <Check checked={eaten} onToggle={() => setEaten((v) => !v)} label="먹은 것으로 기록" />
            <span>
              먹은 것으로 기록{' '}
              <span className="text-xs text-ink3">
                {/* 돌아갈 계획이 없는 기록을 끄면 그대로 사라진다 — 같은 문구를 쓰면 거짓말이 된다. */}
                {t.kind === 'edit' && t.log.mealPlanId === null
                  ? '(끄면 기록이 지워집니다)'
                  : '(끄면 계획만 남습니다)'}
              </span>
            </span>
          </div>
        )}

        {error ? <ErrorBlock message={error} /> : null}
      </div>

      <BtnRow>
        <Btn onClick={onSave} disabled={busy}>
          저장
        </Btn>
        {t.kind === 'edit' ? (
          <ConfirmButton
            label="삭제"
            confirmLabel="정말 지울까요?"
            disabled={busy}
            resetKey={t.log.id}
            onConfirm={onDelete}
            className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
          />
        ) : t.kind === 'fromPlan' ? (
          <ConfirmButton
            label="계획 삭제"
            confirmLabel="정말 지울까요?"
            disabled={busy}
            resetKey={t.plan.id}
            onConfirm={onDeletePlan}
            className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
          />
        ) : (
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Btn>
        )}
      </BtnRow>

      <div className="mt-2.5 text-[11px] leading-relaxed text-ink3">
        {isEdit
          ? '삭제는 한 번 더 눌러야 실행됩니다. 고치면 홈 요약·달력 점이 함께 바뀝니다 — 저장된 숫자가 아니라 이 기록에서 파생되기 때문입니다. 양·단위는 계산에만 쓰이고 저장되는 것은 합계입니다.'
          : '비워 두면 0 으로 기록됩니다 — 아는 값만 채워도 됩니다. 양·단위는 계산에만 쓰이고 저장되는 것은 합계입니다.'}
      </div>
        </>
      ) : null}
    </Sheet>
    <Toast message={message} />
    </>
  )
}
