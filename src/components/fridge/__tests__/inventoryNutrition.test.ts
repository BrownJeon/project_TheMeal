/**
 * 냉장고 영양 입력의 **값 규칙** 회귀 테스트 — task-015 화면 몫.
 *
 * ── 왜 테스트로 고정하나 ────────────────────────────────────────────────────
 * 여기 오류는 **눈으로 안 잡힌다.** 기준량을 놓친 `350kcal` 는 화면에서 멀쩡해 보이고,
 * 1회 제공량 기준을 100g 기준으로 읽으면 값이 3배 넘게 틀어지는데도 "그럴듯한" 숫자가
 * 나온다. 저장된 뒤에는 어느 기준이었는지 알 방법이 없어 되돌릴 수 없다.
 *
 * 고정하는 계약:
 *  1. 🔴 **기준량이 없으면 저장하지 않는다** — 숫자만 채운 부분 성공은 만들지 않는다(판단 ①)
 *  2. 🔴 **기준 없는 숫자는 화면에도 안 띄운다** — `noteOfDraft().summary` 가 `null` 이다
 *  3. 저장은 **1단위당**(`basisUnit` 1개당), 표시는 **라벨에 인쇄돼 있던 숫자** 그대로
 *  4. 기준량을 바꾸면 **출처를 비운다** — `제품 라벨 · 100g당` 이 `50g` 옆에 남으면 모순이다
 *  5. 출처 앞머리가 갈린다 — 제품 라벨 / 제품 바코드 / 냉장고 / 웹검색 / 저장된 값 / 직접 입력
 *  6. `found=false` 와 기준량 없는 검색 결과는 **채우지 않는다**(404 와 같은 취급)
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BASIS_AMOUNT_MAX,
  EMPTY_NUTRITION_DRAFT,
  basisTextOf,
  draftFromDto,
  draftFromLabel,
  draftFromLookup,
  isDraftEmpty,
  noteOfDraft,
  readDraft,
  savedNutritionSuffix,
  sourceLabelOfDraft,
  withBasis,
  withMacro,
  type NutritionDraft,
} from '../inventoryNutrition'
import type {
  IngredientNutritionDto,
  NutritionLabelReadDto,
  NutritionLookupDto,
} from '../../../types/api'

const draft = (part: Partial<NutritionDraft> = {}): NutritionDraft => ({
  ...EMPTY_NUTRITION_DRAFT,
  ...part,
})

/** `100g당 350kcal · 탄 60 · 단 10 · 지 8` 라벨을 그대로 친 상태. */
const per100 = (part: Partial<NutritionDraft> = {}): NutritionDraft =>
  draft({
    basisAmount: '100',
    basisUnit: 'g',
    calories: '350',
    carbG: '60',
    proteinG: '10',
    fatG: '8',
    ...part,
  })

const lookup = (part: Partial<NutritionLookupDto> = {}): NutritionLookupDto => ({
  name: '두부',
  amount: 100,
  unit: 'g',
  calories: 84,
  carbG: 2,
  proteinG: 8,
  fatG: 5,
  source: '식품안전나라',
  cached: false,
  ...part,
})

// ── 1. 기준량이 없으면 저장하지 않는다 ──────────────────────────────────────

test('🔴 기준량이 없으면 숫자가 아무리 채워져 있어도 저장하지 않는다 (판단 ①)', () => {
  const noBasis = draft({ calories: '350', carbG: '60' })
  const result = readDraft(noBasis)
  assert.equal(result.kind, 'invalid')
  assert.match(result.kind === 'invalid' ? result.message : '', /기준량/)

  // 단위만 빠져도 마찬가지다 — `100` 만으로는 g 인지 ml 인지 개인지 알 수 없다.
  const noUnit = readDraft(draft({ basisAmount: '100', calories: '350' }))
  assert.equal(noUnit.kind, 'invalid')
  assert.match(noUnit.kind === 'invalid' ? noUnit.message : '', /단위/)

  // 0 은 기준이 아니다 — 나누면 Infinity 가 되고 화면에는 "아주 큰 수"로만 보인다.
  assert.equal(readDraft(draft({ basisAmount: '0', basisUnit: 'g', calories: '350' })).kind, 'invalid')
})

test('여섯 칸이 전부 비면 `empty` — 영양 없음이고 오류가 아니다', () => {
  assert.equal(isDraftEmpty(EMPTY_NUTRITION_DRAFT), true)
  assert.equal(readDraft(EMPTY_NUTRITION_DRAFT).kind, 'empty')
  assert.equal(noteOfDraft(EMPTY_NUTRITION_DRAFT).warn, null)
  assert.equal(noteOfDraft(EMPTY_NUTRITION_DRAFT).summary, null)
})

test('기준량만 치고 숫자를 안 채우면 0kcal 짜리 값을 지어내지 않는다', () => {
  const result = readDraft(draft({ basisAmount: '100', basisUnit: 'g' }))
  assert.equal(result.kind, 'invalid')
  assert.match(result.kind === 'invalid' ? result.message : '', /영양 수치/)
})

test('기준량이 상한을 넘거나 숫자가 숫자가 아니면 막는다', () => {
  const tooBig = readDraft(per100({ basisAmount: String(BASIS_AMOUNT_MAX + 1) }))
  assert.equal(tooBig.kind, 'invalid')

  const notNumber = readDraft(per100({ carbG: '조금' }))
  assert.equal(notNumber.kind, 'invalid')

  // 1단위당 값이 상한(20,000kcal)을 넘으면 막는다 — 기준량을 1 로 치고 큰 수를 넣은 경우.
  const huge = readDraft(draft({ basisAmount: '1', basisUnit: 'g', calories: '99999' }))
  assert.equal(huge.kind, 'invalid')
})

// ── 2·3. 저장은 1단위당, 표시는 라벨의 숫자 ─────────────────────────────────

test('🔴 저장은 1단위당이고 화면은 라벨에 인쇄돼 있던 숫자를 그대로 보여준다', () => {
  const result = readDraft(per100())
  assert.equal(result.kind, 'ok')
  if (result.kind !== 'ok') return
  // 100g당 350kcal → 1g당 3.5kcal. **총량이 아니다.**
  assert.deepEqual(result.nutrition.perUnit, {
    calories: 3.5,
    carbG: 0.6,
    proteinG: 0.1,
    fatG: 0.08,
  })
  assert.equal(result.nutrition.basisAmount, 100)
  assert.equal(result.nutrition.basisUnit, 'g')

  // 되돌리면 라벨의 숫자 그대로다(왕복이 값을 흔들지 않는다).
  const back = draftFromDto(result.nutrition)
  assert.equal(back.calories, '350')
  assert.equal(back.carbG, '60')
  assert.equal(back.basisAmount, '100')
})

test('1회 제공량 30g 기준을 100g 기준으로 접지 않는다 — 같은 350 이 다른 값이다', () => {
  const serving = readDraft(
    draft({ basisAmount: '30', basisUnit: 'g', calories: '150', carbG: '18', proteinG: '2', fatG: '7' }),
  )
  assert.equal(serving.kind, 'ok')
  if (serving.kind !== 'ok') return
  assert.equal(serving.nutrition.perUnit.calories, 5) // 150 ÷ 30
  assert.equal(serving.nutrition.basisAmount, 30)
})

test('비어 있는 숫자 칸은 0 으로 본다 — 다만 네 칸이 다 비면 안 된다', () => {
  const onlyCalories = readDraft(draft({ basisAmount: '100', basisUnit: 'ml', calories: '45' }))
  assert.equal(onlyCalories.kind, 'ok')
  if (onlyCalories.kind !== 'ok') return
  assert.deepEqual(onlyCalories.nutrition.perUnit, {
    calories: 0.45,
    carbG: 0,
    proteinG: 0,
    fatG: 0,
  })
})

// ── 2. 기준 없는 숫자는 화면에도 안 띄운다 ──────────────────────────────────

test('🔴 요약 줄은 기준과 숫자를 **함께** 적고, 기준이 없으면 아예 안 나온다', () => {
  const ok = noteOfDraft(per100())
  assert.equal(ok.summary, '100g 기준 · 350kcal · 탄 60g · 단 10g · 지 8g')
  assert.equal(ok.warn, null)

  // 기준이 없으면 숫자를 보여 주지 않는다 — 대신 무엇이 빠졌는지 말한다.
  const noBasis = noteOfDraft(draft({ calories: '350' }))
  assert.equal(noBasis.summary, null)
  assert.match(noBasis.warn ?? '', /기준량/)

  assert.equal(basisTextOf(per100()), '100g 기준')
  assert.equal(basisTextOf(draft({ basisAmount: '100' })), null)
  assert.equal(basisTextOf(draft({ basisUnit: 'g' })), null)
})

test('저장 토스트에도 기준이 따라붙는다 — 저장이 안 된 값에는 안 붙는다', () => {
  assert.equal(savedNutritionSuffix(per100()), ' · 100g 기준 영양 포함')
  assert.equal(savedNutritionSuffix(EMPTY_NUTRITION_DRAFT), '')
  assert.equal(savedNutritionSuffix(draft({ calories: '350' })), '')
})

// ── 4. 기준을 바꾸면 출처를 비운다 ──────────────────────────────────────────

test('🔴 기준량을 바꾸면 출처를 비운다 — `제품 라벨 · 100g당` 이 50g 옆에 남으면 모순이다', () => {
  const label = per100({ source: '제품 라벨 · 100g당', cached: false })
  const changed = withBasis(label, { basisAmount: '50' })
  assert.equal(changed.source, null)
  assert.equal(sourceLabelOfDraft(changed), '직접 입력')

  // 단위를 바꿔도 같다.
  assert.equal(withBasis(label, { basisUnit: 'ml' }).source, null)
  // 값이 그대로면 아무 일도 없다(같은 값을 다시 써도 출처가 날아가면 안 된다).
  assert.equal(withBasis(label, { basisAmount: '100' }), label)

  // 숫자 칸은 다르다 — 라벨이 잘못 읽힌 한 칸을 고쳤다고 출처가 라벨이 아니게 되지는 않는다.
  assert.equal(withMacro(label, 'calories', '360').source, '제품 라벨 · 100g당')
})

// ── 5. 출처 앞머리 ──────────────────────────────────────────────────────────

test('출처 앞머리가 갈린다 — 자기가 출처를 말하는 값에는 겹쳐 붙이지 않는다', () => {
  assert.equal(sourceLabelOfDraft(per100({ source: '제품 라벨 · 100g당' })), '제품 라벨 · 100g당')
  assert.equal(
    sourceLabelOfDraft(per100({ source: '제품 바코드 · openfoodfacts' })),
    '제품 바코드 · openfoodfacts',
  )
  assert.equal(sourceLabelOfDraft(per100({ source: '냉장고 · 제품 라벨 · 100g당' })), '냉장고 · 제품 라벨 · 100g당')
  assert.equal(sourceLabelOfDraft(per100({ source: '식품안전나라', cached: false })), '웹검색 · 식품안전나라')
  assert.equal(sourceLabelOfDraft(per100({ source: '식품안전나라', cached: true })), '저장된 값 · 식품안전나라')
  assert.equal(sourceLabelOfDraft(per100({ source: null })), '직접 입력')
  assert.equal(sourceLabelOfDraft(EMPTY_NUTRITION_DRAFT), null)
})

test('출처는 저장할 때 80자로 자른다 — 계약 상한과 같은 값', () => {
  const long = 'x'.repeat(200)
  const result = readDraft(per100({ source: long }))
  assert.equal(result.kind, 'ok')
  if (result.kind !== 'ok') return
  assert.equal(result.nutrition.source?.length, 80)
})

// ── 6. 못 찾음·못 읽음은 채우지 않는다 ──────────────────────────────────────

test('🔴 라벨을 못 읽으면(`found=false`) 숫자를 채우지 않는다', () => {
  const miss: NutritionLabelReadDto = { found: false, basis: null, nutrition: null }
  assert.equal(draftFromLabel(miss), null)

  // 계약이 깨져 `found:true` 인데 값이 없어도 채우지 않는다(관문을 한 번 더 둔다).
  assert.equal(draftFromLabel({ found: true, basis: 'PER_100', nutrition: null }), null)
})

test('라벨을 읽으면 기준량·출처가 함께 온다', () => {
  const nutrition: IngredientNutritionDto = {
    perUnit: { calories: 5, carbG: 0.6, proteinG: 0.0667, fatG: 0.2333 },
    basisAmount: 30,
    basisUnit: 'g',
    source: '제품 라벨 · 1회 제공량 30g',
  }
  const next = draftFromLabel({ found: true, basis: 'SERVING', nutrition })
  assert.notEqual(next, null)
  if (next === null) return
  assert.equal(next.basisAmount, '30')
  assert.equal(next.calories, '150') // 5 × 30 — 라벨에 인쇄돼 있던 숫자
  assert.equal(next.cached, false)
  assert.equal(sourceLabelOfDraft(next), '제품 라벨 · 1회 제공량 30g')
  assert.equal(noteOfDraft(next).summary?.startsWith('30g 기준 · 150kcal'), true)
})

test('🔴 검색 결과에 기준량이 없으면 채우지 않는다 — 404 와 같은 취급이다', () => {
  assert.equal(draftFromLookup(lookup({ amount: 0 })), null)
  assert.equal(draftFromLookup(lookup({ unit: '  ' })), null)

  const filled = draftFromLookup(lookup())
  assert.notEqual(filled, null)
  if (filled === null) return
  assert.equal(filled.basisAmount, '100')
  assert.equal(filled.calories, '84')
  assert.equal(sourceLabelOfDraft(filled), '웹검색 · 식품안전나라')
  // 캐시에서 온 값은 `저장된 값` 이다 — 지금 막 찾아온 것처럼 보이면 안 된다.
  assert.equal(sourceLabelOfDraft(draftFromLookup(lookup({ cached: true })) as NutritionDraft), '저장된 값 · 식품안전나라')
})

test('저장된 값을 다시 열면 `저장된 값` 이다 — DB 에서 읽은 값은 방금 검색한 값이 아니다', () => {
  const stored = draftFromDto({
    perUnit: { calories: 3.5, carbG: 0.6, proteinG: 0.1, fatG: 0.08 },
    basisAmount: 100,
    basisUnit: 'g',
    source: '식품안전나라',
  })
  assert.equal(stored.cached, true)
  assert.equal(sourceLabelOfDraft(stored), '저장된 값 · 식품안전나라')
  assert.equal(isDraftEmpty(draftFromDto(null)), true)
})
