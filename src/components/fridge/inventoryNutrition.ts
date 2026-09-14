/**
 * 냉장고 재료 영양 입력의 **값 규칙** — 순수 함수만 둔다(task-015 · 판단 ①·②·③).
 *
 * ── 🔴 기준 없는 숫자는 화면에도 띄우지 않는다 (판단 ①) ──────────────────────
 * 한국 영양성분표는 `총 내용량 500g` · `1회 제공량 30g` · `100g당` 중 **무엇 기준인지**를
 * 따로 적는다. 기준 없는 `350kcal` 는 의미가 없는 숫자다 — 1회 제공량 기준을 100g 기준으로
 * 잘못 읽으면 값이 3배 넘게 틀어지고, 그 값은 레시피 합산·분석·리포트까지 흘러간 뒤에는
 * **어느 기준이었는지 알 방법이 없어 되돌릴 수 없다.**
 *
 * 그래서 이 모듈은 **숫자와 기준을 절대 떼어 놓지 않는다**:
 *  - `noteOfDraft().summary` 는 기준이 성립할 때만 문자열을 준다(아니면 `null`)
 *  - `readDraft()` 는 기준이 없으면 `invalid` 다 — 저장 경로로 숫자만 흘려보내지 않는다
 *
 * ── 왜 화면이 나눗셈을 다시 구현하지 않나 ───────────────────────────────────
 * 기준량 ↔ 1단위당 환산은 `lib/inventory/nutrition.ts` **하나뿐**이고(순수 모듈이라 화면도
 * 그대로 부른다), 여기서는 그 함수를 **문자열 입력칸에 맞춰 감싸기만** 한다. 화면이 따로
 * 나누면 같은 라벨이 화면마다 다른 값이 되고, 저장된 뒤에는 어느 쪽이 맞았는지 알 수 없다.
 *
 * ── 입력 상태는 **문자열**이다 ──────────────────────────────────────────────
 * 숫자로 되돌려 넣으면 입력 중간 상태(`''`·`'0'`·`'1.'`)가 사라져 커서가 튀고 지우기가
 * 안 된다(`numText.ts` 머리말과 같은 이유).
 */
import { fromNum, toNum } from '@/components/recipes/numText'
import {
  describeBasis,
  fromPerUnit,
  nutritionFromLookup,
  perUnitWithinLimits,
  toPerUnit,
} from '@/lib/inventory/nutrition'
import { INHERITED_SOURCE_PREFIX } from '@/lib/recipes/inherit'
import type {
  IngredientNutritionDto,
  Macros,
  NutritionLabelReadDto,
  NutritionLookupDto,
} from '@/types/api'

// ── 서버 상한을 여기 옮겨 적는다 ─────────────────────────────────────────────
//
// `lib/recipes/dto.ts`(UNIT_MAX·AMOUNT_MAX·NUTRITION_SOURCE_MAX)는 Prisma 가 딸려 오는
// **서버 전용 모듈**이라 화면에서 import 할 수 없다. 값만 옮기고 출처를 적어 둔다 —
// 서버 값을 고치면 여기도 같이 고쳐라(`calendar/photoActions.ts` 가 같은 규약을 쓴다).

/** `lib/recipes/dto.UNIT_MAX`. 넘으면 서버가 400 을 낸다. */
export const BASIS_UNIT_MAX = 10
/** `lib/recipes/dto.AMOUNT_MAX`. */
export const BASIS_AMOUNT_MAX = 100_000
/** `lib/recipes/dto.NUTRITION_SOURCE_MAX`. */
export const NUTRITION_SOURCE_MAX = 80

/**
 * 출처 앞머리 — **이 앞머리가 붙은 값은 그대로 보여 준다.**
 *
 * 앞머리가 이미 "어디서 왔는지"를 말하고 있어서 `웹검색 · 제품 라벨 · 100g당` 처럼 겹쳐
 * 붙이면 거짓이 된다(라벨은 웹검색이 아니다). `recipes/ingredientNutrition.sourceLabelOf`
 * 가 바코드에 같은 예외를 둔 것과 같은 규칙이다.
 *
 * ⚠️ `제품 라벨` 은 `lib/inventory/label.LABEL_SOURCE_PREFIX` 와 같은 값인데 그 파일은
 *    Claude CLI 가 딸려 오는 **서버 전용**이라 import 할 수 없다. `제품 바코드` 도
 *    `lib/inventory/nutrition.nutritionFromBarcode` 안에 인라인으로 적혀 있다.
 *    `냉장고` 만 순수 모듈에 상수가 있어 그대로 가져온다.
 */
export const LABEL_SOURCE_PREFIX = '제품 라벨'
export const BARCODE_SOURCE_PREFIX = '제품 바코드'
const SELF_DESCRIBING_PREFIXES = [
  LABEL_SOURCE_PREFIX,
  BARCODE_SOURCE_PREFIX,
  INHERITED_SOURCE_PREFIX,
] as const

/**
 * 입력칸 여섯 개 + 출처.
 *
 * `perUnit`(1단위당)이 아니라 **기준량 기준의 값**을 들고 있는 것이 핵심이다 — 라벨에
 * `100g당 350kcal` 이라 인쇄돼 있으면 사용자가 보는 숫자도 `350` 이어야 한다. 1단위당
 * (`3.5`)으로 보여 주면 사용자는 자기가 읽은 라벨과 화면을 대조할 수 없다.
 * 저장 직전에 `readDraft` 가 한 번만 나눈다.
 */
export interface NutritionDraft {
  /** 기준량의 수. `100g당`→`100`, `1회 제공량 30g`→`30`. **0 이면 저장하지 않는다.** */
  basisAmount: string
  /** 기준량의 단위(`g`·`ml`·`개`). 비면 저장하지 않는다. */
  basisUnit: string
  /** 아래 네 칸은 전부 **기준량 기준** 값이다(1단위당이 아니다). */
  calories: string
  carbG: string
  proteinG: string
  fatG: string
  /** `null` = **직접 입력**. 화면이 그렇게 표시한다(계약 `IngredientNutritionDto.source`). */
  source: string | null
  /** `true` = 저장된 값, `false` = 방금 찾은 값. 출처 앞머리를 가른다. */
  cached: boolean
}

export const EMPTY_NUTRITION_DRAFT: NutritionDraft = {
  basisAmount: '',
  basisUnit: '',
  calories: '',
  carbG: '',
  proteinG: '',
  fatG: '',
  source: null,
  cached: false,
}

/** 숫자 네 칸의 키 — 화면이 `onMacro('carbG', ...)` 로 부른다. */
export type MacroKey = 'calories' | 'carbG' | 'proteinG' | 'fatG'
export const MACRO_KEYS: readonly MacroKey[] = ['calories', 'carbG', 'proteinG', 'fatG']

const TEXT_KEYS = ['basisAmount', 'basisUnit', ...MACRO_KEYS] as const

/** 여섯 칸이 전부 비었는가 = **영양 없음**(출처만 남은 상태는 만들지 않는다). */
export function isDraftEmpty(draft: NutritionDraft): boolean {
  return TEXT_KEYS.every((key) => draft[key].trim() === '')
}

/**
 * 저장된 값 → 입력칸.
 *
 * `fromPerUnit` 으로 **라벨에 인쇄돼 있던 숫자를 그대로 되돌린다**(`toPerUnit` 의 역방향).
 * `cached` 기본값이 `true` 인 이유는 `recipes/ingredientNutrition.rowFromDto` 와 같다 —
 * DB 에서 읽은 값에 `웹검색 · X` 라고 쓰면 지금 막 찾아온 것처럼 읽힌다.
 */
export function draftFromDto(
  dto: IngredientNutritionDto | null,
  cached = true,
): NutritionDraft {
  if (dto === null) return EMPTY_NUTRITION_DRAFT
  const shown = fromPerUnit(dto.perUnit, dto.basisAmount)
  return {
    basisAmount: fromNum(dto.basisAmount),
    basisUnit: dto.basisUnit,
    calories: fromNum(shown.calories),
    carbG: fromNum(shown.carbG),
    proteinG: fromNum(shown.proteinG),
    fatG: fromNum(shown.fatG),
    source: dto.source,
    cached,
  }
}

/**
 * 이름 웹검색 결과 → 입력칸. **기준량이 없으면 `null`**(= 채우지 않는다).
 *
 * 404 만 '못 찾음'인 것이 아니다 — 200 이어도 기준량을 못 주면 그 숫자는 쓸 수 없다.
 * 그때 기존 값을 덮어쓰지 않는 것은 호출부의 몫이다(§8-1).
 */
export function draftFromLookup(dto: NutritionLookupDto): NutritionDraft | null {
  const nutrition = nutritionFromLookup(dto)
  if (nutrition === null) return null
  return draftFromDto(nutrition, dto.cached)
}

/**
 * 영양성분표 사진 결과 → 입력칸. **`found=false` 면 `null`**(판단 ①).
 *
 * 서버가 이미 세 관문으로 거른 값이지만 여기서도 `nutrition === null` 을 다시 본다 —
 * 계약이 바뀌어도 이 함수를 지난 값은 "기준량이 있는 값" 아니면 "없음" 둘 중 하나다.
 */
export function draftFromLabel(dto: NutritionLabelReadDto): NutritionDraft | null {
  if (!dto.found || dto.nutrition === null) return null
  return draftFromDto(dto.nutrition, false)
}

// ── 값 바꾸기 (전부 새 객체를 돌려준다) ──────────────────────────────────────

/**
 * 기준량·기준단위 변경.
 *
 * 🔴 **출처를 비운다.** 출처 문자열은 기준량을 품고 있다(`제품 라벨 · 100g당`). 기준을
 * `50g` 으로 바꿔 놓고 그 출처를 그대로 두면 화면에 **서로 모순되는 두 값**이 나란히
 * 놓이고, 사용자는 어느 쪽을 믿어야 할지 알 수 없다. 기준이 바뀐 숫자는 더 이상 그
 * 출처가 말한 값이 아니므로 `직접 입력` 으로 돌린다.
 *
 * (숫자 네 칸은 다르다 — `withMacro` 는 출처를 그대로 둔다. 라벨이 잘못 읽힌 한 칸을
 *  고쳤다고 값의 출처가 라벨이 아니게 되지는 않는다. `calendar/photoItems` 도 같은 판단.)
 */
export function withBasis(
  draft: NutritionDraft,
  part: { basisAmount?: string; basisUnit?: string },
): NutritionDraft {
  const next = { ...draft, ...part }
  if (next.basisAmount === draft.basisAmount && next.basisUnit === draft.basisUnit) return draft
  return { ...next, source: null, cached: false }
}

/** 숫자 한 칸 변경. **출처는 그대로 둔다**(위 주석). */
export function withMacro(draft: NutritionDraft, key: MacroKey, value: string): NutritionDraft {
  if (draft[key] === value) return draft
  return { ...draft, [key]: value }
}

// ── 읽기 ────────────────────────────────────────────────────────────────────

export type DraftResult =
  /** 여섯 칸이 전부 비었다 = 영양 없음. 저장할 때 `null` 을 보낸다(= 지운다). */
  | { kind: 'empty' }
  /** 저장할 수 없다. **막고 이유를 말한다** — 조용히 빼면 사용자는 왜 안 들어갔는지 모른다. */
  | { kind: 'invalid'; message: string }
  | { kind: 'ok'; nutrition: IngredientNutritionDto }

const BASIS_MISSING =
  "기준량을 적어 주세요 — '100g당' 처럼 무엇 기준인지 없으면 숫자만으로는 뜻이 없습니다"

/**
 * 입력칸 → 저장 모양. **판단 ① 의 마지막 관문이다.**
 *
 * 기준량·기준단위가 없으면 숫자가 아무리 채워져 있어도 `invalid` 다 — 여기서 숫자만
 * 통과시키면 기준을 모르는 값이 저장되고, 사용자는 그것이 **라벨에서 읽은 값인 줄 안다.**
 */
export function readDraft(draft: NutritionDraft): DraftResult {
  if (isDraftEmpty(draft)) return { kind: 'empty' }

  const basisAmount = toNum(draft.basisAmount)
  if (basisAmount === null || basisAmount <= 0) return { kind: 'invalid', message: BASIS_MISSING }
  if (basisAmount > BASIS_AMOUNT_MAX) {
    return { kind: 'invalid', message: `기준량은 ${BASIS_AMOUNT_MAX.toLocaleString('ko-KR')} 이하로 적어 주세요` }
  }

  const basisUnit = draft.basisUnit.trim()
  if (basisUnit === '') {
    return { kind: 'invalid', message: '기준량의 단위를 골라 주세요 (g·ml·개 등)' }
  }
  if (basisUnit.length > BASIS_UNIT_MAX) {
    return { kind: 'invalid', message: `기준 단위는 ${BASIS_UNIT_MAX}자 이내여야 합니다` }
  }

  // 비어 있는 칸은 0 으로 본다. 다만 **네 칸이 다 비어 있으면** 0kcal 짜리 값을 지어내지
  // 않는다 — 기준량만 쳐 놓고 만 상태와 "진짜 0kcal(물)"을 구분할 방법이 없기 때문이다.
  if (MACRO_KEYS.every((key) => draft[key].trim() === '')) {
    return { kind: 'invalid', message: '영양 수치를 적어 주세요 — 하나라도 있어야 저장됩니다' }
  }
  const atBasis: Partial<Macros> = {}
  for (const key of MACRO_KEYS) {
    const text = draft[key].trim()
    if (text === '') {
      atBasis[key] = 0
      continue
    }
    const value = toNum(text)
    if (value === null) {
      return { kind: 'invalid', message: '영양 수치는 0 이상의 숫자로 적어 주세요' }
    }
    atBasis[key] = value
  }

  const perUnit = toPerUnit(atBasis as Macros, basisAmount)
  if (perUnit === null || !perUnitWithinLimits(perUnit)) {
    return {
      kind: 'invalid',
      message: '영양 수치가 너무 큽니다 — 기준량과 값을 다시 확인해 주세요',
    }
  }

  return {
    kind: 'ok',
    nutrition: {
      perUnit,
      basisAmount,
      basisUnit,
      source: draft.source === null ? null : draft.source.slice(0, NUTRITION_SOURCE_MAX),
    },
  }
}

// ── 화면 문구 ───────────────────────────────────────────────────────────────

/** 소수 1자리까지만 — `60.5g` 은 살리고 `60.50000000001g` 은 접는다. */
function fmtMacro(value: number): string {
  return String(Number(value.toFixed(1)))
}

/**
 * 지금 입력칸의 **기준 문구**. 기준이 성립하지 않으면 `null` 이다.
 *
 * `describeBasis(null, ...)` 로 `100g 기준` 을 만든다. 기준 **종류**(`PER_100`·`SERVING`)를
 * 넣지 않는 이유: 저장된 칸에는 종류가 없어서(계약이 기준량·단위·출처만 들고 있다) 방금
 * 읽은 값은 `100g당`, 다시 열어 본 값은 `100g 기준` 으로 **같은 데이터가 두 문구**가 된다.
 * 종류는 출처 문자열(`제품 라벨 · 100g당`)이 이미 들고 있으므로 여기서는 한 가지로 적는다.
 */
export function basisTextOf(draft: NutritionDraft): string | null {
  const amount = toNum(draft.basisAmount)
  const unit = draft.basisUnit.trim()
  if (amount === null || amount <= 0 || unit === '') return null
  return describeBasis(null, amount, unit)
}

/**
 * 출처 줄. **`source` 는 반드시 화면에 보여야 한다**(§8-1 계약 · 판단 ③).
 *
 * 앞머리를 갈라 **신뢰도가 다른 값을 구분한다** — `제품 라벨`(그 봉지의 인쇄값) /
 * `제품 바코드`(그 제품의 DB 값) / `냉장고`(물려받은 값) / `웹검색`(방금 찾은 일반값) /
 * `저장된 값`(전에 찾아 둔 값) / `직접 입력`(사용자가 적은 값). 같은 표기로 두면 고칠지
 * 말지의 판단 근거가 사라진다.
 */
export function sourceLabelOfDraft(draft: NutritionDraft): string | null {
  if (isDraftEmpty(draft)) return null
  if (draft.source === null) return '직접 입력'
  if (SELF_DESCRIBING_PREFIXES.some((p) => draft.source?.startsWith(p))) return draft.source
  return `${draft.cached ? '저장된 값' : '웹검색'} · ${draft.source}`
}

export interface NutritionNote {
  /**
   * **기준과 숫자를 함께** 적은 한 줄(`100g 기준 · 350kcal · 탄 60g · 단 10g · 지 8g`).
   * 기준이 없으면 `null` 이다 — 기준 없는 숫자는 화면에 띄우지 않는다(판단 ①).
   */
  summary: string | null
  /** 사용자가 해야 할 일. 없으면 null. */
  warn: string | null
  /** 출처 줄. 값이 있을 때만. */
  source: string | null
}

const EMPTY_NOTE: NutritionNote = { summary: null, warn: null, source: null }

/** 입력칸 아래에 그릴 세 줄. 화면이 조건을 따로 적으면 규칙이 두 곳으로 갈라진다. */
export function noteOfDraft(draft: NutritionDraft): NutritionNote {
  const result = readDraft(draft)
  if (result.kind === 'empty') return EMPTY_NOTE

  const source = sourceLabelOfDraft(draft)
  if (result.kind === 'invalid') return { summary: null, warn: result.message, source }

  const { perUnit, basisAmount, basisUnit } = result.nutrition
  const shown = fromPerUnit(perUnit, basisAmount)
  const summary = [
    describeBasis(null, basisAmount, basisUnit),
    `${fmtMacro(shown.calories)}kcal`,
    `탄 ${fmtMacro(shown.carbG)}g`,
    `단 ${fmtMacro(shown.proteinG)}g`,
    `지 ${fmtMacro(shown.fatG)}g`,
  ].join(' · ')
  return { summary, warn: null, source }
}

/** 저장 성공 토스트에 덧붙일 한 조각 — `· 100g 기준 영양 포함`. 없으면 빈 문자열. */
export function savedNutritionSuffix(draft: NutritionDraft): string {
  const basis = basisTextOf(draft)
  const result = readDraft(draft)
  if (result.kind !== 'ok' || basis === null) return ''
  return ` · ${basis} 영양 포함`
}
