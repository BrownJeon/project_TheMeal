/**
 * 냉장고 → 재료 영양 **물려받기의 경계**를 고정한다 (task-015 판단 ⑤ 보강, 2026-09-14).
 *
 * 실행: `npm test` (직렬). 단독으로는
 *   cd ~/.node-local/themeal && node --import tsx --test --test-concurrency=1 \
 *     src/lib/recipes/__tests__/inheritOnlyNewRows.test.ts
 *
 * ── 왜 이 테스트가 필요했나 ────────────────────────────────────────────────
 * 원래 규칙은 *"비어 있을 때만 채운다"* 였다. 그런데 **"비어 있음"에는 두 가지가 있다**:
 *   ① 아직 안 채운 것 → 거들어 주면 고맙다
 *   ② **사용자가 일부러 비운 것** → 건드리면 안 된다
 * 둘을 구별하지 않으면, 소금·물처럼 세고 싶지 않은 재료를 비워 둘 때마다 **저장할 때마다
 * 냉장고 값이 다시 들어온다.** 지우고 저장하고 지우기를 반복하는, **사용자가 이길 수 없는
 * 싸움**이 된다 — 규칙의 글자는 지켰지만 뜻("손으로 고친 값이 조용히 바뀌면 안 된다")을 어긴다.
 *
 * 그래서 **새로 생긴 줄만** 채운다. 이 구별은 눈으로 확인하기 어렵다 — **두 번째 저장에서야**
 * 드러나기 때문이다. 그래서 테스트로 고정한다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { prisma } from '@/lib/db'
import { createRecipe, updateRecipe } from '@/lib/recipes/service'

async function makeUser(): Promise<string> {
  const u = await prisma.user.create({
    data: {
      email: `_inherit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@themeal.local`,
      name: 'inherit test',
      provider: 'test',
      oauthId: `_inherit_${Math.random().toString(36).slice(2, 10)}`,
    },
    select: { id: true },
  })
  return u.id
}

/** 냉장고에 영양을 아는 재료 하나를 둔다 — `100g당 200kcal`. */
async function stockWithNutrition(userId: string, name: string): Promise<void> {
  await prisma.inventoryItem.create({
    data: {
      userId,
      name,
      normalizedName: name,
      quantity: 1,
      unit: 'g',
      perUnitCalories: 2,
      perUnitCarbG: 0.3,
      perUnitProteinG: 0.1,
      perUnitFatG: 0.05,
      nutritionBasisAmount: 100,
      nutritionBasisUnit: 'g',
      nutritionSource: '제품 라벨 · 100g당',
    },
  })
}

const nutritionOf = async (recipeId: string, name: string) =>
  prisma.recipeIngredient.findFirst({
    where: { recipeId, normalizedName: name },
    select: { perUnitCalories: true, nutritionSource: true },
  })

test('등록할 때 비어 있는 재료는 냉장고에서 물려받는다', async () => {
  const userId = await makeUser()
  try {
    await stockWithNutrition(userId, '두부')
    const created = await createRecipe(userId, {
      title: '물려받기 등록',
      cookTimeMin: 10,
      calories: 300,
      ingredients: [{ name: '두부', amount: 100, unit: 'g' }],
    })
    const row = await nutritionOf(created.id, '두부')
    assert.ok(row?.perUnitCalories !== null, '등록에서는 거들어 줘야 한다')
    assert.match(String(row?.nutritionSource), /냉장고/, '물려받았다는 사실이 출처에 보여야 한다')
  } finally {
    await prisma.user.delete({ where: { id: userId } }).catch(() => {})
  }
})

test('🔴 수정에서 사용자가 비운 재료는 다시 채우지 않는다 — 이길 수 없는 싸움을 만들지 않는다', async () => {
  const userId = await makeUser()
  try {
    await stockWithNutrition(userId, '소금')
    // 1) 등록 — 여기서는 물려받는다
    const created = await createRecipe(userId, {
      title: '비운 값 지키기',
      cookTimeMin: 10,
      calories: 300,
      ingredients: [{ name: '소금', amount: 5, unit: 'g' }],
    })
    assert.ok((await nutritionOf(created.id, '소금'))?.perUnitCalories !== null)

    // 2) 사용자가 그 재료의 영양을 **일부러 비우고** 저장한다
    await updateRecipe(userId, created.id, {
      ingredients: [{ name: '소금', amount: 5, unit: 'g' }],
    })
    assert.equal(
      (await nutritionOf(created.id, '소금'))?.perUnitCalories,
      null,
      '비운 값이 그 자리에서 되살아나면 안 된다',
    )

    // 3) 다시 저장해도 되살아나지 않아야 한다 — 여기가 진짜 함정이다
    await updateRecipe(userId, created.id, {
      ingredients: [{ name: '소금', amount: 10, unit: 'g' }],
    })
    assert.equal(
      (await nutritionOf(created.id, '소금'))?.perUnitCalories,
      null,
      '저장할 때마다 냉장고 값이 다시 들어오면 안 된다',
    )
  } finally {
    await prisma.user.delete({ where: { id: userId } }).catch(() => {})
  }
})

test('수정에서 **새로 추가한** 재료는 물려받는다 — 거들어 주는 목적은 살아 있다', async () => {
  const userId = await makeUser()
  try {
    await stockWithNutrition(userId, '양파')
    const created = await createRecipe(userId, {
      title: '새 줄은 채운다',
      cookTimeMin: 10,
      calories: 300,
      ingredients: [{ name: '두부', amount: 100, unit: 'g' }],
    })
    // 양파는 이 레시피에 **없던 이름**이다 → 새 줄이므로 채워야 한다
    await updateRecipe(userId, created.id, {
      ingredients: [
        { name: '두부', amount: 100, unit: 'g' },
        { name: '양파', amount: 50, unit: 'g' },
      ],
    })
    assert.ok(
      (await nutritionOf(created.id, '양파'))?.perUnitCalories !== null,
      '새로 추가한 줄은 등록과 같게 거들어 줘야 한다',
    )
  } finally {
    await prisma.user.delete({ where: { id: userId } }).catch(() => {})
  }
})
