/**
 * AI 편집 화면 **상태 전이** 회귀 테스트 — task-019.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test src/components/recipes/__tests__/aiEditState.test.ts
 *
 * 고정하는 것 — 이 기능의 **가장 큰 실패는 "조용히 사라지는 것"** 이고, 아래는 전부 그
 * 실패로 가는 길이다.
 *  ① 첫 제안은 **전부 켜진** 상태로 시작하고, 연산 0건이면 `nothing`(적용 버튼 없음)이다.
 *  ② 보정 뒤 **꺼 둔 체크가 꺼진 채**로 남는다(거부가 지워지면 안 된다).
 *  ③ `보정 전으로` 는 **한 걸음만** 되돌린다 — 복원하면 `prev` 를 비운다(두 걸음 되돌릴 수
 *     있는 척하지 않는다).
 *  ④ 보정이 **실패해도 앞서 받은 제안을 버리지 않는다**(맞았던 것까지 잃으면 안 된다).
 *  ⑤ 돋보기는 **찾았을 때만** 값을 넣는다 — 단위가 안 맞으면 넣지 않고 말한다(task-016).
 *  ⑥ 체크를 누를 때는 `arrivals` 가 오르지 않는다 — 오르면 화면이 매번 맨 위로 튄다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  cancelAiEdit,
  cancelLookup,
  canSend,
  closeAiEdit,
  failAiEdit,
  finishLookup,
  initialAiEditState,
  lookupResultFor,
  openAiEdit,
  receiveCorrection,
  receiveProposal,
  startAiEdit,
  startCorrection,
  startLookup,
  toggleOperation,
  undoCorrection,
  type AiEditState,
} from '../aiEditState'
import { operationFingerprint, type RecipeEditOperation } from '@/lib/recipes/aiEdit'
import type { EditedIngredient } from '@/lib/recipes/aiEdit'
import type { NutritionLookupDto, RecipeAiEditDto } from '@/types/api'

function op(partial: Partial<RecipeEditOperation>): RecipeEditOperation {
  return {
    kind: 'ingredient.update',
    reason: '이유',
    targetId: null,
    targetOrder: null,
    afterOrder: null,
    name: null,
    amount: null,
    unit: null,
    note: null,
    optional: null,
    text: null,
    field: null,
    value: null,
    perUnit: null,
    nutritionSource: null,
    owned: false,
    ...partial,
  }
}

const EMPTY_PREVIEW = {
  nutrition: {
    ingredientCount: 0,
    countedCount: 0,
    missingNutrition: 0,
    missingAmount: 0,
    partial: false,
    total: { calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
    perServing: { calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
    servings: 1,
  },
  servings: 1,
  ingredientCount: 0,
  stepCount: 0,
  missingNutritionCount: 0,
}

const dto = (operations: RecipeEditOperation[], unresolved: RecipeAiEditDto['unresolved'] = []): RecipeAiEditDto => ({
  operations,
  unresolved,
  preview: EMPTY_PREVIEW,
})

const PORK = op({ targetId: 'g1', amount: 400, reason: '양만 400g 으로' })
const SALT = op({ kind: 'ingredient.add', name: '소금', reason: '간을 맞춥니다' })
const SERVINGS = op({ kind: 'scalar.update', field: 'servings', value: 4, reason: '4인분으로' })

function proposed(): AiEditState {
  const base = openAiEdit(initialAiEditState())
  return receiveProposal({ ...base, instruction: '고기 400g, 소금 약간, 4인분' }, dto([PORK, SALT, SERVINGS]))
}

// ── ① 첫 제안 ───────────────────────────────────────────────────────────────

test('첫 제안은 전부 켜진 상태로 시작한다', () => {
  const s = proposed()
  assert.equal(s.view, 'proposal')
  assert.deepEqual(s.selected, [PORK, SALT, SERVINGS].map(operationFingerprint))
  assert.equal(s.diff, null)
  assert.equal(s.prev, null)
  assert.equal(s.correctionCount, 0)
})

test('연산 0건이면 nothing — 적용 버튼이 없는 화면이다', () => {
  const s = receiveProposal(initialAiEditState(), dto([], [{ quote: '더 맛있게', why: '알 수 없다' }]))
  assert.equal(s.view, 'nothing')
  assert.equal(s.unresolved.length, 1)
  assert.deepEqual(s.selected, [])
})

// ── ② 보정: 체크 보존 ──────────────────────────────────────────────────────

test('보정 — 꺼 둔 체크가 꺼진 채로 남고, 새로 생긴 연산만 켜진다', () => {
  let s = proposed()
  // 사용자가 소금을 **거부했다.**
  s = toggleOperation(s, operationFingerprint(SALT))
  assert.ok(!s.selected.includes(operationFingerprint(SALT)))

  const TIME = op({ kind: 'scalar.update', field: 'cookTimeMin', value: 30, reason: '양이 늘어 시간도' })
  // 보정 결과: 소금이 **값만 바뀌어** 돌아오고, 묻지 않은 조리시간이 새로 생겼다.
  const next = receiveCorrection(
    s,
    dto([PORK, { ...SALT, note: '약간' }, SERVINGS, TIME]),
    '양념은 그대로 두고',
  )

  assert.ok(
    !next.selected.includes(operationFingerprint(SALT)),
    '값만 달라져 돌아온 연산이 켜진 채 되살아나면 거부가 지워진다',
  )
  assert.ok(next.selected.includes(operationFingerprint(TIME)), '새로 생긴 연산은 기본 켜짐이다')
  assert.equal(next.diff?.counts.changed, 1)
  assert.equal(next.diff?.counts.added, 1)
  assert.equal(next.diff?.counts.gone, 0)
  assert.equal(next.correctionCount, 1)
  assert.equal(next.lastCorrection, '양념은 그대로 두고')
  assert.equal(next.correction, '', '보낸 보정문은 입력칸에서 비운다')
  // 첫 지시문은 **지우지 않는다** — "내가 뭐라고 말했더라"의 근거다.
  assert.equal(next.instruction, '고기 400g, 소금 약간, 4인분')
})

test('보정으로 연산이 전부 사라져도 proposal 을 유지한다(사라짐 줄을 보여 줘야 한다)', () => {
  const s = proposed()
  const next = receiveCorrection(s, dto([]), '아무것도 하지 마')
  assert.equal(next.view, 'proposal')
  assert.equal(next.diff?.counts.gone, 3)
  assert.equal(next.diff?.gone.length, 3)
  assert.deepEqual(next.selected, [])
})

// ── ③ 보정 전으로 — 한 걸음만 ──────────────────────────────────────────────

test('보정 전으로 — 연산·체크·대조가 모두 복원되고 prev 는 비워진다', () => {
  let s = proposed()
  s = toggleOperation(s, operationFingerprint(SALT))
  const beforeSelected = s.selected

  const corrected = receiveCorrection(s, dto([PORK]), '고기만')
  assert.equal(corrected.prev !== null, true)

  const back = undoCorrection(corrected)
  assert.deepEqual(back.selected, beforeSelected, '체크까지 복원되어야 한다')
  assert.equal(back.operations.length, 3)
  assert.equal(back.correctionCount, 0)
  assert.equal(back.diff, null)
  assert.equal(back.prev, null, '두 걸음 되돌릴 수 있는 척하지 않는다')

  // 한 번 더 눌러도 아무 일이 없다(복원할 것이 없다).
  assert.deepEqual(undoCorrection(back), back)
})

// ── ④ 실패 ──────────────────────────────────────────────────────────────────

test('실패 — 제안이 있었으면 그대로 두고 오류만 얹는다', () => {
  const s = proposed()
  const failed = failAiEdit(s, 'AI 서버가 혼잡합니다. 잠시 후 다시 시도해 주세요.', true)
  assert.equal(failed.view, 'proposal', '보정이 실패했다고 맞았던 제안을 버리면 안 된다')
  assert.equal(failed.operations.length, 3)
  assert.equal(failed.retryable, true)
})

test('실패 — 제안이 없으면 error 화면이다. 400 은 다시 시도를 걸지 않는다', () => {
  const s = openAiEdit(initialAiEditState())
  const failed = failAiEdit(s, '바꿀 것을 적어 주세요', false)
  assert.equal(failed.view, 'error')
  assert.equal(failed.retryable, false)
})

test('닫기 — 들고 있던 제안·보정·돋보기 결과가 전부 사라진다', () => {
  assert.deepEqual(closeAiEdit(), initialAiEditState())
})

test('취소 — `busy` 를 내린다 (안 내리면 보내기 버튼이 영원히 꺼진 채 남는다)', () => {
  // 보정을 보내다 취소 → 제안은 그대로, 다시 보낼 수 있어야 한다.
  const correcting = cancelAiEdit(startCorrection(proposed()))
  assert.equal(correcting.busy, false)
  assert.equal(correcting.view, 'proposal')
  assert.equal(correcting.operations.length, 3)
  assert.equal(correcting.error, null, '취소는 오류가 아니다')

  // 첫 요청을 보내다 취소 → 보여 줄 제안이 없으니 입력창으로 돌아간다.
  const first = cancelAiEdit(startAiEdit(openAiEdit(initialAiEditState())))
  assert.equal(first.busy, false)
  assert.equal(first.view, 'compose')
})

// ── ⑤ 돋보기 ────────────────────────────────────────────────────────────────

const newRow = (name: string, unit: string, amount: number | null): EditedIngredient => ({
  key: `ingredient.add|${name}`,
  id: null,
  name,
  amount,
  unit,
  note: null,
  optional: false,
  perUnit: null,
  nutritionSource: null,
  owned: false,
  isNew: true,
  renamed: false,
  changed: true,
})

const lookupDto = (amount: number, unit: string): NutritionLookupDto => ({
  name: '들깨가루',
  amount,
  unit,
  calories: 39,
  carbG: 1.2,
  proteinG: 1.4,
  fatG: 3.3,
  source: '식품안전나라 · 1큰술 7g',
  cached: false,
})

test('돋보기 — 단위가 맞으면 1단위당으로 환산해 넣는다', () => {
  const row = newRow('들깨가루', '큰술', 1)
  const result = lookupResultFor(row, lookupDto(1, '큰술'))
  assert.equal(result.kind, 'found')
  assert.equal(result.perUnit?.calories, 39)

  const s = finishLookup(startLookup(proposed(), row.key, row.name), row.key, result)
  assert.equal(s.filled[row.key]?.perUnit.calories, 39)
  assert.equal(s.lookup?.state, 'done')
})

test('돋보기 — 단위가 다르면 **값을 넣지 않고** 그 사실을 말한다(task-016)', () => {
  const row = newRow('들깨가루', '큰술', 1)
  const result = lookupResultFor(row, lookupDto(100, 'g'))
  assert.equal(result.kind, 'mismatch')
  assert.equal(result.perUnit, null)
  // 고칠 곳을 **빠짐없이** 말한다 — 단위만 바꾸라고 하면 수량이 어긋난 채로 남는다.
  assert.match(result.message, /단위와 수량/)

  const s = finishLookup(startLookup(proposed(), row.key, row.name), row.key, result)
  assert.equal(Object.keys(s.filled).length, 0, '못 넣은 값을 채운 것으로 세면 합계가 거짓이 된다')
})

test('돋보기 — 못 찾음·실패는 값을 건드리지 않는다. 취소하면 흔적이 사라진다', () => {
  const row = newRow('들깨가루', '큰술', 1)
  const s = finishLookup(startLookup(proposed(), row.key, row.name), row.key, {
    kind: 'notfound',
    message: '영양정보를 찾지 못했습니다. 값을 직접 입력해 주세요 — 기존 값은 그대로 두었습니다.',
    perUnit: null,
    nutritionSource: null,
    unit: null,
  })
  assert.equal(Object.keys(s.filled).length, 0)
  assert.equal(cancelLookup(s).lookup, null)
})

// ── REV-019-01 Medium 4 — 결과는 **요청한 줄**에만 붙는다 ──────────────────

test('돋보기 — 기다리는 줄이 바뀌었으면 늦게 도착한 결과를 버린다', () => {
  const a = newRow('들깨가루', '큰술', 1)
  const b = newRow('참깨', '큰술', 1)
  // A 를 누른 뒤 B 를 눌렀다(앞 요청은 abort 되지만 응답이 먼저 도착할 수 있다).
  const waitingForB = startLookup(startLookup(proposed(), a.key, a.name), b.key, b.name)
  const late = finishLookup(waitingForB, a.key, lookupResultFor(a, lookupDto(1, '큰술')))
  assert.equal(
    Object.keys(late.filled).length,
    0,
    'A 의 값이 B 의 줄에 붙으면 엉뚱한 재료의 영양이 저장된다',
  )
  assert.equal(late.lookup?.key, b.key)
  assert.equal(late.lookup?.state, 'searching')
})

test('돋보기 — 채운 값은 **그때의 단위**를 함께 들고 있다(Medium 3)', () => {
  const row = newRow('들깨가루', '큰술', 1)
  const s = finishLookup(
    startLookup(proposed(), row.key, row.name),
    row.key,
    lookupResultFor(row, lookupDto(1, '큰술')),
  )
  assert.equal(s.filled[row.key]?.unit, '큰술')
})

// ── REV-019-01 Low 7 — 보정은 제안을 **띄운 채로** 기다린다 ────────────────

test('보정 중에는 view 가 proposal 그대로다 (미리보기·보정 입력이 사라지지 않는다)', () => {
  const s = proposed()
  const sending = startCorrection(s)
  assert.equal(sending.view, 'proposal', 'loading 으로 바꾸면 20초 동안 미리보기가 사라진다')
  assert.equal(sending.busy, true)
  assert.equal(sending.operations.length, 3)
  // 첫 요청은 보여 줄 것이 없으니 loading 이 맞다.
  const first = startAiEdit(s)
  assert.equal(first.view, 'loading')
  assert.equal(first.busy, true)
  assert.deepEqual(first.operations, [])
  // 도착·실패는 busy 를 내린다.
  assert.equal(receiveCorrection(sending, dto([PORK]), '고기만').busy, false)
  assert.equal(failAiEdit(sending, '오류', true).busy, false)
})

// ── ⑥ 스크롤 ────────────────────────────────────────────────────────────────

test('체크를 누를 때는 arrivals 가 오르지 않는다 (오르면 매번 맨 위로 튄다)', () => {
  const s = proposed()
  const toggled = toggleOperation(s, operationFingerprint(PORK))
  assert.equal(toggled.arrivals, s.arrivals)

  // 제안·보정·실패는 **도착**이므로 오른다(그 자리로 데려가야 한다).
  assert.equal(receiveCorrection(s, dto([PORK]), '고기만').arrivals, s.arrivals + 1)
  assert.equal(failAiEdit(s, '오류', true).arrivals, s.arrivals + 1)
  assert.equal(undoCorrection(receiveCorrection(s, dto([PORK]), '고기만')).arrivals, s.arrivals + 2)
})

test('canSend — 빈 문장·상한 초과는 보내지 않는다', () => {
  assert.equal(canSend('', 500), false)
  assert.equal(canSend('   ', 500), false)
  assert.equal(canSend('참기름 빼줘', 500), true)
  assert.equal(canSend('가'.repeat(501), 500), false)
  assert.equal(canSend('가'.repeat(500), 500), true)
})
