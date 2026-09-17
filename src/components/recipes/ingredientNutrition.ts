/**
 * 재료 한 줄의 **값 규칙** — 순수 함수만 둔다(task-014 · 가이드 §8-3).
 *
 * ── 🔴 `perUnit` 은 **1단위당** 값이다. 총량이 아니다 ───────────────────────
 * `양파 200g · 40kcal` 의 `perUnit.calories` 는 `40` 이 아니라 `0.2`(1g당) 다. 총량을
 * 넣으면 수량을 `300g` 으로 고치는 순간 값이 200배가 된다 — 되돌릴 근거가 사라진다.
 * 계약(`RecipeIngredientInput.perUnit`)과 사진 항목(`MealItemInput.perUnit`)이 같은 이유로
 * 같은 선택을 했다.
 *
 * ── 합계는 여기서 내지 않는다 ───────────────────────────────────────────────
 * 재료 → 합계 산술은 `src/lib/recipes/nutrition.ts` 의 `summarizeIngredientNutrition`
 * **하나뿐**이고 서버와 화면이 그 함수를 같이 부른다. 이 파일은 그 함수에 넣을 모양
 * (`rowsForSummary`)과 저장 요청에 실을 모양(`rowsToInput`)만 만든다.
 *
 * ── 사진 항목(`calendar/photoItems.ts`)의 규칙을 그대로 쓰지 않는 이유 ──────
 * 두 가지가 **의도적으로 다르다**:
 *  ① `withLookup` 은 검색 결과의 `amount`·`unit` 으로 항목을 덮어쓴다 — 재료에 그러면
 *     `돼지고기 300g` 이 `돼지고기 100g` 이 된다. **재료의 수량은 레시피 그 자체**라
 *     화면이 고쳐서는 안 된다.
 *  ② `changeUnit` 은 계열이 바뀌면 총량을 유지한 채 **수량을 다시 잡는다**(`400g`→`1인분`).
 *     같은 이유로 쓰지 않는다 — 대신 **영양을 비우고** 다시 찾게 한다.
 * 그리고 `photoItems.ts` 는 **달력 화면 소유**다. 여기서 import 하면 "달력을 고치면
 * 레시피가 깨진다"가 된다(Leader 가 공용 부품을 `components/common/` 으로 옮긴 그 이유).
 *
 * 이 파일은 브라우저에서 돈다 — `@/lib/recipes/taxonomy` 와 타입만 import 한다.
 */
import { DEFAULT_INGREDIENT_UNIT, DEFAULT_UNIT } from '@/lib/recipes/taxonomy'
// 서버가 물려받은 값에 붙이는 앞머리. **여기서 문자열을 다시 적지 않는다** — 서버가
// 바꾸면 화면이 조용히 못 알아보고 `저장된 값 · 냉장고 · …` 처럼 겹쳐 그린다.
import { INHERITED_SOURCE_PREFIX } from '@/lib/recipes/inherit'
import type { FillStatus } from '@/components/common/nutritionActions'
import type { IngredientNutritionRow } from '@/lib/recipes/nutrition'
import type {
  BarcodeProductDto,
  Macros,
  NutritionLookupDto,
  RecipeIngredientDto,
  RecipeIngredientInput,
} from '@/types/api'
import { fromNum, toNum } from './numText'

/**
 * 재료 한 줄의 화면 상태.
 *
 * `amount` 가 **문자열**인 것은 기존과 같다 — 숫자로 되돌려 넣으면 입력 중간 상태
 * (`''`·`'0'`·`'1.'`)가 사라져 커서가 튀고 지우기가 안 된다(`numText.ts` 머리말).
 */
export interface IngredientRow {
  /**
   * 목록 key · 비동기 검색 결과의 수신자.
   *
   * **index 를 key 로 쓰면 안 된다**: 30초짜리 검색이 도는 사이 가운데 줄을 지우면
   * 인덱스가 당겨지면서 **결과가 옆 줄에 붙는다.** `photoItems.PhotoEditItem.id` 가 같은
   * 이유로 같은 선택을 했다.
   */
  id: string
  name: string
  /** 입력 문자열 그대로. 숫자 변환은 `toNum` 한 곳에서만 한다. */
  amount: string
  unit: string
  /** **`unit` 1개당** 영양. `null` = 아직 안 찾음(0kcal 과 다르다 — 물·식초는 진짜 0이다). */
  perUnit: Macros | null
  /** `perUnit` 의 출처. `perUnit` 이 있는데 `null` 이면 **사용자가 손으로 적은 값**이다. */
  nutritionSource: string | null
  /** 찾을 때 쓴 이름 — 이 값과 지금 이름이 다르면 `staleName`(§4-4). */
  nutritionName: string | null
  /** `true` = 저장된 값, `false` = 방금 웹검색(계약 `NutritionLookupDto.cached`). */
  cached: boolean
}

/**
 * 한 줄의 검색 상태. 공용 `FillStatus`(pending·searching·found·notfound·failed·canceled)에
 * **재료에만 있는 한 갈래**를 더한다 — 검색 결과의 단위를 이 재료 단위로 바꿀 수 없는 경우.
 *
 * `noAmount`·`staleName` 은 여기 두지 않는다. 둘은 **행 값에서 유도되는 것**이라 상태로
 * 들면 값과 갈라진다(수량을 채웠는데 `noAmount` 가 남는 식).
 */
export type IngredientFillStatus = FillStatus | 'unitMismatch'

/**
 * 소수 4자리. **1단위당 값은 아주 작을 수 있다**(밥 1g당 탄수화물 0.3524g) — 1자리로 접으면
 * 300g 을 곱하는 순간 10% 넘게 틀어진다. 서버 `analysis/photo.toPerUnit` 과 같은 자리수다.
 */
export const round4 = (v: number): number =>
  Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : 0

export const round4Macros = (m: Macros): Macros => ({
  calories: round4(m.calories),
  carbG: round4(m.carbG),
  proteinG: round4(m.proteinG),
  fatG: round4(m.fatG),
})

// ── 단위 환산 ────────────────────────────────────────────────────────────────
//
// **넘나들 수 있는 것만 넘나든다.** g↔kg, ml↔L 은 배수 관계가 분명하다. 나머지는 전부
// `null`(못 바꾼다)이다 — 특히 `g`↔`ml` 은 물에서만 1:1 이고 기름에서는 틀리다
// (`photoItems.SCALE` 이 둘을 한 계열로 묶은 것과 **의도적으로 다르다**).

const MASS: Readonly<Record<string, number>> = { g: 1, kg: 1000 }
const VOLUME: Readonly<Record<string, number>> = { ml: 1, L: 1000 }

function baseScale(unit: string): { family: 'mass' | 'volume'; scale: number } | null {
  const m = MASS[unit]
  if (m !== undefined) return { family: 'mass', scale: m }
  const v = VOLUME[unit]
  if (v !== undefined) return { family: 'volume', scale: v }
  return null
}

/**
 * 1단위당 값을 다른 단위 기준으로 바꾼다. **못 바꾸면 `null`** 이고, 그때 호출부는
 * 값을 넣지 않거나(검색 결과) 비운다(단위 변경) — 어느 쪽도 지어내지 않는다.
 *
 * `0.2kcal/g` → kg 기준이면 `200kcal/kg`(×1000)이다. 나누는 방향을 뒤집으면 1000배 틀어지는데
 * **눈으로는 안 보인다** — 그래서 테스트로 고정한다.
 */
export function convertPerUnit(m: Macros, from: string, to: string): Macros | null {
  if (from === to) return m
  const f = baseScale(from)
  const t = baseScale(to)
  if (f === null || t === null || f.family !== t.family) return null
  const factor = t.scale / f.scale
  return {
    calories: m.calories * factor,
    carbG: m.carbG * factor,
    proteinG: m.proteinG * factor,
    fatG: m.fatG * factor,
  }
}

// ── 줄 만들기 ────────────────────────────────────────────────────────────────

let seq = 0
const nextId = (): string => {
  seq += 1
  return `ing-${seq}`
}

/**
 * 빈 줄 하나. 단위가 **`g`(`DEFAULT_INGREDIENT_UNIT`)로 시작하는 것은 의도다** — 검색 결과가
 * 질량·부피 기준으로만 오기 때문이고, 계수 단위로 시작하면 돋보기가 찾아온 값을 통째로
 * 버린다(그 상수의 머리말에 실측과 경위가 있다).
 */
export const emptyIngredient = (): IngredientRow => ({
  id: nextId(),
  name: '',
  amount: '',
  unit: DEFAULT_INGREDIENT_UNIT,
  perUnit: null,
  nutritionSource: null,
  nutritionName: null,
  cached: false,
})

/**
 * 수정 진입 — 저장된 재료를 화면 줄로.
 *
 * `cached: true` 인 이유: DB 에서 읽은 값은 **방금 검색한 값이 아니다.** 출처 줄이
 * `웹검색 · X` 라고 말하면 지금 막 찾아온 것처럼 읽힌다.
 */
export function rowFromDto(dto: RecipeIngredientDto): IngredientRow {
  return {
    id: nextId(),
    name: dto.name,
    amount: fromNum(dto.amount),
    unit: dto.unit ?? DEFAULT_UNIT,
    perUnit: dto.perUnit,
    nutritionSource: dto.nutritionSource,
    // 저장된 값에는 "무슨 이름으로 찾았는지"가 없다. 이름이 그대로라고 보는 것이 맞다 —
    // 아니라고 보면 수정 시트를 열자마자 모든 줄에 `옛 이름 기준` 이 붙는다.
    nutritionName: dto.perUnit === null ? null : dto.name,
    cached: true,
  }
}

// ── 값 바꾸기 (전부 새 객체를 돌려준다) ──────────────────────────────────────

/** 출처 문자열 상한 — 계약(`RecipeIngredientInput.nutritionSource`)이 80자로 못 박았다. */
export const NUTRITION_SOURCE_MAX = 80

/**
 * **자기가 이미 출처를 말하는 앞머리들.** `웹검색`·`저장된 값` 을 겹쳐 붙이지 않는다.
 * `바코드 ` 는 뒤에 번호가 붙으므로 공백까지 포함해 비교한다(`바코드 8801…`).
 */
const SELF_DESCRIBING_SOURCES = ['바코드 ', INHERITED_SOURCE_PREFIX] as const

const clampSource = (s: string): string => s.slice(0, NUTRITION_SOURCE_MAX)

/**
 * 검색 결과를 줄에 적용한다.
 *
 * 응답은 **`dto.amount` 기준값**이므로 1단위당으로 나눈 뒤, 이 재료의 단위로 환산한다.
 * 환산이 안 되면 **값을 넣지 않는다** — `100g` 기준 값을 `개` 수량에 곱하면
 * `계란 2개 = 2kcal` 같은 거짓이 저장된다.
 *
 * ⚠️ **이름·수량·단위는 건드리지 않는다.** 검색어를 넣었더니 화면의 수량이 사이트 표기로
 * 바뀌면 `돼지고기 300g` 이 `돼지고기 100g` 이 된다(`photoItems.withLookup` 과의 차이).
 */
export function applyLookup(
  row: IngredientRow,
  dto: NutritionLookupDto,
): { row: IngredientRow } | { mismatch: string } {
  const amount = Number.isFinite(dto.amount) && dto.amount > 0 ? dto.amount : 1
  const base: Macros = {
    calories: dto.calories / amount,
    carbG: dto.carbG / amount,
    proteinG: dto.proteinG / amount,
    fatG: dto.fatG / amount,
  }
  const converted = convertPerUnit(base, dto.unit, row.unit)
  if (converted === null) {
    return {
      // **수량까지 함께 말한다.** 단위만 바꾸라고 하면 `계란 3개` 가 `3g` 이 된 채로 남는다 —
      // 수량 환산은 우리가 대신 해 줄 수 없고(1개가 몇 g 인지 모른다) 사용자 몫이라고
      // 정했으므로(2026-09-15 사용자 확정), **고칠 곳을 빠짐없이 알려 주는 것**이 규약이다.
      mismatch: `'${dto.amount}${dto.unit}' 기준 값이라 '${row.unit}' 수량에 못 곱해요 — 단위와 수량을 '${dto.unit}' 기준으로 고친 뒤 다시 찾으세요`,
    }
  }
  return {
    row: {
      ...row,
      perUnit: round4Macros(converted),
      nutritionSource: clampSource(dto.source),
      nutritionName: row.name.trim(),
      cached: dto.cached,
    },
  }
}

/**
 * 바코드 조회 결과를 재료 줄에 싣는다(판단 ⑧ · 가이드 §7).
 *
 * ⚠️ **네 칸 중 하나라도 없으면 전부 넣지 않는다.** 계약이 "함께 차거나 함께 빈다"를
 * 강제하고(400), 통과하더라도 칼로리만 채운 줄이 `찾음` 으로 세어지면서 탄단지에 0 을
 * 보태 합계를 **조용히 낮춘다.**
 *
 * `divisor` 는 `servingRow` 가 수량을 어떻게 놓았는지와 **짝이 맞아야** 한다 — 제공량을
 * 옮겼으면 그 값으로, `1 개` 로 떨어졌으면 1 로 나눈다(= 제품 한 개당).
 */
export function applyBarcode(
  row: IngredientRow,
  p: BarcodeProductDto,
  usedServingAmount: boolean,
): IngredientRow {
  const { calories, carbG, proteinG, fatG } = p
  if (calories === null || carbG === null || proteinG === null || fatG === null) return row
  const divisor =
    usedServingAmount && p.servingAmount !== null && p.servingAmount > 0 ? p.servingAmount : 1
  return {
    ...row,
    perUnit: round4Macros({
      calories: calories / divisor,
      carbG: carbG / divisor,
      proteinG: proteinG / divisor,
      fatG: fatG / divisor,
    }),
    // 앞머리가 `바코드 <번호>` 여야 한다 — 웹검색한 일반값과 **그 제품 그 봉지의 표기값**은
    // 고칠지 말지의 판단이 다르다(가이드 §4-5).
    nutritionSource: clampSource(`바코드 ${p.barcode} · ${p.source}`),
    nutritionName: row.name.trim(),
    cached: false,
  }
}

/**
 * 단위 변경.
 *
 * | 바뀐 단위 | 하는 일 |
 * |---|---|
 * | `g`→`kg`, `ml`→`L` | `perUnit` 을 환산한다(×1000). **수량은 사용자 것이라 안 건드린다** |
 * | 계열을 넘음(`g`→`개`, `g`→`ml`) | **영양을 비운다** — 곱할 근거가 사라졌다 |
 *
 * ── 🔴 수량은 **어느 경우에도** 자동으로 안 고친다 (2026-09-15 사용자 확정) ──
 * `g`↔`kg` 처럼 배수가 분명한 쌍만 맞춰 주고 나머지를 두면 **어떤 단위 변경은 수량이
 * 따라오고 어떤 것은 안 따라오는** 화면이 된다 — 사용자는 매번 어느 쪽인지 확인해야 한다.
 * 그리고 `개`·`큰술`·`줌` 같은 계수 단위는 애초에 우리가 맞출 수 없다(`양배추 1개` 가 몇 g
 * 인지 모른다). 그래서 **전부 사용자가 맞추는 것**으로 정하고, 화면은 대신 **말해 준다**
 * (`cleared` 토스트 · `unitMismatch` 안내 문구 둘 다 수량을 함께 언급한다).
 *
 * `cleared` 가 `true` 면 호출부가 토스트로 알린다. 조용히 지우면 합계가 줄어든 이유를
 * 알 수 없다.
 */
export function withUnit(row: IngredientRow, unit: string): { row: IngredientRow; cleared: boolean } {
  if (unit === row.unit) return { row, cleared: false }
  if (row.perUnit === null) return { row: { ...row, unit }, cleared: false }
  const converted = convertPerUnit(row.perUnit, row.unit, unit)
  if (converted === null) {
    return {
      row: { ...row, unit, perUnit: null, nutritionSource: null, nutritionName: null, cached: false },
      cleared: true,
    }
  }
  return { row: { ...row, unit, perUnit: round4Macros(converted) }, cleared: false }
}

// ── 읽기 ────────────────────────────────────────────────────────────────────

/** 이름이 있는 줄만. **빈 이름은 저장에서 빠지므로** 합계·개수에서도 빠져야 한다. */
export const namedRows = (rows: readonly IngredientRow[]): IngredientRow[] =>
  rows.filter((r) => r.name.trim() !== '')

/**
 * 찾은 뒤 **이름이 바뀌었는가**.
 *
 * ⚠️ 이런 줄도 **합계에는 계속 들어간다.** 값이 저장되는 이상 서버는 그 줄을 세고, 화면만
 * 빼면 "화면이 보여준 합계"와 "저장된 합계"가 갈라진다 — 저장된 뒤에는 되돌릴 수 없다.
 * 화면은 빼는 대신 **말한다**(합계 카드의 `이름이 바뀐 재료 N개`).
 */
export const isStale = (row: IngredientRow): boolean =>
  row.perUnit !== null && row.nutritionName !== null && row.nutritionName !== row.name.trim()

/** 합계에 들어갈 수량이 있는가 — 0·빈칸은 곱할 것이 없다. */
export const hasAmount = (row: IngredientRow): boolean => {
  const n = toNum(row.amount)
  return n !== null && n > 0
}

/**
 * 출처 줄. **`source` 는 반드시 화면에 보여야 한다**(§8-1 계약).
 *
 * 앞머리를 다섯 갈래로 가른다 — `바코드`(제품 표기값) / `냉장고`(재고에서 물려받음) /
 * `저장된 값`(캐시·DB) / `웹검색`(방금) / `직접 입력`(사용자). 같은 표기로 두면 고칠지
 * 말지의 판단이 갈린다.
 *
 * ── 🔴 `냉장고 · …` 는 **덧붙이지 않고 그대로** 보여 준다 (task-015) ─────────
 * 서버가 재고의 영양을 물려줄 때 출처 앞에 `냉장고` 를 붙인다(`lib/recipes/inherit.ts`).
 * 그 문자열은 이미 **어디서 왔는지와 무슨 기준이었는지**를 함께 들고 있다
 * (`냉장고 · 제품 라벨 · 1회 제공량 30g`). 여기에 `저장된 값 · ` 을 또 얹으면
 *  ① 앞머리가 두 개가 되어 무엇이 출처인지 흐려지고,
 *  ② `저장된 값` 은 "전에 웹검색해 둔 값"을 뜻하던 말이라 **물려받은 값과 구분이 사라진다.**
 * 물려받은 값은 사용자가 손댄 적이 없는 값이라 고칠지 판단하는 근거가 특히 중요하다.
 *
 * ⚠️ 기준량(`1회 제공량 30g`)은 **이 문자열 안에만 남는다.** `RecipeIngredient` 에는
 *    `basisAmount` 칸이 없어서(계약), 여기서 잘라 버리면 무슨 기준이었는지 영영 알 수 없다.
 */
export function sourceLabelOf(row: IngredientRow): string | null {
  if (row.perUnit === null) return null
  if (row.nutritionSource === null) return '직접 입력'
  // 아래 앞머리들은 **자기가 이미 출처를 말한다** — `웹검색 · 바코드 …` 로 겹쳐 붙이지 않는다.
  if (SELF_DESCRIBING_SOURCES.some((p) => row.nutritionSource?.startsWith(p))) {
    return row.nutritionSource
  }
  return `${row.cached ? '저장된 값' : '웹검색'} · ${row.nutritionSource}`
}

/**
 * 재고에서 **물려받은 값**인가(task-015 판단 ⑤).
 *
 * 화면이 이 줄에 `냉장고` 배지를 붙이거나 안내를 다르게 적을 때 쓴다 — 문자열 비교를
 * 호출부마다 적으면 서버가 앞머리를 바꾼 날 한쪽만 조용히 어긋난다.
 */
export const isInherited = (row: IngredientRow): boolean =>
  row.perUnit !== null && (row.nutritionSource?.startsWith(INHERITED_SOURCE_PREFIX) ?? false)

export interface IngredientNote {
  /** 사용자가 **할 일이 있는** 문구. 없으면 null. */
  warn: string | null
  /** 출처 줄. 값이 있을 때만. */
  source: string | null
}

const EMPTY_NOTE: IngredientNote = { warn: null, source: null }

/**
 * 행 아래 상태 줄(가이드 §4-4).
 *
 * `perUnit === 0` 은 "0kcal" 이지 "안 찾음" 이 아니다 — 그 구분을 **값이 아니라 상태**가
 * 들고 있어야 한다(`orderItems.ts` 가 같은 함정을 이미 문서화했다).
 */
export function noteOf(
  row: IngredientRow,
  status: IngredientFillStatus | undefined,
  mismatch?: string | null,
): IngredientNote {
  const source = sourceLabelOf(row)

  switch (status) {
    case 'pending':
      return { warn: '영양 차례 기다리는 중', source: null }
    case 'searching':
      return { warn: '영양정보 찾는 중…', source: null }
    case 'unitMismatch':
      return {
        warn: mismatch ?? '검색 결과 단위를 이 재료 단위로 바꿀 수 없어요 — 단위와 수량을 함께 고친 뒤 다시 찾으세요',
        source,
      }
    case 'notfound':
      return { warn: '영양정보를 못 찾았어요 — 이름을 고쳐 돋보기로 다시 찾으세요', source }
    case 'failed':
      return {
        warn: '영양정보를 가져오지 못했어요 — 직접 입력하거나 돋보기로 다시 찾으세요',
        source,
      }
    case 'canceled':
      return { warn: '영양을 아직 찾지 않았어요 — 돋보기로 찾을 수 있어요', source }
    default:
      break
  }

  if (row.perUnit === null) return EMPTY_NOTE
  if (!hasAmount(row)) return { warn: '수량을 적어야 합계에 들어가요', source }
  if (isStale(row)) {
    return {
      warn: `지금 값은 '${row.nutritionName}' 기준입니다 — 이름을 바꿨으면 돋보기로 다시 찾으세요`,
      source,
    }
  }
  return { warn: null, source }
}

// ── 내보내기 ────────────────────────────────────────────────────────────────

/**
 * 합계 입력 모양. **화면이 직접 더하지 않는다** — 이 배열을
 * `summarizeIngredientNutrition(rows, servings)` 에 그대로 넘긴다(서버와 같은 함수).
 */
export const rowsForSummary = (rows: readonly IngredientRow[]): IngredientNutritionRow[] =>
  namedRows(rows).map((r) => ({ amount: toNum(r.amount), perUnit: r.perUnit }))

/**
 * 저장 요청 모양(`RecipeIngredientInput`).
 *
 * **네 칸은 함께 나가거나 함께 빠진다** — `perUnit` 이 없으면 `nutritionSource` 도 싣지
 * 않는다(계약: `perUnit` 없이 보낸 출처는 무시된다).
 */
export function rowsToInput(rows: readonly IngredientRow[]): RecipeIngredientInput[] {
  return namedRows(rows).map((r) => {
    const base: RecipeIngredientInput = {
      name: r.name.trim(),
      amount: toNum(r.amount),
      unit: r.unit,
    }
    if (r.perUnit === null) return base
    return { ...base, perUnit: round4Macros(r.perUnit), nutritionSource: r.nutritionSource }
  })
}

/** 아직 찾지 않은(또는 실패한) 줄 — 전체 검색의 대상. 이미 찾은 줄은 다시 태우지 않는다. */
export function pendingTargets(
  rows: readonly IngredientRow[],
  statusOf: (id: string) => IngredientFillStatus | undefined,
): { id: string; name: string }[] {
  return namedRows(rows)
    .filter((r) => {
      const s = statusOf(r.id)
      if (s === 'searching' || s === 'pending') return false
      return r.perUnit === null
    })
    .map((r) => ({ id: r.id, name: r.name.trim() }))
}

/**
 * 전체 검색 예상 시간(분). 실측 **32.9초/건**(2026-09-13)에 여유를 더해 35초로 잡는다.
 *
 * **이 숫자를 버튼에 적는 것이 이 화면에서 가장 중요한 문구다** — 재료 8개면 4~5분이고,
 * 그걸 모르고 누르면 멈춘 줄 안다.
 */
export const fillEtaMinutes = (count: number): number => Math.max(1, Math.ceil((count * 35) / 60))
