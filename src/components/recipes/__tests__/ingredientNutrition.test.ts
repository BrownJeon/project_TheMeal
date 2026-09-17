/**
 * 재료 줄의 **값 규칙** 회귀 테스트 — task-014 화면 몫.
 *
 * (서버 몫은 `src/lib/recipes/__tests__/ingredientNutrition.test.ts` 에 따로 있다. 같은
 *  이름이지만 이쪽은 **화면이 만드는 값**을, 저쪽은 **서버가 저장하는 값**을 고정한다.)
 *
 * ── 왜 테스트로 고정하나 ────────────────────────────────────────────────────
 * 여기 오류는 **눈으로 안 잡힌다.** 단위 환산의 방향이 뒤집히면 값이 1000배가 되는데
 * 화면에는 그냥 큰 숫자로 보이고, 총량과 1인분을 섞으면 "그럴듯한" 숫자가 나온다.
 * 저장된 뒤에는 어느 기준이었는지 알 방법이 없어 되돌릴 수 없다.
 *
 * 고정하는 계약:
 *  1. `perUnit` 은 **1단위당**이다 — 총량을 넣으면 수량을 고치는 순간 배수가 틀어진다
 *  2. 단위 환산은 **같은 계열 안에서만** 된다(`g`↔`kg`, `ml`↔`L`). `g`↔`ml` 은 **안 된다**
 *  3. 검색 결과가 이 재료 단위로 안 바뀌면 **값을 넣지 않는다**(`계란 2개 = 2kcal` 방지)
 *  4. 검색은 **이름·수량·단위를 건드리지 않는다**(`돼지고기 300g` → `100g` 방지)
 *  5. `perUnit` 네 칸은 **함께 차거나 함께 빈다** — 칼로리만 채우면 합계가 조용히 낮아진다
 *  6. **합산은 총량, 영양칸은 1인분** — `perServing = total ÷ servings`, 반올림은 마지막 한 번
 *  7. 부분합은 **부분합이라고 말한다** — 몇 개 중 몇 개인지가 요약에 있다
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  applyBarcode,
  applyLookup,
  convertPerUnit,
  emptyIngredient,
  fillEtaMinutes,
  isInherited,
  isStale,
  noteOf,
  pendingTargets,
  rowFromDto,
  rowsForSummary,
  rowsToInput,
  sourceLabelOf,
  withUnit,
  type IngredientRow,
} from '../ingredientNutrition'
import { summarizeIngredientNutrition } from '../../../lib/recipes/nutrition'
import type {
  BarcodeProductDto,
  Macros,
  NutritionLookupDto,
  RecipeIngredientDto,
} from '../../../types/api'

const macros = (c: number, carb: number, p: number, f: number): Macros => ({
  calories: c,
  carbG: carb,
  proteinG: p,
  fatG: f,
})

const row = (part: Partial<IngredientRow>): IngredientRow => ({ ...emptyIngredient(), ...part })

const lookup = (part: Partial<NutritionLookupDto> = {}): NutritionLookupDto => ({
  name: '양파',
  amount: 100,
  unit: 'g',
  calories: 39,
  carbG: 9,
  proteinG: 1,
  fatG: 0.1,
  source: '식품안전나라',
  cached: false,
  ...part,
})

// ── ② 단위 환산 ─────────────────────────────────────────────────────────────

test('같은 단위면 그대로 — 0.2kcal/g 는 g 기준에서 0.2 다', () => {
  const m = macros(0.2, 0.05, 0.01, 0.001)
  assert.deepEqual(convertPerUnit(m, 'g', 'g'), m)
})

test('g → kg 은 ×1000 이다 (나누는 방향이 뒤집히면 1000배 틀어진다)', () => {
  assert.deepEqual(convertPerUnit(macros(0.2, 0.05, 0.01, 0.001), 'g', 'kg'), {
    calories: 200,
    carbG: 50,
    proteinG: 10,
    fatG: 1,
  })
})

test('kg → g 은 ÷1000 이다', () => {
  assert.deepEqual(convertPerUnit(macros(200, 50, 10, 1), 'kg', 'g'), {
    calories: 0.2,
    carbG: 0.05,
    proteinG: 0.01,
    fatG: 0.001,
  })
})

test('ml → L 도 ×1000', () => {
  assert.equal(convertPerUnit(macros(0.4, 0, 0, 0), 'ml', 'L')?.calories, 400)
})

test('🔴 g ↔ ml 은 못 바꾼다 — 1:1 은 물에만 맞고 기름에는 틀리다', () => {
  assert.equal(convertPerUnit(macros(0.2, 0, 0, 0), 'g', 'ml'), null)
  assert.equal(convertPerUnit(macros(0.2, 0, 0, 0), 'ml', 'g'), null)
})

test('계열을 넘으면 못 바꾼다 — g→개, 개→인분', () => {
  assert.equal(convertPerUnit(macros(0.2, 0, 0, 0), 'g', '개'), null)
  assert.equal(convertPerUnit(macros(70, 0, 0, 0), '개', '인분'), null)
})

// ── ①③④ 검색 결과 적용 ─────────────────────────────────────────────────────

test('검색 결과는 기준량으로 나눠 **1단위당**으로 들어간다', () => {
  const res = applyLookup(row({ name: '양파', amount: '200', unit: 'g' }), lookup())
  assert.ok('row' in res)
  assert.deepEqual(res.row.perUnit, { calories: 0.39, carbG: 0.09, proteinG: 0.01, fatG: 0.001 })
  assert.equal(res.row.nutritionSource, '식품안전나라')
  assert.equal(res.row.nutritionName, '양파')
})

test('🔴 검색은 이름·수량·단위를 건드리지 않는다 (`돼지고기 300g` 이 `100g` 이 되면 안 된다)', () => {
  const before = row({ name: '돼지고기', amount: '300', unit: 'g' })
  const res = applyLookup(before, lookup({ name: '돼지고기', amount: 100, calories: 242 }))
  assert.ok('row' in res)
  assert.equal(res.row.name, '돼지고기')
  assert.equal(res.row.amount, '300')
  assert.equal(res.row.unit, 'g')
  assert.equal(res.row.perUnit?.calories, 2.42)
})

test('kg 짜리 재료에 100g 기준 결과가 오면 환산해서 들어간다', () => {
  const res = applyLookup(row({ name: '양파', amount: '1.2', unit: 'kg' }), lookup())
  assert.ok('row' in res)
  assert.equal(res.row.perUnit?.calories, 390)
})

test('🔴 단위를 못 바꾸면 값을 넣지 않고 이유를 돌려준다 (`계란 2개 = 2kcal` 방지)', () => {
  const res = applyLookup(row({ name: '계란', amount: '2', unit: '개' }), lookup({ name: '계란' }))
  assert.ok('mismatch' in res)
  assert.match(res.mismatch, /100g/)
  assert.match(res.mismatch, /개/)
})

test('기준량이 0 이면 1 로 본다 — 0 으로 나눠 Infinity 를 저장하지 않는다', () => {
  const res = applyLookup(row({ unit: 'g' }), lookup({ amount: 0, calories: 39 }))
  assert.ok('row' in res)
  assert.equal(res.row.perUnit?.calories, 39)
})

test('1단위당 값은 소수 4자리까지 남긴다 — 1자리로 접으면 300g 에서 10% 넘게 틀어진다', () => {
  const res = applyLookup(row({ unit: 'g' }), lookup({ carbG: 35.24 }))
  assert.ok('row' in res)
  assert.equal(res.row.perUnit?.carbG, 0.3524)
})

// ── 단위 변경 ───────────────────────────────────────────────────────────────

test('g → kg 은 영양을 환산하고 **수량은 사용자 것이라 안 건드린다**', () => {
  const { row: next, cleared } = withUnit(
    row({ amount: '200', unit: 'g', perUnit: macros(0.39, 0.09, 0.01, 0.001) }),
    'kg',
  )
  assert.equal(cleared, false)
  assert.equal(next.amount, '200')
  assert.equal(next.perUnit?.calories, 390)
})

test('🔴 계열이 바뀌면 영양을 **비운다** — 곱할 근거가 사라졌다', () => {
  const { row: next, cleared } = withUnit(
    row({ amount: '200', unit: 'g', perUnit: macros(0.39, 0.09, 0.01, 0.001), nutritionSource: 'X' }),
    '개',
  )
  assert.equal(cleared, true)
  assert.equal(next.perUnit, null)
  assert.equal(next.nutritionSource, null)
  assert.equal(next.nutritionName, null)
  assert.equal(next.amount, '200')
})

test('영양이 없던 줄은 단위만 바뀌고 아무 일도 없다', () => {
  const { cleared } = withUnit(row({ unit: 'g' }), '개')
  assert.equal(cleared, false)
})

// ── ⑤ 바코드 ────────────────────────────────────────────────────────────────

const product: BarcodeProductDto = {
  barcode: '8801007014302',
  name: '김치찌개 밀키트',
  brand: '비비고',
  servingAmount: 460,
  servingUnit: 'g',
  calories: 290,
  carbG: 18,
  proteinG: 19,
  fatG: 15,
  source: 'openfoodfacts',
}

test('바코드: 제공량을 수량으로 썼으면 그 값으로 나눈다(1 servingUnit 당)', () => {
  const next = applyBarcode(row({ name: product.name, amount: '460', unit: 'g' }), product, true)
  assert.equal(next.perUnit?.calories, round4(290 / 460))
  assert.equal(next.nutritionSource, '바코드 8801007014302 · openfoodfacts')
})

test('바코드: 제공량을 못 썼으면 `1 개당` = 제품 한 개당이다', () => {
  const next = applyBarcode(row({ name: product.name, amount: '1', unit: '개' }), product, false)
  assert.equal(next.perUnit?.calories, 290)
})

test('🔴 바코드: 네 칸 중 하나라도 null 이면 **전부 넣지 않는다**', () => {
  const next = applyBarcode(row({ unit: 'g' }), { ...product, fatG: null }, true)
  assert.equal(next.perUnit, null)
  assert.equal(next.nutritionSource, null)
})

test('바코드 출처는 `바코드 …` 앞머리를 그대로 보여 준다(웹검색과 구분된다)', () => {
  const next = applyBarcode(row({ name: '밀키트', amount: '1', unit: '개' }), product, false)
  assert.equal(sourceLabelOf(next), '바코드 8801007014302 · openfoodfacts')
})

// ── 출처 · 상태 줄 ──────────────────────────────────────────────────────────

test('출처 앞머리가 네 갈래로 갈린다 — 웹검색 / 저장된 값 / 직접 입력 / 없음', () => {
  const found = row({ perUnit: macros(1, 0, 0, 0), nutritionSource: '식품안전나라', cached: false })
  assert.equal(sourceLabelOf(found), '웹검색 · 식품안전나라')
  assert.equal(sourceLabelOf({ ...found, cached: true }), '저장된 값 · 식품안전나라')
  assert.equal(sourceLabelOf({ ...found, nutritionSource: null }), '직접 입력')
  assert.equal(sourceLabelOf(row({})), null)
})

test('🔴 냉장고에서 물려받은 값은 앞머리를 겹쳐 붙이지 않는다 (task-015)', () => {
  // 서버(`lib/recipes/inherit.inheritedSource`)가 `냉장고 · <원 출처>` 로 넣어 준다.
  // `rowFromDto` 는 저장된 값이라 `cached: true` 가 되는데, 그대로 두면
  // `저장된 값 · 냉장고 · 제품 라벨 · 100g당` 처럼 출처가 두 개인 문장이 된다.
  const inherited = rowFromDto({
    id: 'x',
    order: 1,
    name: '두부',
    amount: 200,
    unit: 'g',
    note: null,
    optional: false,
    owned: true,
    matchedName: '두부',
    perUnit: macros(3.5, 0.6, 0.1, 0.08),
    nutritionSource: '냉장고 · 제품 라벨 · 100g당',
  })
  assert.equal(sourceLabelOf(inherited), '냉장고 · 제품 라벨 · 100g당')
  assert.equal(isInherited(inherited), true)

  // ⚠️ 기준량(`100g당`)은 이 문자열 안에만 남는다 — `RecipeIngredient` 에 기준량 칸이 없다.
  assert.match(sourceLabelOf(inherited) ?? '', /100g당/)

  // 물려받지 않은 값은 그대로다.
  const searched = row({ perUnit: macros(1, 0, 0, 0), nutritionSource: '식품안전나라', cached: true })
  assert.equal(isInherited(searched), false)
  assert.equal(sourceLabelOf(searched), '저장된 값 · 식품안전나라')
  // 값이 없으면 물려받은 것도 아니다(출처만 남은 줄은 만들지 않는다).
  assert.equal(isInherited(row({ nutritionSource: '냉장고 · 제품 라벨' })), false)
})

test('🔴 404 는 값을 덮지 않는다 — 못 찾음 문구가 붙어도 기존 출처가 남는다', () => {
  const r = row({
    name: '양파',
    amount: '200',
    perUnit: macros(0.39, 0, 0, 0),
    nutritionSource: '식품안전나라',
    nutritionName: '양파',
    cached: true,
  })
  const note = noteOf(r, 'notfound')
  assert.match(note.warn ?? '', /못 찾았어요/)
  assert.equal(note.source, '저장된 값 · 식품안전나라')
})

test('수량이 비면 "합계에 안 들어간다"를 말한다 — `소금 약간` 을 몇 번씩 검색하지 않게', () => {
  const r = row({ name: '소금', amount: '', perUnit: macros(0, 0, 0, 0), nutritionName: '소금' })
  assert.match(noteOf(r, 'found').warn ?? '', /수량/)
})

test('이름을 고치면 값은 남고 `옛 이름 기준` 문구가 붙는다', () => {
  const r = row({
    name: '삼겹살',
    amount: '300',
    perUnit: macros(2.42, 0, 0, 0),
    nutritionName: '돼지고기',
  })
  assert.equal(isStale(r), true)
  assert.match(noteOf(r, 'found').warn ?? '', /돼지고기/)
})

test('손으로 적은 값은 stale 이 될 수 없다(찾은 이름이 없다)', () => {
  assert.equal(isStale(row({ perUnit: macros(1, 0, 0, 0) })), false)
})

test('아무 것도 안 한 줄에는 상태 줄이 없다', () => {
  assert.deepEqual(noteOf(row({ name: '양파' }), undefined), { warn: null, source: null })
})

// ── ⑤ 저장 변환 ────────────────────────────────────────────────────────────

test('🔴 `perUnit` 이 없으면 출처도 안 싣는다 — 네 칸은 함께 나가거나 함께 빠진다', () => {
  const [a, b] = rowsToInput([
    row({ name: '양파', amount: '200', unit: 'g', perUnit: macros(0.39, 0.09, 0.01, 0.001), nutritionSource: 'X' }),
    row({ name: '소금', amount: '', unit: 'g', nutritionSource: '없어야 한다' }),
  ])
  assert.deepEqual(a, {
    name: '양파',
    amount: 200,
    unit: 'g',
    perUnit: { calories: 0.39, carbG: 0.09, proteinG: 0.01, fatG: 0.001 },
    nutritionSource: 'X',
  })
  assert.deepEqual(b, { name: '소금', amount: null, unit: 'g' })
})

test('이름이 빈 줄은 저장에서 빠진다 — 합계 분모에서도 빠져야 한다', () => {
  const rows = [row({ name: '양파', amount: '1' }), row({ name: '  ' })]
  assert.equal(rowsToInput(rows).length, 1)
  assert.equal(rowsForSummary(rows).length, 1)
})

// ── ⑥⑦ 총량 ↔ 1인분 (화면이 서버와 **같은 함수**를 부른다) ────────────────

test('🔴 합계는 총량, 영양칸은 1인분 — 둘을 섞으면 저장값이 배수로 틀어진다', () => {
  const rows = [
    row({ name: '양파', amount: '200', unit: 'g', perUnit: macros(0.39, 0.09, 0.01, 0.001) }),
    row({ name: '삼겹살', amount: '300', unit: 'g', perUnit: macros(2.42, 0, 0.17, 0.2) }),
  ]
  const s = summarizeIngredientNutrition(rowsForSummary(rows), 2)
  // 200×0.39 + 300×2.42 = 78 + 726 = 804
  assert.equal(s.total.calories, 804)
  assert.equal(s.perServing.calories, 402)
  assert.equal(s.servings, 2)
  assert.equal(s.partial, false)
  assert.equal(s.countedCount, 2)
})

test('🔴 반올림은 마지막 한 번뿐이다 — 총량을 먼저 접고 나누면 1인분이 틀어진다', () => {
  const rows = [row({ name: '가루', amount: '1', unit: 'g', perUnit: macros(0, 0.05, 0, 0) })]
  const s = summarizeIngredientNutrition(rowsForSummary(rows), 2)
  assert.equal(s.total.carbG, 0.1) // 0.05 → 0.1
  // 총량(0.1)을 나눴다면 0.05 → 0.1 이 됐을 것이다. 원본(0.025)을 나누면 0 이다.
  assert.equal(s.perServing.carbG, 0)
})

test('🔴 부분합은 몇 개 중 몇 개인지를 말한다 — 두 갈래(못 찾음 / 수량 없음)를 따로 센다', () => {
  const rows = [
    row({ name: '양파', amount: '200', unit: 'g', perUnit: macros(0.39, 0, 0, 0) }),
    row({ name: '소금', amount: '', unit: 'g', perUnit: macros(0, 0, 0, 0) }),
    row({ name: '참기름', amount: '5', unit: 'g' }),
  ]
  const s = summarizeIngredientNutrition(rowsForSummary(rows), 1)
  assert.equal(s.ingredientCount, 3)
  assert.equal(s.countedCount, 1)
  assert.equal(s.missingNutrition, 1)
  assert.equal(s.missingAmount, 1)
  assert.equal(s.partial, true)
  assert.equal(s.total.calories, 78)
})

test('영양이 하나도 없으면 카드가 그려지지 않는다(countedCount 0)', () => {
  const s = summarizeIngredientNutrition(rowsForSummary([row({ name: '양파', amount: '1' })]), 1)
  assert.equal(s.countedCount, 0)
  assert.equal(s.partial, false)
})

test('분량이 비면 1인분으로 본다 — 저장 경로(`servings ?? 1`)와 같은 규칙', () => {
  const rows = [row({ name: '양파', amount: '200', unit: 'g', perUnit: macros(0.39, 0, 0, 0) })]
  const s = summarizeIngredientNutrition(rowsForSummary(rows), null)
  assert.equal(s.servings, 1)
  assert.equal(s.perServing.calories, s.total.calories)
})

// ── 전체 검색 대상 · 예상 시간 ──────────────────────────────────────────────

test('이미 찾은 줄·찾는 중인 줄은 전체 검색 대상이 아니다', () => {
  const rows = [
    row({ id: 'a', name: '양파', perUnit: macros(1, 0, 0, 0) }),
    row({ id: 'b', name: '소금' }),
    row({ id: 'c', name: '' }),
    row({ id: 'd', name: '마늘' }),
  ]
  const targets = pendingTargets(rows, (id) => (id === 'd' ? 'searching' : undefined))
  assert.deepEqual(targets, [{ id: 'b', name: '소금' }])
})

test('예상 시간은 건당 35초, 최소 1분 — 이 숫자를 모르고 누르면 멈춘 줄 안다', () => {
  assert.equal(fillEtaMinutes(1), 1)
  assert.equal(fillEtaMinutes(4), 3)
  assert.equal(fillEtaMinutes(10), 6)
})

// ── 수정 진입 ──────────────────────────────────────────────────────────────

test('저장된 재료를 열면 출처가 `저장된 값` 으로 보이고 stale 이 아니다', () => {
  const dto: RecipeIngredientDto = {
    id: 'x',
    order: 1,
    name: '양파',
    amount: 200,
    unit: 'g',
    note: null,
    optional: false,
    owned: false,
    matchedName: null,
    perUnit: { calories: 0.39, carbG: 0.09, proteinG: 0.01, fatG: 0.001 },
    nutritionSource: '식품안전나라',
  }
  const r = rowFromDto(dto)
  assert.equal(r.amount, '200')
  assert.equal(isStale(r), false)
  assert.equal(sourceLabelOf(r), '저장된 값 · 식품안전나라')
})

test('영양이 없는 옛 레시피(URL 인제스트)는 비어 있는 것이 정상이다', () => {
  const r = rowFromDto({
    id: 'x',
    order: 1,
    name: '양파',
    amount: null,
    unit: null,
    note: null,
    optional: false,
    owned: false,
    matchedName: null,
    perUnit: null,
    nutritionSource: null,
  })
  assert.equal(r.perUnit, null)
  assert.equal(r.nutritionName, null)
  assert.equal(r.amount, '')
  assert.equal(sourceLabelOf(r), null)
})

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000
}

// ── 새 재료 줄의 기본 단위 (2026-09-15 사용자 보고) ──────────────────────────
//
// 🔴 **기본 단위가 검색 결과를 못 받으면 이 기능은 기본 상태에서 절대 성공하지 않는다.**
// 영양 웹검색은 거의 전부 `100g`·`100ml` 기준으로 돌아온다(실측: 양배추 100g·믹스너트
// 100g·신라면 120g·떡볶이 270g — 캐시 10건 전부 g). 새 줄이 계수 단위(`개`)로 시작하면
// `convertPerUnit` 이 계열을 못 넘어 **값을 버리고**, 사용자는 30~90초를 기다린 뒤
// 아무것도 안 채워진 화면을 본다. 실제로 2026-09-15 에 그렇게 보고됐다.
//
// 단위를 억지로 환산해서 메우면 안 된다(`계란 2개 = 2kcal`) — 그래서 **받을 수 있는
// 단위로 시작**하는 것이 유일하게 옳은 해법이다. 계수로 세는 재료는 사용자가 바꾼다.
test('새 재료 줄은 웹검색 결과(100g 기준)를 그대로 받을 수 있는 단위로 시작한다', () => {
  const dto = {
    name: '양배추',
    amount: 100,
    unit: 'g',
    calories: 24,
    carbG: 5.8,
    proteinG: 1.3,
    fatG: 0.1,
    source: '지니어트(geniet.co.kr)',
    cached: false,
  }
  const res = applyLookup(emptyIngredient(), dto)
  assert.ok(
    !('mismatch' in res),
    `새 줄의 기본 단위가 100g 기준 검색 결과를 못 받는다 — ${'mismatch' in res ? res.mismatch : ''}`,
  )
  if ('mismatch' in res) return
  // 1g 당 0.24kcal. 총량은 `summarizeIngredientNutrition` 이 수량을 곱해 낸다.
  assert.equal(res.row.perUnit?.calories, 0.24)
  assert.equal(res.row.nutritionSource, '지니어트(geniet.co.kr)')
})
