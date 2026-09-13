'use client'

/**
 * 레시피 등록·수정 시트 (데모 S3).
 *
 * Phase 3 부터 세 경로가 모두 동작한다 — **URL 링크 · 바코드 · 직접 입력**(데모와 같은 순서).
 * Phase 2 에서는 직접 입력만 있어 기본 탭을 `manual` 로 두었지만, 이제 데모대로 URL 이
 * 먼저다(데모가 화면 합의 기준이다).
 *
 * 저장 규칙(데모와 같음): **이름 + 조리 시간 + 칼로리**가 있어야 저장된다. 시간·칼로리가
 * 비면 추천 조건('오늘 뭐먹지?')에 아예 걸리지 않아 등록해도 쓸 수 없기 때문이다(§7-1(4)).
 *
 * 세 경로의 저장은 **이 컴포넌트 한 곳**에서 `createRecipe` 를 부른다 — 경로마다 따로
 * 부르면 검증 규칙(시간·칼로리 필수)이 갈라진다.
 */
import { useEffect, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Segmented from '@/components/common/Segmented'
import UnitInput from '@/components/common/UnitInput'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import ClassifyBlock from './ClassifyBlock'
import IngredientRows, { emptyIngredient, type IngredientRow } from './IngredientRows'
import IngestPanel from './IngestPanel'
import BarcodePanel from './BarcodePanel'
import { toNum, toPositive, fromNum } from './numText'
import { hasAnyMacro, ingredientsSignature, macroTotals, servingsOf } from './nutritionScale'
import { fmtNum } from '@/components/common/format'
import type { BarcodeDraft } from './barcodeDraft'
import { DEFAULT_CUISINE, DEFAULT_DIFFICULTY } from '@/lib/recipes/taxonomy'
import { createRecipe, registerBarcodeRecipe, updateRecipe } from './recipeActions'
import type {
  BarcodeRegisterInput,
  Difficulty,
  IngestJobDto,
  RecipeDetailDto,
  RecipeInput,
} from '@/types/api'

export type RecipeFormTarget =
  | {
      kind: 'create'
      /** 어느 탭으로 열지. 목록 배너에서 돌아오면 `url` */
      pane?: Pane
      /** 진행 중인 인제스트 잡으로 바로 들어가기 */
      jobId?: string
    }
  | { kind: 'edit'; recipe: RecipeDetailDto }

export type Pane = 'url' | 'barcode' | 'manual'
/** 순서는 데모와 같다 — URL · 바코드 · 직접 입력 */
const PANES: { value: Pane; label: string }[] = [
  { value: 'url', label: 'URL 링크' },
  { value: 'barcode', label: '바코드' },
  { value: 'manual', label: '직접 입력' },
]

const PANE_SUBTITLE: Record<Pane, string> = {
  url: '링크를 AI가 분석해 채웁니다',
  barcode: '제품 바코드로 영양정보를 채웁니다',
  manual: '직접 입력으로 등록합니다',
}

export default function RecipeFormSheet({
  target,
  onClose,
  onSaved,
  onIngestStarted,
  onIngested,
}: {
  target: RecipeFormTarget | null
  onClose: () => void
  onSaved: (recipe: RecipeDetailDto, message: string) => void
  /** 잡이 시작(또는 기존 잡을 이어받음)됐을 때 — 목록이 배너를 띄운다 */
  onIngestStarted?: (job: IngestJobDto) => void
  /** 분석 성공 — 목록이 시트를 닫고 상세로 보낸다 */
  onIngested?: (recipeId: string, job: IngestJobDto) => void
}) {
  const [pane, setPane] = useState<Pane>('url')
  const [jobId, setJobId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [ingredients, setIngredients] = useState<IngredientRow[]>([emptyIngredient()])
  const [steps, setSteps] = useState<string[]>([''])
  const [servings, setServings] = useState('')
  const [cookTime, setCookTime] = useState('')
  const [calories, setCalories] = useState('')
  const [carb, setCarb] = useState('')
  const [protein, setProtein] = useState('')
  const [fat, setFat] = useState('')
  const [summary, setSummary] = useState('')
  const [cuisine, setCuisine] = useState<string>(DEFAULT_CUISINE)
  const [difficulty, setDifficulty] = useState<Difficulty>(DEFAULT_DIFFICULTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * 시트를 열 때의 재료 지문. 지금 값과 다르면 "재료가 바뀌었습니다"를 띄운다(피드백 1-6).
   * **저장된 레시피와 비교하는 것이 아니라 이번에 연 시점과 비교한다** — 저장하고 다시
   * 열면 경고가 사라져야 하고, 그러려면 기준이 매번 새로 잡혀야 한다.
   */
  const [baseIngredientSig, setBaseIngredientSig] = useState('')

  // 시트를 열 때마다 대상 값으로 되채운다 — 앞서 연 레시피의 값이 남아 있으면 엉뚱한
  // 레시피를 덮어쓴다(Phase 1 기록 시트와 같은 이유).
  //
  // 의존성이 `target` 하나인 것은 의도다: 시트가 열려 있는 동안 사용자가 친 값을
  // 이 효과가 되돌리면 안 된다. 부모는 시트를 닫을 때 `target` 을 `null` 로 만든다.
  useEffect(() => {
    if (!target) return
    setError(null)
    setBusy(false)
    if (target.kind === 'create') {
      setPane(target.pane ?? 'url')
      setJobId(target.jobId ?? null)
      setTitle('')
      setIngredients([emptyIngredient()])
      setSteps([''])
      setServings('')
      setCookTime('')
      setCalories('')
      setCarb('')
      setProtein('')
      setFat('')
      setSummary('')
      setCuisine(DEFAULT_CUISINE)
      setDifficulty(DEFAULT_DIFFICULTY)
      setBaseIngredientSig('')
      return
    }
    setPane('manual')
    setJobId(null)
    const r = target.recipe
    setTitle(r.title)
    const rows = r.ingredients.length
      ? r.ingredients.map((g) => ({
          name: g.name,
          amount: fromNum(g.amount),
          unit: g.unit ?? emptyIngredient().unit,
        }))
      : [emptyIngredient()]
    setIngredients(rows)
    setBaseIngredientSig(ingredientsSignature(rows))
    setSteps(r.steps.length ? r.steps.map((s) => s.text) : [''])
    setServings(fromNum(r.servings))
    setCookTime(fromNum(r.cookTimeMin))
    setCalories(fromNum(r.calories))
    setCarb(fromNum(r.carbG))
    setProtein(fromNum(r.proteinG))
    setFat(fromNum(r.fatG))
    setSummary(r.summary ?? '')
    setCuisine(r.cuisine ?? DEFAULT_CUISINE)
    setDifficulty(r.difficulty)
  }, [target])

  if (!target) return null

  const editing = target.kind === 'edit' ? target.recipe : null
  const isEdit = editing !== null

  // ── 실시간 영양 파생(피드백 1-6) ──────────────────────────────────────────
  //
  // 상태를 하나도 더 두지 않는다. 입력칸(문자열)에서 **매 렌더 계산**하므로 분량·영양을
  // 고치는 즉시 총량이 따라온다. 효과로 계산해 별도 상태에 넣으면 한 박자 늦게 따라오고,
  // 그 한 박자가 "안 따라온다"는 바로 그 증상이다.
  const perServing = {
    calories: toNum(calories),
    carbG: toNum(carb),
    proteinG: toNum(protein),
    fatG: toNum(fat),
  }
  const servingCount = servingsOf(toPositive(servings))
  const totals = macroTotals(perServing, servingCount)
  const totalParts = [
    totals.calories === null ? null : `${fmtNum(totals.calories)}kcal`,
    totals.carbG === null ? null : `탄 ${fmtNum(totals.carbG)}g`,
    totals.proteinG === null ? null : `단 ${fmtNum(totals.proteinG)}g`,
    totals.fatG === null ? null : `지 ${fmtNum(totals.fatG)}g`,
  ].filter((v): v is string => v !== null)

  // **수정할 때만** 재료 변경을 경고한다. 새로 등록하는 중에는 재료를 채워 넣는 것이
  // 당연한 동작이라 경고가 뜨면 늑대소년이 된다. 영양값이 하나도 없을 때도 마찬가지 —
  // 확인할 값 자체가 없다.
  const ingredientsChanged =
    isEdit && hasAnyMacro(perServing) && ingredientsSignature(ingredients) !== baseIngredientSig

  /** 세 경로가 공유하는 저장. 검증 규칙이 한 곳에만 있어야 갈라지지 않는다. */
  function save(input: RecipeInput, doneMessage: string) {
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        const saved = editing ? await updateRecipe(editing.id, input) : await createRecipe(input)
        onSaved(saved, doneMessage)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  /**
   * 바코드 저장만 경로가 다르다 — `POST /api/recipes` 는 `sourceType` 을 `MANUAL` 로
   * 고정하므로 여기로 보내면 출처가 `직접 입력` 으로 남는다. 나머지 흐름(busy·오류·완료)은
   * `save` 와 같게 유지한다.
   */
  function saveBarcode(input: BarcodeRegisterInput) {
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        const saved = await registerBarcodeRecipe(input)
        onSaved(saved, `'${saved.title}' 레시피를 등록했습니다`)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  function onSaveManual() {
    const name = title.trim()
    if (!name) {
      setError('요리 이름을 입력해 주세요')
      return
    }
    const timeNum = toPositive(cookTime)
    const kcalNum = toPositive(calories)
    if (!timeNum || !kcalNum) {
      setError('조리 시간과 칼로리를 채워야 추천 조건에 걸립니다')
      return
    }

    save(
      {
        title: name,
        servings: toPositive(servings) ?? 1,
        cookTimeMin: timeNum,
        difficulty,
        cuisine,
        calories: kcalNum,
        carbG: toNum(carb),
        proteinG: toNum(protein),
        fatG: toNum(fat),
        // 사람이 직접 적은 값이다 — '추정' 배지를 달면 거짓말이 된다(§AI 연동 원칙).
        nutritionEstimated: false,
        // **수정일 때는 요약을 보내지 않는다.** URL 분석 레시피의 요약은 `aiFilled` 대상이라,
        // 손대지도 않은 값을 되보내면 서버가 "사용자가 고쳤다"고 보고 배지를 지울 수 있다.
        // 등록(바코드 출처 줄 포함)에서만 싣는다.
        ...(editing ? {} : { summary: summary.trim() || null }),
        steps: steps
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text, i) => ({ order: i + 1, text })),
        ingredients: ingredients
          .filter((g) => g.name.trim())
          .map((g) => ({ name: g.name.trim(), amount: toNum(g.amount), unit: g.unit })),
      },
      editing ? `'${name}' 레시피를 고쳤습니다` : `'${name}' 레시피를 등록했습니다`,
    )
  }

  /** 바코드·URL 결과를 직접 입력 탭으로 옮긴다 — 찾은 값을 버리지 않고 이어 고치게. */
  function fillFromBarcode(draft: BarcodeDraft | null) {
    if (draft) {
      setTitle(draft.title)
      setCalories(draft.calories)
      setCarb(draft.carb)
      setProtein(draft.protein)
      setFat(draft.fat)
      setIngredients(draft.ingredients.length ? draft.ingredients : [emptyIngredient()])
      setSummary(draft.summary)
    }
    setError(null)
    setPane('manual')
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isEdit ? '레시피 수정' : '레시피 등록'}
      subtitle={isEdit ? undefined : PANE_SUBTITLE[pane]}
    >
      {isEdit ? null : (
        <div className="mt-2">
          <Segmented
            options={PANES}
            value={pane}
            onChange={(v) => {
              setError(null)
              setPane(v)
            }}
            ariaLabel="등록 방법"
          />
        </div>
      )}

      {!isEdit && pane === 'url' ? (
        <IngestPanel
          jobId={jobId}
          onJobId={setJobId}
          onStarted={(job) => onIngestStarted?.(job)}
          onDone={(recipeId, job) => onIngested?.(recipeId, job)}
          onManual={(metaTitle) => {
            // 분석이 실패해도 제목만큼은 건져 간다 — 처음부터 다시 치게 하지 않는다.
            if (metaTitle) setTitle(metaTitle)
            setError(null)
            setPane('manual')
          }}
        />
      ) : !isEdit && pane === 'barcode' ? (
        <>
          <BarcodePanel
            busy={busy}
            onManual={fillFromBarcode}
            onRegister={(input) => saveBarcode(input)}
          />
          {error ? (
            <div className="mt-3">
              <ErrorBlock message={error} />
            </div>
          ) : null}
        </>
      ) : (
        <div className="mt-3 flex min-w-0 flex-col gap-3">
          <Field label="요리 이름" htmlFor="rc-title">
            <input
              id="rc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 두부 김치"
              className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 outline-none focus:border-accent"
            />
          </Field>

          <Field label="재료">
            <IngredientRows rows={ingredients} onRows={setIngredients} />
            {ingredientsChanged ? (
              // **칼로리를 자동으로 다시 계산하지 않는다.** 재료별 열량 자료가 이 앱에
              // 없어서(§AI 연동 원칙 — 모르는 값을 지어내지 않는다) 근거 없는 숫자를
              // 넣느니 사람에게 확인을 맡긴다. 분량 배수는 근거가 있으니 아래에서 한다.
              <div
                role="status"
                className="mt-2 rounded-xl bg-warn-soft px-3 py-2 text-[11.5px] leading-relaxed text-warn"
              >
                재료가 바뀌었습니다 — <b>아래 영양값을 확인하세요.</b> 재료별 열량 자료가 없어
                칼로리·탄단지는 자동으로 다시 계산하지 않습니다.
              </div>
            ) : null}
          </Field>

          <Field label="조리 단계">
            <div className="flex min-w-0 flex-col gap-2">
              {steps.map((text, i) => (
                <div key={i} className="flex min-w-0 items-center gap-1.5">
                  <span className="w-4 flex-none text-center text-[13px] tabular-nums text-ink3">
                    {i + 1}
                  </span>
                  <input
                    value={text}
                    onChange={(e) =>
                      setSteps(steps.map((s, idx) => (idx === i ? e.target.value : s)))
                    }
                    placeholder={i === 0 ? '두부를 도톰하게 썰어 데친다' : '다음 단계'}
                    aria-label={`조리 ${i + 1}단계`}
                    className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = steps.filter((_, idx) => idx !== i)
                      setSteps(next.length ? next : [''])
                    }}
                    aria-label={`조리 ${i + 1}단계 삭제`}
                    className="grid h-11 w-9 flex-none place-items-center rounded-lg text-ink3"
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setSteps([...steps, ''])}
                className="self-start py-1.5 text-[13px] font-medium text-accent"
              >
                + 단계 추가
              </button>
            </div>
          </Field>

          <div className="flex min-w-0 gap-2">
            <Field label="분량" htmlFor="rc-serv" className="flex-1">
              {/* 숫자만 받고 단위는 placeholder — 값에 단위를 섞으면 숫자 키패드가 망가진다 */}
              <input
                id="rc-serv"
                value={servings}
                onChange={(e) => setServings(e.target.value)}
                type="number"
                inputMode="numeric"
                min={1}
                placeholder="인분"
                className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 text-right tabular-nums outline-none focus:border-accent"
              />
            </Field>
            <Field label="시간" htmlFor="rc-time" className="flex-1">
              <input
                id="rc-time"
                value={cookTime}
                onChange={(e) => setCookTime(e.target.value)}
                type="number"
                inputMode="numeric"
                min={1}
                placeholder="분"
                className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 text-right tabular-nums outline-none focus:border-accent"
              />
            </Field>
          </div>

          <div className="min-w-0">
            <div className="mb-1.5 text-[12.5px] font-medium text-ink2">영양 (1인분)</div>
            {/* 360px 에서 4칸을 한 줄에 놓으면 칸당 78px 라 숫자와 단위가 겹친다 —
                Phase 1 기록 시트와 같은 2×2 로 둔다. */}
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex min-w-0 gap-2">
                <UnitInput
                  unit="kcal"
                  aria-label="칼로리"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                />
                <UnitInput
                  unit="탄 g"
                  tight
                  aria-label="탄수화물"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={carb}
                  onChange={(e) => setCarb(e.target.value)}
                />
              </div>
              <div className="flex min-w-0 gap-2">
                <UnitInput
                  unit="단 g"
                  tight
                  aria-label="단백질"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={protein}
                  onChange={(e) => setProtein(e.target.value)}
                />
                <UnitInput
                  unit="지 g"
                  tight
                  aria-label="지방"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={fat}
                  onChange={(e) => setFat(e.target.value)}
                />
              </div>
            </div>
            {/* **기준을 화면이 말해 준다**(피드백 1-6). 이 네 칸은 1인분 값이고, 분량을
                바꾸면 1인분 값은 그대로인 채 아래 총량만 따라온다. 안 적어 두면 사용자는
                자기가 고친 숫자가 총량인지 1인분인지 모른 채 저장하게 된다. */}
            <div className="mt-2 rounded-xl bg-surface2 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink2">
              <div>
                위 네 칸은 <b>1인분 기준</b>입니다 — 분량을 바꿔도 이 값은 그대로고, 아래
                총량이 따라옵니다.
              </div>
              {totalParts.length ? (
                <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums">
                  <b className="text-ink">{servingCount}인분 총량</b>
                  <span className="[overflow-wrap:anywhere]">{totalParts.join(' · ')}</span>
                </div>
              ) : (
                <div className="mt-1 text-ink3">
                  모르면 비워 두세요. <b>URL 링크</b>·<b>바코드</b> 탭으로 등록하면 AI·제품
                  정보가 대신 채웁니다.
                </div>
              )}
            </div>
          </div>

          <Field label="분류">
            <ClassifyBlock
              cuisine={cuisine}
              onCuisine={setCuisine}
              difficulty={difficulty}
              onDifficulty={setDifficulty}
              cookTime={cookTime}
              calories={calories}
            />
          </Field>

          {error ? <ErrorBlock message={error} /> : null}

          {/* 버튼 순서는 전 화면 **확정 → 취소**(설계안 §11) */}
          <BtnRow>
            <Btn onClick={onSaveManual} disabled={busy}>
              저장
            </Btn>
            <Btn variant="ghost" onClick={onClose} disabled={busy}>
              취소
            </Btn>
          </BtnRow>
        </div>
      )}
    </Sheet>
  )
}
