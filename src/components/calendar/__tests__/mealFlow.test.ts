/**
 * 레시피 기록 → 평가 → 재료 차감 제안 흐름의 회귀 테스트 (설계안 §7-5 · §7-1(5)).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 인분 배수는 **0.5 눈금 · 0~5** — 서버 `MAX_SERVING_MULTIPLIER` 와 같은 범위
 *  ② `1인분 영양값 × 배수`, **모르는 값은 계속 모르는 값**(0 으로 바꾸지 않는다)
 *  ③ 시트 순서: 평가 → 차감 → 다음 레시피. 건너뛰어도 **차감으로 이어진다**
 *  ④ 단위가 다른 제안은 **빈 칸 · 체크 해제**로 시작하고 화면이 채우지 않는다
 *  ⑤ 차감 본문은 재고로 자르지 않는다(서버가 자른다) — 넘친 것은 알리기만 한다
 *  ⑥ 시각 → 기본 끼니 경계 — 달력 FAB 과 레시피 상세 `달력에 추가` 가 같은 값을 쓴다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_SERVINGS,
  afterDeduct,
  afterRating,
  beginFlow,
  deductDrafts,
  deductPayload,
  draftOnQuantity,
  exceedsStock,
  flowPosition,
  fmtServings,
  macroInput,
  pickTotals,
  scaleMacros,
  slotByHour,
  stepServings,
  type Flow,
  type RecipeMealTarget,
} from '../mealFlow'
import type { DeductSuggestionDto } from '../../../types/api'

test('시각 → 기본 끼니 — 경계는 11·15·21시', () => {
  assert.equal(slotByHour(0), 'BREAKFAST')
  assert.equal(slotByHour(10), 'BREAKFAST')
  assert.equal(slotByHour(11), 'LUNCH')
  assert.equal(slotByHour(14), 'LUNCH')
  assert.equal(slotByHour(15), 'DINNER')
  assert.equal(slotByHour(20), 'DINNER')
  assert.equal(slotByHour(21), 'SNACK')
  assert.equal(slotByHour(23), 'SNACK')
})

const target = (part: Partial<RecipeMealTarget> & { recipeId: string }): RecipeMealTarget => ({
  title: '김치찌개',
  servings: 1,
  logId: `log-${part.recipeId}`,
  rating: null,
  ...part,
})

const suggestion = (part: Partial<DeductSuggestionDto> & { itemId: string }): DeductSuggestionDto => ({
  name: '대파',
  unit: '대',
  stock: 3,
  quantity: 1,
  checked: true,
  unitMismatch: false,
  note: null,
  ...part,
})

// ── 인분 배수 ────────────────────────────────────────────────────────────

test('인분 배수는 0.5 눈금으로 0~5 사이를 오간다', () => {
  assert.equal(stepServings(0, 1), 0.5)
  assert.equal(stepServings(0.5, 1), 1)
  assert.equal(stepServings(0, -1), 0, '0 아래로 내려가지 않는다')
  assert.equal(stepServings(MAX_SERVINGS, 1), MAX_SERVINGS, '서버 상한과 같은 5 를 넘지 않는다')
})

test('배수는 누적 오차를 남기지 않는다 — 서버가 다시 접으면 화면과 값이 갈라진다', () => {
  let v = 0
  for (let i = 0; i < 6; i += 1) v = stepServings(v, 1)
  assert.equal(v, 3)
  assert.equal(stepServings(2.9999999999999996, 0), 3)
})

test('배수 표기는 자릿수가 흔들리지 않는다', () => {
  assert.equal(fmtServings(1), '1.0인분')
  assert.equal(fmtServings(1.5), '1.5인분')
})

// ── 영양 환산 ────────────────────────────────────────────────────────────

test('영양은 1인분 값 × 배수 — 모르는 값(null)은 0 이 되지 않는다', () => {
  const scaled = scaleMacros({ calories: 640, carbG: 48, proteinG: 34, fatG: null }, 1.5)
  assert.deepEqual(scaled, { calories: 960, carbG: 72, proteinG: 51, fatG: null })
})

test('저장 본문은 모르는 값의 키를 아예 빼서 보낸다 — null 을 0 이라고 주장하지 않는다', () => {
  const body = macroInput({ calories: 320, carbG: null, proteinG: null, fatG: 12 })
  assert.deepEqual(body, { calories: 320, fatG: 12 })
  assert.equal('carbG' in body, false)
})

test('합계는 모르는 레시피를 더하지 않고 세어 둔다', () => {
  const totals = pickTotals([
    { per: { calories: 640, carbG: 48, proteinG: 34, fatG: 31 }, servings: 1 },
    { per: { calories: null, carbG: null, proteinG: null, fatG: null }, servings: 2 },
    { per: { calories: 420, carbG: 28, proteinG: 22, fatG: 18 }, servings: 0.5 },
  ])
  assert.equal(totals.calories, 640 + 210)
  assert.equal(totals.carbG, 48 + 14)
  assert.equal(totals.unknown, 1, '합계가 덜 더해졌다는 사실을 화면이 말할 수 있어야 한다')
})

// ── 시트 순서 ────────────────────────────────────────────────────────────

test('저장 직후는 평가부터 — 먹은 직후가 만족도를 가장 정확히 기억하는 시점이다', () => {
  const flow = beginFlow([target({ recipeId: 'r1' })])
  assert.equal(flow?.kind, 'wait')
  assert.equal(flow?.kind === 'wait' ? flow.next : null, 'rating')
})

test('고른 레시피가 없으면 아무 시트도 뜨지 않는다', () => {
  assert.equal(beginFlow([]), null)
})

test('평가를 건너뛰어도 재료 차감 제안으로 이어진다 (설계안 §11 S11b)', () => {
  const flow: Flow = { kind: 'rating', target: target({ recipeId: 'r1' }), rest: [] }
  const next = afterRating(flow)
  assert.equal(next?.kind, 'wait')
  assert.equal(next?.kind === 'wait' ? next.next : null, 'deduct')
})

test('차감이 끝나면 다음 레시피의 평가로 넘어가고, 마지막이면 끝난다', () => {
  const second = target({ recipeId: 'r2', title: '두부 김치' })
  const flow: Flow = {
    kind: 'deduct',
    target: target({ recipeId: 'r1' }),
    rest: [second],
    items: [],
  }
  const next = afterDeduct(flow)
  assert.equal(next?.kind, 'wait')
  assert.equal(next?.kind === 'wait' ? next.next : null, 'rating')
  assert.equal(next?.kind === 'wait' ? next.target.recipeId : null, 'r2')

  assert.equal(afterDeduct(next), null, '남은 레시피가 없으면 흐름이 끝난다')
})

test('레시피가 하나면 진행 표시를 띄우지 않는다', () => {
  assert.equal(flowPosition({ kind: 'rating', target: target({ recipeId: 'r1' }), rest: [] }), null)
  assert.deepEqual(
    flowPosition({
      kind: 'rating',
      target: target({ recipeId: 'r1' }),
      rest: [target({ recipeId: 'r2' })],
    }),
    { index: 1, total: 2 },
  )
})

// ── 차감 제안 입력 ───────────────────────────────────────────────────────

test('단위가 다른 제안은 빈 칸·체크 해제로 시작한다 — 화면이 수량을 추정하지 않는다', () => {
  const drafts = deductDrafts([
    suggestion({ itemId: 'a', quantity: 2 }),
    suggestion({
      itemId: 'b',
      name: '다진 마늘',
      unit: '통',
      quantity: null,
      checked: false,
      unitMismatch: true,
      note: '레시피는 1큰술 — 단위가 달라 직접 입력',
    }),
  ])
  assert.deepEqual(drafts.a, { quantity: '2', checked: true })
  assert.deepEqual(drafts.b, { quantity: '', checked: false })
})

test('차감 본문에는 체크되고 양이 있는 항목만 담긴다', () => {
  const items = [
    suggestion({ itemId: 'a', quantity: 2 }),
    suggestion({ itemId: 'b', quantity: 1 }),
    suggestion({ itemId: 'c', quantity: null, checked: false, unitMismatch: true }),
  ]
  const drafts = {
    a: { quantity: '2', checked: true },
    b: { quantity: '1', checked: false },
    c: { quantity: '', checked: true },
  }
  assert.deepEqual(deductPayload(items, drafts), [{ itemId: 'a', quantity: 2 }])
})

test('재고를 넘겨도 본문에서 자르지 않는다 — 자르는 규칙은 서버 한 곳에만 둔다', () => {
  const items = [suggestion({ itemId: 'a', stock: 3, quantity: 3 })]
  assert.deepEqual(deductPayload(items, { a: { quantity: '9', checked: true } }), [
    { itemId: 'a', quantity: 9 },
  ])
  assert.equal(exceedsStock('9', 3), true, '대신 넘쳤다는 사실을 화면이 알린다')
  assert.equal(exceedsStock('3', 3), false)
  assert.equal(exceedsStock('', 3), false)
})

test('수량을 치면 그 줄이 켜지고, 비우면 꺼진다', () => {
  assert.deepEqual(draftOnQuantity('0.5'), { quantity: '0.5', checked: true })
  assert.deepEqual(draftOnQuantity(''), { quantity: '', checked: false })
  assert.deepEqual(draftOnQuantity('0'), { quantity: '0', checked: false })
})
