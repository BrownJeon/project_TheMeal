'use client'

/**
 * AI 편집 화면의 **상태와 전이** — 순수 함수만 둔다(task-019).
 *
 * 컴포넌트에서 갈라낸 이유는 선례(`stepOrder.ts` ↔ `StepRows.tsx`)와 같고, 여기에 하나가
 * 더 있다: 이 기능의 **가장 큰 실패는 "조용히 사라지는 것"** 이다(데모 §10-5). 보정 뒤
 * 체크가 보존되는지, 사라진 연산이 목록에 남는지, `보정 전으로` 가 한 걸음만 되돌리는지는
 * 전부 **전이 규칙**이고, 그것이 JSX 안에 인라인으로 있으면 회귀를 잡을 방법이 없다.
 *
 * ## 들고 있는 것은 **두 벌뿐**이다
 *
 * `operations`(지금 제안)와 `prev`(복원용 직전 한 벌). 대화 이력은 쌓지 않는다 —
 * 멀티턴이 아니다(설계안 §9 범위 경계). 보정을 또 하면 **그 직전 제안**이 `prev` 가 되고,
 * 복원하면 `prev` 를 비운다 — 두 걸음 되돌릴 수 있는 척하지 않는다.
 *
 * ## 체크는 **지문으로** 옮긴다
 *
 * 인덱스나 서버 번호로 옮기면 한 건만 사라져도 전부 어긋난다(`carryOverSelection`).
 *
 * 이 파일은 브라우저에서 돈다 — React 를 import 하지 않는다.
 */
import type { Macros, NutritionLookupDto, RecipeAiEditDto } from '@/types/api'
import {
  allFingerprints,
  carryOverSelection,
  diffOperations,
  type AiEditFilled,
  type EditedIngredient,
  type OperationDiff,
  type RecipeEditOperation,
  type RecipeEditUnresolved,
} from '@/lib/recipes/aiEdit'
import { DEFAULT_INGREDIENT_UNIT } from '@/lib/recipes/taxonomy'
import { applyLookup, type IngredientRow } from './ingredientNutrition'
import { fromNum } from './numText'

/**
 * - `idle`     — 입구 칩만 보인다
 * - `compose`  — 입력창이 열렸다(아직 안 보냈다)
 * - `loading`  — 보냈다
 * - `proposal` — 제안이 떠 있다(입력창은 **보정용으로 남는다**)
 * - `nothing`  — 바꿀 것을 찾지 못했다(적용 버튼을 숨기고 **다시 쓰게** 한다)
 * - `error`    — 400 / 422 / 503
 */
export type AiEditView = 'idle' | 'compose' | 'loading' | 'proposal' | 'nothing' | 'error'

export interface AiEditLookupResult {
  kind: 'found' | 'mismatch' | 'notfound' | 'failed'
  /** `found` 가 아니면 사용자에게 그대로 띄울 한국어 한 줄. */
  message: string
  perUnit: Macros | null
  nutritionSource: string | null
  /** `perUnit` 이 **어느 단위 1개당** 값인가 — 그 단위가 바뀌면 값을 못 쓴다(Medium 3). */
  unit: string | null
}

export interface AiEditLookup {
  /** 대상 재료의 `EditedIngredient.key`(= 그 `ingredient.add` 연산의 지문). */
  key: string
  name: string
  state: 'searching' | 'done'
  result: AiEditLookupResult | null
}

/** 복원용 직전 한 벌. **보정 전으로 1단계**만 되돌린다. */
export interface AiEditSnapshot {
  operations: RecipeEditOperation[]
  unresolved: RecipeEditUnresolved[]
  selected: string[]
  diff: OperationDiff | null
  correctionCount: number
  lastCorrection: string
}

export interface AiEditState {
  view: AiEditView
  /** 첫 지시문. **보정 중에도 지우지 않는다** — "내가 뭐라고 말했더라"를 확인할 수 있어야 한다. */
  instruction: string
  /** 보정 입력. 첫 지시문과 **같은 칸을 돌려쓰지 않는다**(위와 같은 이유). */
  correction: string
  error: string | null
  /** 다시 시도 버튼을 걸지. 400 은 걸지 않는다 — 같은 입력으로 다시 눌러도 안 되는 일이다. */
  retryable: boolean
  operations: RecipeEditOperation[]
  unresolved: RecipeEditUnresolved[]
  /** 켜 둔 연산 **지문** 집합. */
  selected: string[]
  diff: OperationDiff | null
  prev: AiEditSnapshot | null
  correctionCount: number
  lastCorrection: string
  /**
   * 요청이 날아가 있는가. **`view` 와 따로 두는 것이 중요하다**(REV-019-01 Low 7) — 보정은
   * 제안을 **띄운 채로** 기다려야 한다. `view` 를 `loading` 으로 바꾸면 20초 동안 미리보기가
   * 사라지고 입력창이 첫 지시문 모드로 돌아가, 사용자가 방금 무엇을 보정했는지 잃는다.
   * (데모도 보정 중에 `proposal` 을 유지하고 버튼만 `고치는 중…` 으로 바꾼다.)
   */
  busy: boolean
  /** 돋보기로 채운 신규 재료 — 키는 그 연산의 지문. */
  filled: AiEditFilled
  lookup: AiEditLookup | null
  /**
   * **제안·오류가 도착한 횟수.** 이 값이 바뀔 때만 화면이 그 자리로 스크롤한다 —
   * 체크를 누를 때마다 맨 위로 튀면 목록을 읽을 수 없다(데모 §10-3).
   */
  arrivals: number
}

export function initialAiEditState(): AiEditState {
  return {
    view: 'idle',
    instruction: '',
    correction: '',
    error: null,
    retryable: false,
    operations: [],
    unresolved: [],
    selected: [],
    diff: null,
    prev: null,
    correctionCount: 0,
    lastCorrection: '',
    busy: false,
    filled: {},
    lookup: null,
    arrivals: 0,
  }
}

/** 입구 칩 → 입력창. 지시문은 **지우지 않는다**(닫았다 다시 열면 그대로 이어 쓴다). */
export function openAiEdit(state: AiEditState): AiEditState {
  return { ...state, view: 'compose', error: null }
}

/** 취소·닫기 — 들고 있던 제안까지 전부 버린다. */
export function closeAiEdit(): AiEditState {
  return initialAiEditState()
}

export function setInstruction(state: AiEditState, instruction: string): AiEditState {
  return { ...state, instruction }
}

export function setCorrection(state: AiEditState, correction: string): AiEditState {
  return { ...state, correction }
}

/** 보내기 — 첫 제안을 요청한다. 직전 제안·보정 이력은 **여기서 버린다.** */
export function startAiEdit(state: AiEditState): AiEditState {
  return {
    ...state,
    view: 'loading',
    busy: true,
    error: null,
    retryable: false,
    operations: [],
    unresolved: [],
    selected: [],
    diff: null,
    prev: null,
    correctionCount: 0,
    lastCorrection: '',
    correction: '',
    filled: {},
    lookup: null,
  }
}

/**
 * 보정 보내기 — **`view` 를 바꾸지 않는다.** 제안·미리보기를 띄운 채로 기다리고 입력창
 * 버튼만 `고치는 중…` 이 된다(위 `busy` 머리말 · REV-019-01 Low 7).
 */
export function startCorrection(state: AiEditState): AiEditState {
  return { ...state, busy: true, error: null, retryable: false }
}

/**
 * 첫 제안 도착. **전부 켜진 상태**로 시작한다 — 사용자가 끄는 쪽이 켜는 쪽보다 적다.
 *
 * 연산이 0건이면 `nothing` 이다. 그때는 적용 버튼을 숨기고 `unresolved` 만 보여 준다 —
 * "바꿀 것을 찾지 못했습니다" 로 끝내지 않고 **다시 쓰게** 한다(데모 §10-5).
 */
export function receiveProposal(state: AiEditState, dto: RecipeAiEditDto): AiEditState {
  return {
    ...state,
    view: dto.operations.length === 0 ? 'nothing' : 'proposal',
    error: null,
    retryable: false,
    busy: false,
    operations: dto.operations,
    unresolved: dto.unresolved,
    selected: allFingerprints(dto.operations),
    diff: null,
    prev: null,
    correctionCount: 0,
    lastCorrection: '',
    correction: '',
    filled: {},
    lookup: null,
    arrivals: state.arrivals + 1,
  }
}

/**
 * 보정 결과 도착.
 *
 * 세 가지가 **동시에** 일어난다:
 *  ① 직전 한 벌을 `prev` 에 넣는다(`보정 전으로` 한 걸음).
 *  ② 지문으로 대조해 `유지/바뀜/새로 생김/사라짐` 을 만든다 — **LLM 의 표류를 숨기지 않는
 *     것**이 이 설계의 핵심이다.
 *  ③ 켜 둔 체크를 지문으로 옮긴다. 꺼 둔 것은 **꺼진 채로** 돌아온다(거부가 지워지면 안 된다).
 *
 * 연산이 0건으로 돌아와도 `proposal` 을 유지한다 — 그때 보여 줄 것이 **사라짐 줄**이고,
 * 그것을 숨기면 "조용히 사라지는" 가장 큰 실패가 된다.
 */
export function receiveCorrection(
  state: AiEditState,
  dto: RecipeAiEditDto,
  correctionText: string,
): AiEditState {
  const prev: AiEditSnapshot = {
    operations: state.operations,
    unresolved: state.unresolved,
    selected: state.selected,
    diff: state.diff,
    correctionCount: state.correctionCount,
    lastCorrection: state.lastCorrection,
  }
  return {
    ...state,
    view: 'proposal',
    error: null,
    retryable: false,
    busy: false,
    operations: dto.operations,
    unresolved: dto.unresolved,
    selected: carryOverSelection(prev.operations, dto.operations, prev.selected),
    diff: diffOperations(prev.operations, dto.operations),
    prev,
    correctionCount: state.correctionCount + 1,
    lastCorrection: correctionText,
    correction: '',
    // 돋보기 결과는 **연산 지문에 매달려 있다.** 지문이 그대로면 그 값은 여전히 그 재료의
    // 값이고, 사라진 연산의 것은 `applyOperations` 가 쓰지 않는다 — 그래서 버리지 않는다.
    filled: state.filled,
    lookup: null,
    arrivals: state.arrivals + 1,
  }
}

/** `보정 전으로` — **한 걸음만**. 복원하면 `prev` 를 비운다. */
export function undoCorrection(state: AiEditState): AiEditState {
  if (state.prev === null) return state
  const { prev } = state
  return {
    ...state,
    view: 'proposal',
    error: null,
    retryable: false,
    busy: false,
    operations: prev.operations,
    unresolved: prev.unresolved,
    selected: prev.selected,
    diff: prev.diff,
    correctionCount: prev.correctionCount,
    lastCorrection: prev.lastCorrection,
    prev: null,
    correction: '',
    lookup: null,
    arrivals: state.arrivals + 1,
  }
}

/**
 * 사용자가 누른 **취소**. 오류가 아니므로 문구를 띄우지 않고, 들고 있던 제안은 그대로 둔다.
 *
 * 🔴 `busy` 를 **반드시 내린다** — 안 내리면 입력창의 `보내기`·`이대로 고치기` 가 영원히
 * 꺼진 채 남아, 취소한 사용자가 **다시 보낼 수 없는 화면**에 갇힌다.
 */
export function cancelAiEdit(state: AiEditState): AiEditState {
  return {
    ...state,
    busy: false,
    view: state.operations.length > 0 ? 'proposal' : 'compose',
  }
}

/**
 * 실패. **제안이 떠 있었으면 그대로 둔다** — 보정이 실패했다고 앞서 받은 제안을 버리면
 * 사용자는 맞았던 것까지 잃는다.
 */
export function failAiEdit(state: AiEditState, message: string, retryable: boolean): AiEditState {
  const base = { ...state, busy: false, error: message, retryable, arrivals: state.arrivals + 1 }
  return state.operations.length > 0
    ? { ...base, view: 'proposal' as const }
    : { ...base, view: 'error' as const }
}

/** 오류 줄만 지운다(제안은 그대로). */
export function clearAiEditError(state: AiEditState): AiEditState {
  return state.error === null ? state : { ...state, error: null }
}

/** 연산 하나 켜고 끄기. **스크롤은 움직이지 않는다**(`arrivals` 를 올리지 않는다). */
export function toggleOperation(state: AiEditState, fingerprint: string): AiEditState {
  const on = state.selected.includes(fingerprint)
  return {
    ...state,
    selected: on
      ? state.selected.filter((k) => k !== fingerprint)
      : [...state.selected, fingerprint],
  }
}

// ── 돋보기 (A안 — 신규 재료의 영양) ──────────────────────────────────────────

export function startLookup(state: AiEditState, key: string, name: string): AiEditState {
  return { ...state, lookup: { key, name, state: 'searching', result: null } }
}

export function cancelLookup(state: AiEditState): AiEditState {
  return { ...state, lookup: null }
}

/**
 * 검색 결과를 줄에 적용한다. **단위가 안 맞으면 값을 넣지 않고 그 사실을 말한다** —
 * `100g` 기준 값을 `큰술` 수량에 곱하면 거짓이 저장된다(task-016 의 그 자리).
 *
 * 기존 재료 줄의 돋보기와 **같은 함수**(`applyLookup`)를 지난다 — 환산 규칙과 안내 문구가
 * 두 곳에 생기면 한쪽만 고쳐졌을 때 알 방법이 없다.
 */
export function lookupResultFor(row: EditedIngredient, dto: NutritionLookupDto): AiEditLookupResult {
  const probe: IngredientRow = {
    id: row.key,
    name: row.name,
    amount: fromNum(row.amount),
    unit: row.unit ?? DEFAULT_INGREDIENT_UNIT,
    perUnit: null,
    nutritionSource: null,
    nutritionName: null,
    cached: false,
  }
  const res = applyLookup(probe, dto)
  if ('mismatch' in res) {
    return { kind: 'mismatch', message: res.mismatch, perUnit: null, nutritionSource: null, unit: null }
  }
  return {
    kind: 'found',
    message: `'${row.name}' 영양정보를 채웠습니다`,
    perUnit: res.row.perUnit,
    nutritionSource: res.row.nutritionSource,
    // 환산해 넣은 기준 단위 = 그 줄의 단위다(`applyLookup` 이 그 단위로 맞춰 준다).
    unit: probe.unit,
  }
}

/**
 * 검색 결과를 받아 적는다. **요청한 줄(`key`)이 아직 기다리는 중일 때만** 적용한다
 * (REV-019-01 Medium 4).
 *
 * 30초짜리 검색이 도는 사이 사용자가 보정을 보내고 **다른 재료**의 돋보기를 누를 수 있다.
 * 그때 먼저 떠난 응답이 지금 기다리는 줄에 붙으면 **엉뚱한 재료의 영양이 저장된다** —
 * `IngredientRow.id` 머리말이 적어 둔 "결과가 옆 줄에 붙는다" 와 같은 함정이다.
 */
export function finishLookup(
  state: AiEditState,
  key: string,
  result: AiEditLookupResult,
): AiEditState {
  const lookup = state.lookup
  if (lookup === null || lookup.key !== key) return state
  const next: AiEditState = {
    ...state,
    lookup: { ...lookup, state: 'done', result },
  }
  if (result.kind !== 'found' || result.perUnit === null) return next
  return {
    ...next,
    filled: {
      ...state.filled,
      // 단위를 **함께** 적어 둔다 — 보정으로 단위만 바뀌면 이 값을 쓰지 않는다(Medium 3).
      [key]: {
        perUnit: result.perUnit,
        nutritionSource: result.nutritionSource,
        unit: result.unit,
      },
    },
  }
}

/** 지금 입력창에 뭔가 보낼 수 있는 상태인가. 상한 초과는 **보내기를 막고 글자 수로 말한다.** */
export function canSend(text: string, max: number): boolean {
  const trimmed = text.trim()
  return trimmed.length > 0 && text.length <= max
}

/** 제안이 열려 있는가 — 입구 칩을 숨기고 입력창을 띄울지 판단. */
export function isAiEditOpen(view: AiEditView): boolean {
  return view !== 'idle'
}
