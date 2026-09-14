/**
 * 바코드 조회 결과 → 등록 폼 초기값.
 *
 * **모르는 값은 비워 둔다.** 조리 시간·나라·난이도는 제품 바코드로 알 수 없으므로
 * (`BarcodeProductDto` 에 없다) 기본값만 두고 사용자가 채우게 한다. 지어내면
 * "15분 · 한식"으로 저장돼 추천에서 엉뚱하게 걸린다.
 *
 * ── task-014: 조회 결과의 영양을 **재료 줄에 싣는다**(판단 ⑧) ──────────────
 * `BarcodeProductDto` 에는 이미 영양이 있다 — 그 값을 재료의 `perUnit`(1단위당)으로 옮기면
 * **웹검색 없이 바로 합산에 참여한다.** 출처 앞머리는 `바코드 <번호>` 라 웹검색한 일반값과
 * 구분된다(그 제품 그 봉지의 표기값이라 고칠지 말지의 판단이 다르다 — 가이드 §4-5).
 */
import { DEFAULT_UNIT, isKnownUnit } from '@/lib/recipes/taxonomy'
import { fromNum } from './numText'
import { applyBarcode, emptyIngredient, type IngredientRow } from './ingredientNutrition'
import type { BarcodeProductDto } from '@/types/api'

export interface BarcodeDraft {
  /** 어느 코드에서 왔는지 — 저장 요청(`POST /api/barcode/register`)이 함께 보낸다. */
  barcode: string
  title: string
  calories: string
  carb: string
  protein: string
  fat: string
  /** 제품 자체를 재료 한 줄로 둔다 — 냉장고 재고 매칭이 이름으로 걸린다(§7-1(1)) */
  ingredients: IngredientRow[]
  /** 저장돼도 출처가 남게 `summary` 로 들어간다 */
  summary: string
  /** 결과 카드에 그대로 띄우는 한 줄 */
  sourceLine: string
  /** `1회 제공량 460g` — 모르면 null */
  servingLine: string | null
}

/** 1회 제공량을 재료 수량으로 쓸 수 있는가 — 단위를 모르면 못 쓴다. */
export const usesServingAmount = (p: BarcodeProductDto): boolean =>
  p.servingAmount !== null && p.servingAmount > 0 && isKnownUnit(p.servingUnit)

/**
 * 1회 제공량을 재료 수량으로 옮긴다. 단위를 모르거나 목록(`UNITS`)에 없으면 **수량을
 * 옮기지 않고** `1 개`로 둔다 — `300 (알 수 없는 단위)` 을 `300개`로 바꾸면 재고 매칭과
 * 재료비가 300배 틀어진다.
 *
 * 영양은 그 **수량 규칙과 짝을 맞춰** 나눈다(`applyBarcode` 의 `usedServingAmount`) —
 * 제공량을 옮겼으면 `1 servingUnit 당`, `1 개` 로 떨어졌으면 `제품 한 개당` 이다.
 */
function servingRow(p: BarcodeProductDto): IngredientRow {
  const usable = usesServingAmount(p)
  const row: IngredientRow = {
    ...emptyIngredient(),
    name: p.name,
    amount: usable ? fromNum(p.servingAmount) : '1',
    unit: usable ? (p.servingUnit as string) : DEFAULT_UNIT,
  }
  return applyBarcode(row, p, usable)
}

export function servingLineOf(p: BarcodeProductDto): string | null {
  if (p.servingAmount === null || !p.servingUnit) return null
  return `1회 제공량 ${p.servingAmount.toLocaleString('ko-KR')}${p.servingUnit}`
}

export function draftFromProduct(p: BarcodeProductDto): BarcodeDraft {
  const brand = p.brand?.trim()
  const serving = servingLineOf(p)
  return {
    barcode: p.barcode,
    title: brand && !p.name.includes(brand) ? `${brand} ${p.name}` : p.name,
    calories: fromNum(p.calories),
    carb: fromNum(p.carbG),
    protein: fromNum(p.proteinG),
    fat: fromNum(p.fatG),
    ingredients: [servingRow(p)],
    // 출처는 **저장 후에도 남아야** 한다. `sourceType='BARCODE'` 가 "바코드로 등록했다"까지는
    // 말해 주지만 **어느 DB 에서 왔는지**(openfoodfacts/websearch)는 못 말한다 — 값을 고칠지
    // 판단하려면 그게 필요하므로 요약에도 남긴다(§7-1(1) "결과 카드에 항상 출처를 표시").
    summary: `바코드 ${p.barcode} · 출처: ${p.source}`,
    sourceLine: `출처: ${p.source} · 값은 참고용이니 저장 전에 확인하세요`,
    servingLine: serving,
  }
}
