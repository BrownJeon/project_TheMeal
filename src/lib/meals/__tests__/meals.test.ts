/**
 * 식사 기록·계획 도메인 회귀 테스트.
 *
 * 순수 함수(점 색 판정·계획→기록 변환)는 언제나 돌고, DB가 필요한 부분은
 * `DATABASE_URL` 이 있을 때만 돈다. 실행:
 *   cd ~/.node-local/themeal && set -a && . <NFS>/.env && set +a \
 *     && NODE_PATH=$PWD/node_modules TSX_TSCONFIG_PATH=<임시 tsconfig> \
 *        node --import tsx --test <NFS>/src/lib/meals/__tests__/meals.test.ts
 *
 * 고정하는 계약:
 * 1. **먹음 토글은 왕복·멱등이다** — 두 번 켜도 기록은 하나, 끄면 그 계획에서 만들어진
 *    기록만 사라진다.
 * 2. `plan.eaten === true` ⇔ 그 계획의 `MealLog` 가 정확히 하나. 기록을 지우는 쪽에서도
 *    이 불변식이 유지된다.
 * 3. **남의 리소스는 없는 것처럼 보인다**(`null` → 라우트 404).
 * 4. 하루 합계는 저장값이 아니라 조회 시점 계산이고, 날짜 경계에서 이웃 날로 새지 않는다.
 */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'

import { prisma } from '@/lib/db'
import { InvalidInputError, toDbDate } from '@/lib/dates'
import {
  buildLogSeed,
  deleteMealLog,
  getDaySummary,
  ITEM_NAME_MAX,
  ITEM_UNIT_MAX,
  macrosFromItems,
  MEAL_ITEMS_MAX,
  parseItemsInput,
  parseRating,
  parseSlot,
  parseStoredItems,
  updateMealPlan,
} from '@/lib/meals/day'
import { classifyDot, getDayDots } from '@/lib/meals/month'

const DB = process.env.DATABASE_URL ? false : 'DATABASE_URL 미설정 — DB 테스트 건너뜀'

const D = '2026-09-11'
const PREV = '2026-09-10'
const NEXT = '2026-09-12'

let userId = ''
let strangerId = ''

async function purge(id: string) {
  if (id === '') return
  await prisma.mealLog.deleteMany({ where: { userId: id } })
  await prisma.mealPlan.deleteMany({ where: { userId: id } })
  await prisma.bodyLog.deleteMany({ where: { userId: id } })
  await prisma.profile.deleteMany({ where: { userId: id } })
  await prisma.user.deleteMany({ where: { id } })
}

before(async () => {
  if (DB !== false) return
  const owner = await prisma.user.create({
    data: {
      email: `devapi-meals-owner-${Date.now()}@example.invalid`,
      provider: 'devapi-test',
      oauthId: `devapi-owner-${Date.now()}`,
    },
  })
  const stranger = await prisma.user.create({
    data: {
      email: `devapi-meals-other-${Date.now()}@example.invalid`,
      provider: 'devapi-test',
      oauthId: `devapi-other-${Date.now()}`,
    },
  })
  userId = owner.id
  strangerId = stranger.id
  await prisma.profile.create({
    data: {
      userId,
      heightCm: 175,
      sex: 'MALE',
      birthDate: toDbDate('1990-09-11'),
      activityLevel: 2,
      goal: 'KEEP',
    },
  })
  await prisma.bodyLog.create({ data: { userId, date: toDbDate('2026-09-01'), weightKg: 70 } })
})

after(async () => {
  await purge(userId)
  await purge(strangerId)
  await prisma.$disconnect()
})

// ── 순수 함수 ───────────────────────────────────────────────────────────

test('점 색 판정은 데모와 같은 경계(110% 초과 / 80% 미만)', () => {
  const t = (calories: number) => classifyDot({ calories, target: 2000, hasLog: true, hasPlan: false })
  assert.equal(t(2200), 'ok') // 정확히 110% 는 아직 초과가 아니다
  assert.equal(t(2201), 'over')
  assert.equal(t(1600), 'ok') // 정확히 80% 는 아직 부족이 아니다
  assert.equal(t(1599), 'low')
  assert.equal(classifyDot({ calories: 0, target: 2000, hasLog: false, hasPlan: false }), 'none')
  assert.equal(classifyDot({ calories: 0, target: 2000, hasLog: false, hasPlan: true }), 'plan')
  // 권장 칼로리를 모르면(프로필 미완성) 판정하지 않고 중립값을 준다
  assert.equal(classifyDot({ calories: 900, target: 0, hasLog: true, hasPlan: false }), 'ok')
})

test('계획 → 기록 변환은 모르는 탄단지를 지어내지 않는다', () => {
  const recipe = { title: '김치찌개', calories: 480, carbG: 30, proteinG: 25, fatG: 20 }
  // 계획에 칼로리가 없으면 레시피 값을 그대로 쓴다
  assert.deepEqual(buildLogSeed({ customName: null, calories: null }, recipe), {
    name: '김치찌개',
    calories: 480,
    carbG: 30,
    proteinG: 25,
    fatG: 20,
  })
  // 계획 칼로리가 레시피와 다르면 탄단지를 비율로 늘려 잡지 않는다(0으로 두고 사용자가 채운다)
  assert.deepEqual(buildLogSeed({ customName: null, calories: 300 }, recipe), {
    name: '김치찌개',
    calories: 300,
    carbG: 0,
    proteinG: 0,
    fatG: 0,
  })
  // 레시피가 없고 이름도 없으면 자리표시 이름
  assert.equal(buildLogSeed({ customName: null, calories: 200 }, null).name, '계획한 끼니')
  assert.equal(buildLogSeed({ customName: '라면', calories: 500 }, recipe).name, '라면')
})

test('별점은 0~5 의 0.5 배수만 받는다', () => {
  for (const good of [0, 0.5, 2.5, 5]) assert.equal(parseRating(good), good)
  assert.equal(parseRating(null), null)
  for (const bad of [0.3, 1.25, -0.5, 5.5, '4', Number.NaN]) {
    assert.throws(() => parseRating(bad), InvalidInputError, `${String(bad)} 는 거부돼야 한다`)
  }
  assert.throws(() => parseSlot('BRUNCH'), InvalidInputError)
  assert.equal(parseSlot('DINNER'), 'DINNER')
})

// ── DB ──────────────────────────────────────────────────────────────────

test('먹음 토글은 왕복·멱등이다 — 두 번 켜도 기록은 하나', { skip: DB }, async () => {
  const plan = await prisma.mealPlan.create({
    data: { userId, date: toDbDate(D), slot: 'LUNCH', customName: '김치찌개', calories: 420 },
  })

  const before = await getDaySummary(userId, D)
  assert.equal(before.logs.length, 0)
  assert.equal(before.eaten.calories, 0)
  assert.equal(before.plannedCalories, 420, '안 먹은 계획은 예정 칼로리로만 센다')

  // 켜기
  const on = await updateMealPlan(userId, plan.id, {}, true)
  assert.ok(on !== null)
  assert.equal(on.plan.eaten, true)
  let day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 1)
  assert.equal(day.logs[0].source, 'PLAN')
  assert.equal(day.logs[0].mealPlanId, plan.id)
  assert.equal(day.logs[0].name, '김치찌개')
  assert.equal(day.eaten.calories, 420)
  assert.equal(day.plannedCalories, 0, '먹은 계획은 예정에서 빠진다 — 두 번 세면 안 된다')

  // 두 번 켜도 하나
  await updateMealPlan(userId, plan.id, {}, true)
  await updateMealPlan(userId, plan.id, {}, true)
  day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 1, '중복 기록이 생기면 안 된다')
  assert.equal(day.eaten.calories, 420)

  // 끄기 — 그 계획에서 만들어진 기록만 사라진다
  const off = await updateMealPlan(userId, plan.id, {}, false)
  assert.equal(off?.plan.eaten, false)
  day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 0)
  assert.equal(day.eaten.calories, 0)
  assert.equal(day.plannedCalories, 420)

  // 두 번 꺼도 같다
  await updateMealPlan(userId, plan.id, {}, false)
  day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 0)

  // 다시 켜면 기록이 돌아온다(왕복)
  await updateMealPlan(userId, plan.id, {}, true)
  day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 1)
  assert.equal(day.eaten.calories, 420)

  await prisma.mealLog.deleteMany({ where: { userId } })
  await prisma.mealPlan.deleteMany({ where: { userId } })
})

test('직접 남긴 기록은 계획 토글에 휩쓸리지 않는다', { skip: DB }, async () => {
  const plan = await prisma.mealPlan.create({
    data: { userId, date: toDbDate(D), slot: 'DINNER', customName: '된장찌개', calories: 300 },
  })
  await prisma.mealLog.create({
    data: { userId, date: toDbDate(D), slot: 'SNACK', name: '사과', calories: 95, source: 'MANUAL' },
  })
  await updateMealPlan(userId, plan.id, {}, true)
  let day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 2)
  assert.equal(day.eaten.calories, 395)

  await updateMealPlan(userId, plan.id, {}, false)
  day = await getDaySummary(userId, D)
  assert.equal(day.logs.length, 1, '직접 기록은 남아야 한다')
  assert.equal(day.logs[0].name, '사과')
  assert.equal(day.eaten.calories, 95)

  await prisma.mealLog.deleteMany({ where: { userId } })
  await prisma.mealPlan.deleteMany({ where: { userId } })
})

test('기록을 지우면 계획의 체크도 풀린다 — 불변식 유지', { skip: DB }, async () => {
  const plan = await prisma.mealPlan.create({
    data: { userId, date: toDbDate(D), slot: 'BREAKFAST', customName: '토스트', calories: 250 },
  })
  await updateMealPlan(userId, plan.id, {}, true)
  const day = await getDaySummary(userId, D)
  const logId = day.logs[0].id

  const removed = await deleteMealLog(userId, logId)
  assert.equal(removed?.date, D)
  const after = await prisma.mealPlan.findUnique({ where: { id: plan.id } })
  assert.equal(after?.eaten, false, '기록이 사라졌으면 체크도 풀려 있어야 한다')

  // 체크가 풀렸으니 다시 켜면 기록이 만들어진다(불변식이 깨졌다면 아무 일도 안 일어난다)
  await updateMealPlan(userId, plan.id, {}, true)
  assert.equal((await getDaySummary(userId, D)).logs.length, 1)

  await prisma.mealLog.deleteMany({ where: { userId } })
  await prisma.mealPlan.deleteMany({ where: { userId } })
})

test('남의 계획·기록은 없는 것처럼 보인다', { skip: DB }, async () => {
  const plan = await prisma.mealPlan.create({
    data: { userId, date: toDbDate(D), slot: 'LUNCH', customName: '비빔밥', calories: 600 },
  })
  await updateMealPlan(userId, plan.id, {}, true)
  const logId = (await getDaySummary(userId, D)).logs[0].id

  assert.equal(await updateMealPlan(strangerId, plan.id, {}, false), null)
  assert.equal(await updateMealPlan(strangerId, plan.id, { calories: 1 }), null)
  assert.equal(await deleteMealLog(strangerId, logId), null)

  // 남이 건드리지 못했는지 실제 상태로 확인한다
  const still = await getDaySummary(userId, D)
  assert.equal(still.logs.length, 1)
  assert.equal(still.eaten.calories, 600)
  assert.equal((await prisma.mealPlan.findUnique({ where: { id: plan.id } }))?.eaten, true)

  // 없는 id 도 같은 모양으로 수렴한다(존재 여부를 흘리지 않는다)
  assert.equal(await updateMealPlan(userId, 'no-such-plan', {}, true), null)
  assert.equal(await deleteMealLog(userId, 'no-such-log'), null)

  // 바꿀 값이 없는 요청은 그냥 현재 상태를 돌려준다 — Prisma 의 빈 updateMany 는
  // 행이 있어도 count 0 이라, 그걸 그대로 404 로 바꾸면 멱등 요청이 실패한다.
  const noop = await updateMealPlan(userId, plan.id, {})
  assert.ok(noop !== null, '변경 없는 요청이 404 로 새면 안 된다')
  assert.equal(noop.plan.eaten, true)

  await prisma.mealLog.deleteMany({ where: { userId } })
  await prisma.mealPlan.deleteMany({ where: { userId } })
})

test('하루 합계는 그날 것만 센다 — 자정 경계에서 이웃 날로 새지 않는다', { skip: DB }, async () => {
  await prisma.mealLog.createMany({
    data: [
      { userId, date: toDbDate(PREV), slot: 'DINNER', name: '전날 저녁', calories: 700, source: 'MANUAL' },
      { userId, date: toDbDate(D), slot: 'BREAKFAST', name: '오늘 아침', calories: 350, carbG: 40, proteinG: 12, fatG: 10, source: 'MANUAL' },
      { userId, date: toDbDate(D), slot: 'LUNCH', name: '오늘 점심', calories: 560, carbG: 60, proteinG: 25, fatG: 18, source: 'MANUAL' },
      { userId, date: toDbDate(NEXT), slot: 'BREAKFAST', name: '다음날 아침', calories: 400, source: 'MANUAL' },
    ],
  })

  const day = await getDaySummary(userId, D)
  assert.equal(day.date, D)
  assert.equal(day.logs.length, 2)
  assert.equal(day.eaten.calories, 910)
  assert.equal(day.eaten.carbG, 100)
  assert.equal(day.eaten.proteinG, 37)
  assert.equal(day.eaten.fatG, 28)
  assert.deepEqual(
    day.logs.map((l) => l.slot),
    ['BREAKFAST', 'LUNCH'],
    '끼니 순으로 정렬된다',
  )
  assert.equal(day.logs[0].date, D, '기록의 날짜가 왕복에서 밀리면 안 된다')
  assert.equal(day.remaining, day.target.target - day.eaten.calories)
  assert.equal(day.target.incomplete, false)

  // 같은 날을 달력(월 그리드)으로 봐도 합계가 같아야 한다 — 화면마다 다르면 안 된다
  const dots = await getDayDots(userId, PREV, NEXT)
  assert.equal(dots.length, 3)
  const mid = dots.find((d) => d.date === D)
  assert.equal(mid?.calories, day.eaten.calories, '홈과 달력의 합계가 갈리면 안 된다')
  assert.equal(mid?.target, day.target.target)
  assert.equal(dots.find((d) => d.date === PREV)?.calories, 700)
  assert.equal(dots.find((d) => d.date === NEXT)?.calories, 400)

  await prisma.mealLog.deleteMany({ where: { userId } })
})

test('권장 칼로리는 그 날짜 이전의 최신 체중을 쓴다', { skip: DB }, async () => {
  await prisma.bodyLog.deleteMany({ where: { userId } })
  await prisma.bodyLog.createMany({
    data: [
      { userId, date: toDbDate('2026-09-05'), weightKg: 70 },
      { userId, date: toDbDate('2026-09-12'), weightKg: 80 },
    ],
  })

  const onMeasureDay = await getDaySummary(userId, '2026-09-05')
  const dayBeforeNewWeight = await getDaySummary(userId, '2026-09-11')
  const onNewWeight = await getDaySummary(userId, '2026-09-12')

  assert.equal(dayBeforeNewWeight.target.target, onMeasureDay.target.target, '9/11 은 아직 70kg 기준')
  assert.ok(onNewWeight.target.target > dayBeforeNewWeight.target.target, '9/12 부터 80kg 기준')
  // 10kg 차이 → BMR 100 차이 → ×1.375 = 137.5 이지만, 반올림은 **합계에 한 번만** 한다:
  // 2225.78→2230, 2363.28→2360 이라 실제 차이는 130 이다. 차이를 먼저 반올림하면 140 이
  // 되는데, 그러면 같은 프로필이 "어느 쪽에서 계산했나"에 따라 다른 값을 갖게 된다.
  assert.equal(onNewWeight.target.target - dayBeforeNewWeight.target.target, 130)

  // 첫 측정보다 이른 날짜도 링이 죽지 않는다(가장 이른 기록으로 대신한다)
  const beforeAnyWeight = await getDaySummary(userId, '2026-09-01')
  assert.equal(beforeAnyWeight.target.incomplete, false)

  await prisma.bodyLog.deleteMany({ where: { userId } })
  await prisma.bodyLog.create({ data: { userId, date: toDbDate('2026-09-01'), weightKg: 70 } })
})

// ── 사진 항목(`items`) — Leader 가 통합한 경로라 리뷰 없이 들어갔다(REV-007 MEDIUM-5) ──
//
// 이 자리는 **소유자 검사와 JSON 검증이 만나는 가장 민감한 지점**이다. 단위 테스트가
// 하나도 없었고, Phase 3 의 `buildMetaArgs` 가 무테스트로 잘못 나간 것과 같은 패턴이었다.

test('항목 파싱 — 모양이 맞으면 통과하고 개수 상한을 넘으면 400', () => {
  const item = (name = '흰쌀밥') => ({
    name,
    amount: 210,
    unit: 'g',
    perUnit: { calories: 1.4762, carbG: 0.35, proteinG: 0.03, fatG: 0.005 },
  })
  assert.equal(parseItemsInput([item()])?.length, 1)
  assert.equal(parseItemsInput(undefined), undefined)
  assert.equal(parseItemsInput(null), undefined)

  const tooMany = Array.from({ length: MEAL_ITEMS_MAX + 1 }, () => item())
  assert.throws(() => parseItemsInput(tooMany), InvalidInputError)
  // 상한 정확히까지는 통과해야 한다(경계에서 한 칸 어긋나는 실수를 막는다).
  assert.equal(parseItemsInput(Array.from({ length: MEAL_ITEMS_MAX }, () => item()))?.length, MEAL_ITEMS_MAX)
})

test('항목 파싱 — 이름·단위 길이 상한(REV-007 HIGH-1)', () => {
  const withName = (name: string) => [
    { name, amount: 1, unit: 'g', perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } },
  ]
  assert.equal(parseItemsInput(withName('가'.repeat(ITEM_NAME_MAX)))?.length, 1)
  assert.throws(() => parseItemsInput(withName('가'.repeat(ITEM_NAME_MAX + 1))), InvalidInputError)

  const withUnit = (unit: string) => [
    { name: '밥', amount: 1, unit, perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } },
  ]
  assert.equal(parseItemsInput(withUnit('가'.repeat(ITEM_UNIT_MAX)))?.length, 1)
  assert.throws(() => parseItemsInput(withUnit('가'.repeat(ITEM_UNIT_MAX + 1))), InvalidInputError)
})

test('항목 파싱 — 깨진 모양은 400(문자열 perUnit · 누락 · 배열 아님)', () => {
  const bad: unknown[] = [
    [{ name: '밥', amount: 1, unit: 'g', perUnit: '많음' }],
    [{ name: '밥', amount: '210', unit: 'g', perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } }],
    [{ name: '밥', amount: 1, unit: 'g' }],
    [{ name: '밥', amount: Number.NaN, unit: 'g', perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } }],
    ['문자열'],
    [null],
  ]
  for (const b of bad) assert.throws(() => parseItemsInput(b), InvalidInputError, JSON.stringify(b))
  assert.throws(() => parseItemsInput('배열아님'), InvalidInputError)
})

test('합계는 항목에서 파생된다 — 클라이언트 숫자를 믿지 않는다(REV-007 HIGH-2)', () => {
  // 실측 사례 그대로: 흰쌀밥 210g·김치찌개 300ml·깍두기 50g·시금치나물 50g = 615kcal
  const items = [
    { name: '흰쌀밥', amount: 210, unit: 'g', perUnit: { calories: 1.4762, carbG: 0.35, proteinG: 0.03, fatG: 0.005 } },
    { name: '김치찌개', amount: 300, unit: 'ml', perUnit: { calories: 0.8333, carbG: 0.03, proteinG: 0.05, fatG: 0.04 } },
    { name: '깍두기', amount: 50, unit: 'g', perUnit: { calories: 0.4, carbG: 0.08, proteinG: 0.01, fatG: 0.002 } },
    { name: '시금치나물', amount: 50, unit: 'g', perUnit: { calories: 0.7, carbG: 0.04, proteinG: 0.03, fatG: 0.05 } },
  ]
  assert.equal(macrosFromItems(items).calories, 615)
  // 항목이 비면 0 — "아무것도 안 먹었다"가 아니라 "내역이 없다"이고, 호출부가 그 구분을 한다.
  assert.deepEqual(macrosFromItems([]), { calories: 0, carbG: 0, proteinG: 0, fatG: 0 })
})

test('저장된 항목도 다시 검증한다 — DB 값을 믿지 않는다', () => {
  const ok = [{ name: '밥', amount: 1, unit: 'g', perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } }]
  assert.equal(parseStoredItems(ok)?.length, 1)
  // 예전 버전이 넣어 둔 다른 모양·초장문은 `null` 로 접는다(화면은 항목 편집만 못 할 뿐,
  // 칼로리 합계는 `MealLog` 본체에 따로 있어 기록 자체는 멀쩡하다).
  assert.equal(parseStoredItems([{ name: '밥', kcal: 100 }]), null)
  assert.equal(parseStoredItems([{ name: '가'.repeat(ITEM_NAME_MAX + 1), amount: 1, unit: 'g', perUnit: { calories: 1, carbG: 0, proteinG: 0, fatG: 0 } }]), null)
  assert.equal(parseStoredItems([]), null)
  assert.equal(parseStoredItems(null), null)
})
