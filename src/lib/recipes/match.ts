/**
 * 레시피 재료 ↔ 냉장고 재고 대조 — **보유/부족은 파생값이다.**
 *
 * 저장 플래그로 두지 않는 이유(§7-3, [[derived-state-not-incremental]]): 장보기·사용·폐기·
 * 유통기한 자동폐기로 재고는 여러 경로에서 바뀌는데, 그중 하나라도 레시피 쪽 플래그를
 * 되돌리지 않으면 값이 굳는다. 되돌리는 경로를 전부 기억하는 것보다 **조회할 때마다
 * 다시 세는 편이 싸고 틀리지 않는다.**
 *
 * 재고가 비어 있으면 전부 `부족` 이다 — 그게 정상이다(Phase 4 전까지 냉장고 등록 UI가
 * 없다). **거짓 `보유` 를 만들지 않는 것**이 이 모듈의 유일한 목표다.
 *
 * N+1 회피: 레시피 N건을 그릴 때 재고를 건건이 조회하지 않는다. `loadInventoryIndex()`
 * 로 사용자의 재고를 **한 번** 읽어 인덱스를 만들고, 그 인덱스를 N건에 돌려 쓴다.
 */
import type { IngredientNutritionDto, Macros, RecipeIngredientDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { readStoredNutrition } from '@/lib/inventory/nutrition'

/**
 * 부분 일치로 인정하는 최소 길이.
 *
 * 데모는 `x.includes(y) || y.includes(x)` 만 본다. 그대로 두면 재고에 `물` 한 글자가
 * 있을 때 `물엿`·`물냉면` 이 전부 `보유` 가 된다. 한 글자는 **완전히 같을 때만** 인정한다.
 */
export const MIN_PARTIAL_MATCH_LEN = 2

export interface InventoryRow {
  /** 재고 행 id. 차감 제안(§7-5)처럼 **그 행을 실제로 고쳐야** 하는 쪽만 쓴다. */
  id?: string
  name: string
  normalizedName: string
  quantity: number
  /**
   * 재료비 계산(Phase 4 `inventory/cost.ts`)에만 쓰인다 — 보유/부족 판정은 단위·금액을
   * 보지 않는다. **선택 필드로 둔 이유**: 목록·상세의 배지만 그리는 호출부가 금액
   * 컬럼까지 읽을 이유가 없고, 기존 호출부(테스트 포함)를 깨지 않기 위해서다.
   */
  unit?: string
  /** 원/단위. **모르면 `null` 이고 `0` 이 아니다**(0 은 "공짜"로 합산된다). */
  unitPrice?: number | null
  /**
   * 1단위당 영양 + 기준량 + 출처(task-015). 레시피 재료가 **비어 있을 때만** 물려받는다
   * (판단 ⑤ · `lib/recipes/inherit.ts`).
   *
   * ⚠️ `nutrition.perUnit` 은 **`nutrition.basisUnit` 1개당**이다 — 위 `unit`(재고 단위)
   * 1개당이 아니다. 라벨이 `100g당` 인데 재고를 `1개` 로 셀 수 있기 때문이고, 그래서
   * 물려줄 때는 `basisUnit → 재료 unit` 환산이 성립할 때만 물려준다.
   *
   * **선택 필드**로 둔 이유는 `unit`·`unitPrice` 와 같다 — 배지만 그리는 호출부와 기존
   * 테스트가 영양 칸을 모른 채 이 타입을 만들 수 있어야 한다.
   */
  nutrition?: IngredientNutritionDto | null
}

interface IndexEntry {
  key: string
  name: string
  row: InventoryRow
}

export interface InventoryIndex {
  /** 정규화 키 → 표시용 재고 이름 */
  readonly exact: ReadonlyMap<string, string>
  /** 정규화 키 → 재고 행. 이름 말고 수량·단위·단가까지 필요한 쪽(재료비)이 쓴다. */
  readonly rows: ReadonlyMap<string, InventoryRow>
  /** 부분 일치 스캔용. **키 길이 내림차순** — 가장 구체적인 재고가 먼저 걸린다. */
  readonly entries: readonly IndexEntry[]
}

export const EMPTY_INVENTORY_INDEX: InventoryIndex = { exact: new Map(), rows: new Map(), entries: [] }

/**
 * 재고 행 → 인덱스.
 *
 * `quantity <= 0` 은 제외한다. 설계상 전량 소비하면 행이 사라지지만(§7-3), 남아 있는
 * 0 짜리 행을 `보유` 로 세면 "있다고 해서 갔는데 없는" 상황이 된다.
 *
 * 저장된 `normalizedName` 을 그대로 믿지 않고 다시 정규화한다 — 정규화 규칙이 바뀌면
 * 예전에 저장된 키는 낡은 규칙으로 만들어진 것이라 레시피 쪽 키와 안 맞는다.
 */
export function buildInventoryIndex(rows: readonly InventoryRow[]): InventoryIndex {
  const exact = new Map<string, string>()
  const rowsByKey = new Map<string, InventoryRow>()
  const entries: IndexEntry[] = []
  for (const row of rows) {
    if (!Number.isFinite(row.quantity) || row.quantity <= 0) continue
    const key = normalizeIngredientName(row.normalizedName) || normalizeIngredientName(row.name)
    if (key === '') continue
    if (!exact.has(key)) {
      exact.set(key, row.name)
      rowsByKey.set(key, row)
    }
    entries.push({ key, name: row.name, row })
  }
  entries.sort((a, b) => b.key.length - a.key.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return { exact, rows: rowsByKey, entries }
}

/**
 * 사용자의 재고를 **한 번** 읽어 인덱스로 만든다. 목록 N건이 이 하나를 나눠 쓴다.
 *
 * Phase 4 에서 `unit`·`unitPrice` 를 함께 읽는다 — 레시피 상세가 보유/부족 배지와
 * 재료 총액을 **같은 한 번의 조회**로 그리게 하기 위해서다. 따로 읽으면 그 사이
 * 재고가 바뀌었을 때 배지와 금액이 서로 다른 시점을 가리킨다.
 */
export async function loadInventoryIndex(userId: string): Promise<InventoryIndex> {
  const rows = await prisma.inventoryItem.findMany({
    where: { userId },
    select: {
      id: true,
      name: true,
      normalizedName: true,
      quantity: true,
      unit: true,
      unitPrice: true,
      // task-015: 레시피 재료가 물려받을 값. **같은 한 번의 조회**에 실어 보낸다 — 따로
      // 읽으면 그 사이 재고가 바뀌었을 때 배지·금액·영양이 서로 다른 시점을 가리킨다.
      perUnitCalories: true,
      perUnitCarbG: true,
      perUnitProteinG: true,
      perUnitFatG: true,
      nutritionBasisAmount: true,
      nutritionBasisUnit: true,
      nutritionSource: true,
    },
  })
  return buildInventoryIndex(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      normalizedName: row.normalizedName,
      quantity: row.quantity,
      unit: row.unit,
      // Prisma `Decimal` → number. 그대로 두면 곱셈이 `[object Object]` 로 흘러간다.
      unitPrice: row.unitPrice === null ? null : Number(row.unitPrice),
      nutrition: readStoredNutrition(row),
    })),
  )
}

/**
 * 정규화 키 하나를 재고와 대조한다. 매칭된 **재고 쪽 표시 이름**을 돌려준다(없으면 null).
 *
 * 양방향 부분 일치: 레시피 `돼지고기앞다리살` 은 재고 `돼지고기` 로 만들 수 있고,
 * 레시피 `두부` 는 재고 `찌개용두부` 로 만들 수 있다.
 */
export function matchNormalized(index: InventoryIndex, key: string): string | null {
  if (key === '') return null
  const exact = index.exact.get(key)
  if (exact !== undefined) return exact
  if (key.length < MIN_PARTIAL_MATCH_LEN) return null
  for (const entry of index.entries) {
    if (entry.key.length < MIN_PARTIAL_MATCH_LEN) continue
    if (entry.key.includes(key) || key.includes(entry.key)) return entry.name
  }
  return null
}

/**
 * 정규화 키 하나를 재고와 대조해 **재고 행**을 돌려준다(`matchNormalized` 와 같은 규칙).
 *
 * 재료비 계산이 쓴다 — 이름만으로는 단가를 알 수 없고, 매칭 규칙을 한 벌 더 만들면
 * "배지는 보유인데 금액은 제외"처럼 두 표시가 어긋난다.
 */
export function matchInventoryRow(index: InventoryIndex, key: string): InventoryRow | null {
  if (key === '') return null
  const exact = index.rows.get(key)
  if (exact !== undefined) return exact
  if (key.length < MIN_PARTIAL_MATCH_LEN) return null
  for (const entry of index.entries) {
    if (entry.key.length < MIN_PARTIAL_MATCH_LEN) continue
    if (entry.key.includes(key) || key.includes(entry.key)) return entry.row
  }
  return null
}

export interface IngredientRow {
  id: string
  order: number
  name: string
  normalizedName: string
  amount: number | null
  unit: string | null
  note: string | null
  optional: boolean

  /**
   * **1단위당** 영양(task-014). Prisma 행이 네 칸을 따로 들고 있으므로 여기서도 따로 받아
   * `annotateIngredient` 가 `Macros` 로 접는다.
   *
   * **선택 필드로 둔 이유**는 `InventoryRow.unit`·`unitPrice` 와 같다 — 기존 호출부(테스트
   * 포함)가 영양 칸을 읽지 않고도 이 타입을 만들 수 있어야 한다.
   */
  perUnitCalories?: number | null
  perUnitCarbG?: number | null
  perUnitProteinG?: number | null
  perUnitFatG?: number | null
  nutritionSource?: string | null
}

/**
 * 네 칸 → `Macros | null`.
 *
 * **하나라도 비면 통째로 `null`** 이다. 빈 칸을 0 으로 채우면 그 재료가 합계에서 "찾음"으로
 * 세어지면서 탄단지에 조용히 0 을 보탠다 — 저장 경로가 네 칸을 함께 쓰도록 강제하지만
 * (`dto.parsePerUnit`), 읽는 쪽도 **저장된 모양을 믿지 않는다**(`readTags`·`readAiFilled` 와
 * 같은 규약).
 */
function readPerUnit(row: IngredientRow): Macros | null {
  const v = [row.perUnitCalories, row.perUnitCarbG, row.perUnitProteinG, row.perUnitFatG]
  if (v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null
  const [calories, carbG, proteinG, fatG] = v as number[]
  return { calories, carbG, proteinG, fatG }
}

/** 재료 한 줄 → DTO. `owned`·`matchedName` 은 **저장된 값이 아니라 지금 센 값**이다. */
export function annotateIngredient(
  index: InventoryIndex,
  row: IngredientRow,
): RecipeIngredientDto {
  const matchedName = matchNormalized(index, normalizeIngredientName(row.normalizedName || row.name))
  const perUnit = readPerUnit(row)
  return {
    id: row.id,
    order: row.order,
    name: row.name,
    amount: row.amount,
    unit: row.unit,
    note: row.note,
    optional: row.optional,
    owned: matchedName !== null,
    matchedName,
    perUnit,
    nutritionSource: perUnit === null ? null : (row.nutritionSource ?? null),
  }
}

export function annotateIngredients(
  index: InventoryIndex,
  rows: readonly IngredientRow[],
): RecipeIngredientDto[] {
  return [...rows]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((row) => annotateIngredient(index, row))
}

/** 목록 카드의 `재료 3/7` 배지용 — 재료 행 전체를 DTO 로 만들지 않고 개수만 센다. */
export function countOwned(
  index: InventoryIndex,
  rows: readonly { normalizedName: string }[],
): number {
  let owned = 0
  for (const row of rows) {
    if (matchNormalized(index, normalizeIngredientName(row.normalizedName)) !== null) owned += 1
  }
  return owned
}
