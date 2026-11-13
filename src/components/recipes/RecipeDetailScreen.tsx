'use client'

/**
 * 레시피 상세 (데모 S4).
 *
 * **순서가 규칙이다**: 영상(4:5) → 영양 → 조리 순서 → 재료 → 내 평가
 * (2026-09-12 실사용 피드백 1-4). 세로 미디어를 쓰면 그 아래가 접히는 선(≈780px) 밖으로
 * 밀리므로 무엇을 먼저 둘지가 화면의 전부다 — 2026-09-11 에는 재료·조리순서를 앞으로
 * 뺐고(설계안 §11 "내용과 영상이 안 나온다"), 실제로 써 본 사용자가 이 순서를 요청했다.
 * **영상과 재료 사이의 분류 칩 줄은 제거**했고, `분류 고치기` 와 `AI가 채운 값` 배지는
 * 영양 블록 아래로 옮겼다(없애면 분류가 빈 레시피가 추천에 영영 안 걸린다, §7-1(4)).
 *
 * 보유/부족은 **서버가 재고와 대조해 준 `owned`** 를 그대로 그린다. 화면이 다시
 * 판정하면 장보기·폐기로 재고가 바뀌었을 때 되돌리는 경로가 빠진다. 냉장고 등록은
 * Phase 4 라 **지금은 전부 '부족'으로 나오는 것이 정상**이다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmButton from '@/components/common/ConfirmButton'
import Toast, { useToast } from '@/components/common/Toast'
import {
  Badge,
  Btn,
  BtnRow,
  Card,
  EmptyBlock,
  ErrorBlock,
  LoadingBlock,
  Section,
  SectionHeader,
} from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import {
  LOOKUP_TIMEOUT_MS,
  isNotFound,
  lookupNutrition,
  startDeadline,
  type Deadline,
} from '@/components/common/nutritionActions'
// Phase 4 — 재료 총액·장보기. 둘 다 **재고에서 파생되는 값**이라 냉장고·장보기 쪽에 둔다.
import RecipeCostCard from '@/components/fridge/RecipeCostCard'
import CreateShoppingListButton from '@/components/shopping/CreateShoppingListButton'
import { fmtDurationSec } from './ingestView'
import { MediaSurface } from './RecipeMedia'
import { macroTotals } from './nutritionScale'
import { activeStepIndex, canSeekStep, stepAtSec } from './stepSeek'
import { RateStars } from './Stars'
import RecipeFormSheet, { type RecipeFormTarget } from './RecipeFormSheet'
import AddToCalendarSheet from './AddToCalendarSheet'
import ClassifyEditCard from './ClassifyEditCard'
import { CLASSIFY_FIELDS, NUTRITION_FIELDS, aiFilledLabels, aiFilledOf, anyAiFilled } from './aiFilled'
import {
  deleteRecipe,
  fetchRecipe,
  setRecipeFavorite,
  setRecipeRating,
} from './recipeActions'
// AI 편집(task-019) — 적용·되돌리기는 **기존 PATCH** 를 쓴다(새 쓰기 경로 없음).
import AiEditComposer from './AiEditComposer'
import AiEditProposal, {
  AiEditError,
  AiEditLoading,
  AiEditLookupNote,
  AiEditNothing,
} from './AiEditProposal'
import {
  AI_EDIT_CLIENT_TIMEOUT_MS,
  isInputError,
  requestAiEdit,
  saveAiEdit,
} from './aiEditActions'
import {
  cancelAiEdit,
  cancelLookup,
  canSend,
  clearAiEditError,
  closeAiEdit,
  failAiEdit,
  finishLookup,
  initialAiEditState,
  lookupResultFor,
  openAiEdit,
  receiveCorrection,
  receiveProposal,
  setCorrection,
  setInstruction,
  startAiEdit,
  startCorrection,
  startLookup,
  toggleOperation,
  undoCorrection,
  type AiEditState,
} from './aiEditState'
import {
  applyOperations,
  editPatchBody,
  editSourceOf,
  revertPatchBody,
  willRewriteNutrition,
  type EditedIngredient,
  type EditedStep,
} from '@/lib/recipes/aiEdit'
import { AI_EDIT_INSTRUCTION_MAX } from '@/lib/recipes/aiEdit'
import { recipeThumbUrl, recipeVideoUrl, type RecipeDetailDto } from '@/types/api'

/** 연산이 없을 때의 선택 집합 — 매 렌더 새 `Set` 을 만들지 않기 위한 모듈 상수. */
const EMPTY_SELECTION: ReadonlySet<string> = new Set()

/** `AI가 채운 값` — **분류 줄에 한 번만** 띄운다. 고치면 서버가 목록에서 빼 자동으로 사라진다. */
function AiBadge() {
  return <Badge tone="warn">AI가 채운 값</Badge>
}

/**
 * 섹션 제목 옆의 **줄임 표식**. 재료 헤더에는 이미 `보유/부족` 두 배지가 있어서, 여기에
 * 긴 배지를 더 붙이면 360px 에서 제목이 `재…` 로 잘린다. 무엇이 AI 값인지는 영양 블록
 * 아래의 설명 문장이 말해 준다.
 */
function AiMark() {
  return (
    <span title="AI가 채운 값">
      <Badge tone="warn">AI</Badge>
    </span>
  )
}

/** 네 칸에 그릴 값. 미리보기 중에는 **재료에서 다시 계산한 1인분**이 들어온다. */
interface ShownMacros {
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
}

function NutritionCells({ macros }: { macros: ShownMacros }) {
  const cells: { value: string; unit?: string; label: string }[] = [
    { value: macros.calories == null ? '—' : fmtNum(macros.calories), label: 'kcal' },
    { value: macros.carbG == null ? '—' : fmtNum(macros.carbG), unit: 'g', label: '탄수화물' },
    { value: macros.proteinG == null ? '—' : fmtNum(macros.proteinG), unit: 'g', label: '단백질' },
    { value: macros.fatG == null ? '—' : fmtNum(macros.fatG), unit: 'g', label: '지방' },
  ]
  return (
    <div className="grid grid-cols-4 gap-2">
      {cells.map((c) => (
        <div key={c.label} className="min-w-0 rounded-xl bg-surface2 px-1.5 py-2.5 text-center">
          <div className="truncate text-[19px] font-medium leading-tight tabular-nums">
            {c.value}
            {c.unit ? <span className="text-xs font-normal">{c.unit}</span> : null}
          </div>
          <div className="truncate text-[11px] text-ink3">{c.label}</div>
        </div>
      ))}
    </div>
  )
}

export default function RecipeDetailScreen({ id }: { id: string }) {
  const router = useRouter()
  const [recipe, setRecipe] = useState<RecipeDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<RecipeFormTarget | null>(null)
  const [editingClassify, setEditingClassify] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  /** 지금 재생 중인 구간의 단계 인덱스. `-1` 은 아직 어느 단계도 아님(도입부). */
  const [activeStep, setActiveStep] = useState(-1)

  // ── AI 편집 (task-019) ────────────────────────────────────────────────────
  const [aiEdit, setAiEdit] = useState<AiEditState>(initialAiEditState)
  const [aiBusy, setAiBusy] = useState(false)
  /**
   * 적용 **직전 상세**. 되돌리기는 이 한 벌을 그대로 되쓴다(task-014:
   * *"누르기 직전 값 복원만이 값을 잃지 않는다"*).
   *
   * 토스트에 넣지 않는 이유: 토스트는 2.6초 뒤 사라진다 — 되돌릴 길이 **사라지는** 되돌리기
   * 버튼은 함정이다. 그래서 제안이 있던 자리에 **남는 줄**로 둔다.
   */
  const [undoAfterApply, setUndoAfterApply] = useState<RecipeDetailDto | null>(null)
  const aiDeadline = useRef<Deadline | null>(null)
  const lookupDeadline = useRef<Deadline | null>(null)
  const resultRef = useRef<HTMLDivElement | null>(null)
  /** 제안·오류가 **도착했을 때만** 그 자리로 데려간다(체크를 누를 때는 움직이지 않는다). */
  const seenArrival = useRef(0)

  useEffect(
    () => () => {
      aiDeadline.current?.dispose()
      lookupDeadline.current?.dispose()
    },
    [],
  )

  /**
   * 조리 단계를 누르면 **위 플레이어가 그 지점으로 간다**(§7-1(1)).
   * 새 창·새 화면을 열지 않는다 — 레시피를 보면서 그 부분만 확인하는 동작이라
   * 화면을 갈아 끼우면 읽던 자리를 잃는다.
   *
   * 하이라이트를 **누른 즉시** 옮긴다 — `timeupdate` 를 기다리면 재생이 자동재생 정책에
   * 막혔을 때 영영 안 옮겨져 "눌렸는지 모르는 버튼"이 된다(bjj 의 목차도 같은 이유로
   * 클릭 시점에 `activeChapterId` 를 먼저 세운다).
   */
  const seekTo = useCallback((sec: number, index: number) => {
    setActiveStep(index)
    const el = videoRef.current
    if (!el) return
    el.currentTime = sec
    // 재생은 **시도만** 한다 — 브라우저 자동재생 정책으로 거부될 수 있고, 그때도
    // 탐색 자체는 이미 됐으므로 사용자가 재생 버튼만 누르면 된다.
    void el.play().catch(() => {})
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])
  const { message, show } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRecipe(await fetchRecipe(id))
      // 다른 레시피를 받아 오면 구간 하이라이트는 의미가 없다 — 남겨 두면 새 레시피의
      // 엉뚱한 단계가 칠해진 채로 뜬다.
      setActiveStep(-1)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  /**
   * 별점·즐겨찾기는 **전용 경로**(`PUT …/rating`·`PUT …/favorite`)로 보내고, 서버가
   * 돌려준 상세로 다시 그린다. 화면에서 값을 먼저 뒤집어 두면 실패했을 때 되돌릴 곳이
   * 한 군데 더 생긴다.
   */
  async function run(action: () => Promise<RecipeDetailDto>, done: (r: RecipeDetailDto) => string) {
    setBusy(true)
    try {
      const next = await action()
      setRecipe(next)
      show(done(next))
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function goBack() {
    // 딥링크로 바로 들어온 경우 뒤로 갈 곳이 없다 — 그때는 목록으로 보낸다.
    if (typeof window !== 'undefined' && window.history.length > 1) router.back()
    else router.push('/recipes')
  }

  // ── AI 편집 미리보기 (task-019) ───────────────────────────────────────────
  //
  // **원본에서 처음부터** 다시 만든다 — 체크를 끌 때 합계에서 그 재료만 빼는 증분 갱신은
  // 되돌리는 경로를 빠뜨린다([[derived-state-not-incremental]]). 그리고 이 함수는
  // **서버가 저장할 때 부르는 바로 그 함수**다(`applyOperations`) — 화면이 보여준 값과
  // 저장되는 값이 갈라질 수 없다.
  //
  // 연산이 0건일 때도 같은 함수를 지난다(`[]` 적용 = 저장된 레시피 그대로). 렌더 경로를
  // 하나로 두어 "미리보기일 때만 생기는 버그"를 없앤다.
  const editSource = useMemo(() => (recipe === null ? null : editSourceOf(recipe)), [recipe])
  /**
   * 제안 패널이 떠 있는가. **연산 0건이어도 참이다** — 보정으로 전부 사라졌을 때 보여 줄 것이
   * 바로 그 **사라짐 줄**이고, 그걸 숨기면 "조용히 사라지는" 가장 큰 실패가 된다.
   */
  const proposalOpen = aiEdit.view === 'proposal'
  /** 지금 요청이 날아가 있는가 — 보정은 제안을 **띄운 채로** 기다린다(REV-019 Low 7). */
  const aiPending = aiEdit.busy
  /** 아래 세 섹션을 **변경 후**로 그릴지. 바꿀 것이 하나도 없으면 `미리보기` 배지도 뜻이 없다. */
  const previewing = proposalOpen && aiEdit.operations.length > 0
  const applied = useMemo(() => {
    if (editSource === null) return null
    const selected = proposalOpen ? new Set(aiEdit.selected) : EMPTY_SELECTION
    return applyOperations(editSource, proposalOpen ? aiEdit.operations : [], selected, aiEdit.filled)
  }, [editSource, proposalOpen, aiEdit.operations, aiEdit.selected, aiEdit.filled])

  const viewIngredients: EditedIngredient[] = applied?.ingredients ?? []
  const viewSteps: EditedStep[] = applied?.steps ?? []
  const viewServings = applied?.servings ?? recipe?.servings ?? 1

  const ownedCount = viewIngredients.filter((g) => g.owned).length
  const needCount = viewIngredients.length - ownedCount
  /** 눌러서 이동할 수 있는 단계가 하나라도 있는가 — 안내 문구를 띄울지 판단. */
  const seekableSteps = recipe
    ? viewSteps.filter((s) => canSeekStep(s, recipe.hasVideo)).length
    : 0

  /**
   * 네 칸에 그릴 값. **미리보기 중에는 재료에서 다시 계산한 1인분**이다(결정 ③-A:
   * 적용하면 항상 재계산되므로, 미리보기도 그 값을 보여 주는 것이 정직하다).
   *
   * 🔴 단, **셀 수 있는 재료가 하나도 없으면 저장값을 그대로 둔다**(REV-019-01 High 1).
   * 서버의 `applyIngredientNutrition` 이 그 경우 네 칸을 **건드리지 않기 때문**이다 —
   * 여기서 0 을 그리면 `640 → 0` 으로 보이는데 적용하면 640 이 그대로다. 판정은
   * `willRewriteNutrition` **하나**에서만 한다(서버 규칙과 갈라지지 않게).
   */
  const rewritesNutrition = applied !== null && willRewriteNutrition(applied)
  const shownMacros: ShownMacros =
    previewing && applied !== null && rewritesNutrition
      ? applied.nutrition.perServing
      : {
          calories: recipe?.calories ?? null,
          carbG: recipe?.carbG ?? null,
          proteinG: recipe?.proteinG ?? null,
          fatG: recipe?.fatG ?? null,
        }

  /**
   * 전부 먹었을 때의 칼로리. 저장값은 1인분이라 **화면에서 파생**시킨다(등록 시트와 동일).
   *
   * ⚠️ 이 값이 재료 합계의 `total` 과 1kcal 어긋날 수 있다 — 저장된(또는 반올림된) 1인분에
   * 인분을 곱하는 **round-then-multiply 드리프트**다. **task-019 가 만든 것이 아니라 현행
   * 동작이고 이번 범위가 아니다**(Leader 확정 ⑤) — 여기서 고치면 저장값과 화면이 또 갈라진다.
   */
  const totalCalories = recipe
    ? macroTotals(
        { calories: shownMacros.calories, carbG: null, proteinG: null, fatG: null },
        viewServings,
      ).calories
    : null

  /**
   * 제안이 도착하면 그 자리로 데려간다 — 보내고 나서 아무 일도 안 일어난 것처럼 보이면 안 된다.
   *
   * ⚠️ **적용 직후 되돌리기 줄이 화면에 올라오는 것도 이 효과 덕분이다.** 적용하면
   * `closeAiEdit()` 가 `arrivals` 를 **0 으로 리셋**하고(n → 0 = "바뀜"), 그래서 이 효과가 한 번
   * 더 돌아 `resultRef`(이제 되돌리기 줄이 든 자리)로 스크롤한다. 나중에 `arrivals` 를 보존하도록
   * 바꾸면 **되돌리기 줄이 접히는 선 밖에 생긴 채 조용히 안 보이게 된다** — 그때는 적용 경로에서
   * 따로 스크롤을 걸어라.
   */
  useEffect(() => {
    if (aiEdit.arrivals === seenArrival.current) return
    seenArrival.current = aiEdit.arrivals
    resultRef.current?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [aiEdit.arrivals])

  /**
   * 제안·보정 요청. **같은 엔드포인트**이고 보정만 선택 필드 2개가 는다.
   *
   * 취소는 `Deadline.cancel()` 로 흐르고, **시간 초과와 구분한다** — 앞은 조용히 돌아가야
   * 하고 뒤는 이유를 말해야 한다(`nutritionActions.Deadline` 머리말).
   */
  const sendAiEdit = useCallback(
    async (mode: 'first' | 'correct') => {
      if (recipe === null) return
      const text = mode === 'first' ? aiEdit.instruction : aiEdit.correction
      if (!canSend(text, AI_EDIT_INSTRUCTION_MAX)) return
      const previousOperations = aiEdit.operations
      setAiEdit(mode === 'first' ? startAiEdit : startCorrection)

      aiDeadline.current?.dispose()
      const deadline = startDeadline(AI_EDIT_CLIENT_TIMEOUT_MS)
      aiDeadline.current = deadline
      try {
        const dto = await requestAiEdit(
          recipe.id,
          mode === 'first'
            ? { instruction: aiEdit.instruction }
            : { instruction: aiEdit.instruction, correction: text, previousOperations },
          { signal: deadline.signal },
        )
        setAiEdit((s) => (mode === 'first' ? receiveProposal(s, dto) : receiveCorrection(s, dto, text)))
      } catch (e) {
        if (isAbort(e)) {
          if (deadline.timedOut()) {
            setAiEdit((s) =>
              failAiEdit(s, 'AI 응답이 시간 상한을 넘겨 중단됐습니다. 잠시 후 다시 시도해 주세요.', true),
            )
            return
          }
          // 사용자가 누른 취소 — 오류가 아니다. 들고 있던 제안은 그대로 두고 `busy` 를 내린다.
          setAiEdit(cancelAiEdit)
          return
        }
        // 400 은 **다시 시도를 걸지 않는다** — 같은 입력으로 다시 눌러도 안 되는 일이다.
        setAiEdit((s) => failAiEdit(s, errorMessage(e), !isInputError(e)))
      } finally {
        deadline.dispose()
        if (aiDeadline.current === deadline) aiDeadline.current = null
      }
    },
    [recipe, aiEdit.instruction, aiEdit.correction, aiEdit.operations],
  )

  /** 적용 — **기존 PATCH 한 번**(`applyIngredientNutrition: true`). 새 쓰기 경로가 없다. */
  const applyAiEdit = useCallback(async () => {
    if (recipe === null || editSource === null || applied === null) return
    setAiBusy(true)
    const before = recipe
    try {
      const next = await saveAiEdit(recipe.id, { ...editPatchBody(editSource, applied) })
      setRecipe(next)
      // 단계가 바뀌었으니 재생 구간 하이라이트는 의미가 없다(`load` 와 같은 이유).
      setActiveStep(-1)
      setUndoAfterApply(before)
      setAiEdit(closeAiEdit())
      show('레시피를 고쳤습니다 — 영양은 재료에서 다시 계산했습니다')
    } catch (e) {
      // **다시 시도를 걸지 않는다** — 그 버튼은 *보정 재요청*이라 적용 실패와 아무 상관이 없다
      // (걸어 두면 보정칸이 빈 상태에서 눌러도 아무 일이 없는 **죽은 버튼**이 된다).
      // 적용을 다시 하려면 아래 적용 버튼을 그대로 다시 누르면 된다.
      setAiEdit((s) => failAiEdit(s, errorMessage(e), false))
    } finally {
      setAiBusy(false)
    }
  }, [recipe, editSource, applied, show])

  /** 되돌리기 — **누르기 직전 상세**를 그대로 되쓴다. 한 걸음만이다. */
  const revertAiEdit = useCallback(async () => {
    if (undoAfterApply === null) return
    setAiBusy(true)
    try {
      const next = await saveAiEdit(undoAfterApply.id, revertPatchBody(undoAfterApply))
      setRecipe(next)
      setActiveStep(-1)
      setUndoAfterApply(null)
      show('누르기 직전 상태로 되돌렸습니다')
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setAiBusy(false)
    }
  }, [undoAfterApply, show])

  /**
   * 신규 재료의 돋보기(A안) — 기존 `POST /api/nutrition/lookup` 그대로다.
   *
   * 서버가 **동시성 1 직렬 큐**라 한 번에 하나만 돌린다. 화면 상한을 서버(90초)보다 짧게
   * 잡지 않는다(`LOOKUP_TIMEOUT_MS` = 195초 — 재시도까지 최악 180초 + 여유).
   */
  const runLookup = useCallback(async (row: EditedIngredient) => {
    setAiEdit((s) => startLookup(s, row.key, row.name))
    // **취소**한다(`dispose` 만 하면 타이머만 버리고 요청은 상한 없이 남는다 · REV-019 Medium 4).
    lookupDeadline.current?.cancel()
    lookupDeadline.current?.dispose()
    const deadline = startDeadline(LOOKUP_TIMEOUT_MS)
    lookupDeadline.current = deadline
    try {
      const dto = await lookupNutrition(row.name, { signal: deadline.signal })
      // 결과는 **요청한 줄에만** 붙는다 — 그 사이 다른 재료를 누르면 옆 줄에 붙는다.
      setAiEdit((s) => finishLookup(s, row.key, lookupResultFor(row, dto)))
    } catch (e) {
      if (isAbort(e) && !deadline.timedOut()) {
        // 사용자가 취소했거나 다른 줄을 눌러 밀려났다 — 흔적은 새 요청이 이미 세웠다.
        setAiEdit((s) => (s.lookup?.key === row.key ? cancelLookup(s) : s))
        return
      }
      setAiEdit((s) =>
        finishLookup(s, row.key, {
          // 404 는 **오류가 아니라 '못 찾음'** 이고 입력값을 덮어쓰지 않았다(§8-1).
          kind: isNotFound(e) ? 'notfound' : 'failed',
          message: errorMessage(e),
          perUnit: null,
          nutritionSource: null,
          unit: null,
        }),
      )
    } finally {
      deadline.dispose()
      if (lookupDeadline.current === deadline) lookupDeadline.current = null
    }
  }, [])

  const closeAi = useCallback(() => {
    aiDeadline.current?.cancel()
    lookupDeadline.current?.cancel()
    setAiEdit(closeAiEdit())
  }, [])

  /** 본문 안에 그리는 **결과 블록**. 입력창은 따로다(화면 맨 아래에 남는다). */
  const aiResultBlock =
    recipe === null ? null : aiEdit.view === 'loading' ? (
      <AiEditLoading onCancel={() => aiDeadline.current?.cancel()} />
    ) : aiEdit.view === 'nothing' ? (
      <AiEditNothing
        instruction={aiEdit.instruction}
        unresolved={aiEdit.unresolved}
        onClose={closeAi}
        onRewrite={() => setAiEdit(openAiEdit)}
      />
    ) : aiEdit.view === 'error' ? (
      <AiEditError
        message={aiEdit.error ?? ''}
        retryable={aiEdit.retryable}
        onRetry={() => void sendAiEdit('first')}
        onCancel={closeAi}
      />
    ) : proposalOpen && applied !== null && editSource !== null ? (
      <AiEditProposal
        source={editSource}
        operations={aiEdit.operations}
        unresolved={aiEdit.unresolved}
        selected={aiEdit.selected}
        diff={aiEdit.diff}
        applied={applied}
        current={recipe.nutritionSummary}
        storedCalories={recipe.calories}
        instruction={aiEdit.instruction}
        lastCorrection={aiEdit.lastCorrection}
        correctionCount={aiEdit.correctionCount}
        busy={aiBusy || aiPending}
        error={aiEdit.error}
        retryable={aiEdit.retryable}
        onToggle={(fp) => setAiEdit((s) => toggleOperation(clearAiEditError(s), fp))}
        onApply={() => void applyAiEdit()}
        onCancel={closeAi}
        onRetry={() => void sendAiEdit('correct')}
      />
    ) : null

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface pl-1.5 pr-1.5">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">
          {recipe?.title ?? '레시피'}
        </h1>
        {recipe ? (
          <button
            type="button"
            disabled={busy}
            aria-label="즐겨찾기"
            aria-pressed={recipe.favorite}
            onClick={() =>
              void run(
                () => setRecipeFavorite(recipe.id, !recipe.favorite),
                (r) =>
                  r.favorite ? `'${r.title}'을(를) 즐겨찾기에 넣었어요` : '즐겨찾기에서 뺐어요',
              )
            }
            className={`grid h-11 w-11 flex-none place-items-center rounded-full text-xl ${
              recipe.favorite ? 'text-warn' : 'text-ink3'
            }`}
          >
            {recipe.favorite ? '★' : '☆'}
          </button>
        ) : null}
      </header>

      <div className="min-w-0 px-4 pb-10">
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : recipe ? (
          <>
            {/* 영상이 있으면 히어로 자리를 그대로 플레이어가 차지한다 — 썸네일을 눌러
                별도 화면으로 보내면 4:5 히어로가 두 번 그려져 접히는 선이 그만큼 내려간다.
                `preload="metadata"` 라 목록에서 들어오기만 해도 통째로 받지는 않는다. */}
            {recipe.hasVideo ? (
              // eslint-disable-next-line jsx-a11y/media-has-caption -- 사용자가 올린 SNS 영상이라 자막 트랙이 없다
              <video
                ref={videoRef}
                // `?v=updatedAt` 를 빼면 영상·사진을 갈아 끼운 뒤 **한 시간 동안 옛 파일**이
                // 보인다(`serveStoredFile` 의 `max-age=3600`, 계약 735-742행).
                src={recipeVideoUrl(recipe.id, recipe.updatedAt)}
                poster={recipe.hasThumb ? recipeThumbUrl(recipe.id, recipe.updatedAt) : undefined}
                controls
                playsInline
                preload="metadata"
                // 재생 위치를 단계 목록에 대조해 **지금 하는 단계**를 칠한다(피드백 1-5).
                // `timeupdate` 는 초당 네 번쯤 오지만, 값이 그대로면 같은 인덱스를
                // 돌려줘 React 가 리렌더를 건너뛴다 — 목록이 깜빡이지 않는다.
                onTimeUpdate={(e) => {
                  const next = activeStepIndex(viewSteps, e.currentTarget.currentTime)
                  setActiveStep((prev) => (prev === next ? prev : next))
                }}
                className="aspect-[var(--media-ar)] w-full rounded-[14px] bg-black object-contain"
              />
            ) : (
              /* 상세는 앱바에 제목이 이미 떠 있다 — 히어로에 또 얹으면 한 화면에 같은 제목이
                 두 번이다. 사진이 없을 때는 `MediaSurface` 가 `showLabel` 과 무관하게 색면에
                 제목을 그리므로(그게 유일한 단서다) 빈 칸으로 보일 걱정은 없다. */
              <MediaSurface
                id={recipe.id}
                label={recipe.title}
                hasThumb={recipe.hasThumb}
                // 수정 시트에서 사진을 갈아 끼운 직후 이 화면으로 돌아온다 — `v` 가 없으면
                // 한 시간 동안 옛 사진이 보인다(task-014).
                version={recipe.updatedAt}
                showLabel={false}
                radius="rounded-[14px]"
              />
            )}

            {recipe.summary ? (
              <p className="mt-2.5 max-w-full break-keep text-[13px] leading-relaxed text-ink2 [overflow-wrap:anywhere]">
                {recipe.summary}
              </p>
            ) : null}

            {/* 여기부터 순서가 규칙이다 — **영상 → 영양 → 조리 순서 → 재료 → 평점**
                (2026-09-12 실사용 피드백 1-4). 데모 S4 와 Phase 2 구현은 재료·조리순서를
                먼저 뒀지만, 사용자가 실제로 써 보고 이 순서를 요청했으므로 피드백이
                데모를 이긴다. 영상 바로 아래에 있던 **분류 칩 줄**(`한식`·`12분`·`일반`·
                `2인분`·출처 배지)은 요청대로 걷어냈다. */}
            {/* 미리보기 중임을 **본문 맨 위에서** 알린다 — 아래 세 섹션이 저장된 값이
                아니라 "적용하면 이렇게 된다"로 바뀌어 있다. */}
            {previewing ? (
              <div className="mt-2.5 block min-w-0 break-keep rounded-xl bg-accent-soft px-3 py-2 text-[12px] text-accent">
                아래는 <b>적용하면 이렇게 된다</b>는 미리보기입니다 — 아직 저장되지 않았습니다.
                바뀌는 줄만 칠해 두었습니다.
              </div>
            ) : null}

            <Section>
              <SectionHeader
                title={
                  <>
                    영양 (1인분)
                    {previewing && rewritesNutrition ? (
                      <span className="ml-1.5 align-middle">
                        <Badge tone="accent">미리보기</Badge>
                      </span>
                    ) : null}
                  </>
                }
                right={
                  // 두 배지는 뜻이 다르다: `AI가 채운 값` = 아직 안 고친 필드가 있다(§7-1(4)),
                  // `AI 추정` = 수치 자체가 추정값이다. 둘 다일 수 있으므로 겹쳐 띄운다.
                  anyAiFilled(recipe.aiFilled, NUTRITION_FIELDS) || recipe.nutritionEstimated ? (
                    <span className="flex flex-none gap-1">
                      {anyAiFilled(recipe.aiFilled, NUTRITION_FIELDS) ? <AiMark /> : null}
                      {recipe.nutritionEstimated ? <Badge tone="warn">AI 추정</Badge> : null}
                    </span>
                  ) : undefined
                }
              />
              <NutritionCells macros={shownMacros} />

              {/* 🔴 **배치 C-2**(사용자 확정 2026-11-13 ①) — `분류 고치기` 줄에 `말로 고치기`
                  입구를 붙이고, **그 줄을 아래 설명 두 줄 위로 올린다.** 올리지 않으면 412px
                  에서 입구가 706px 에 놓여 접히는 선(≈780 − 상태바·앱바 = 700px) **밖**으로
                  나간다(designer 실측: 706 → 655). 보이지 않는 입구는 아무도 안 쓴다.

                  칩을 **재료·조리순서 섹션 헤더에 붙이지 않은** 이유는 위 `AiMark` 머리말에
                  이미 적혀 있다 — 그 헤더에는 배지가 셋(`AI`·`보유 n`·`부족 n`)이라 360px
                  에서 제목이 `재…` 로 잘린다. 같은 함정을 두 번 밟지 않는다. */}
              <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5">
                {anyAiFilled(recipe.aiFilled, CLASSIFY_FIELDS) ? <AiBadge /> : null}
                <button
                  type="button"
                  onClick={() => setEditingClassify((v) => !v)}
                  aria-expanded={editingClassify}
                  className="relative inline-flex h-[26px] flex-none items-center whitespace-nowrap rounded-[13px] border border-accent bg-surface px-2.5 text-xs font-medium text-accent before:absolute before:-inset-[9px] before:rounded-[18px] before:content-['']"
                >
                  {editingClassify ? '분류 닫기' : '분류 고치기'}
                </button>
                {/* 제안이 열려 있을 때는 입구를 숨긴다 — 입력창이 이미 화면 아래에 남아 있어
                    같은 일을 하는 버튼이 둘이 된다. */}
                {aiEdit.view === 'idle' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUndoAfterApply(null)
                      setAiEdit(openAiEdit)
                    }}
                    className="relative inline-flex h-[26px] flex-none items-center whitespace-nowrap rounded-[13px] bg-accent px-2.5 text-xs font-semibold text-on-accent before:absolute before:-inset-[9px] before:rounded-[18px] before:content-['']"
                  >
                    말로 고치기
                  </button>
                ) : null}
              </div>

              {editingClassify ? (
                <ClassifyEditCard
                  recipe={recipe}
                  onError={show}
                  onClose={() => setEditingClassify(false)}
                  onSaved={(next) => {
                    setRecipe(next)
                    setEditingClassify(false)
                    show('분류를 고쳤습니다 — 추천 조건에 바로 반영됩니다')
                  }}
                />
              ) : null}

              {/* AI 편집 결과는 **본문 인라인**이다(시트가 아니다) — 무엇이 바뀌는지 아래
                  섹션에서 **보면서** 고르는 것이 이 기능의 핵심이라, 시트로 덮으면 그 길이
                  막힌다(designer 실측: 배치 B 는 미리보기가 가려지고 스크롤이 2곳이 된다). */}
              <div ref={resultRef}>
                {aiResultBlock}
                {/* 적용 뒤 **되돌리기**. 제안이 있던 자리에 남는다 — 토스트에 두면 2.6초 뒤
                    사라져 "되돌릴 수 있었는데 사라진" 버튼이 된다(task-014: 누르기 직전 값
                    복원만이 값을 잃지 않는다). */}
                {undoAfterApply !== null && aiEdit.view === 'idle' ? (
                  <div className="mt-2.5 min-w-0 rounded-xl border border-good bg-good-soft px-3 py-2.5 text-[12.5px] text-good">
                    <div className="break-keep">
                      레시피를 고쳤습니다 — 영양은 재료에서 다시 계산했습니다
                    </div>
                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={() => void revertAiEdit()}
                        className="inline-flex min-h-[44px] items-center font-semibold underline disabled:opacity-40"
                      >
                        {undoAfterApply.calories === null
                          ? '되돌리기 (직전엔 비어 있었어요)'
                          : `되돌리기 (직전 ${fmtNum(undoAfterApply.calories)}kcal)`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setUndoAfterApply(null)}
                        className="inline-flex min-h-[44px] items-center font-semibold underline"
                      >
                        닫기
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* 분량은 칩 줄과 함께 사라졌지만(피드백 1-4) **영양을 읽으려면 분량을
                  알아야 한다** — `2인분 레시피의 1인분 640kcal` 과 `1인분 레시피의
                  640kcal` 은 장 볼 양부터 다르다. 그래서 숫자가 의미를 갖는 이 자리에
                  한 줄로 되살린다. 총량 계산 규칙은 등록 시트와 **같은 함수**를 쓴다. */}
              {viewServings > 1 && totalCalories !== null ? (
                <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                  이 레시피는 <b>{viewServings}인분</b> 기준입니다 — 위 값은 1인분이고,
                  전부 먹으면 <b className="tabular-nums">{fmtNum(totalCalories)}kcal</b> 입니다.
                </div>
              ) : null}
              {recipe.nutritionEstimated ? (
                <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                  영양 수치는 <b>추정값</b>입니다. 아래 <b>수정</b>에서 실제 값으로 고칠 수
                  있습니다.
                </div>
              ) : null}

              {aiFilledOf(recipe.aiFilled).length > 0 ? (
                // 무엇이 아직 AI 값인지 한 줄로 알려 준다. 배지만으로는 "어떤 칸"인지 모른다.
                <p className="mt-2 max-w-full text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
                  <b className="text-warn">{aiFilledLabels(recipe.aiFilled).join(' · ')}</b> 는 AI가
                  영상·캡션에서 뽑은 값입니다. 고치면 이 표시가 사라집니다.
                </p>
              ) : null}
            </Section>

            <Section>
              <SectionHeader
                title={
                  <>
                    조리 순서
                    {previewing ? (
                      <span className="ml-1.5 align-middle">
                        <Badge tone="accent">미리보기</Badge>
                      </span>
                    ) : null}
                  </>
                }
                right={anyAiFilled(recipe.aiFilled, ['steps']) ? <AiMark /> : undefined}
              />
              {seekableSteps > 0 ? (
                // 눌러서 이동할 수 있다는 것을 적어 둔다 — 문구 전체가 버튼이 됐지만
                // 겉모습은 여전히 글이라, 안 적으면 아무도 누르지 않는다.
                <div className="mb-1.5 text-[11px] text-ink3">
                  단계를 누르면 영상이 <b>그 구간부터</b> 재생됩니다.
                </div>
              ) : null}
              {viewSteps.length ? (
                <div className="flex flex-col gap-1">
                  {/* 🔴 `key={step.id}` — **`key={i}` 로 되돌리지 마라.** 줄이 움직일 때
                      자리로 DOM 을 재사용하면 글자만 옆칸으로 옮겨 간다(task-020 §0-3).
                      AI 제안은 단계를 **지우고 더해** 순서를 옮기므로 그 경로를 그대로 만든다.
                      **번호(`i+1`)도 반드시 남는다** — 제안의 "2단계"가 어느 줄인지 찾는
                      유일한 수단이다(task-020 §4-2). */}
                  {viewSteps.map((s, i) => {
                    // 영상 구간(§7-1(1)). **없으면 아무것도 그리지 않는다** — 자리표시자를
                    // 두면 직접 입력 레시피가 "영상이 있는데 링크가 깨진 것"처럼 보인다.
                    const atSec = stepAtSec(s)
                    const at = fmtDurationSec(atSec)
                    // 영상이 없으면 구간이 있어도 누를 수 없다(웹페이지 등록 등) — 눌러도
                    // 아무 일이 없는 버튼은 고장으로 읽힌다.
                    const seekable = canSeekStep(s, recipe.hasVideo)
                    const active = seekable && activeStep === i
                    const body = (
                      <>
                        <span
                          className={`w-5 flex-none text-center text-[15px] tabular-nums ${
                            active ? 'font-semibold text-accent' : 'text-ink3'
                          }`}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1 break-keep text-left leading-relaxed [overflow-wrap:anywhere]">
                          {/* 바뀐 줄에 **글자 표식**을 붙인다 — 색만으로 알리지 않는다. */}
                          {s.duplicate ? (
                            <span className="mr-1.5 align-middle">
                              <Badge tone="bad">중복</Badge>
                            </span>
                          ) : s.changed ? (
                            <span className="mr-1.5 align-middle">
                              <Badge tone="accent">바뀜</Badge>
                            </span>
                          ) : null}
                          {s.text}
                          {at ? (
                            <span
                              className={`ml-1.5 inline-flex h-[18px] items-center rounded bg-surface2 px-1.5 align-middle text-[11px] tabular-nums ${
                                seekable ? 'font-medium text-accent' : 'text-ink3'
                              }`}
                            >
                              {seekable ? `▶ ${at}` : at}
                            </span>
                          ) : (
                            // 새 단계는 구간이 **없다**(AI 가 만들지 않는다). 미리보기에서만
                            // 그 사실을 적어 준다 — 평소에는 빈 칸을 말하지 않는다.
                            previewing && s.isNew ? (
                              <span className="ml-1.5 text-[11px] text-ink3">구간 없음</span>
                            ) : null
                          )}
                        </div>
                      </>
                    )
                    // 예전에는 이 `▶ mm:ss` 배지만 눌렸다. 18px 짜리 과녁이라 사용자는
                    // "안 눌린다"고 느꼈다 — 이제 **줄 전체**가 버튼이다(피드백 1-5).
                    return seekable ? (
                      <button
                        key={s.id}
                        type="button"
                        // `atSec` 은 `canSeekStep` 이 이미 걸러 준 값이다 — 그래도
                        // 캐스팅 대신 여기서 한 번 더 본다(계약이 바뀌어도 안 터지게).
                        onClick={() => {
                          if (atSec !== null) seekTo(atSec, i)
                        }}
                        aria-current={active ? 'true' : undefined}
                        aria-label={`${i + 1}단계 ${at} 구간 재생`}
                        className={`flex min-h-[44px] w-full min-w-0 items-start gap-2.5 rounded-lg px-1.5 py-2 text-left ${
                          active ? 'bg-accent-soft' : s.duplicate ? 'bg-bad-soft' : s.changed ? 'bg-accent-soft' : ''
                        }`}
                      >
                        {body}
                      </button>
                    ) : (
                      <div
                        key={s.id}
                        className={`flex min-w-0 items-start gap-2.5 rounded-lg px-1.5 py-2 ${
                          s.duplicate ? 'bg-bad-soft' : s.changed ? 'bg-accent-soft' : ''
                        }`}
                      >
                        {body}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <EmptyBlock>조리 순서가 없습니다</EmptyBlock>
              )}
            </Section>

            <Section>
              <SectionHeader
                title={
                  <>
                    재료 <span className="font-normal text-ink3">{viewIngredients.length}</span>
                    {previewing ? (
                      <span className="ml-1.5 align-middle">
                        <Badge tone="accent">미리보기</Badge>
                      </span>
                    ) : null}
                  </>
                }
                right={
                  viewIngredients.length ? (
                    <span className="flex flex-none gap-1">
                      {anyAiFilled(recipe.aiFilled, ['ingredients']) ? <AiMark /> : null}
                      <Badge tone="good">보유 {ownedCount}</Badge>
                      {needCount > 0 ? <Badge tone="bad">부족 {needCount}</Badge> : null}
                    </span>
                  ) : undefined
                }
              />
              {viewIngredients.length ? (
                <Card className="px-3.5 py-0.5">
                  <div className="flex flex-col">
                    {viewIngredients.map((g) => (
                      <div
                        key={g.key}
                        className={`flex min-h-[52px] items-center gap-3 border-b border-line py-2 last:border-b-0 ${
                          g.changed ? 'rounded-lg bg-accent-soft px-1.5' : ''
                        }`}
                      >
                        {/* 바뀐 줄에 **글자 표식** — 색만으로 알리지 않는다. */}
                        {g.changed ? (
                          <span className="flex-none">
                            <Badge tone="accent">바뀜</Badge>
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {g.name}
                            {g.optional ? <span className="text-xs text-ink3"> (선택)</span> : null}
                          </span>
                          {/* `note` 는 AI 가 **어림값임을 알리는 유일한 통로**다(피드백 1-3).
                              "정확한 단위는 모르지만 일단 적어 달라"는 요구라, 적힌 값이
                              어림인지 영상에 나온 값인지 구분되지 않으면 사용자가 그대로 믿는다.
                              이름이 길면 잘리므로 줄을 나눠 둔다. */}
                          {g.note ? (
                            <span className="block truncate text-[11.5px] text-ink3">{g.note}</span>
                          ) : null}
                          {/* 새 재료의 **영양 미정** — 합계에서 빠진다는 사실을 그 줄에서 말한다(A안). */}
                          {previewing && g.isNew && g.perUnit === null ? (
                            <span className="block text-[11px] text-warn">영양 미정</span>
                          ) : null}
                        </span>
                        {g.amount == null && !g.unit ? null : (
                          <span className="flex-none whitespace-nowrap text-xs tabular-nums text-ink2">
                            {g.amount == null ? '' : fmtAmount(g.amount)}
                            {g.unit ?? ''}
                          </span>
                        )}
                        {/* 돋보기는 **단위가 있는 새 줄**에만 붙인다 — 단위가 없으면 1단위당
                            값을 곱할 데가 없어 찾아와도 넣을 수 없다(`소금 약간` 류). */}
                        {previewing && g.isNew && g.perUnit === null && g.unit ? (
                          <button
                            type="button"
                            disabled={aiEdit.lookup?.state === 'searching' || aiPending}
                            onClick={() => void runLookup(g)}
                            aria-label={`${g.name} 영양정보 검색`}
                            className="grid h-11 w-9 flex-none place-items-center rounded-lg text-ink2 disabled:opacity-40"
                          >
                            ⌕
                          </button>
                        ) : null}
                        <Badge tone={g.owned ? 'good' : 'bad'}>{g.owned ? '보유' : '부족'}</Badge>
                      </div>
                    ))}
                  </div>
                </Card>
              ) : (
                <EmptyBlock>등록된 재료가 없습니다</EmptyBlock>
              )}
              {/* 돋보기 결과 — 찾는 중·찾음·단위 불일치·못 찾음·쓸 수 없음 전부 말한다.
                  **조용히 끝나지 않는다**(§8-1: 출처를 반드시 보여 주고, 못 찾으면 기존 값을
                  덮어쓰지 않는다). */}
              {previewing && aiEdit.lookup !== null ? (
                <AiEditLookupNote
                  lookup={aiEdit.lookup}
                  unit={viewIngredients.find((g) => g.key === aiEdit.lookup?.key)?.unit ?? null}
                  onCancel={() => lookupDeadline.current?.cancel()}
                />
              ) : null}
              {/* 재료 총액(Phase 4) — 값은 `GET /api/recipes/:id/cost` 가 준 것을 그대로
                  쓴다. 화면이 재고 단가를 다시 곱하면 단위 환산 규칙이 두 곳에 생긴다.
                  **미리보기 중에는 그리지 않는다** — 그 값은 서버가 **저장된** 재료로 계산한
                  것이라, 미리보기 재료 옆에 두면 두 숫자가 서로 다른 레시피를 말하게 된다. */}
              {!previewing && recipe.ingredients.length ? (
                <RecipeCostCard recipeId={recipe.id} />
              ) : null}
              <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                보유·부족은 냉장고 재고와 이름을 맞춰 <b>그때그때</b> 계산합니다. 재료 총액은
                재고에 적어 둔 <b>단가</b>에서 나오므로, 값을 모르거나 단위 계열이 다른
                재료는 빠집니다 — 그래서 <b>부분값</b>으로 보일 수 있습니다.
              </div>
            </Section>

            <Section>
              <SectionHeader
                title="내 평가"
                right={
                  <span className="flex-none text-[11px] text-ink3">
                    {recipe.rating ? `${recipe.rating.toFixed(1)}점` : '아직 평가 전'}
                  </span>
                }
              />
              <Card>
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <RateStars
                    value={recipe.rating}
                    disabled={busy}
                    onChange={(v) =>
                      void run(
                        () => setRecipeRating(recipe.id, v),
                        () => `${v.toFixed(1)}점으로 평가했어요`,
                      )
                    }
                  />
                  {/* `지우기` 버튼은 사용자 요청으로 뺐다(2026-09-12 피드백 2차). 별점은
                      덮어쓰면 그만이라 지울 일이 드문데, 버튼이 별 바로 옆이라 오탭 자리였다.
                      **서버의 `rating: null`(평가 없음) 경로는 그대로 둔다** — 달력의 평가
                      시트가 같은 경로를 쓰고, 계약(`RecipeRatingInput`)도 null 을 '지우기'로
                      정의한다. 화면에서 입구만 없앤 것이다. */}
                </div>
                <div className="mt-2 text-[11px] text-ink3">
                  별 반쪽은 0.5점입니다. 다음에 또 만들지 판단하는 기준이 되고, 목록 타일
                  크기·정렬도 이 점수에서 다시 그려집니다.
                </div>
              </Card>
            </Section>

            <BtnRow>
              <Btn onClick={() => setSheet({ kind: 'edit', recipe })} disabled={busy}>
                수정
              </Btn>
              <ConfirmButton
                label="삭제"
                confirmLabel="정말 지울까요?"
                disabled={busy}
                resetKey={recipe.id}
                onArm={() => show('한 번 더 누르면 지워집니다')}
                onConfirm={() => {
                  setBusy(true)
                  void deleteRecipe(recipe.id)
                    .then(() => router.replace('/recipes'))
                    .catch((e) => {
                      show(errorMessage(e))
                      setBusy(false)
                    })
                }}
                className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
              />
            </BtnRow>

            <Section>
              {/* 장보기(Phase 4) — 부족한 재료만 담는 판정은 **서버가 한다**. 화면이
                  `owned` 를 보고 골라 보내면 보내는 사이 재고가 바뀌었을 때 이미 산 것이
                  또 담긴다. */}
              <CreateShoppingListButton recipeId={recipe.id} onError={show} />

              {/* 달력에 추가(Phase 5, §7-4-5 ⑤) — `카드 → 레시피 등록 → 달력` 의 마지막 칸.
                  **계획만 만든다**(먹은 기록이 아니다). 장보기 버튼과 같은 폭·높이로 둔다 —
                  둘 다 "이 레시피로 다음에 무엇을 할까"에 대한 답이라 나란히 서야 한다. */}
              <div className="mt-3">
                <Btn variant="ghost" onClick={() => setCalendarOpen(true)} className="w-full">
                  달력에 추가
                </Btn>
              </div>

              {/* 공유(Phase 7, §7-1(6)) — 데모 582행은 `장보기 / 달력에 추가 / 공유` 3칸
                  한 줄이지만, 위 두 버튼이 각각 전폭이므로 **같은 형태로 세 번째 줄**에 둔다.
                  앱바 우측에는 넣지 않는다 — 지금 앱바는 `← / 제목 / ☆` 3칸이고 아이콘을
                  하나 더 넣으면 360px 에서 제목 폭이 줄어든다(Phase 2 에서 긴 제목이 실제로
                  문제가 됐던 자리다). */}
              <div className="mt-3">
                <Btn
                  variant="ghost"
                  onClick={() => router.push(`/recipes/${recipe.id}/share`)}
                  className="w-full"
                >
                  공유
                </Btn>
              </div>
            </Section>

            {/* 🔴 **입력창은 제안이 떠 있는 동안에도 남는다**(2026-10-31 사용자 요청).
                화면 맨 아래에 `sticky` 로 두어 스크롤해도 늘 손에 닿는다 — 본문 스크롤 영역
                안에 있으므로 **화면당 세로 스크롤 1곳** 규칙도 지킨다(시트로 올리면 미리보기가
                가려지고 스크롤이 2곳이 된다 — designer 실측 배치 B). */}
            {aiEdit.view !== 'idle' && aiEdit.view !== 'nothing' ? (
              <AiEditComposer
                mode={proposalOpen ? 'correct' : 'first'}
                value={proposalOpen ? aiEdit.correction : aiEdit.instruction}
                max={AI_EDIT_INSTRUCTION_MAX}
                busy={aiPending || aiBusy}
                correctionCount={aiEdit.correctionCount}
                canUndo={aiEdit.prev !== null}
                onChange={(v) =>
                  setAiEdit((s) => (proposalOpen ? setCorrection(s, v) : setInstruction(s, v)))
                }
                onSubmit={() => void sendAiEdit(proposalOpen ? 'correct' : 'first')}
                onCancel={closeAi}
                onUndo={() => setAiEdit(undoCorrection)}
              />
            ) : null}
          </>
        ) : null}
      </div>

      <RecipeFormSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSaved={(next, msg) => {
          setSheet(null)
          setRecipe(next)
          show(msg)
        }}
        // 시트 안의 영양 검색·미디어 업로드가 말할 자리(task-014).
        onToast={show}
        // **수정 모드의 사진·영상은 저장을 기다리지 않고 이미 서버에 반영됐다.** 시트를
        // 그냥 닫아도 상세가 옛 사진을 보여주지 않도록 응답 레시피로 바로 갈아끼운다.
        onMediaChanged={setRecipe}
      />
      {calendarOpen && recipe ? (
        <AddToCalendarSheet
          recipe={recipe}
          onClose={() => setCalendarOpen(false)}
          onSaved={(msg) => {
            setCalendarOpen(false)
            show(msg)
          }}
        />
      ) : null}
      <Toast message={message} />
    </>
  )
}

/** `0.25` 는 그대로, `1.0` 은 `1` 로 — 재료 수량은 정수가 훨씬 많다. */
function fmtAmount(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}
