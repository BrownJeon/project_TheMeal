/**
 * 냉장고·장보기 회귀 테스트 (Phase 4).
 *
 * 순수 함수(단위 환산·재료비)는 언제나 돌고, DB가 필요한 부분은 `DATABASE_URL` 이 있을
 * 때만 돈다. 실행(미러를 건드리지 않는다 — `sync-local.sh` 없이 돈다):
 *   cd ~/.node-local/themeal && set -a && . <NFS>/.env && set +a \
 *     && NODE_PATH=$PWD/node_modules TSX_TSCONFIG_PATH=<baseUrl=NFS루트 인 tsconfig> \
 *        node --import tsx --test <NFS>/src/lib/inventory/__tests__/inventory.test.ts
 *
 * 고정하는 계약 — **전부 "한 방향만 보면 통과하는" 결함들**이다
 * ([[derived-state-not-incremental]] 의 검증 규칙: 왕복과 2회 연속 실행):
 * 1. **sweep 은 멱등**하다 — 두 번 돌아도 폐기 이벤트가 두 개 생기지 않는다.
 * 2. **폐기 → 되돌리기 → 재폐기 왕복**이 성립하고, 되돌린 뒤 sweep 이 그것을 또 버리지
 *    않는다(새 유통기한을 필수로 받는 이유).
 * 3. **장보기 완료 라운드트립** — 체크를 풀고 다시 완료하면 수량뿐 아니라 **단가까지**
 *    장보기 이전 값으로 정확히 돌아온다. 두 번 눌러도 결과가 같다(멱등).
 * 4. **가중평균 합치기** — 계란 4개 350원/개 + 10개 4,900원 = 14개 450원/개.
 *    한쪽 가격을 모르면 **아는 쪽 몫만** 반영한다(아는 단가로 전체를 매기지 않는다).
 * 5. **환산 불가는 금액에서 제외**하고 그 사실을 세어 돌려준다(추정하지 않는다).
 */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'

import { prisma } from '@/lib/db'
import { InvalidInputError, addDays, todayKst } from '@/lib/dates'
import { buildInventoryIndex } from '@/lib/recipes/match'
import {
  canConvertUnit,
  canonicalUnit,
  convertQuantity,
  convertUnitPrice,
  unitFamily,
} from '@/lib/inventory/convert'
import { computeRecipeCost } from '@/lib/inventory/cost'
import { dDayOf, kstDateOf, unitPriceFrom } from '@/lib/inventory/dto'
import { createInventoryItem, listInventory, readInventory } from '@/lib/inventory/items'
import { consumeItem, discardItem, listHistory, revertEvent } from '@/lib/inventory/events'
import { sweepExpired } from '@/lib/inventory/sweep'
import {
  addShoppingItem,
  completeShoppingList,
  createShoppingList,
  patchShoppingItem,
} from '@/lib/inventory/shopping'
import { suggestDeduction } from '@/lib/inventory/deduct'

const DB = process.env.DATABASE_URL ? false : 'DATABASE_URL 미설정 — DB 테스트 건너뜀'

let userId = ''

async function purge(id: string) {
  if (id === '') return
  await prisma.inventoryEvent.deleteMany({ where: { userId: id } })
  await prisma.inventoryItem.deleteMany({ where: { userId: id } })
  await prisma.shoppingItem.deleteMany({ where: { list: { userId: id } } })
  await prisma.shoppingList.deleteMany({ where: { userId: id } })
  await prisma.recipeIngredient.deleteMany({ where: { recipe: { userId: id } } })
  await prisma.recipe.deleteMany({ where: { userId: id } })
  await prisma.user.deleteMany({ where: { id } })
}

/** 테스트끼리 재고가 새지 않게 각 시나리오 앞에서 비운다. */
async function reset() {
  await prisma.inventoryEvent.deleteMany({ where: { userId } })
  await prisma.inventoryItem.deleteMany({ where: { userId } })
  await prisma.shoppingItem.deleteMany({ where: { list: { userId } } })
  await prisma.shoppingList.deleteMany({ where: { userId } })
  await prisma.recipeIngredient.deleteMany({ where: { recipe: { userId } } })
  await prisma.recipe.deleteMany({ where: { userId } })
}

before(async () => {
  if (DB !== false) return
  const stamp = Date.now()
  const owner = await prisma.user.create({
    data: {
      email: `dev-inventory-${stamp}@example.invalid`,
      provider: 'dev-inventory-test',
      oauthId: `dev-inventory-${stamp}`,
    },
  })
  userId = owner.id
})

after(async () => {
  await purge(userId)
  await prisma.$disconnect()
})

// ── 1. 단위 환산 — 계열을 넘지 않는다 ───────────────────────────────────

test('환산은 같은 계열끼리만 되고, 계열이 다르면 null 이다(0 이 아니다)', () => {
  assert.equal(convertQuantity(1, 'kg', 'g'), 1000)
  assert.equal(convertQuantity(180, 'g', 'kg'), 0.18)
  assert.equal(convertQuantity(1, 'L', 'ml'), 1000)
  assert.equal(convertQuantity(2, '개', '개'), 2)

  // 1큰술이 1통의 몇 분의 일인지 알 수 없다 — **추정하지 않는다.**
  assert.equal(convertQuantity(1, '큰술', '통'), null)
  assert.equal(convertQuantity(100, 'g', 'ml'), null)
  assert.equal(convertQuantity(3, '개', 'g'), null)
  assert.equal(convertQuantity(1, '', '개'), null)

  assert.equal(canConvertUnit('g', 'kg'), true)
  assert.equal(canConvertUnit('ml', 'g'), false)
  assert.equal(canConvertUnit('개', '개'), true)
  assert.equal(canConvertUnit(null, '개'), false)

  assert.equal(unitFamily('L'), 'volume')
  assert.equal(unitFamily('큰술'), null)
})

test('표기가 흔들려도(L/l/ ML) 같은 단위로 본다 — 아니면 같은 재료가 두 줄로 쌓인다', () => {
  assert.equal(canonicalUnit(' L '), 'l')
  assert.equal(canConvertUnit('l', 'ml'), true)
  assert.equal(canConvertUnit('ML', 'L'), true)
  assert.equal(convertQuantity(1, 'l', 'ML'), 1000)
})

test('단가 환산은 수량과 반대 방향이다 — 뒤집으면 금액이 1000배 틀린다', () => {
  // 1,000원/kg = 1원/g
  assert.equal(convertUnitPrice(1000, 'kg', 'g'), 1)
  assert.equal(convertUnitPrice(1, 'g', 'kg'), 1000)
  assert.equal(convertUnitPrice(3, 'ml', 'L'), 3000)
  assert.equal(convertUnitPrice(500, '개', 'g'), null)
})

test('총액 → 단가 환산: 모르면 null 이고 0 이 아니다', () => {
  assert.equal(unitPriceFrom(1400, 4), 350)
  assert.equal(unitPriceFrom(4900, 10), 490)
  assert.equal(unitPriceFrom(null, 4), null)
  assert.equal(unitPriceFrom(1000, 0), null)
})

// ── 2. D-day · KST 경계 ─────────────────────────────────────────────────

test('D-day 와 이력 날짜는 KST 고정이다 — 기기 TZ 로 하면 하루 밀린다', () => {
  assert.equal(dDayOf('2026-09-12', '2026-09-12'), 0)
  assert.equal(dDayOf('2026-09-15', '2026-09-12'), 3)
  assert.equal(dDayOf('2026-09-11', '2026-09-12'), -1)
  assert.equal(dDayOf(null, '2026-09-12'), null)

  // KST 00:30 은 UTC 로는 전날 15:30 이다. UTC 로 자르면 이력이 전날 그룹으로 밀린다.
  assert.equal(kstDateOf(new Date('2026-09-11T15:30:00.000Z')), '2026-09-12')
  assert.equal(kstDateOf(new Date('2026-09-11T14:30:00.000Z')), '2026-09-11')
})

// ── 3. 재료 총액 — 아는 만큼만 ──────────────────────────────────────────

test('재료 총액은 환산 가능한 것만 세고, 뺀 이유를 개수로 돌려준다', () => {
  const index = buildInventoryIndex([
    { name: '닭가슴살', normalizedName: '닭가슴살', quantity: 400, unit: 'g', unitPrice: 18 },
    { name: '설탕', normalizedName: '설탕', quantity: 1, unit: 'kg', unitPrice: 2500 },
    { name: '다진 마늘', normalizedName: '다진마늘', quantity: 1, unit: '통', unitPrice: 4500 },
    { name: '대파', normalizedName: '대파', quantity: 3, unit: '대', unitPrice: null },
  ])

  const cost = computeRecipeCost(index, [
    { name: '닭가슴살', normalizedName: '닭가슴살', amount: 200, unit: 'g' }, // 18 × 200 = 3600
    { name: '설탕', normalizedName: '설탕', amount: 10, unit: 'g' }, //  2.5 ×  10 =   25
    { name: '다진 마늘', normalizedName: '다진마늘', amount: 1, unit: '큰술' }, // 통↔큰술 → 제외
    { name: '대파', normalizedName: '대파', amount: 1, unit: '대' }, // 단가 모름 → 제외
    { name: '고추장', normalizedName: '고추장', amount: 2, unit: '큰술' }, // 재고 없음 → 제외
  ])

  assert.equal(cost.total, 3625)
  assert.equal(cost.countedCount, 2)
  assert.equal(cost.ingredientCount, 5)
  assert.deepEqual(cost.excluded, { noStock: 1, noPrice: 1, unitMismatch: 1 })
  assert.equal(cost.note, '2/5개 기준 · 제외 재고 없음 1·가격 미입력 1·단위 다름 1')
})

test('가격을 아는 재료가 하나도 없으면 총액은 0 이 아니라 null 이다', () => {
  const index = buildInventoryIndex([
    { name: '대파', normalizedName: '대파', quantity: 3, unit: '대', unitPrice: null },
  ])
  const cost = computeRecipeCost(index, [{ name: '대파', normalizedName: '대파', amount: 1, unit: '대' }])
  // 0 원으로 주면 화면이 "0원에 만들 수 있다"고 읽는다.
  assert.equal(cost.total, null)
  assert.equal(cost.note, '가격을 아는 재료가 없습니다')
})

// ── 4. 유통기한 자동 폐기 — 멱등 ────────────────────────────────────────

test('sweep 은 멱등하다 — 두 번 돌아도 이벤트가 두 개 생기지 않는다', { skip: DB }, async () => {
  await reset()
  const yesterday = addDays(todayKst(), -1)
  await createInventoryItem(userId, { name: '시금치', quantity: 1, unit: '단', expiresAt: yesterday })
  // 오늘이 기한인 항목은 **아직 살아 있다** — 유통기한은 그날까지 먹을 수 있다는 뜻이다.
  await createInventoryItem(userId, { name: '계란', quantity: 4, unit: '개', expiresAt: todayKst() })

  // createInventoryItem 이 이미 등록 직후 sweep 을 한 번 돌린다.
  const first = await sweepExpired(userId)
  const second = await sweepExpired(userId)
  assert.equal(first, 0, '등록 시점에 이미 정리됐어야 한다')
  assert.equal(second, 0)

  const events = await prisma.inventoryEvent.findMany({
    where: { userId, type: 'DISCARD', reason: 'EXPIRED' },
  })
  assert.equal(events.length, 1, '자동 폐기 이벤트는 정확히 하나여야 한다')
  assert.equal(events[0].auto, true)
  assert.equal(events[0].name, '시금치')

  const items = await readInventory(userId)
  assert.deepEqual(
    items.map((i) => i.name),
    ['계란'],
  )
})

test('자동 폐기 건수는 목록 응답이 함께 알려 준다(말없이 사라지지 않는다)', { skip: DB }, async () => {
  await reset()
  await prisma.inventoryItem.create({
    data: {
      userId,
      name: '방울토마토',
      normalizedName: '방울토마토',
      quantity: 200,
      unit: 'g',
      location: 'FRIDGE',
      expiresAt: new Date(`${addDays(todayKst(), -2)}T00:00:00.000Z`),
    },
  })
  const list = await listInventory(userId)
  assert.equal(list.autoDiscarded, 1)
  assert.equal(list.items.length, 0)
  // 두 번째 조회에서는 배너를 띄우지 않는다.
  assert.equal((await listInventory(userId)).autoDiscarded, 0)
})

// ── 5. 폐기 → 되돌리기 → 재폐기 왕복 ────────────────────────────────────

test('폐기 → 되돌리기 → 재폐기 왕복이 성립한다', { skip: DB }, async () => {
  await reset()
  const created = await createInventoryItem(userId, { name: '두부', quantity: 1, unit: '모' })
  const itemId = created.item!.id

  const discarded = await discardItem(userId, itemId, { reason: 'SPOILED' })
  assert.equal(discarded!.item, null, '전량 폐기면 재고 행이 사라진다')

  const event = await prisma.inventoryEvent.findFirst({ where: { userId, type: 'DISCARD' } })
  assert.ok(event)

  // **새 유통기한은 생략할 수 없다** — 과거 기한 그대로 되살리면 다음 sweep 에서 또
  // 폐기돼 무한 반복이 된다.
  await assert.rejects(() => revertEvent(userId, event!.id, {}), InvalidInputError)
  await assert.rejects(
    () => revertEvent(userId, event!.id, { expiresAt: addDays(todayKst(), -1) }),
    InvalidInputError,
  )

  const reverted = await revertEvent(userId, event!.id, { expiresAt: addDays(todayKst(), 7) })
  assert.equal(reverted!.item!.name, '두부')
  assert.equal(reverted!.item!.quantity, 1)

  const after = await prisma.inventoryEvent.findUnique({ where: { id: event!.id } })
  assert.notEqual(after!.revertedAt, null, '행은 지우지 않고 revertedAt 을 찍는다')

  // 같은 이벤트를 두 번 되돌려도 재고가 두 개 복원되지 않는다.
  await assert.rejects(() => revertEvent(userId, event!.id, { expiresAt: null }), InvalidInputError)
  assert.equal((await readInventory(userId)).length, 1)

  // 되돌린 뒤 sweep 이 그것을 또 버리지 않는다(기한이 미래이므로).
  assert.equal(await sweepExpired(userId), 0)

  // 다시 폐기할 수 있고, 되돌린 폐기는 요약에서 빠진다.
  const restoredId = reverted!.item!.id
  await discardItem(userId, restoredId, { reason: 'OTHER', note: '두 번째 폐기' })
  const history = await listHistory(userId, { period: 'week', filter: 'all' })
  assert.equal(history.summary.discard, 1, '되돌린 폐기는 세지 않는다')
  assert.equal(history.summary.consume, 0)
  assert.equal(history.summary.discardRate, 1)
})

test("폐기 사유 'OTHER' 는 메모가 없으면 400 이다", { skip: DB }, async () => {
  await reset()
  const created = await createInventoryItem(userId, { name: '상추', quantity: 1, unit: '봉' })
  await assert.rejects(
    () => discardItem(userId, created.item!.id, { reason: 'OTHER' }),
    InvalidInputError,
  )
  await assert.rejects(
    () => discardItem(userId, created.item!.id, { reason: '없는사유' }),
    InvalidInputError,
  )
})

test('사용량은 재고량으로 클램프된다 — 음수 재고는 만들지 않는다', { skip: DB }, async () => {
  await reset()
  const created = await createInventoryItem(userId, { name: '우유', quantity: 500, unit: 'ml' })
  const result = await consumeItem(userId, created.item!.id, { quantity: 900 })
  assert.equal(result!.item, null, '전량을 넘겨도 재고만큼만 쓰고 행이 사라진다')

  const event = await prisma.inventoryEvent.findFirst({ where: { userId, type: 'CONSUME' } })
  assert.equal(event!.quantity, 500)
  // 전량 소비로 행이 사라져도 이력에는 이름이 남는다(스냅샷).
  assert.equal(event!.name, '우유')
  assert.equal(event!.unit, 'ml')
})

test('폐기율 분모가 0 이면 null 이다 — 0 으로 주면 "안 버렸다"로 읽힌다', { skip: DB }, async () => {
  await reset()
  const history = await listHistory(userId, { period: 'week', filter: 'all' })
  assert.equal(history.summary.discardRate, null)
  assert.deepEqual(history.days, [])
})

// ── 6. 장보기 완료 — 라운드트립 · 멱등 · 가중평균 ───────────────────────

async function eggRow() {
  return prisma.inventoryItem.findFirst({ where: { userId, normalizedName: '계란' } })
}

test('장보기 완료: 가중평균으로 합치고, 두 번 눌러도 같고, 체크를 풀면 단가까지 복원된다', { skip: DB }, async () => {
  await reset()
  // 계란 4개 · 총액 1,400원 → 단가 350원/개
  await createInventoryItem(userId, { name: '계란', quantity: 4, unit: '개', totalPrice: 1400 })

  const list = await createShoppingList(userId, {
    title: '테스트 장보기',
    items: [{ name: '계란', quantity: 10, unit: '개', totalPrice: 4900 }],
  })
  const itemId = list.items[0].id
  await patchShoppingItem(userId, list.id, itemId, { checked: true })

  const first = await completeShoppingList(userId, list.id)
  assert.equal(first!.applied, 1)
  let egg = await eggRow()
  // (350×4 + 490×10) ÷ 14 = 450
  assert.equal(egg!.quantity, 14)
  assert.equal(Number(egg!.unitPrice), 450)

  // ── 멱등: 두 번 눌러도 결과가 같다 ──
  const second = await completeShoppingList(userId, list.id)
  assert.equal(second!.applied, 1)
  egg = await eggRow()
  assert.equal(egg!.quantity, 14, '두 번 완료해도 수량이 불어나지 않는다')
  assert.equal(Number(egg!.unitPrice), 450)
  assert.equal(
    await prisma.inventoryEvent.count({ where: { userId, type: 'ADD', reasonNote: '장보기' } }),
    1,
    '장보기 ADD 이력도 하나뿐이어야 한다',
  )

  // ── 라운드트립: 체크를 풀고 완료하면 장보기 이전 값으로 정확히 돌아온다 ──
  await patchShoppingItem(userId, list.id, itemId, { checked: false })
  const third = await completeShoppingList(userId, list.id)
  assert.equal(third!.applied, 0)
  egg = await eggRow()
  assert.equal(egg!.quantity, 4)
  assert.equal(Number(egg!.unitPrice), 350, '수량뿐 아니라 **단가까지** 복원돼야 한다')
  assert.equal(
    await prisma.inventoryEvent.count({ where: { userId, type: 'ADD', reasonNote: '장보기' } }),
    0,
    '되돌리면 장보기 ADD 이력도 사라진다',
  )
})

test('한쪽 가격을 모르면 아는 쪽 몫만 반영한다 — 아는 단가로 전체를 매기지 않는다', { skip: DB }, async () => {
  await reset()
  // 기존 계란 4개는 **가격을 모른다**(null, 0 이 아니다)
  await createInventoryItem(userId, { name: '계란', quantity: 4, unit: '개' })

  const list = await createShoppingList(userId, {
    items: [{ name: '계란', quantity: 10, unit: '개', totalPrice: 4900 }],
  })
  await patchShoppingItem(userId, list.id, list.items[0].id, { checked: true })
  await completeShoppingList(userId, list.id)

  const egg = await eggRow()
  assert.equal(egg!.quantity, 14)
  // 아는 금액(4,900원)만 14개로 나눈다 = 350. **490 이면 없는 돈 4,900원이 생긴 것이다.**
  assert.equal(Number(egg!.unitPrice), 350)
})

test('신규로 담은 재고는 체크를 풀면 행 자체가 사라진다', { skip: DB }, async () => {
  await reset()
  const list = await createShoppingList(userId, {
    items: [{ name: '참기름', quantity: 1, unit: '병', totalPrice: 6900 }],
  })
  await patchShoppingItem(userId, list.id, list.items[0].id, { checked: true })
  await completeShoppingList(userId, list.id)
  assert.equal((await readInventory(userId)).length, 1)

  await patchShoppingItem(userId, list.id, list.items[0].id, { checked: false })
  await completeShoppingList(userId, list.id)
  assert.equal((await readInventory(userId)).length, 0, '신규 생성분의 되돌리기는 행 삭제다')
})

test('단위 계열이 다르면 합치지 않고 별도 행으로 둔다', { skip: DB }, async () => {
  await reset()
  await createInventoryItem(userId, { name: '우유', quantity: 500, unit: 'ml', totalPrice: 1500 })
  const list = await createShoppingList(userId, {
    items: [{ name: '우유', quantity: 2, unit: '개', totalPrice: 4000 }],
  })
  await patchShoppingItem(userId, list.id, list.items[0].id, { checked: true })
  await completeShoppingList(userId, list.id)

  const rows = await prisma.inventoryItem.findMany({ where: { userId, normalizedName: '우유' } })
  assert.equal(rows.length, 2, 'ml 와 개는 환산할 수 없으므로 합치지 않는다')
  const original = rows.find((r) => r.unit === 'ml')!
  assert.equal(original.quantity, 500)
  assert.equal(Number(original.unitPrice), 3, '기존 행의 단가가 오염되지 않아야 한다')
})

test('g↔kg 는 배수가 분명하므로 구매 단위로 합친다', { skip: DB }, async () => {
  await reset()
  // 1kg 2,500원 → 2,500원/kg
  await createInventoryItem(userId, { name: '설탕', quantity: 1, unit: 'kg', totalPrice: 2500 })
  const list = await createShoppingList(userId, {
    items: [{ name: '설탕', quantity: 500, unit: 'g', totalPrice: 1500 }],
  })
  await patchShoppingItem(userId, list.id, list.items[0].id, { checked: true })
  await completeShoppingList(userId, list.id)

  const sugar = await prisma.inventoryItem.findFirst({ where: { userId, normalizedName: '설탕' } })
  assert.equal(sugar!.unit, 'g')
  assert.equal(sugar!.quantity, 1500)
  // (2.5원/g × 1000g + 3원/g × 500g) ÷ 1500g = 4000/1500 ≈ 2.67
  assert.equal(Number(sugar!.unitPrice), 2.67)
})

test('레시피에서 만들면 부족한 재료만 담기고, 출처가 레시피로 남는다', { skip: DB }, async () => {
  await reset()
  await createInventoryItem(userId, { name: '두부', quantity: 1, unit: '모' })
  const recipe = await prisma.recipe.create({
    data: {
      userId,
      title: '두부 김치',
      sourceType: 'MANUAL',
      ingredients: {
        create: [
          { order: 0, name: '두부', normalizedName: '두부', amount: 1, unit: '모' },
          { order: 1, name: '신김치', normalizedName: '신김치', amount: 0.25, unit: '포기' },
          { order: 2, name: '대파', normalizedName: '대파', amount: 1, unit: '대' },
        ],
      },
    },
  })

  const list = await createShoppingList(userId, { recipeId: recipe.id })
  assert.equal(list.recipeTitle, '두부 김치')
  assert.deepEqual(
    list.items.map((i) => i.name),
    ['신김치', '대파'],
    '이미 있는 두부는 담기지 않는다',
  )
  assert.ok(list.items.every((i) => i.source === 'RECIPE'))

  const withManual = await addShoppingItem(userId, list.id, { name: '현미', quantity: 1, unit: '봉' })
  assert.equal(withManual!.items.at(-1)!.source, 'MANUAL')
})

test('남의 목록·재료는 없는 것처럼 보인다(null → 404)', { skip: DB }, async () => {
  await reset()
  assert.equal(await completeShoppingList(userId, 'no-such-list'), null)
  assert.equal(await addShoppingItem(userId, 'no-such-list', { name: '계란' }), null)
  assert.equal(await consumeItem(userId, 'no-such-item', {}), null)
  assert.equal(await revertEvent(userId, 'no-such-event', { expiresAt: null }), null)
})

// ── 7. 재료 차감 제안 (§7-5) ────────────────────────────────────────────

test('차감 제안: 단위가 다르면 수량을 비우고 체크를 풀어 둔다', { skip: DB }, async () => {
  await reset()
  await createInventoryItem(userId, { name: '다진 마늘', quantity: 1, unit: '통' })
  await createInventoryItem(userId, { name: '닭가슴살', quantity: 400, unit: 'g' })
  await createInventoryItem(userId, { name: '양파', quantity: 3, unit: '개' })

  const recipe = await prisma.recipe.create({
    data: {
      userId,
      title: '닭가슴살 양파볶음',
      sourceType: 'MANUAL',
      ingredients: {
        create: [
          { order: 0, name: '다진 마늘', normalizedName: '다진마늘', amount: 1, unit: '큰술' },
          { order: 1, name: '닭가슴살', normalizedName: '닭가슴살', amount: 200, unit: 'g' },
          { order: 2, name: '양파', normalizedName: '양파', amount: 5, unit: '개' },
        ],
      },
    },
  })

  const suggestion = await suggestDeduction(userId, recipe.id, 1)
  const garlic = suggestion!.items.find((i) => i.name === '다진 마늘')!
  // 🔴 `1큰술` 을 `1통` 에 그대로 넣으면 통째로 차감된다(데모 v11 에서 실제로 발생).
  assert.equal(garlic.quantity, null)
  assert.equal(garlic.checked, false)
  assert.equal(garlic.unitMismatch, true)
  assert.match(garlic.note ?? '', /단위가 달라 직접 입력/)

  const chicken = suggestion!.items.find((i) => i.name === '닭가슴살')!
  assert.equal(chicken.quantity, 200)
  assert.equal(chicken.checked, true)

  // 재고보다 많이 쓸 수는 없다 — 재고 전량으로 클램프하고 그 사실을 적는다.
  const onion = suggestion!.items.find((i) => i.name === '양파')!
  assert.equal(onion.quantity, 3)
  assert.match(onion.note ?? '', /재고만큼만/)

  // 인분 배수가 곱해진다.
  const doubled = await suggestDeduction(userId, recipe.id, 2)
  assert.equal(doubled!.items.find((i) => i.name === '닭가슴살')!.quantity, 400)
})
