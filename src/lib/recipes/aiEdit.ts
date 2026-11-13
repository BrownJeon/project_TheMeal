/**
 * AI 편집 — 자연어 지시가 만든 **변경 연산**을 레시피에 적용하는 순수 함수(task-019 ·
 * 승인 데모 `docs/demo/task-019-recipe-ai-edit-v2.html`).
 *
 * ## 이 파일은 **순수 함수만** 둔다
 *
 * prisma·node 내장 모듈을 import 하지 않는다 — `nutrition.ts` 와 같은 규약이고 이유도 같다.
 * 제안 화면이 체크를 끄고 켤 때마다 **화면이** 결과를 다시 그리는데, 적용하는 순간 **서버가**
 * 같은 결과를 저장해야 한다. 그 산술이 두 곳에 따로 구현되면 **화면이 보여준 값과 저장된
 * 값이 갈라지고**, 저장된 뒤에는 되돌릴 근거가 없다. 양쪽이 같은 함수를 부르는 것이
 * 유일한 방어다.
 *
 * ## LLM 은 영양을 계산하지 않는다
 *
 * 연산에는 칼로리·탄단지 칸이 **없다**(`RECIPE_EDIT_SCHEMA` 도 마찬가지다). 영양은 바뀐
 * 재료 목록에 `summarizeIngredientNutrition` 을 다시 돌려 얻는다. `perUnit`·
 * `nutritionSource` 칸이 연산에 있는 것은 **서버가 냉장고·캐시에서 물려받아 채운 값**을
 * 실어 보내기 위한 자리이고(A안 — 즉시 제안 + `영양 미정` 배지), AI 가 적는 칸이 아니다.
 *
 * ## 증분 갱신 금지 — 늘 **원본에서 처음부터** 다시 만든다
 *
 * `applyOperations` 는 매번 저장된 레시피에서 시작한다. 체크를 끌 때 합계에서 그 재료만
 * 빼는 식의 증분 갱신은 **되돌리는 경로를 빠뜨린다**([[derived-state-not-incremental]]).
 *
 * ## 지문(`fingerprint`)에 **값을 넣지 않는다**
 *
 * 보정 뒤 같은 연산인지 판정하는 키는 `kind + target` 뿐이다(Leader 확정 2026-10-31).
 * 값을 넣으면 ① 값이 바뀔 때 지문도 바뀌어 `바뀜` 배지가 **영영 뜰 수 없고**(1건 고쳤는데
 * `사라짐 + 새로 생김` 2건으로 보인다) ② **사용자가 일부러 끈 연산이 값만 달라져 돌아올 때
 * 켜진 채로 되살아난다** — 거부가 지워지는 쪽이 더 나쁘다. 값 비교는 `operationBody` 가
 * 따로 하고, 그 결과가 `바뀜` 이다.
 */
import type {
  Difficulty,
  Macros,
  RecipeDetailDto,
  RecipeEditGroup,
  RecipeEditKind,
  RecipeEditOperationDto,
  RecipeEditScalarField,
  RecipeEditUnresolvedDto,
  RecipeIngredientDto,
  RecipeIngredientInput,
  RecipeNutritionSummaryDto,
  RecipeStepDto,
} from '@/types/api'
import { convertPerUnit } from '@/lib/inventory/nutrition'
import { summarizeIngredientNutrition } from '@/lib/recipes/nutrition'
import { normalizeIngredientName, INGREDIENT_NAME_MAX } from '@/lib/recipes/normalize'
import { CUISINES, DEFAULT_INGREDIENT_UNIT, DIFFICULTY_VALUES } from '@/lib/recipes/taxonomy'

// ── 계약 상한 ────────────────────────────────────────────────────────────────
//
// 아래 값들은 `lib/recipes/dto.ts` 의 같은 이름 상수와 **같은 값**이어야 한다. 그쪽을
// 직접 import 하지 않는 이유는 `dto.ts` → `match.ts` → `@/lib/db`(prisma) 라서 이 모듈이
// 화면에서 못 쓰게 되기 때문이다. 이 모듈이 더 느슨하면 AI 가 만든 연산이 저장 단계에서
// 400 으로 떨어지므로 **항상 dto 쪽과 같거나 더 엄격하게** 둔다.
/** `dto.TITLE_MAX` */
export const AI_EDIT_TITLE_MAX = 200
/** `dto.SUMMARY_MAX` 보다 좁다 — 요약을 한 번에 길게 바꿔 달라는 지시는 이 기능의 목적이 아니다. */
export const AI_EDIT_SUMMARY_MAX = 500
/** `dto.STEP_TEXT_MAX` */
export const AI_EDIT_STEP_TEXT_MAX = 500
/** `dto.STEPS_MAX_COUNT` */
export const AI_EDIT_STEPS_MAX = 50
/** `dto.INGREDIENTS_MAX_COUNT` */
export const AI_EDIT_INGREDIENTS_MAX = 100
/** `normalize.INGREDIENT_NAME_MAX` */
export const AI_EDIT_NAME_MAX = INGREDIENT_NAME_MAX
/** `dto.INGREDIENT_NOTE_MAX` */
export const AI_EDIT_NOTE_MAX = 100
/** `dto.UNIT_MAX` */
export const AI_EDIT_UNIT_MAX = 10
/** `dto.AMOUNT_MAX` */
export const AI_EDIT_AMOUNT_MAX = 100_000
/** `dto.SERVINGS_MAX` */
export const AI_EDIT_SERVINGS_MAX = 99
/** `dto.COOK_TIME_MAX` */
export const AI_EDIT_COOK_TIME_MAX = 1440
/**
 * 지시문·보정문 길이 상한. 둘이 같은 값인 것은 의도다 — 보정도 한 문장짜리 말이다.
 *
 * (프롬프트 모듈이 아니라 여기 둔다 — 입력칸의 글자 수 카운터가 **화면**에서 이 값을
 * 읽어야 하고, `prompts/recipeEdit.ts` 는 `node:http` 를 끌고 오는 서버 전용이다.)
 */
export const AI_EDIT_INSTRUCTION_MAX = 500
/** 한 번에 받는 연산 수 상한. 넘치면 사용자가 읽고 거부할 수 없는 목록이 된다. */
export const AI_EDIT_OPERATIONS_MAX = 30
/** 못 알아들은 지시 상한. */
export const AI_EDIT_UNRESOLVED_MAX = 12
/** 연산마다 붙는 이유의 길이 — 20자 이내 한국어(설계안 §2). 여유 4자를 둔다. */
export const AI_EDIT_REASON_MAX = 24
/** `unresolved` 의 인용·설명 길이. */
export const AI_EDIT_QUOTE_MAX = 200
export const AI_EDIT_WHY_MAX = 160

// ── 연산 ─────────────────────────────────────────────────────────────────────

// 계약(응답 모양)은 `src/types/api.ts` 에 있다 — 새 변경 API 의 응답 모양을 먼저 거기
// 적는 것이 이 코드베이스의 규칙이다(`MealMutationDto` 머리말). 여기서는 그 타입을 그대로
// 쓰고, 짧은 이름으로 다시 내보낸다(`nutrition.ts` 가 `RecipeNutritionSummaryDto` 를
// 재수출하는 것과 같은 방식).
export type { RecipeEditKind, RecipeEditScalarField, RecipeEditGroup }
export type RecipeEditOperation = RecipeEditOperationDto
export type RecipeEditUnresolved = RecipeEditUnresolvedDto

export const RECIPE_EDIT_KINDS: readonly RecipeEditKind[] = [
  'ingredient.add',
  'ingredient.remove',
  'ingredient.update',
  'step.add',
  'step.remove',
  'step.update',
  'scalar.update',
]

/**
 * `scalar.update` 가 바꿀 수 있는 필드. **영양 네 칸은 없다** — 그 값은 재료에서 파생되고
 * (`applyIngredientNutrition`), LLM 이 직접 지정하는 길을 열어 두면 부분합을 총합인 척하거나
 * 1인분 나눗셈을 빠뜨린 값이 그대로 저장된다(설계안 §1).
 */
export const RECIPE_EDIT_SCALAR_FIELDS: readonly RecipeEditScalarField[] = [
  'servings',
  'cookTimeMin',
  'difficulty',
  'cuisine',
  'summary',
  'title',
]

export const RECIPE_EDIT_GROUP_LABEL: Readonly<Record<RecipeEditGroup, string>> = {
  ingredient: '재료',
  step: '조리 순서',
  scalar: '레시피 정보',
}

/** 연산 줄 앞의 칩 문구(데모 §9 표 그대로). */
export const RECIPE_EDIT_CHIP: Readonly<Record<RecipeEditKind, string>> = {
  'ingredient.add': '재료 추가',
  'ingredient.remove': '재료 삭제',
  'ingredient.update': '재료 변경',
  'step.add': '단계 추가',
  'step.remove': '단계 삭제',
  'step.update': '단계 수정',
  'scalar.update': '레시피 정보',
}

export const RECIPE_EDIT_GROUP_OF: Readonly<Record<RecipeEditKind, RecipeEditGroup>> = {
  'ingredient.add': 'ingredient',
  'ingredient.remove': 'ingredient',
  'ingredient.update': 'ingredient',
  'step.add': 'step',
  'step.remove': 'step',
  'step.update': 'step',
  'scalar.update': 'scalar',
}

// ── 적용 대상(레시피 한 벌) ──────────────────────────────────────────────────

export interface RecipeEditSource {
  title: string
  summary: string | null
  servings: number
  cookTimeMin: number | null
  difficulty: Difficulty
  cuisine: string | null
  ingredients: readonly RecipeIngredientDto[]
  steps: readonly RecipeStepDto[]
}

/** 상세 DTO → 적용 대상. 서버와 화면이 **같은 모양**을 본다. */
export function editSourceOf(recipe: RecipeDetailDto): RecipeEditSource {
  return {
    title: recipe.title,
    summary: recipe.summary,
    servings: recipe.servings,
    cookTimeMin: recipe.cookTimeMin,
    difficulty: recipe.difficulty,
    cuisine: recipe.cuisine,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
  }
}

// ── 지문 ─────────────────────────────────────────────────────────────────────

/** `step.add` 지문에 섞는 문장 앞머리 길이. */
export const FINGERPRINT_TEXT_LEN = 24

/**
 * 같은 연산인지 판정하는 키 = `kind` + **무엇에 작용하는가**.
 *
 * 서버가 매기는 일련번호로 맞추지 않는다 — 호출마다 달라지므로 같은 연산이 매번
 * `새로 생김` 이 된다. `target` 이 없는 두 연산은 **내용에서 정체성을 꺼낸다**:
 * `ingredient.add` 는 재료 이름(이름이 다르면 다른 재료다), `step.add` 는
 * `afterOrder` + 문장 앞머리(같은 자리에 두 단계를 더할 수 있어 자리만으로는 **한 지문으로
 * 뭉개진다** — 데모 실측에서 지문이 `step.add|` 로 비어 나왔다).
 */
export function operationFingerprint(op: RecipeEditOperation): string {
  return `${op.kind}|${fingerprintTarget(op)}`
}

function fingerprintTarget(op: RecipeEditOperation): string {
  switch (op.kind) {
    case 'ingredient.remove':
    case 'ingredient.update':
      return op.targetId ?? ''
    case 'ingredient.add':
      return (op.name ?? '').trim()
    case 'step.remove':
    case 'step.update':
      return String(op.targetOrder)
    case 'step.add':
      return `${String(op.afterOrder)}#${(op.text ?? '').trim().slice(0, FINGERPRINT_TEXT_LEN)}`
    case 'scalar.update':
      return op.field ?? ''
  }
}

/**
 * **적용될 내용**만 뽑은 비교용 문자열. 같은 지문인데 이것이 다르면 `바뀜` 이다.
 *
 * `reason` 은 넣지 않는다 — 말만 다듬은 것은 변경이 아니다. 서버가 채우는
 * `perUnit`·`nutritionSource`·`owned` 도 넣지 않는다: 그 값은 AI 가 지시한 것이 아니라
 * 냉장고를 읽은 결과라, 보정 사이에 재고가 바뀌면 **지시하지 않은 `바뀜`** 이 뜬다.
 */
export function operationBody(op: RecipeEditOperation): string {
  return JSON.stringify([
    op.kind,
    op.targetId,
    op.targetOrder,
    op.afterOrder,
    op.name,
    op.amount,
    op.unit,
    op.note,
    op.optional,
    op.text,
    op.field,
    op.value,
  ])
}

// ── 보정 대조 ────────────────────────────────────────────────────────────────

export type OperationMark = 'keep' | 'changed' | 'added'

export const OPERATION_MARK_LABEL: Readonly<Record<OperationMark | 'gone', string>> = {
  keep: '유지',
  changed: '바뀜',
  added: '새로 생김',
  gone: '사라짐',
}

export interface OperationDiff {
  /** 지문 → 배지. */
  marks: Readonly<Record<string, OperationMark>>
  /** **사라진 연산은 목록에서 지우지 않는다** — 취소선으로 남겨 무엇을 잃었는지 보인다. */
  gone: RecipeEditOperation[]
  counts: { keep: number; changed: number; added: number; gone: number }
}

/** 이전 제안과 대조 — `유지` / `바뀜` / `새로 생김` / `사라짐`. */
export function diffOperations(
  prev: readonly RecipeEditOperation[],
  next: readonly RecipeEditOperation[],
): OperationDiff {
  const before = new Map(prev.map((op) => [operationFingerprint(op), op]))
  const after = new Set(next.map((op) => operationFingerprint(op)))

  const marks: Record<string, OperationMark> = {}
  const counts = { keep: 0, changed: 0, added: 0, gone: 0 }
  for (const op of next) {
    const key = operationFingerprint(op)
    const was = before.get(key)
    if (was === undefined) {
      marks[key] = 'added'
      counts.added += 1
    } else if (operationBody(was) !== operationBody(op)) {
      marks[key] = 'changed'
      counts.changed += 1
    } else {
      marks[key] = 'keep'
      counts.keep += 1
    }
  }
  const gone = prev.filter((op) => !after.has(operationFingerprint(op)))
  counts.gone = gone.length
  return { marks, gone, counts }
}

/**
 * 보정 뒤 **켜 둔 체크를 옮긴다.**
 *
 * 같은 지문이 돌아오면 켜진 것은 켜진 채, **꺼 둔 것은 꺼진 채**다. 새로 생긴 연산만 기본
 * 켜짐이고 배지로 알린다. 인덱스나 서버 일련번호로 옮기면 한 건만 사라져도 전부 어긋난다.
 */
export function carryOverSelection(
  prev: readonly RecipeEditOperation[],
  next: readonly RecipeEditOperation[],
  prevSelected: readonly string[],
): string[] {
  const known = new Set(prev.map(operationFingerprint))
  const on = new Set(prevSelected)
  const out: string[] = []
  for (const op of next) {
    const key = operationFingerprint(op)
    if (known.has(key) ? on.has(key) : true) out.push(key)
  }
  return out
}

/** 처음 받은 제안은 전부 켜진 상태로 시작한다. */
export function allFingerprints(ops: readonly RecipeEditOperation[]): string[] {
  return ops.map(operationFingerprint)
}

// ── 적용 ─────────────────────────────────────────────────────────────────────

export interface EditedIngredient {
  /**
   * React key 이자 돋보기 결과의 수신자.
   *
   * 기존 줄은 서버 `id`, 새 줄은 그 연산의 **지문**이다 — 배열 인덱스로 두면 30초짜리 검색이
   * 도는 사이 앞줄이 지워지면서 결과가 **옆 줄에 붙는다**(`IngredientRow.id` 머리말과 같은 함정).
   */
  key: string
  /** 기존 줄의 서버 id. 새 줄은 `null`. */
  id: string | null
  name: string
  amount: number | null
  unit: string | null
  note: string | null
  optional: boolean
  perUnit: Macros | null
  nutritionSource: string | null
  owned: boolean
  /** 이 제안으로 새로 생긴 줄 — `영양 미정` 배지와 돋보기가 여기 붙는다. */
  isNew: boolean
  /** 이름이 바뀌어 **영양이 옛 이름 기준**인 줄. */
  renamed: boolean
  /** 켜 둔 연산이 손댄 줄인가 — 미리보기에서 칠한다. */
  changed: boolean
}

export interface EditedStep {
  /**
   * React key. 기존 줄은 `s<원래 번호>`, 새 줄은 `a<지문>` 이다.
   *
   * **문장이 그대로인 줄은 key 가 유지된다** — task-020 이 `key={i}` 에서 `key={row.id}` 로
   * 바꾼 이유가 그대로 걸린다(줄이 움직일 때 자리로 DOM 을 재사용하면 글자만 옆칸으로 옮겨
   * 간다).
   */
  id: string
  /** **화면에 보이는 번호**(1부터 다시 매긴다). 숨기지 않는다 — AI 제안의 "2단계"가 어느
   *  줄인지 사용자가 찾는 유일한 수단이다(task-020 §4-2). */
  order: number
  text: string
  /** 영상 구간. **새 단계는 항상 `null`** 이고 기존 단계를 고쳐도 보존된다. */
  atSec: number | null
  isNew: boolean
  changed: boolean
  /** 같은 문장이 두 번 들어갔다(순서 이동 쌍 중 한쪽만 끈 결과 — 파생 판정, ④-A). */
  duplicate: boolean
}

export interface RecipeEditApplied {
  ingredients: EditedIngredient[]
  steps: EditedStep[]
  servings: number
  cookTimeMin: number | null
  difficulty: Difficulty
  cuisine: string | null
  summary: string | null
  title: string
  /** 바뀐 재료로 **다시 계산한** 영양. 이 값 하나가 영양 네 칸의 근거다. */
  nutrition: RecipeNutritionSummaryDto
  /** 두 번 들어간 문장들(있으면 화면이 가장 크게 경고한다). */
  duplicateStepTexts: string[]
  /** **안 바꾼 것이 안 바뀌었는가** — task-013 의 "한 걸음 고칠 때마다 반대쪽을 재야 한다". */
  untouched: { ingredients: number; steps: number }
  /** 합계에서 빠진 이유별 재료 이름(합계 카드가 그대로 적는다). */
  missingNutritionNames: string[]
  noAmountNames: string[]
  renamedCount: number
}

/**
 * 돋보기로 채운 신규 재료의 값 — 키는 그 `ingredient.add` 연산의 **지문**이다.
 *
 * `unit` 을 **함께 들고 다닌다**(REV-019-01 Medium 3). 지문은 `kind + 재료 이름` 이라 **단위가
 * 바뀌어도 그대로**인데, `perUnit` 은 그때의 단위 1개당 값이다. 보정이 같은 재료의 단위만
 * `큰술 → g` 로 바꾸면 옛 단위 기준 값이 새 단위 수량에 곱해져 **그대로 저장된다.**
 * 그래서 단위가 다르면 `applyOperations` 가 이 값을 **쓰지 않는다** — 다시 찾으면 된다.
 */
export type AiEditFilled = Readonly<
  Record<string, { perUnit: Macros; nutritionSource: string | null; unit: string | null }>
>

const EMPTY_FILLED: AiEditFilled = {}

function stepKeyOf(order: number): string {
  return `s${order}`
}

/**
 * `step.add` 가 들어갈 **배열 위치**(REV-019-01 High 2).
 *
 * 규칙은 *"`afterOrder` 번 단계 **뒤**"* 이고, 그 번호가 이미 지워졌거나 `0`(맨 앞)일 수도 있다.
 * 그래서 번호를 **찾지 않고** "원래 번호가 `afterOrder` 이하인 마지막 줄 뒤" 를 고른다:
 *
 * | `afterOrder` | 결과 |
 * |---|---|
 * | `null` | 맨 끝 |
 * | `0` | **맨 앞** — 프롬프트가 모델에게 `맨 앞이면 0` 이라고 가르친다 |
 * | 살아 있는 번호 `n` | 그 줄 바로 뒤 |
 * | **같은 요청이 지운** 번호 `n` | 그 줄이 있던 자리(= 번호가 `n` 미만인 마지막 줄 뒤) |
 *
 * 예전 구현은 `findIndex(order === afterOrder) + 1` 이라 `0` 과 "지워진 번호" 둘 다 `-1 + 1 = 0`
 * 이 되고, 그 `0` 을 "못 찾음" 으로 보아 **맨 끝**에 넣었다 — `맨 앞에 넣어 달라`가 맨 끝으로 갔다.
 *
 * 새로 더한 줄(`order === 0`)은 비교에서 빠지고, 같은 자리에 두 줄을 더하면 **모델이 적은
 * 순서대로** 쌓인다(이미 끼운 새 줄 뒤로 건너뛴다) — 뒤집히면 "2단계 뒤에 A, 그 뒤에 B" 가
 * B, A 로 저장된다.
 */
export function stepInsertIndex(
  steps: readonly { order: number; isNew: boolean }[],
  afterOrder: number | null,
): number {
  if (afterOrder === null) return steps.length
  let at = 0
  for (let i = 0; i < steps.length; i += 1) {
    const order = steps[i].order
    // `order === 0` 은 이 요청에서 방금 끼운 줄이다 — 원본 번호가 아니라 비교에서 뺀다.
    if (order > 0 && order <= afterOrder) at = i + 1
  }
  while (at < steps.length && steps[at].isNew) at += 1
  return at
}

/**
 * 연산을 적용한 결과 — **원본에서 처음부터** 만든다.
 *
 * `selected` 에 없는 연산은 **건너뛴다**(지운 것이 아니라 끈 것이다). 모르는
 * `targetId`·`targetOrder` 는 조용히 건너뛰는데, 서버가 이미 `resolveOperations` 로
 * `unresolved` 에 옮겨 두므로 **여기 도달하는 연산에 그런 것은 없다** — 그래도 방어한다
 * (계약이 바뀌어도 터지지 않게).
 */
export function applyOperations(
  source: RecipeEditSource,
  operations: readonly RecipeEditOperation[],
  selected: ReadonlySet<string>,
  filled: AiEditFilled = EMPTY_FILLED,
): RecipeEditApplied {
  const ingredients: EditedIngredient[] = source.ingredients.map((g) => ({
    key: g.id,
    id: g.id,
    name: g.name,
    amount: g.amount,
    unit: g.unit,
    note: g.note,
    optional: g.optional,
    perUnit: g.perUnit,
    nutritionSource: g.nutritionSource,
    owned: g.owned,
    isNew: false,
    renamed: false,
    changed: false,
  }))
  const steps: EditedStep[] = source.steps.map((s, i) => ({
    id: stepKeyOf(s.order ?? i + 1),
    order: s.order ?? i + 1,
    text: s.text,
    atSec: s.atSec ?? null,
    isNew: false,
    changed: false,
    duplicate: false,
  }))

  let servings = source.servings
  let cookTimeMin = source.cookTimeMin
  let difficulty = source.difficulty
  let cuisine = source.cuisine
  let summary = source.summary
  let title = source.title

  /** 켜진 연산이 손댄 대상 — `손대지 않은 n개` 와 미리보기 칠하기가 같은 집합을 본다. */
  const touchedIngredients = new Set<string>()
  const touchedSteps = new Set<number>()

  for (const op of operations) {
    const key = operationFingerprint(op)
    if (!selected.has(key)) continue

    switch (op.kind) {
      case 'ingredient.update': {
        const row = ingredients.find((g) => g.id === op.targetId)
        if (row === undefined) break
        touchedIngredients.add(row.id ?? row.key)
        if (op.name !== null && op.name !== row.name) {
          row.name = op.name
          // 이름이 바뀌면 **새 줄로 취급된다**(저장 경로의 `normalizedName` 판정). 그래서
          // 값은 그대로 두고 "옛 이름 기준" 이라고 말한다 — 사용자가 손으로 넣었을 수 있는
          // 값을 조용히 덮지 않는다(설계안 §5 세 번째 줄의 함정).
          row.renamed = true
          // 보유/부족은 **새 이름으로 서버가 다시 센 값**이다(REV-019-01 Low 9) — 옛 이름
          // 기준으로 두면 `적양파` 로 바꿨는데 `양파` 의 보유 배지가 남는다.
          row.owned = op.owned
        }
        if (op.amount !== null) row.amount = op.amount
        if (op.unit !== null && op.unit !== row.unit) {
          // 단위가 바뀌면 `perUnit` 의 기준이 바뀐다. 환산되면 환산하고, 계열을 넘으면
          // **비운다** — `100g` 기준 값을 `개` 수량에 곱하면 `계란 2개 = 2kcal` 이 된다
          // (`ingredientNutrition.withUnit` 과 같은 규칙).
          if (row.perUnit !== null) {
            const converted = convertPerUnit(row.perUnit, row.unit, op.unit)
            row.perUnit = converted
            if (converted === null) row.nutritionSource = null
          }
          row.unit = op.unit
        }
        if (op.note !== null) row.note = op.note
        if (op.optional !== null) row.optional = op.optional
        // 비어 있던 줄은 서버가 물려받아 준 값으로 채운다(있을 때만 — 덮어쓰지 않는다).
        if (row.perUnit === null && op.perUnit !== null) {
          row.perUnit = op.perUnit
          row.nutritionSource = op.nutritionSource
        }
        row.changed = true
        break
      }
      case 'ingredient.remove': {
        const at = ingredients.findIndex((g) => g.id === op.targetId)
        if (at < 0) break
        touchedIngredients.add(ingredients[at].id ?? ingredients[at].key)
        ingredients.splice(at, 1)
        break
      }
      case 'ingredient.add': {
        // 단위가 그대로일 때만 돋보기 값을 쓴다(위 `AiEditFilled` 머리말).
        const cached = filled[key]
        const hit = cached !== undefined && cached.unit === (op.unit ?? null) ? cached : undefined
        ingredients.push({
          key,
          id: null,
          name: op.name ?? '',
          amount: op.amount,
          unit: op.unit,
          note: op.note,
          optional: op.optional ?? false,
          // 돋보기로 방금 찾은 값이 **서버가 물려준 값을 이긴다**(사용자가 직접 누른 결과다).
          perUnit: hit?.perUnit ?? op.perUnit,
          nutritionSource: hit?.nutritionSource ?? op.nutritionSource,
          owned: op.owned,
          isNew: true,
          renamed: false,
          changed: true,
        })
        break
      }
      case 'step.update': {
        const row = steps.find((s) => s.order === op.targetOrder)
        if (row === undefined || op.text === null) break
        touchedSteps.add(row.order)
        row.text = op.text
        row.changed = true
        // `atSec` 은 건드리지 않는다 — 문장을 고쳤다고 영상 구간이 달라지지 않는다.
        break
      }
      case 'step.remove': {
        const at = steps.findIndex((s) => s.order === op.targetOrder)
        if (at < 0) break
        touchedSteps.add(steps[at].order)
        steps.splice(at, 1)
        break
      }
      case 'step.add': {
        if (op.text === null) break
        steps.splice(stepInsertIndex(steps, op.afterOrder), 0, {
          id: `a${key}`,
          order: 0,
          text: op.text,
          // **AI 가 영상 구간을 만들지 않는다** — 영상에 없는 구간을 지어내면 "단계를 누르면
          // 그 구간부터 재생"이 엉뚱한 데로 간다(설계안 §7).
          atSec: null,
          isNew: true,
          changed: true,
          duplicate: false,
        })
        break
      }
      case 'scalar.update': {
        switch (op.field) {
          case 'servings':
            if (typeof op.value === 'number') servings = op.value
            break
          case 'cookTimeMin':
            if (typeof op.value === 'number') cookTimeMin = op.value
            break
          case 'difficulty':
            if (isDifficulty(op.value)) difficulty = op.value
            break
          case 'cuisine':
            if (typeof op.value === 'string') cuisine = op.value
            break
          case 'summary':
            summary = typeof op.value === 'string' ? op.value : null
            break
          case 'title':
            if (typeof op.value === 'string' && op.value.trim() !== '') title = op.value
            break
          default:
            break
        }
        break
      }
    }
  }

  // 번호는 **배열 순서로 다시 매긴다** — 서버 `parseSteps` 가 저장할 때 하는 일과 같다.
  // 여기서 매기지 않으면 미리보기 번호와 저장 뒤 번호가 어긋난다.
  steps.forEach((s, i) => {
    s.order = i + 1
  })

  // 같은 문장이 두 번 — **파생 판정**이다(④-A: 스키마에 쌍 식별자를 넣지 않는다).
  const seen = new Map<string, number>()
  for (const s of steps) seen.set(s.text, (seen.get(s.text) ?? 0) + 1)
  const duplicateStepTexts = [...seen.entries()].filter(([, n]) => n > 1).map(([text]) => text)
  const duplicates = new Set(duplicateStepTexts)
  for (const s of steps) s.duplicate = duplicates.has(s.text)

  const nutrition = summarizeIngredientNutrition(
    ingredients.map((g) => ({ amount: g.amount, perUnit: g.perUnit })),
    servings,
  )

  return {
    ingredients,
    steps,
    servings,
    cookTimeMin,
    difficulty,
    cuisine,
    summary,
    title,
    nutrition,
    duplicateStepTexts,
    untouched: {
      ingredients: source.ingredients.filter((g) => !touchedIngredients.has(g.id)).length,
      steps: source.steps.filter((s) => !touchedSteps.has(s.order)).length,
    },
    missingNutritionNames: ingredients.filter((g) => g.perUnit === null).map((g) => g.name),
    noAmountNames: ingredients
      .filter((g) => g.perUnit !== null && !(typeof g.amount === 'number' && g.amount > 0))
      .map((g) => g.name),
    renamedCount: ingredients.filter((g) => g.renamed).length,
  }
}

function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && (DIFFICULTY_VALUES as readonly string[]).includes(value)
}

/**
 * 적용하면 영양 네 칸이 **실제로 바뀌는가** (REV-019-01 High 1).
 *
 * 🔴 **서버 규칙과 같은 판정이어야 한다.** `service.applyIngredientNutrition` 은
 * `countedCount === 0` 이면 **스칼라를 건드리지 않고 돌아간다**(판단: 사용자가 손으로 넣은
 * 값이 0 으로 덮이면 안 된다. 400 도 아니다 — 같은 요청의 다른 수정까지 버려진다).
 *
 * 그래서 재료 영양이 하나도 없는 레시피(URL 인제스트로 들어온 것 대부분이다)에서는
 * 저장값이 **그대로 남는다.** 화면이 그 경우에 합계 0 을 미리보기로 그리면
 * `640kcal → 0kcal 로 바뀝니다` 라고 **거짓말**을 하고, 적용하면 640 이 그대로라
 * 미리보기와 저장 결과가 갈라진다. `IngredientSumCard` 가 같은 이유로 `countedCount === 0`
 * 일 때 **카드를 아예 그리지 않는다**(그 머리말: *"0 kcal 짜리 레시피로 읽힌다"*).
 */
export function willRewriteNutrition(applied: RecipeEditApplied): boolean {
  return applied.nutrition.countedCount > 0
}

// ── 저장 요청 만들기 ─────────────────────────────────────────────────────────

/**
 * 적용 결과 → **기존 `PATCH /api/recipes/:id` 본문.** 새 쓰기 경로를 만들지 않는다.
 *
 * `applyIngredientNutrition: true` 라 영양 네 칸은 **서버가 이 재료로 다시 계산해** 덮는다
 * (③-A). 그래서 네 칸을 여기 싣지 않는다 — 화면 산술이 곧 DB 가 되는 것을 막는 계약이다.
 *
 * 스칼라는 **바뀐 것만** 싣는다. 손대지 않은 값을 되보내면 `pruneAiFilled` 가 비교할 거리가
 * 늘어나기만 하고 얻는 것이 없다.
 */
export interface RecipeEditPatchBody {
  ingredients: RecipeIngredientInput[]
  steps: { text: string; atSec: number | null }[]
  servings?: number
  cookTimeMin?: number | null
  difficulty?: Difficulty
  cuisine?: string | null
  summary?: string | null
  title?: string
  applyIngredientNutrition: true
}

export function editPatchBody(
  source: RecipeEditSource,
  applied: RecipeEditApplied,
): RecipeEditPatchBody {
  const body: RecipeEditPatchBody = {
    ingredients: applied.ingredients.map((g) => {
      const base: RecipeIngredientInput = {
        name: g.name,
        amount: g.amount,
        unit: g.unit,
        note: g.note,
        optional: g.optional,
      }
      if (g.perUnit === null) return base
      return { ...base, perUnit: g.perUnit, nutritionSource: g.nutritionSource }
    }),
    steps: applied.steps.map((s) => ({ text: s.text, atSec: s.atSec })),
    applyIngredientNutrition: true,
  }
  if (applied.servings !== source.servings) body.servings = applied.servings
  if (applied.cookTimeMin !== source.cookTimeMin) body.cookTimeMin = applied.cookTimeMin
  if (applied.difficulty !== source.difficulty) body.difficulty = applied.difficulty
  if (applied.cuisine !== source.cuisine) body.cuisine = applied.cuisine
  if (applied.summary !== source.summary) body.summary = applied.summary
  if (applied.title !== source.title) body.title = applied.title
  return body
}

/**
 * 되돌리기 — **누르기 직전 상세**를 그대로 되쓴다(task-014: *"누르기 직전 값 복원만이 값을
 * 잃지 않는다"*).
 *
 * 영양 네 칸은 `applyIngredientNutrition` 없이 **저장돼 있던 값 그대로** 되보낸다. 재료에서
 * 다시 계산하면 적용 전에 사용자가 손으로 넣었던 값이 되살아나지 않는다.
 */
export function revertPatchBody(before: RecipeDetailDto): Record<string, unknown> {
  return {
    title: before.title,
    servings: before.servings,
    cookTimeMin: before.cookTimeMin,
    difficulty: before.difficulty,
    cuisine: before.cuisine,
    summary: before.summary,
    calories: before.calories,
    carbG: before.carbG,
    proteinG: before.proteinG,
    fatG: before.fatG,
    nutritionEstimated: before.nutritionEstimated,
    steps: before.steps.map((s) => ({ text: s.text, atSec: s.atSec ?? null })),
    ingredients: before.ingredients.map((g) => {
      const base: RecipeIngredientInput = {
        name: g.name,
        amount: g.amount,
        unit: g.unit,
        note: g.note,
        optional: g.optional,
      }
      if (g.perUnit === null) return base
      return { ...base, perUnit: g.perUnit, nutritionSource: g.nutritionSource }
    }),
  }
}

// ── 연산 정규화·검증 (서버) ──────────────────────────────────────────────────

/** LLM 이 돌려준(또는 클라이언트가 되보낸) 연산 한 건의 **검증 전** 모양. */
export type RawRecipeEditOperation = Record<string, unknown>

export interface ResolveResult {
  operations: RecipeEditOperation[]
  unresolved: RecipeEditUnresolved[]
}

function str(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, max)
}

function num(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < min || value > max) return null
  return value
}

function intOf(value: unknown, min: number, max: number): number | null {
  const n = num(value, min, max)
  return n === null ? null : Math.round(n)
}

/**
 * 연산 목록을 **레시피와 대조해** 적용 가능한 것만 남긴다.
 *
 * ## 지어낸 대상은 **조용히 무시하지 않는다**
 *
 * 모델은 없는 `targetId`·없는 단계 번호를 태연히 내놓는다. 그 연산을 그냥 버리면 사용자
 * 입장에서는 *"분명히 말했는데 안 바뀌었다"* 가 된다 — 그래서 `unresolved` 로 옮겨 **무엇을
 * 못 했는지** 적는다(설계안 §2).
 *
 * ## `previousOperations` 도 **같은 함수를 지난다**
 *
 * 보정 요청이 실어 보낸 직전 제안을 그대로 믿지 않는다. 클라이언트가 보낸 값이고, 그 사이
 * 다른 창에서 재료를 지웠을 수도 있다.
 */
export function resolveOperations(
  source: RecipeEditSource,
  raw: readonly RawRecipeEditOperation[],
): ResolveResult {
  const ingredientIds = new Set(source.ingredients.map((g) => g.id));
  const stepOrders = new Set(source.steps.map((s) => s.order))
  const operations: RecipeEditOperation[] = []
  const unresolved: RecipeEditUnresolved[] = []
  const seen = new Set<string>()

  const drop = (quote: string, why: string) => {
    if (unresolved.length < AI_EDIT_UNRESOLVED_MAX) unresolved.push({ quote, why })
  }

  for (const item of raw.slice(0, AI_EDIT_OPERATIONS_MAX)) {
    const kind = item.kind
    if (typeof kind !== 'string' || !(RECIPE_EDIT_KINDS as readonly string[]).includes(kind)) {
      drop('알 수 없는 변경', `'${String(kind)}' 은 다룰 수 있는 변경 종류가 아니어서 넘겼습니다`)
      continue
    }
    const op: RecipeEditOperation = {
      kind: kind as RecipeEditKind,
      reason: str(item.reason, AI_EDIT_REASON_MAX) ?? '이유 없음',
      targetId: str(item.targetId, 60),
      targetOrder: intOf(item.targetOrder, 1, AI_EDIT_STEPS_MAX),
      afterOrder: intOf(item.afterOrder, 0, AI_EDIT_STEPS_MAX),
      name: str(item.name, AI_EDIT_NAME_MAX),
      amount: num(item.amount, 0, AI_EDIT_AMOUNT_MAX),
      unit: str(item.unit, AI_EDIT_UNIT_MAX),
      note: str(item.note, AI_EDIT_NOTE_MAX),
      optional: typeof item.optional === 'boolean' ? item.optional : null,
      text: str(item.text, AI_EDIT_STEP_TEXT_MAX),
      field: scalarFieldOf(item.field),
      value: scalarValueOf(scalarFieldOf(item.field), item.value),
      // 서버 쪽에서 나중에 채운다(냉장고 상속). AI 가 보낸 값은 **읽지 않는다.**
      perUnit: null,
      nutritionSource: null,
      owned: false,
    }

    const problem = validateOperation(op, source, ingredientIds, stepOrders)
    if (problem !== null) {
      drop(describeDropped(op, source), problem)
      continue
    }

    const key = operationFingerprint(op)
    if (seen.has(key)) {
      // 같은 지문이 두 번 오면 체크 상태·배지가 어느 줄의 것인지 알 수 없다.
      drop(describeDropped(op, source), '같은 대상에 대한 변경이 두 번 와서 뒤의 것을 넘겼습니다')
      continue
    }
    seen.add(key)
    operations.push(op)
  }

  return { operations, unresolved }
}

function scalarFieldOf(value: unknown): RecipeEditScalarField | null {
  return typeof value === 'string' &&
    (RECIPE_EDIT_SCALAR_FIELDS as readonly string[]).includes(value)
    ? (value as RecipeEditScalarField)
    : null
}

function scalarValueOf(field: RecipeEditScalarField | null, value: unknown): string | number | null {
  switch (field) {
    case 'servings':
      return intOf(value, 1, AI_EDIT_SERVINGS_MAX)
    case 'cookTimeMin':
      return intOf(value, 1, AI_EDIT_COOK_TIME_MAX)
    case 'difficulty':
      return isDifficulty(value) ? value : null
    case 'cuisine':
      return typeof value === 'string' && (CUISINES as readonly string[]).includes(value) ? value : null
    case 'summary':
      return str(value, AI_EDIT_SUMMARY_MAX)
    case 'title':
      return str(value, AI_EDIT_TITLE_MAX)
    default:
      return null
  }
}

/** `null` = 쓸 수 있다. 문자열이면 **왜 못 쓰는지**이고 그대로 `unresolved.why` 가 된다. */
function validateOperation(
  op: RecipeEditOperation,
  source: RecipeEditSource,
  ingredientIds: ReadonlySet<string>,
  stepOrders: ReadonlySet<number>,
): string | null {
  switch (op.kind) {
    case 'ingredient.add':
      if (op.name === null) return '새 재료의 이름이 없어 넘겼습니다 — 재료 이름을 적어 주세요'
      if (source.ingredients.length >= AI_EDIT_INGREDIENTS_MAX) {
        return `재료가 이미 ${AI_EDIT_INGREDIENTS_MAX}개라 더 넣을 수 없습니다`
      }
      return null
    case 'ingredient.remove':
      if (op.targetId === null || !ingredientIds.has(op.targetId)) {
        return '그 재료를 이 레시피에서 찾지 못해 넘겼습니다 — 재료 이름을 그대로 적어 주세요'
      }
      return null
    case 'ingredient.update': {
      if (op.targetId === null || !ingredientIds.has(op.targetId)) {
        return '그 재료를 이 레시피에서 찾지 못해 넘겼습니다 — 재료 이름을 그대로 적어 주세요'
      }
      const touches =
        op.name !== null || op.amount !== null || op.unit !== null || op.note !== null || op.optional !== null
      if (!touches) return '무엇을 바꿀지 알 수 없어 넘겼습니다 — 이름·양·단위 중 하나를 적어 주세요'
      return null
    }
    case 'step.add':
      if (op.text === null) return '새 단계의 문장이 없어 넘겼습니다'
      if (source.steps.length >= AI_EDIT_STEPS_MAX) {
        return `조리 단계가 이미 ${AI_EDIT_STEPS_MAX}개라 더 넣을 수 없습니다`
      }
      // `afterOrder` 가 없는(= 맨 끝) 것은 정상이고, **있는데 그 번호가 없으면** 틀린 것이다.
      if (op.afterOrder !== null && op.afterOrder !== 0 && !stepOrders.has(op.afterOrder)) {
        return `${op.afterOrder}단계가 없어 넘겼습니다 — 지금 있는 단계 번호로 적어 주세요`
      }
      return null
    case 'step.remove':
      if (op.targetOrder === null || !stepOrders.has(op.targetOrder)) {
        return '그 단계 번호가 없어 넘겼습니다 — 지금 있는 단계 번호로 적어 주세요'
      }
      return null
    case 'step.update':
      if (op.targetOrder === null || !stepOrders.has(op.targetOrder)) {
        return '그 단계 번호가 없어 넘겼습니다 — 지금 있는 단계 번호로 적어 주세요'
      }
      if (op.text === null) return '단계를 어떻게 고칠지 알 수 없어 넘겼습니다'
      return null
    case 'scalar.update':
      if (op.field === null) {
        return '분량·조리시간·난이도·나라·요약·제목 중 무엇을 바꿀지 알 수 없어 넘겼습니다'
      }
      if (op.field !== 'summary' && op.value === null) {
        return `${SCALAR_LABEL[op.field]} 에 넣을 값이 올바르지 않아 넘겼습니다`
      }
      return null
  }
}

export const SCALAR_LABEL: Readonly<Record<RecipeEditScalarField, string>> = {
  servings: '분량',
  cookTimeMin: '조리시간',
  difficulty: '난이도',
  cuisine: '나라',
  summary: '요약',
  title: '제목',
}

/** 버려진 연산을 사용자가 알아볼 한 줄로. `unresolved.quote` 가 된다. */
function describeDropped(op: RecipeEditOperation, source: RecipeEditSource): string {
  const chip = RECIPE_EDIT_CHIP[op.kind]
  const what =
    op.name ??
    op.text ??
    (op.field !== null ? SCALAR_LABEL[op.field] : null) ??
    (op.targetOrder !== null ? `${op.targetOrder}단계` : null) ??
    (op.targetId !== null
      ? (source.ingredients.find((g) => g.id === op.targetId)?.name ?? '알 수 없는 재료')
      : '알 수 없는 대상')
  return `${chip} · ${what}`.slice(0, AI_EDIT_QUOTE_MAX)
}

/** 모델이 보낸 `unresolved` 를 다듬는다. 빈 줄·과다는 버린다. */
export function normalizeUnresolved(raw: unknown): RecipeEditUnresolved[] {
  if (!Array.isArray(raw)) return []
  const out: RecipeEditUnresolved[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const quote = str(row.quote, AI_EDIT_QUOTE_MAX)
    if (quote === null) continue
    out.push({
      quote,
      why: str(row.why, AI_EDIT_WHY_MAX) ?? '무엇을 어떻게 바꿀지 알 수 없어 넘겼습니다',
    })
    if (out.length >= AI_EDIT_UNRESOLVED_MAX) break
  }
  return out
}

// ── 화면 문구(순수) ──────────────────────────────────────────────────────────

/**
 * 연산 한 줄을 어떻게 그릴지. **HTML 을 만들지 않는다** — 서버가 마크업을 내려보내면
 * 재료명(SNS 캡션에서 온 문자열)이 그대로 DOM 에 꽂히는 길이 생긴다. 조각으로 돌려주고
 * React 가 그린다.
 */
export interface OperationLabel {
  chip: string
  group: RecipeEditGroup
  /** 대상 — `돼지고기 앞다리살` · `2단계` · `분량` */
  lead: string
  /** 취소선으로 그릴 이전 값 */
  before: string | null
  /** 굵게 그릴 새 값 */
  after: string | null
  /** 꼬리 — `1큰술` · `(약간)` */
  tail: string | null
}

function amountText(amount: number | null, unit: string | null): string | null {
  if (amount === null && (unit === null || unit === '')) return null
  const n = amount === null ? '' : Number.isInteger(amount) ? String(amount) : String(Number(amount.toFixed(2)))
  return `${n}${unit ?? ''}`
}

export function describeOperation(source: RecipeEditSource, op: RecipeEditOperation): OperationLabel {
  const base = { chip: RECIPE_EDIT_CHIP[op.kind], group: RECIPE_EDIT_GROUP_OF[op.kind] }
  switch (op.kind) {
    case 'ingredient.add':
      return {
        ...base,
        lead: '',
        before: null,
        after: op.name ?? '',
        tail: amountText(op.amount, op.unit) ?? (op.note !== null ? `(${op.note})` : null),
      }
    case 'ingredient.remove': {
      const row = source.ingredients.find((g) => g.id === op.targetId)
      return {
        ...base,
        lead: row?.name ?? '',
        before: null,
        after: null,
        tail: row ? amountText(row.amount, row.unit) : null,
      }
    }
    case 'ingredient.update': {
      const row = source.ingredients.find((g) => g.id === op.targetId)
      const renaming = op.name !== null && op.name !== row?.name
      if (renaming) {
        return {
          ...base,
          lead: '',
          before: row?.name ?? '',
          after: op.name,
          tail: amountText(op.amount ?? row?.amount ?? null, op.unit ?? row?.unit ?? null),
        }
      }
      return {
        ...base,
        lead: row?.name ?? '',
        before: row ? amountText(row.amount, row.unit) : null,
        after: amountText(op.amount ?? row?.amount ?? null, op.unit ?? row?.unit ?? null),
        tail: op.note !== null ? `(${op.note})` : null,
      }
    }
    case 'step.update': {
      const row = source.steps.find((s) => s.order === op.targetOrder)
      return {
        ...base,
        lead: `${op.targetOrder}단계`,
        before: row?.text ?? null,
        after: op.text,
        tail: null,
      }
    }
    case 'step.remove': {
      const row = source.steps.find((s) => s.order === op.targetOrder)
      return { ...base, lead: `${op.targetOrder}단계`, before: null, after: row?.text ?? null, tail: null }
    }
    case 'step.add':
      return {
        ...base,
        // `0` 은 **맨 앞**이다(`stepInsertIndex` 와 같은 규칙) — `맨 끝에` 로 적으면 화면이
        // 실제로 들어가는 자리와 다른 말을 한다.
        lead: op.afterOrder === null ? '맨 끝에' : op.afterOrder === 0 ? '맨 앞에' : `${op.afterOrder}단계 뒤에`,
        before: null,
        after: op.text,
        tail: null,
      }
    case 'scalar.update': {
      const field = op.field
      return {
        ...base,
        lead: field === null ? '' : SCALAR_LABEL[field],
        before: field === null ? null : scalarText(field, source),
        after: op.value === null ? '없음' : scalarValueText(field, op.value),
        tail: null,
      }
    }
  }
}

function scalarValueText(field: RecipeEditScalarField | null, value: string | number): string {
  if (field === 'servings') return `${value}인분`
  if (field === 'cookTimeMin') return `${value}분`
  return String(value)
}

function scalarText(field: RecipeEditScalarField, source: RecipeEditSource): string | null {
  switch (field) {
    case 'servings':
      return `${source.servings}인분`
    case 'cookTimeMin':
      return source.cookTimeMin === null ? null : `${source.cookTimeMin}분`
    case 'difficulty':
      return source.difficulty
    case 'cuisine':
      return source.cuisine
    case 'summary':
      return source.summary
    case 'title':
      return source.title
  }
}

/** `mm:ss`. 영상 구간 보존 안내 문구에 쓴다(`ingestView.fmtDurationSec` 와 같은 모양). */
function mmss(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

/**
 * 연산마다 붙는 **정적 경고**(데모 §9 '주의' 칸 그대로). 보정 배지·중복 경고처럼 상태에
 * 따라 달라지는 것은 화면이 덧붙인다.
 */
export function operationNotes(source: RecipeEditSource, op: RecipeEditOperation): string[] {
  const out: string[] = []
  switch (op.kind) {
    case 'ingredient.update': {
      const row = source.ingredients.find((g) => g.id === op.targetId)
      if (op.name !== null && row !== undefined && op.name !== row.name) {
        out.push(
          row.perUnit === null
            ? '이름이 바뀌어 새 줄로 취급됩니다 — 영양은 냉장고에 같은 이름이 있을 때만 채워집니다'
            : '이름이 바뀌어 새 줄로 취급됩니다 — 기존 영양은 덮어쓰지 않고, 값은 옛 이름 기준으로 남습니다',
        )
      }
      if (op.unit !== null && row !== undefined && op.unit !== row.unit && row.perUnit !== null) {
        if (convertPerUnit(row.perUnit, row.unit, op.unit) === null) {
          out.push(
            `단위를 '${row.unit ?? '없음'}' 에서 '${op.unit}' 으로 바꾸면 기존 영양을 곱할 수 없어 비웁니다 — 돋보기로 다시 찾으세요`,
          )
        }
      }
      break
    }
    case 'ingredient.add':
      if (op.perUnit === null) {
        out.push('냉장고·캐시에 없어 영양 미정입니다 — 아래 재료 줄의 돋보기로 찾을 수 있습니다')
      }
      if (op.amount === null) {
        out.push('양을 못 알아들었습니다 — 1 로 지어내지 않고 비워 둡니다. 합계에서는 빠집니다')
      }
      break
    case 'step.update': {
      const row = source.steps.find((s) => s.order === op.targetOrder)
      const atSec = row?.atSec ?? null
      if (atSec !== null) out.push(`영상 구간 ${mmss(atSec)} 은 그대로 둡니다`)
      break
    }
    case 'step.remove': {
      // **지워지는 쪽에도 적는다**(REV-019-01 Medium 5). 순서를 옮기는 지시는 삭제+추가 두
      // 연산이고 새 단계의 구간은 AI 가 만들지 않으므로, 옮기면 그 구간이 **사라진다.**
      // 추가 쪽에만 적어 두면 "어디서 없어졌는지" 를 사용자가 알 수 없다.
      const row = source.steps.find((s) => s.order === op.targetOrder)
      const atSec = row?.atSec ?? null
      if (atSec !== null) out.push(`영상 구간 ${mmss(atSec)} 이 이 단계와 함께 사라집니다`)
      break
    }
    case 'step.add':
      out.push('영상 구간은 AI 가 만들지 않습니다 — 새 단계의 구간은 비어 있습니다')
      break
    default:
      break
  }
  return out
}

/** 새로 생기는 재료의 매칭 키 — 서버가 냉장고 상속·보유 판정에 쓴다. */
export function addedIngredientKey(op: RecipeEditOperation): string {
  return normalizeIngredientName(op.name ?? '')
}

/** 새 재료 줄의 기본 단위 — task-016 의 그 자리(`DEFAULT_INGREDIENT_UNIT`). */
export const AI_EDIT_DEFAULT_UNIT = DEFAULT_INGREDIENT_UNIT
