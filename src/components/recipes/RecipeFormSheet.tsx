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
 *
 * ── task-014 가 더한 세 가지 ────────────────────────────────────────────────
 * ① **사진·영상 업로드**(`RecipeMediaField`) — 등록은 저장 직후, 수정은 즉시 올린다.
 * ② **재료별 영양 검색** — 줄마다 돋보기(개별) + `영양 전체 검색`(순차·진행·나머지 취소).
 * ③ **재료 합계 카드**(`IngredientSumCard`) — 총량/1인분을 나란히, 몇 개 중 몇 개인지까지.
 *
 * 셋 다 **직접등록·수정·바코드 세 경로에 함께 적용된다** — 바코드 결과는 직접 입력 탭으로
 * 넘어오고(`fillFromBarcode`), 그때 재료 줄이 이미 `perUnit` 을 들고 온다.
 *
 * ── 🔴 `영양칸에 넣기` 는 값을 쓰는 게 아니라 **플래그를 켠다** ─────────────
 * 계약(`RecipeInput.applyIngredientNutrition`)이 그렇게 정했다: 화면은 "넣어 달라"고만 말하고
 * **서버가 이 요청의 재료로 다시 계산해** 네 칸을 덮는다(화면 산술 버그가 곧 DB 가 되는 것을
 * 막는다). 그래서 켜진 동안 네 칸은 **파생값**이고, 사용자가 손으로 고치면 **반드시 꺼야
 * 한다** — 안 끄면 서버가 그 수정을 조용히 버린다.
 */
import { useEffect, useRef, useState } from 'react'
import Sheet from '@/components/common/Sheet'
import Segmented from '@/components/common/Segmented'
import OrderFillBar from '@/components/common/OrderFillBar'
import { useNutritionFill } from '@/components/common/useNutritionFill'
import { Btn, BtnRow, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import ClassifyBlock from './ClassifyBlock'
import IngredientRows from './IngredientRows'
import IngestPanel from './IngestPanel'
import BarcodePanel from './BarcodePanel'
import RecipeMediaField from './RecipeMediaField'
import IngredientSumCard from './IngredientSumCard'
import RecipeNutritionField, { type MacroText } from './RecipeNutritionField'
import { toNum, toPositive, fromNum } from './numText'
import { hasAnyMacro, ingredientsSignature, macroTotals, servingsOf } from './nutritionScale'
import {
  applyLookup,
  emptyIngredient,
  fillEtaMinutes,
  hasAmount,
  isStale,
  namedRows,
  pendingTargets,
  rowFromDto,
  rowsForSummary,
  rowsToInput,
  withUnit,
  type IngredientFillStatus,
  type IngredientRow,
} from './ingredientNutrition'
import { summarizeIngredientNutrition } from '@/lib/recipes/nutrition'
import { fmtNum } from '@/components/common/format'
import type { BarcodeDraft } from './barcodeDraft'
import { DEFAULT_CUISINE, DEFAULT_DIFFICULTY } from '@/lib/recipes/taxonomy'
import {
  createRecipe,
  registerBarcodeRecipe,
  updateRecipe,
  uploadRecipePhoto,
  uploadRecipeVideo,
} from './recipeActions'
import type {
  BarcodeRegisterInput,
  Difficulty,
  IngestJobDto,
  NutritionLookupDto,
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

/** 시트를 닫기 전 한 번 더 묻는 시간 — `ConfirmButton` 의 `ARM_MS` 와 같은 감각. */
const CLOSE_ARM_MS = 4000

export default function RecipeFormSheet({
  target,
  onClose,
  onSaved,
  onToast,
  onIngestStarted,
  onIngested,
  onMediaChanged,
}: {
  target: RecipeFormTarget | null
  onClose: () => void
  onSaved: (recipe: RecipeDetailDto, message: string) => void
  /** 시트 안에서 일어나는 일(검색 결과·미디어 교체·단위 변경)을 말할 자리. */
  onToast: (message: string) => void
  /** 잡이 시작(또는 기존 잡을 이어받음)됐을 때 — 목록이 배너를 띄운다 */
  onIngestStarted?: (job: IngestJobDto) => void
  /** 분석 성공 — 목록이 시트를 닫고 상세로 보낸다 */
  onIngested?: (recipeId: string, job: IngestJobDto) => void
  /**
   * **수정 모드의 미디어는 저장을 기다리지 않고 즉시 서버에 반영된다.** 시트를 그냥 닫아도
   * 사진은 이미 바뀌어 있으므로, 부모가 화면을 갱신할 수 있게 알린다.
   */
  onMediaChanged?: (recipe: RecipeDetailDto) => void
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

  // ── task-014 상태 ─────────────────────────────────────────────────────────
  /** 줄별 검색 상태. **값(`perUnit`)에 섞지 않는다** — `0kcal` 과 `아직 안 찾음` 은 다르다. */
  const [fillStatus, setFillStatus] = useState<Record<string, IngredientFillStatus>>({})
  /** `unitMismatch` 일 때 줄에 띄울 구체 문구(어떤 기준량이었는지). */
  const [mismatchNote, setMismatchNote] = useState<Record<string, string>>({})
  /**
   * 방금 적용이 `mismatch` 였던 줄. `useNutritionFill` 은 `onFound` 직후 곧바로
   * `onStatus(id,'found')` 를 부르는데, 단위가 안 맞아 **아무것도 안 채운** 줄이 `찾음` 으로
   * 표시되면 합계 카드의 분모와 화면이 어긋난다. ref 로 그 한 박자를 가른다.
   */
  const mismatchIds = useRef<Set<string>>(new Set())
  const [applied, setApplied] = useState(false)
  const [appliedUndo, setAppliedUndo] = useState<MacroText | null>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [media, setMedia] = useState<{ hasThumb: boolean; hasVideo: boolean; updatedAt: string | null }>({
    hasThumb: false,
    hasVideo: false,
    updatedAt: null,
  })
  const [mediaBusy, setMediaBusy] = useState(false)
  const [closeArmed, setCloseArmed] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nutritionFieldRef = useRef<HTMLDivElement>(null)

  /**
   * 영양 채우기는 **한 번에 하나씩** 돈다(판단 ⑤ — 서버가 동시성 1의 직렬 큐다).
   * 이름은 훅이 `nameOf` 로 **보낼 때** 묻는다 — 그 사이에 사용자가 고친 이름으로 찾는 것이
   * 맞다. 그래서 여기 넘기는 콜백은 매 렌더 새로 만들어져도 된다(훅이 최신본만 본다).
   */
  const fill = useNutritionFill({
    nameOf: (id) => {
      const found = ingredients.find((r) => r.id === id)
      // 전체 검색은 **사용자가 누를 때** 시작하므로 목록은 이미 커밋돼 있다. 그래서 모르는
      // id 는 "아직 커밋 전"이 아니라 **지워진 줄**이고, `''` 로 답해 건너뛰게 한다.
      return found ? found.name.trim() : ''
    },
    onStatus: (id, status) => {
      if (status === 'searching') mismatchIds.current.delete(id)
      setFillStatus((prev) => {
        const next = status === 'found' && mismatchIds.current.has(id) ? 'unitMismatch' : status
        return prev[id] === next ? prev : { ...prev, [id]: next }
      })
    },
    // **돌려주는 값이 요약의 근거다** — 단위가 안 맞아 아무것도 안 넣은 줄을 `채웠어요` 에
    // 세면, 줄마다 붙은 `단위를 바꾼 뒤 다시 찾으세요` 와 정면으로 어긋난다.
    onFound: (id, dto) => applyFound(id, dto),
    onDone: (message) => onToast(message),
  })

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }, [])

  // 시트를 열 때마다 대상 값으로 되채운다 — 앞서 연 레시피의 값이 남아 있으면 엉뚱한
  // 레시피를 덮어쓴다(Phase 1 기록 시트와 같은 이유).
  //
  // 의존성이 `target` 하나인 것은 의도다: 시트가 열려 있는 동안 사용자가 친 값을
  // 이 효과가 되돌리면 안 된다. 부모는 시트를 닫을 때 `target` 을 `null` 로 만든다.
  useEffect(() => {
    if (!target) return
    setError(null)
    setBusy(false)
    setFillStatus({})
    setMismatchNote({})
    mismatchIds.current = new Set()
    setApplied(false)
    setAppliedUndo(null)
    setPhotoFile(null)
    setVideoFile(null)
    setMediaBusy(false)
    setCloseArmed(false)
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
      setMedia({ hasThumb: false, hasVideo: false, updatedAt: null })
      return
    }
    setPane('manual')
    setJobId(null)
    const r = target.recipe
    setTitle(r.title)
    const rows = r.ingredients.length ? r.ingredients.map(rowFromDto) : [emptyIngredient()]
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
    setMedia({ hasThumb: r.hasThumb, hasVideo: r.hasVideo, updatedAt: r.updatedAt })
  }, [target])

  if (!target) return null

  const editing = target.kind === 'edit' ? target.recipe : null
  const isEdit = editing !== null

  // ── 재료 합계 파생 (가이드 §8-2) ──────────────────────────────────────────
  //
  // **매 렌더 계산한다.** `useEffect` + `setState` 로 만들면 한 박자 늦고, 그 한 박자가 곧
  // "합계가 안 따라온다"는 증상이다. 산술은 `lib/recipes/nutrition.ts` — **서버가 저장할 때
  // 부르는 바로 그 함수**라 화면 합계와 저장값이 갈라질 수 없다.
  const named = namedRows(ingredients)
  const ingredientSummary = summarizeIngredientNutrition(
    rowsForSummary(ingredients),
    toPositive(servings),
  )
  const missingNames = named.filter((r) => r.perUnit === null).map((r) => r.name.trim())
  const noAmountNames = named
    .filter((r) => r.perUnit !== null && !hasAmount(r))
    .map((r) => r.name.trim())
  const staleCount = named.filter(isStale).length

  /**
   * 플래그가 실제로 작동 중인가. 재료 영양이 하나도 없으면 서버도 아무것도 하지 않으므로
   * (계약: "영양이 있는 재료가 하나도 없으면 아무것도 하지 않는다") 켜진 척하지 않는다.
   */
  const applyOn = applied && ingredientSummary.countedCount > 0
  const shown: MacroText = applyOn
    ? {
        calories: fromNum(ingredientSummary.perServing.calories),
        carb: fromNum(ingredientSummary.perServing.carbG),
        protein: fromNum(ingredientSummary.perServing.proteinG),
        fat: fromNum(ingredientSummary.perServing.fatG),
      }
    : { calories, carb, protein, fat }

  // ── 실시간 영양 파생(피드백 1-6) ──────────────────────────────────────────
  const perServing = {
    calories: toNum(shown.calories),
    carbG: toNum(shown.carb),
    proteinG: toNum(shown.protein),
    fatG: toNum(shown.fat),
  }
  const servingCount = servingsOf(toPositive(servings))
  const totals = macroTotals(perServing, servingCount)

  // **수정할 때만** 재료 변경을 경고한다. 새로 등록하는 중에는 재료를 채워 넣는 것이
  // 당연한 동작이라 경고가 뜨면 늑대소년이 된다. 영양값이 하나도 없을 때도 마찬가지 —
  // 확인할 값 자체가 없다.
  //
  // task-014: **재료 영양이 하나라도 있으면 이 노란 줄 대신 합계 카드가 말한다**(가이드 §6-6).
  // 경고가 두 개면 둘 다 안 읽는다.
  const ingredientsChanged =
    isEdit &&
    ingredientSummary.countedCount === 0 &&
    hasAnyMacro(perServing) &&
    ingredientsSignature(ingredients) !== baseIngredientSig

  const filling = fill.run !== null
  const targets = pendingTargets(ingredients, (id) => fillStatus[id])

  function dropStatus(id: string) {
    mismatchIds.current.delete(id)
    setFillStatus((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
    setMismatchNote((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  /**
   * 검색 결과를 줄에 적용한다. **돌려주는 값으로 호출부가 "채웠다" 토스트를 낼지 정한다** —
   * 단위가 안 맞으면 아무것도 안 채웠으므로 채웠다고 말하면 거짓말이다.
   */
  function applyFound(id: string, dto: NutritionLookupDto): 'found' | 'mismatch' {
    const row = ingredients.find((r) => r.id === id)
    if (!row) return 'found'
    const res = applyLookup(row, dto)
    if ('mismatch' in res) {
      // **값을 넣지 않는다.** `100g` 기준 값을 `개` 수량에 곱하면 `계란 2개 = 2kcal` 이 된다.
      mismatchIds.current.add(id)
      setMismatchNote((prev) => ({ ...prev, [id]: res.mismatch }))
      setFillStatus((prev) => ({ ...prev, [id]: 'unitMismatch' }))
      return 'mismatch'
    }
    mismatchIds.current.delete(id)
    setMismatchNote((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
    setIngredients((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r
        // 요청이 날아가 있는 동안 단위가 바뀌었으면 **넣지 않는다** — 다른 계열 값을
        // 그대로 쓰면 배수가 통째로 틀어진다.
        if (r.unit !== row.unit) return r
        return {
          ...r,
          perUnit: res.row.perUnit,
          nutritionSource: res.row.nutritionSource,
          // 판정 기준은 **지금 이름**이다(기다리는 사이 고쳤으면 그 이름으로 찾은 것이다).
          nutritionName: r.name.trim(),
          cached: res.row.cached,
        }
      }),
    )
    setFillStatus((prev) => ({ ...prev, [id]: 'found' }))
    return 'found'
  }

  function changeUnit(id: string, unit: string) {
    const row = ingredients.find((r) => r.id === id)
    if (!row) return
    const { cleared } = withUnit(row, unit)
    setIngredients((prev) => prev.map((r) => (r.id === id ? withUnit(r, unit).row : r)))
    if (cleared) {
      dropStatus(id)
      // 수량은 일부러 안 건드린다(사용자 몫 — `withUnit` 머리말). 그러니 **말은 해야 한다.**
      onToast('단위가 바뀌어 영양을 지웠어요 — 수량도 새 단위에 맞게 고치고 돋보기로 다시 찾으세요')
    }
  }

  function setRows(next: IngredientRow[]) {
    // 사라진 줄의 상태를 남겨 두면 같은 id 가 다시 나올 일이 없어도 맵이 계속 자란다.
    const alive = new Set(next.map((r) => r.id))
    const prune = <T,>(prev: Record<string, T>): Record<string, T> => {
      const kept = Object.entries(prev).filter(([id]) => alive.has(id))
      return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept)
    }
    setFillStatus(prune)
    setMismatchNote(prune)
    setIngredients(next)
  }

  /** 네 칸을 **손으로** 고쳤다 — 플래그를 끄고 그 순간 값으로 고정한다(가이드 §6-4). */
  function editMacro(key: keyof MacroText, value: string) {
    if (applyOn) {
      setCalories(key === 'calories' ? value : shown.calories)
      setCarb(key === 'carb' ? value : shown.carb)
      setProtein(key === 'protein' ? value : shown.protein)
      setFat(key === 'fat' ? value : shown.fat)
      // **안 끄면 서버가 이 수정을 조용히 버린다**(계약: 같은 요청의 네 칸은 무시된다).
      setApplied(false)
      setAppliedUndo(null)
      return
    }
    if (key === 'calories') setCalories(value)
    else if (key === 'carb') setCarb(value)
    else if (key === 'protein') setProtein(value)
    else setFat(value)
  }

  function applySum() {
    setAppliedUndo({ calories, carb, protein, fat })
    setApplied(true)
    // 카드에서 영양 필드까지 250px 쯤 떨어져 있다 — 어디로 들어갔는지 보여 준다.
    nutritionFieldRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    onToast('재료 합계를 영양칸에 넣었어요 — 저장할 때 서버가 다시 계산합니다')
  }

  function undoSum() {
    if (appliedUndo) {
      setCalories(appliedUndo.calories)
      setCarb(appliedUndo.carb)
      setProtein(appliedUndo.protein)
      setFat(appliedUndo.fat)
    }
    setApplied(false)
    setAppliedUndo(null)
  }

  function closeNow() {
    fill.cancel()
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setCloseArmed(false)
    onClose()
  }

  /**
   * 시트가 닫히면 폼 상태가 통째로 사라진다 — 4분을 기다린 검색 결과도 같이 사라진다.
   * `Sheet` 의 `✕`·배경 탭·Esc 가 **전부 여기로** 들어오므로 가드 하나면 셋이 다 막힌다.
   * 검색이 돌고 있지 않을 때는 **절대 귀찮게 하지 않는다.**
   */
  function guardedClose() {
    if (!filling) {
      closeNow()
      return
    }
    if (!closeArmed) {
      setCloseArmed(true)
      onToast('영양 검색 중입니다 — 다시 닫으면 지금까지 찾은 값도 사라집니다')
      if (closeTimer.current) clearTimeout(closeTimer.current)
      closeTimer.current = setTimeout(() => setCloseArmed(false), CLOSE_ARM_MS)
      return
    }
    closeNow()
  }

  /** 세 경로가 공유하는 저장. 검증 규칙이 한 곳에만 있어야 갈라지지 않는다. */
  function save(input: RecipeInput, doneMessage: string) {
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        const saved = editing ? await updateRecipe(editing.id, input) : await createRecipe(input)
        // **등록 모드의 미디어는 여기서 붙인다** — `POST /api/recipes` 는 JSON 전용이라
        // 레시피가 생긴 뒤에야 id 가 있다(계약 §미디어).
        const { recipe, failed } = editing
          ? { recipe: saved, failed: [] as string[] }
          : await attachMedia(saved)
        const tail =
          failed.length === 0
            ? ''
            : ` — ${failed.join('·')}은 올리지 못했어요(수정에서 다시 올릴 수 있어요)`
        onSaved(recipe, `${doneMessage}${tail}`)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  /**
   * 등록 직후 사진·영상을 이어 붙인다.
   *
   * ⚠️ **실패해도 레시피를 되돌리지 않는다.** 지우면 사용자가 방금 친 재료·단계가 통째로
   * 날아간다 — 대신 무엇이 안 올라갔는지 말하고 수정에서 다시 올리게 한다.
   */
  async function attachMedia(saved: RecipeDetailDto): Promise<{
    recipe: RecipeDetailDto
    failed: string[]
  }> {
    let recipe = saved
    const failed: string[] = []
    if (photoFile) {
      try {
        recipe = await uploadRecipePhoto(saved.id, photoFile)
      } catch {
        failed.push('사진')
      }
    }
    if (videoFile) {
      try {
        recipe = await uploadRecipeVideo(saved.id, videoFile)
      } catch {
        failed.push('영상')
      }
    }
    return { recipe, failed }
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
    // 플래그가 켜져 있으면 저장될 칼로리는 **서버가 재료로 계산한 1인분**이다 —
    // 입력칸이 아니라 그 값으로 검증해야 "비었다"는 거짓 오류가 안 난다.
    const summed = ingredientSummary.perServing.calories
    const kcalNum = applyOn ? (summed > 0 ? summed : null) : toPositive(calories)
    if (!timeNum || !kcalNum) {
      setError('조리 시간과 칼로리를 채워야 추천 조건에 걸립니다')
      return
    }

    // 검색 중이어도 저장을 막지 않는다 — 이미 찾은 값은 요청에 실려 저장된다.
    let tail = ''
    if (filling) {
      const done = ingredientSummary.countedCount
      fill.cancel()
      tail = ` — 영양 검색을 멈췄어요 (${done}/${ingredientSummary.ingredientCount} 반영)`
    }

    const base: RecipeInput = {
      title: name,
      servings: toPositive(servings) ?? 1,
      cookTimeMin: timeNum,
      difficulty,
      cuisine,
      // **수정일 때는 요약을 보내지 않는다.** URL 분석 레시피의 요약은 `aiFilled` 대상이라,
      // 손대지도 않은 값을 되보내면 서버가 "사용자가 고쳤다"고 보고 배지를 지울 수 있다.
      // 등록(바코드 출처 줄 포함)에서만 싣는다.
      ...(editing ? {} : { summary: summary.trim() || null }),
      steps: steps
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text, i) => ({ order: i + 1, text })),
      ingredients: rowsToInput(ingredients),
    }

    save(
      applyOn
        ? // **네 칸을 아예 안 보낸다**(계약 주석이 권하는 가장 안전한 형태) — 어차피 서버가
          // 재료로 덮고, 함께 보내면 범위 검증만 두 번 탄다. `nutritionEstimated` 도 서버가
          // 항상 `true` 로 만든다(판단 ⑥ — 웹검색 결과도 추정값이다).
          { ...base, applyIngredientNutrition: true }
        : {
            ...base,
            calories: kcalNum,
            carbG: toNum(carb),
            proteinG: toNum(protein),
            fatG: toNum(fat),
            // 사람이 직접 적은 값이다 — '추정' 배지를 달면 거짓말이 된다(§AI 연동 원칙).
            nutritionEstimated: false,
          },
      `${editing ? `'${name}' 레시피를 고쳤습니다` : `'${name}' 레시피를 등록했습니다`}${tail}`,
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
      const rows = draft.ingredients.length ? draft.ingredients : [emptyIngredient()]
      setIngredients(rows)
      // 바코드가 실어 온 줄은 **이미 찾은 값**이다(제품 표기값) — 출처 줄이 바로 보여야 한다.
      setFillStatus(
        Object.fromEntries(
          rows.filter((r) => r.perUnit !== null).map((r) => [r.id, 'found' as IngredientFillStatus]),
        ),
      )
      setMismatchNote({})
      mismatchIds.current = new Set()
      setApplied(false)
      setAppliedUndo(null)
      setSummary(draft.summary)
    }
    setError(null)
    setPane('manual')
  }

  const searchButton =
    named.length === 0 ? null : (
      <button
        type="button"
        onClick={() => fill.start(targets)}
        disabled={filling || busy || targets.length === 0}
        className="inline-flex h-11 min-w-0 items-center rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold disabled:opacity-45"
      >
        {targets.length === 0
          ? '모두 찾았어요'
          : // **이 숫자가 이 화면에서 가장 중요한 문구다** — 재료 8개면 4~5분이고,
            // 그걸 모르고 누르면 멈춘 줄 안다.
            `영양 전체 검색 (${targets.length}개 · 약 ${fillEtaMinutes(targets.length)}분)`}
      </button>
    )

  return (
    <Sheet
      open
      onClose={guardedClose}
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

          <RecipeMediaField
            recipeId={editing?.id ?? null}
            hasThumb={media.hasThumb}
            hasVideo={media.hasVideo}
            version={media.updatedAt}
            photoFile={photoFile}
            videoFile={videoFile}
            onPhotoFile={setPhotoFile}
            onVideoFile={setVideoFile}
            onRecipe={(r) => {
              setMedia({ hasThumb: r.hasThumb, hasVideo: r.hasVideo, updatedAt: r.updatedAt })
              onMediaChanged?.(r)
            }}
            onBusy={setMediaBusy}
            disabled={busy}
            onToast={onToast}
          />

          <Field label="재료">
            <IngredientRows
              rows={ingredients}
              onRows={setRows}
              statusOf={(id) => fillStatus[id]}
              mismatchOf={(id) => mismatchNote[id] ?? null}
              onFound={applyFound}
              onUnit={changeUnit}
              onToast={onToast}
              // 전체 검색이 도는 동안 개별 돋보기를 막는다 — 동시성 1 큐에 두 요청을 얹으면
              // 둘 다 느려지고 하나는 없는 시간 초과를 본다(판단 ⑤).
              searchLocked={filling}
              trailing={searchButton}
            />
            {fill.run ? (
              <div className="mt-2">
                {/* `key` 로 경과 초를 항목마다 0 부터 다시 세게 한다(부품 머리말). */}
                <OrderFillBar key={fill.run.index} run={fill.run} onCancel={fill.cancel} />
              </div>
            ) : null}
            <IngredientSumCard
              summary={ingredientSummary}
              missingNames={missingNames}
              noAmountNames={noAmountNames}
              staleCount={staleCount}
              applied={applyOn}
              hasExistingNutrition={hasAnyMacro({
                calories: toNum(calories),
                carbG: toNum(carb),
                proteinG: toNum(protein),
                fatG: toNum(fat),
              })}
              currentCalories={toNum(calories)}
              undoLabel={
                appliedUndo === null
                  ? null
                  : toNum(appliedUndo.calories) === null
                    ? '되돌리기 (직전엔 비어 있었어요)'
                    : `되돌리기 (직전 ${fmtNum(toNum(appliedUndo.calories) ?? 0)}kcal)`
              }
              onApply={applySum}
              onUndo={undoSum}
              disabled={busy}
            />
            {ingredientsChanged ? (
              // 재료 영양이 **하나도 없는** 레시피(URL 인제스트·예전 직접입력)에만 남는다.
              // 그때는 여전히 "계란 1개를 뺐으니 -70kcal" 을 계산할 근거가 없다 — 지어내면
              // 그 값이 그대로 저장돼 분석·리포트까지 오염된다. 판단은 사람이 한다.
              <div
                role="status"
                className="mt-2 rounded-xl bg-warn-soft px-3 py-2 text-[11.5px] leading-relaxed text-warn"
              >
                재료가 바뀌었습니다 — <b>아래 영양값을 확인하세요.</b> 이 레시피는 재료별
                영양이 없어 칼로리·탄단지를 자동으로 다시 계산하지 않습니다(돋보기로 재료
                영양을 채우면 합계를 만들어 드립니다).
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

          <RecipeNutritionField
            fieldRef={nutritionFieldRef}
            shown={shown}
            applied={applyOn}
            servingCount={servingCount}
            totals={totals}
            onEdit={editMacro}
          />
          <Field label="분류">
            <ClassifyBlock
              cuisine={cuisine}
              onCuisine={setCuisine}
              difficulty={difficulty}
              onDifficulty={setDifficulty}
              cookTime={cookTime}
              calories={shown.calories}
            />
          </Field>

          {error ? <ErrorBlock message={error} /> : null}

          {/* 버튼 순서는 전 화면 **확정 → 취소**(설계안 §11) */}
          <BtnRow>
            <Btn onClick={onSaveManual} disabled={busy || mediaBusy}>
              {busy ? '저장 중…' : '저장'}
            </Btn>
            <Btn variant="ghost" onClick={guardedClose} disabled={busy}>
              취소
            </Btn>
          </BtnRow>
        </div>
      )}
    </Sheet>
  )
}
