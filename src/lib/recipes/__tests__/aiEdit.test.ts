/**
 * AI 편집 순수 함수 회귀 테스트 — task-019.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test src/lib/recipes/__tests__/aiEdit.test.ts
 *
 * 고정하는 것 — **전부 깨져도 조용한** 종류다.
 *  ① **지문에 값(`set`)이 들어가지 않는다.** 들어가면 `바뀜` 배지가 영영 안 뜨고, 사용자가
 *     일부러 끈 연산이 값만 달라져 **켜진 채로 되살아난다**(거부가 지워진다 · Leader 확정 ⑥).
 *  ② 보정 대조 네 갈래(`유지`·`바뀜`·`새로 생김`·`사라짐`)와 **체크 보존**.
 *  ③ **지어낸 `targetId`·단계 번호는 버리고 `unresolved` 로 옮긴다** — 조용히 무시 0건.
 *  ④ **LLM 이 영양을 내지 않는다** — 정규화된 연산에 칼로리 칸이 없고, 영양은
 *     `summarizeIngredientNutrition` 결과와 **같아야** 한다(부분합 분모·`÷ servings` 포함).
 *  ⑤ `atSec` — 새 단계는 `null`, 기존 단계를 고쳐도 **보존**.
 *  ⑥ 이름을 바꾸는 연산이 기존 영양을 **덮지 않는다**(사용자가 손으로 넣은 값일 수 있다).
 *  ⑦ 단위를 바꾸면 환산하거나 **비운다** — `100g` 기준 값을 `개` 수량에 곱하면 거짓이 된다.
 *  ⑧ 순서 이동 쌍 중 한쪽만 끄면 **같은 문장이 두 번** 들어가는 것을 파생으로 판정한다(④-A).
 *  ⑨ `applyOperations` 는 **원본을 고치지 않고** 몇 번 불러도 같은 답을 준다(증분 갱신 0건).
 *  ⑩ 저장 요청에 **영양 네 칸이 없고** `applyIngredientNutrition: true` 가 있다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { summarizeIngredientNutrition } from '../nutrition'
import {
  applyOperations,
  carryOverSelection,
  describeOperation,
  diffOperations,
  editPatchBody,
  operationFingerprint,
  resolveOperations,
  revertPatchBody,
  stepInsertIndex,
  willRewriteNutrition,
  type RawRecipeEditOperation,
  type RecipeEditOperation,
  type RecipeEditSource,
} from '../aiEdit'
import type { Macros, RecipeDetailDto, RecipeIngredientDto } from '@/types/api'

const M = (calories: number, carbG: number, proteinG: number, fatG: number): Macros => ({
  calories,
  carbG,
  proteinG,
  fatG,
})

/** 데모 v2 의 레시피 한 벌(`docs/demo/task-019-recipe-ai-edit-v2.html` §7-1 원장). */
function ing(
  id: string,
  name: string,
  amount: number | null,
  unit: string | null,
  perUnit: Macros | null,
  nutritionSource: string | null = null,
  owned = true,
): RecipeIngredientDto {
  return {
    id,
    order: 0,
    name,
    amount,
    unit,
    note: null,
    optional: false,
    owned,
    matchedName: null,
    perUnit,
    nutritionSource,
  }
}

const MOVED = '끓으면 중불로 12분, 두부·대파를 넣고 3분 더 끓인다.'

function source(): RecipeEditSource {
  return {
    title: '돼지고기 김치찌개 (백종원식)',
    summary: null,
    servings: 2,
    cookTimeMin: 25,
    difficulty: 'NORMAL',
    cuisine: '한식',
    ingredients: [
      ing('g1', '돼지고기 앞다리살', 300, 'g', M(1.86, 0, 0.19, 0.12), '식품안전나라 · 생 100g', false),
      // 출처가 `null` = **사용자가 손으로 적은 값**이다(⑥ 이 지켜져야 하는 자리).
      ing('g2', '참기름', 1, '큰술', M(117, 0, 0, 13), null),
      ing('g3', '신김치', 0.25, '포기', M(264, 48, 12, 2.4), '식품안전나라'),
      ing('g4', '두부', 0.5, '모', M(252, 6.6, 28.8, 13.8), '식품안전나라'),
      ing('g5', '대파', 1, '대', M(22, 5, 1, 0.1), '식품안전나라'),
      ing('g6', '다진 마늘', 1, '큰술', M(17, 3.8, 0.8, 0.1), '식품안전나라'),
      ing('g7', '고춧가루', 1, '큰술', null),
    ],
    steps: [
      { order: 1, text: '냄비에 돼지고기와 김치를 넣고 참기름 1큰술에 중불로 5분 볶는다.', atSec: 12 },
      { order: 2, text: '물 600ml, 고춧가루·설탕·다진 마늘을 넣고 센 불에 끓인다.', atSec: 41 },
      { order: 3, text: MOVED, atSec: 65 },
    ],
  }
}

/** 원시 연산(LLM 이 돌려주는 모양) — 데모의 제안 10건 = 연산 7종 전부. */
function rawOps(): RawRecipeEditOperation[] {
  return [
    { kind: 'ingredient.update', reason: '양만 400g 으로', targetId: 'g1', amount: 400 },
    { kind: 'ingredient.update', reason: '참기름 대신 들기름', targetId: 'g2', name: '들기름' },
    { kind: 'ingredient.remove', reason: '마늘을 뺐습니다', targetId: 'g6' },
    { kind: 'ingredient.add', reason: '새로 넣었습니다', name: '들깨가루', amount: 1, unit: '큰술' },
    { kind: 'ingredient.add', reason: '간을 맞춥니다', name: '소금', note: '약간' },
    {
      kind: 'step.update',
      reason: '재료를 바꿔 문장도',
      targetOrder: 1,
      text: '냄비에 돼지고기와 김치를 넣고 들기름 1큰술에 중불로 5분 볶는다.',
    },
    {
      kind: 'step.update',
      reason: '물을 700ml 로',
      targetOrder: 2,
      text: '물 700ml, 고춧가루·설탕·다진 마늘을 넣고 센 불에 끓인다.',
    },
    { kind: 'step.remove', reason: '순서를 옮기려 지웁니다', targetOrder: 3 },
    { kind: 'step.add', reason: '끓이기 전으로 옮깁니다', afterOrder: 1, text: MOVED },
    { kind: 'scalar.update', reason: '4인분으로', field: 'servings', value: 4 },
  ]
}

const resolved = () => resolveOperations(source(), rawOps())
const allOn = (ops: readonly RecipeEditOperation[]) => new Set(ops.map(operationFingerprint))

// ── ① 지문 ───────────────────────────────────────────────────────────────────

test('지문은 kind + target 뿐이다 — 값이 바뀌어도 같은 지문이다 (set 이 들어가면 FAIL)', () => {
  const base: RecipeEditOperation = resolved().operations[0]
  assert.equal(operationFingerprint(base), 'ingredient.update|g1')
  const changed: RecipeEditOperation = { ...base, amount: 350 }
  assert.equal(
    operationFingerprint(changed),
    operationFingerprint(base),
    '값이 지문에 들어가면 1건 고쳤는데 사라짐+새로생김 2건으로 보이고 `바뀜` 이 도달 불가가 된다',
  )
})

test('지문 — target 이 없는 두 연산은 내용에서 정체성을 꺼낸다', () => {
  const { operations } = resolved()
  const add = operations.find((o) => o.kind === 'ingredient.add' && o.name === '들깨가루')
  assert.equal(operationFingerprint(add as RecipeEditOperation), 'ingredient.add|들깨가루')

  const stepAdd = operations.find((o) => o.kind === 'step.add') as RecipeEditOperation
  // `afterOrder` 만으로 맞추면 같은 자리에 더한 두 단계가 **한 지문으로 뭉개진다.**
  assert.equal(operationFingerprint(stepAdd), `step.add|1#${MOVED.slice(0, 24)}`)
  assert.notEqual(operationFingerprint(stepAdd), 'step.add|1')

  const other: RecipeEditOperation = { ...stepAdd, text: '불을 끄고 뚜껑을 덮는다.' }
  assert.notEqual(operationFingerprint(other), operationFingerprint(stepAdd))
})

// ── ② 보정 대조 · 체크 보존 ──────────────────────────────────────────────────

test('diffOperations — 유지·바뀜·새로 생김·사라짐 네 갈래가 모두 나온다', () => {
  const prev = resolved().operations
  const next = prev
    // 1건은 값만 바꾼다 → 지문 같음 + 내용 다름 = `바뀜`
    .map((op) => (op.targetId === 'g1' ? { ...op, amount: 450 } : op))
    // 1건은 사라진다
    .filter((op) => op.targetId !== 'g6')
    // 1건이 새로 생긴다
    .concat([
      {
        ...prev[0],
        kind: 'scalar.update',
        field: 'cookTimeMin',
        value: 30,
        targetId: null,
        amount: null,
        reason: '양이 늘어 시간도',
      },
    ])

  const diff = diffOperations(prev, next)
  assert.equal(diff.counts.changed, 1, '`바뀜` 이 1건이어야 한다')
  assert.equal(diff.counts.added, 1)
  assert.equal(diff.counts.gone, 1)
  assert.equal(diff.counts.keep, prev.length - 2)
  assert.equal(diff.marks['ingredient.update|g1'], 'changed')
  assert.equal(diff.marks['scalar.update|cookTimeMin'], 'added')
  // **사라진 연산은 목록에서 지우지 않는다** — 돌려받아 취소선으로 그린다.
  assert.equal(diff.gone.length, 1)
  assert.equal(diff.gone[0].targetId, 'g6')
})

test('diffOperations — reason 만 달라진 것은 `바뀜` 이 아니다(말만 다듬은 것은 변경이 아니다)', () => {
  const prev = resolved().operations
  const next = prev.map((op) => ({ ...op, reason: '다시 적은 이유' }))
  assert.equal(diffOperations(prev, next).counts.changed, 0)
})

test('carryOverSelection — 꺼 둔 것은 꺼진 채, 새로 생긴 것만 기본 켜짐', () => {
  const prev = resolved().operations
  const offKey = 'ingredient.add|소금'
  const prevSelected = prev.map(operationFingerprint).filter((k) => k !== offKey)

  const next = prev.concat([
    { ...prev[0], kind: 'scalar.update', field: 'cookTimeMin', value: 30, targetId: null, amount: null },
  ])
  const kept = carryOverSelection(prev, next, prevSelected)

  assert.ok(!kept.includes(offKey), '사용자가 끈 연산이 되살아나면 거부가 지워진다')
  assert.ok(kept.includes('scalar.update|cookTimeMin'), '새로 생긴 연산은 기본 켜짐이다')
  assert.equal(kept.length, prevSelected.length + 1)
})

test('carryOverSelection — 값만 달라져 돌아온 연산도 꺼진 채다 (지문이 같으므로)', () => {
  const prev = resolved().operations
  const offKey = 'ingredient.update|g1'
  const prevSelected = prev.map(operationFingerprint).filter((k) => k !== offKey)
  const next = prev.map((op) => (op.targetId === 'g1' ? { ...op, amount: 999 } : op))
  assert.ok(!carryOverSelection(prev, next, prevSelected).includes(offKey))
})

// ── ③ 지어낸 대상 ────────────────────────────────────────────────────────────

test('resolveOperations — 지어낸 targetId 는 버리고 unresolved 로 옮긴다 (조용히 무시 0건)', () => {
  const { operations, unresolved } = resolveOperations(source(), [
    { kind: 'ingredient.remove', reason: '없는 재료', targetId: 'g999' },
    { kind: 'ingredient.update', reason: '없는 재료', targetId: '', name: '무언가' },
  ])
  assert.equal(operations.length, 0)
  assert.equal(unresolved.length, 2)
  for (const row of unresolved) {
    assert.match(row.why, /찾지 못해/)
    assert.notEqual(row.quote, '', '무엇이 버려졌는지 사용자가 알아볼 글이 있어야 한다')
  }
})

test('resolveOperations — 없는 단계 번호도 unresolved 다', () => {
  const { operations, unresolved } = resolveOperations(source(), [
    { kind: 'step.remove', reason: '없는 단계', targetOrder: 9 },
    { kind: 'step.update', reason: '없는 단계', targetOrder: 7, text: '아무거나' },
    { kind: 'step.add', reason: '없는 자리', afterOrder: 8, text: '아무거나' },
  ])
  assert.equal(operations.length, 0)
  assert.equal(unresolved.length, 3)
})

test('resolveOperations — 같은 지문이 두 번 오면 뒤의 것을 버린다(체크 상태가 모호해진다)', () => {
  const { operations, unresolved } = resolveOperations(source(), [
    { kind: 'ingredient.update', reason: '하나', targetId: 'g1', amount: 400 },
    { kind: 'ingredient.update', reason: '둘', targetId: 'g1', amount: 500 },
  ])
  assert.equal(operations.length, 1)
  assert.equal(operations[0].amount, 400)
  assert.equal(unresolved.length, 1)
})

test('resolveOperations — scalar 값이 형식에 안 맞으면 unresolved · 영양 필드는 애초에 없다', () => {
  const { operations, unresolved } = resolveOperations(source(), [
    { kind: 'scalar.update', reason: '분량', field: 'servings', value: '네인분' },
    { kind: 'scalar.update', reason: '난이도', field: 'difficulty', value: 'IMPOSSIBLE' },
    { kind: 'scalar.update', reason: '칼로리', field: 'calories', value: 123 },
    // 모델이 영양 수치를 끼워 넣어도 **정규화에서 사라진다**(계약에 그 칸이 없다).
    { kind: 'ingredient.update', reason: '양', targetId: 'g1', amount: 400, calories: 999 },
  ])
  assert.equal(unresolved.length, 3)
  assert.equal(operations.length, 1)
  assert.ok(!('calories' in operations[0]), '연산에 칼로리 칸이 생기면 영양 계산 주체가 흐려진다')
})

test('resolveOperations — 값은 상한으로 **자르지 않고** 버린다(범위 밖 수량)', () => {
  const { operations } = resolveOperations(source(), [
    { kind: 'ingredient.update', reason: '말도 안 되는 양', targetId: 'g1', amount: 10_000_000 },
  ])
  // `amount` 가 범위 밖이면 그 칸만 null → "바꿀 것이 없다"로 unresolved 가 된다.
  assert.equal(operations.length, 0)
})

// ── ④ 영양은 재료에서 파생된다 ───────────────────────────────────────────────

test('applyOperations — 영양이 summarizeIngredientNutrition 결과와 정확히 같다', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))

  const expected = summarizeIngredientNutrition(
    applied.ingredients.map((g) => ({ amount: g.amount, perUnit: g.perUnit })),
    applied.servings,
  )
  assert.deepEqual(applied.nutrition, expected)

  // 데모 §7-2 "전부 선택" 행과 같은 값이어야 한다 — 손계산:
  //   400×1.86 + 1×117 + 0.25×264 + 0.5×252 + 1×22 = 1,075
  //   고춧가루·들깨가루는 perUnit 없음, 소금은 amount 없음 → 8개 중 5개
  //   1,075 ÷ 4 = 268.75 → **나눈 뒤** 반올림 269
  assert.equal(applied.nutrition.ingredientCount, 8)
  assert.equal(applied.nutrition.countedCount, 5)
  assert.equal(applied.nutrition.total.calories, 1075)
  assert.equal(applied.nutrition.perServing.calories, 269)
  assert.equal(applied.nutrition.servings, 4)
  assert.equal(applied.nutrition.partial, true)
})

test('applyOperations — 체크를 끄면 **원본에서 전량 재계산**된다 (데모 §7-2 조합 그대로)', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const all = allOn(operations)

  // 전부 해제 = 저장된 레시피 그대로: 7개 중 6개 · 906 · 2인분 · 453
  const none = applyOperations(src, operations, new Set())
  assert.equal(none.nutrition.ingredientCount, 7)
  assert.equal(none.nutrition.countedCount, 6)
  assert.equal(none.nutrition.total.calories, 906)
  assert.equal(none.nutrition.perServing.calories, 453)

  // ⓐ `scalar.update`(4인분) 해제 → 분모는 그대로 5/8, 인분만 2 → 538
  const noServings = new Set(all)
  noServings.delete('scalar.update|servings')
  const a = applyOperations(src, operations, noServings)
  assert.equal(a.nutrition.total.calories, 1075)
  assert.equal(a.nutrition.perServing.calories, 538)

  // ⓑ `ingredient.remove`(마늘) 해제 → 9개 중 6개 · 1,092 · 273
  const keepGarlic = new Set(all)
  keepGarlic.delete('ingredient.remove|g6')
  const b = applyOperations(src, operations, keepGarlic)
  assert.equal(b.nutrition.ingredientCount, 9)
  assert.equal(b.nutrition.countedCount, 6)
  assert.equal(b.nutrition.total.calories, 1092)
  assert.equal(b.nutrition.perServing.calories, 273)

  // `ingredient.update`(돼지고기) 해제 → 889 · 222
  const noPork = new Set(all)
  noPork.delete('ingredient.update|g1')
  const c = applyOperations(src, operations, noPork)
  assert.equal(c.nutrition.total.calories, 889)
  assert.equal(c.nutrition.perServing.calories, 222)
})

test('applyOperations — 돋보기로 채운 값이 합계에 들어간다 (데모 §7-2 ⓓ · 들깨가루 39kcal/큰술)', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations), {
    'ingredient.add|들깨가루': {
      perUnit: M(39, 1.2, 1.4, 3.3),
      nutritionSource: '식품안전나라 · 1큰술 7g',
      unit: '큰술',
    },
  })
  assert.equal(applied.nutrition.countedCount, 6)
  assert.equal(applied.nutrition.total.calories, 1114)
  assert.equal(applied.nutrition.perServing.calories, 279)
})

// ── ⑤⑥⑦ 단계·이름·단위 ──────────────────────────────────────────────────────

test('applyOperations — atSec: 새 단계는 null, 기존 단계를 고쳐도 보존', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))

  // 1단계 문구를 고쳤지만 구간 0:12 는 그대로다.
  assert.equal(applied.steps[0].atSec, 12)
  assert.match(applied.steps[0].text, /들기름/)
  // 옮겨 온 단계(= step.add)는 구간이 **없다** — 영상에 없는 구간을 지어내지 않는다.
  const moved = applied.steps.find((s) => s.isNew)
  assert.ok(moved !== undefined)
  assert.equal(moved.atSec, null)
  // 번호는 배열 순서로 다시 매긴다(서버 `parseSteps` 와 같은 규칙).
  assert.deepEqual(
    applied.steps.map((s) => s.order),
    [1, 2, 3],
  )
})

test('applyOperations — 이름을 바꿔도 기존 영양을 덮지 않고 `renamed` 로 알린다', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))
  const row = applied.ingredients.find((g) => g.id === 'g2')
  assert.ok(row !== undefined)
  assert.equal(row.name, '들기름')
  assert.deepEqual(row.perUnit, M(117, 0, 0, 13), '사용자가 손으로 넣은 값이 조용히 바뀌면 안 된다')
  assert.equal(row.nutritionSource, null)
  assert.equal(row.renamed, true)
  assert.equal(applied.renamedCount, 1)
})

test('applyOperations — 단위를 바꾸면 환산하거나 비운다 (계열을 넘으면 비운다)', () => {
  const src = source()
  // g → kg: 1단위당 값은 1000배다.
  const toKg = resolveOperations(src, [
    { kind: 'ingredient.update', reason: 'kg 으로', targetId: 'g1', unit: 'kg' },
  ]).operations
  const kg = applyOperations(src, toKg, allOn(toKg)).ingredients.find((g) => g.id === 'g1')
  assert.equal(kg?.unit, 'kg')
  assert.equal(kg?.perUnit?.calories, 1860)

  // g → 개: 환산 불가 → **비운다**(`계란 2개 = 2kcal` 같은 거짓을 막는다).
  const toEa = resolveOperations(src, [
    { kind: 'ingredient.update', reason: '개로', targetId: 'g1', unit: '개' },
  ]).operations
  const ea = applyOperations(src, toEa, allOn(toEa)).ingredients.find((g) => g.id === 'g1')
  assert.equal(ea?.unit, '개')
  assert.equal(ea?.perUnit, null)
  assert.equal(ea?.nutritionSource, null)
})

test('applyOperations — 수량을 1 로 지어내지 않는다 (소금 = 수량이 비어 못 센 재료)', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))
  const salt = applied.ingredients.find((g) => g.name === '소금')
  assert.equal(salt?.amount, null)
  assert.equal(salt?.note, '약간')
})

// ── ⑧ 순서 이동 쌍 (④-A: 파생 판정) ────────────────────────────────────────

test('applyOperations — 쌍 중 한쪽만 끄면 같은 문장이 두 번 들어가는 것을 파생으로 판정한다', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const all = allOn(operations)

  // 둘 다 켜면 중복이 없다(지우고 더하는 한 쌍이다).
  assert.deepEqual(applyOperations(src, operations, all).duplicateStepTexts, [])

  // `step.remove` 만 끄면 원래 줄이 남고 더한 줄도 들어가 **두 번**이 된다.
  const halfOff = new Set(all)
  halfOff.delete('step.remove|3')
  const dup = applyOperations(src, operations, halfOff)
  assert.deepEqual(dup.duplicateStepTexts, [MOVED])
  assert.equal(dup.steps.filter((s) => s.duplicate).length, 2)
})

test('applyOperations — 손대지 않은 재료·단계 수를 함께 센다(task-013: 반대쪽을 재야 한다)', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))
  // 손댄 재료: g1(변경) · g2(변경) · g6(삭제) → 7개 중 4개가 그대로
  assert.equal(applied.untouched.ingredients, 4)
  // 손댄 단계: 1(수정) · 2(수정) · 3(삭제) → 그대로 둔 단계 0개
  assert.equal(applied.untouched.steps, 0)
})

// ── ⑨ 멱등·불변 ─────────────────────────────────────────────────────────────

test('applyOperations — 원본을 고치지 않고, 몇 번 불러도 같은 답이다', () => {
  const src = source()
  const snapshot = JSON.stringify(src)
  const { operations } = resolveOperations(src, rawOps())
  const once = applyOperations(src, operations, allOn(operations))
  const twice = applyOperations(src, operations, allOn(operations))
  assert.equal(JSON.stringify(src), snapshot, '원본을 제자리에서 고치면 되돌릴 근거가 사라진다')
  assert.deepEqual(JSON.stringify(twice), JSON.stringify(once))
})

// ── REV-019-01 High 1 — 셀 수 있는 재료가 없으면 영양칸은 그대로다 ──────────

test('willRewriteNutrition — 재료 영양이 하나도 없으면 false (서버가 네 칸을 건드리지 않는다)', () => {
  // URL 인제스트로 들어온 레시피가 바로 이 모양이다(실측: `countedCount: 0`).
  const bare: RecipeEditSource = {
    ...source(),
    ingredients: [
      ing('g1', '닭다리살', 400, 'g', null),
      ing('g2', '양파', 1, '개', null),
    ],
  }
  const { operations } = resolveOperations(bare, [
    { kind: 'scalar.update', reason: '4인분으로', field: 'servings', value: 4 },
  ])
  const applied = applyOperations(bare, operations, allOn(operations))
  assert.equal(applied.nutrition.countedCount, 0)
  assert.equal(applied.nutrition.perServing.calories, 0)
  assert.equal(
    willRewriteNutrition(applied),
    false,
    '여기서 true 면 화면이 `640 → 0 으로 바뀝니다` 라고 거짓말을 하고, 적용하면 640 이 그대로다',
  )
  // 하나라도 세어지면 true 다.
  const withOne: RecipeEditSource = {
    ...bare,
    ingredients: [ing('g1', '닭다리살', 400, 'g', M(1.9, 0, 0.2, 0.1)), bare.ingredients[1]],
  }
  assert.equal(willRewriteNutrition(applyOperations(withOne, operations, allOn(operations))), true)
})

// ── REV-019-01 High 2 — `step.add` 가 들어갈 자리 ───────────────────────────

test('stepInsertIndex — 0 은 **맨 앞**, null 은 맨 끝, 지워진 번호 뒤는 그 자리', () => {
  const rows = [
    { order: 1, isNew: false },
    { order: 2, isNew: false },
    { order: 3, isNew: false },
  ]
  assert.equal(stepInsertIndex(rows, 0), 0, '0 이 맨 끝으로 가면 `맨 앞에 넣어 달라`가 반대로 간다')
  assert.equal(stepInsertIndex(rows, null), 3)
  assert.equal(stepInsertIndex(rows, 1), 1)
  assert.equal(stepInsertIndex(rows, 3), 3)
  // 같은 요청이 2단계를 지웠다 → `2단계 뒤` 는 **그 자리**(1단계 뒤)다.
  const removed = [
    { order: 1, isNew: false },
    { order: 3, isNew: false },
  ]
  assert.equal(stepInsertIndex(removed, 2), 1)
  // 같은 자리에 두 줄을 더하면 **적은 순서대로** 쌓인다(뒤집히면 저장 순서가 거꾸로다).
  const afterFirstAdd = [
    { order: 1, isNew: false },
    { order: 0, isNew: true },
    { order: 2, isNew: false },
  ]
  assert.equal(stepInsertIndex(afterFirstAdd, 1), 2)
})

test('applyOperations — afterOrder 0 이면 새 단계가 맨 앞이고 라벨도 `맨 앞에` 다', () => {
  const src = source()
  const { operations } = resolveOperations(src, [
    { kind: 'step.add', reason: '먼저 데친다', afterOrder: 0, text: '두부를 데친다.' },
  ])
  const applied = applyOperations(src, operations, allOn(operations))
  assert.equal(applied.steps[0].text, '두부를 데친다.')
  assert.equal(applied.steps[0].order, 1)
  assert.equal(applied.steps.length, 4)
  assert.equal(describeOperation(src, operations[0]).lead, '맨 앞에')
})

test('applyOperations — 지운 단계 뒤에 더하면 그 자리에 들어간다(맨 끝이 아니다)', () => {
  const src = source()
  const { operations } = resolveOperations(src, [
    { kind: 'step.remove', reason: '2단계를 지웁니다', targetOrder: 2 },
    { kind: 'step.add', reason: '다시 적습니다', afterOrder: 2, text: '물 700ml 를 붓고 끓인다.' },
  ])
  const applied = applyOperations(src, operations, allOn(operations))
  assert.deepEqual(
    applied.steps.map((s) => s.text.slice(0, 7)),
    ['냄비에 돼지고', '물 700ml', '끓으면 중불로'],
  )
})

// ── REV-019-01 Medium 3 — 돋보기 값은 **그 단위**의 값이다 ──────────────────

test('applyOperations — 단위가 달라지면 돋보기로 채운 값을 쓰지 않는다', () => {
  const src = source()
  const { operations } = resolveOperations(src, [
    { kind: 'ingredient.add', reason: '새로 넣었습니다', name: '들깨가루', amount: 2, unit: '큰술' },
  ])
  const key = operationFingerprint(operations[0])
  const filled = {
    [key]: { perUnit: M(39, 1.2, 1.4, 3.3), nutritionSource: '식품안전나라 · 1큰술 7g', unit: '큰술' },
  }
  // 단위가 같다 → 쓴다(2 × 39 = 78).
  const same = applyOperations(src, operations, allOn(operations), filled)
  assert.equal(same.ingredients.at(-1)?.perUnit?.calories, 39)
  assert.equal(same.nutrition.total.calories, 906 + 78, '원본 906 + 들깨가루 2큰술 × 39')

  // 보정이 단위만 `g` 로 바꿨다 → **그 값을 쓰면 안 된다**(큰술 기준 값을 g 수량에 곱한다).
  const regraded = resolveOperations(src, [
    { kind: 'ingredient.add', reason: '새로 넣었습니다', name: '들깨가루', amount: 2, unit: 'g' },
  ]).operations
  assert.equal(operationFingerprint(regraded[0]), key, '지문은 이름 기준이라 단위가 바뀌어도 같다')
  const changed = applyOperations(src, regraded, allOn(regraded), filled)
  assert.equal(changed.ingredients.at(-1)?.perUnit, null)
})

// ── ⑩ 저장 요청 ─────────────────────────────────────────────────────────────

test('editPatchBody — 영양 네 칸이 없고 applyIngredientNutrition 이 켜져 있다', () => {
  const src = source()
  const { operations } = resolveOperations(src, rawOps())
  const applied = applyOperations(src, operations, allOn(operations))
  const body = editPatchBody(src, applied)

  assert.equal(body.applyIngredientNutrition, true)
  for (const key of ['calories', 'carbG', 'proteinG', 'fatG', 'nutritionEstimated']) {
    assert.ok(!(key in body), `${key} 를 함께 보내면 서버가 계산한 값과 어느 쪽이 맞는지 알 수 없다`)
  }
  // 바뀐 스칼라만 싣는다 — 분량은 바뀌었고 조리시간·제목은 그대로다.
  assert.equal(body.servings, 4)
  assert.ok(!('cookTimeMin' in body))
  assert.ok(!('title' in body))
  // 단계는 `{text, atSec}` 로 나가고 번호는 서버가 배열 순서로 다시 매긴다.
  assert.equal(body.steps.length, 3)
  assert.equal(body.steps[0].atSec, 12)
  assert.equal(body.steps.find((s) => s.text === MOVED)?.atSec, null)
  // 영양이 없는 재료는 `perUnit` 을 **싣지 않는다**(네 칸은 함께 차거나 함께 빈다).
  const salt = body.ingredients.find((g) => g.name === '소금')
  assert.ok(salt !== undefined && !('perUnit' in salt))
})

test('revertPatchBody — 저장돼 있던 영양 네 칸을 그대로 되쓴다(재계산하지 않는다)', () => {
  const src = source()
  const before = {
    ...src,
    id: 'r1',
    calories: 640,
    carbG: 48,
    proteinG: 34,
    fatG: 31,
    nutritionEstimated: true,
  } as unknown as RecipeDetailDto
  const body = revertPatchBody(before)
  assert.equal(body.calories, 640)
  assert.equal(body.nutritionEstimated, true)
  assert.ok(
    !('applyIngredientNutrition' in body),
    '되돌리면서 재계산하면 적용 전에 사용자가 손으로 넣었던 값이 되살아나지 않는다',
  )
})
