/**
 * 재료 차감 **제안**(설계안 §7-5).
 *
 * 식사 기록을 레시피로 저장한 직후, 그 레시피의 재료를 재고에서 뺄지 **묻는다.**
 * 확인 없이 자동 차감하지 않는다 — 재료를 일부만 썼거나 다른 것으로 대체했을 때
 * 재고가 실제와 조용히 어긋나기 때문이다.
 *
 * ⚠️ **단위가 다르면 수량을 추정하지 않는다.** `다진 마늘 1큰술` 을 재고 `1통` 에 그대로
 * 넣으면 통째로 차감된다 — 데모 v11 에서 실제로 그랬다. 그때는 값을 비우고 체크를
 * 풀어 둔 채 "레시피는 1큰술 — 단위가 달라 직접 입력"이라고 알려 사용자가 넣게 한다.
 *
 * ⚠️ 이 화면의 DTO 는 아직 `src/types/api.ts` 에 없다 → Leader 보고 항목.
 */
import type { InventoryMutationDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { loadInventoryIndex, matchInventoryRow } from '@/lib/recipes/match'
import { convertQuantity, roundQuantity } from '@/lib/inventory/convert'
import { parseQuantity } from '@/lib/inventory/dto'
import { takeFromItem } from '@/lib/inventory/events'
import { mutationResult } from '@/lib/inventory/items'
import { sweepExpired } from '@/lib/inventory/sweep'

/** 인분 배수 — 달력의 '레시피 선택'과 같은 범위(0.5 단위, 0~5). */
export const MAX_SERVING_MULTIPLIER = 5

export interface DeductSuggestionDto {
  itemId: string
  /** 재고 쪽 이름(차감 대상). 레시피 재료명과 다를 수 있다. */
  name: string
  unit: string
  stock: number
  /** 미리 채운 차감량. **단위가 달라 추정할 수 없으면 `null`**(0 이 아니다). */
  quantity: number | null
  /** 기본 체크 여부 — 단위가 다르면 꺼 둔다(사용자가 값을 넣어야 한다). */
  checked: boolean
  unitMismatch: boolean
  /** 화면에 그대로 쓰는 한 줄. 없으면 null. */
  note: string | null
}

export interface DeductSuggestionListDto {
  recipeId: string
  recipeTitle: string
  servings: number
  items: DeductSuggestionDto[]
}

function formatAmount(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100)
}

export function parseServingMultiplier(value: unknown): number {
  if (value === undefined || value === null || value === '') return 1
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0 || n > MAX_SERVING_MULTIPLIER) {
    throw new InvalidInputError(`인분 배수는 0 보다 크고 ${MAX_SERVING_MULTIPLIER} 이하여야 합니다`)
  }
  // 0.5 배수로 접는다 — 화면의 −/+ 버튼과 같은 눈금이다.
  return Math.round(n * 2) / 2
}

/**
 * 제안 목록. **재고에 있는 재료만** 올린다 — 없는 재료를 제안해 봐야 뺄 것이 없다.
 * 남의 레시피는 `null` → 404.
 */
export async function suggestDeduction(
  userId: string,
  recipeId: string,
  servings: number,
): Promise<DeductSuggestionListDto | null> {
  const recipe = await prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: {
      title: true,
      ingredients: {
        select: { name: true, normalizedName: true, amount: true, unit: true, order: true },
        orderBy: { order: 'asc' },
      },
    },
  })
  if (recipe === null) return null

  const index = await loadInventoryIndex(userId)

  // 한 레시피에 같은 재고를 쓰는 재료가 둘 이상일 수 있다(예: 대파 흰 부분/파란 부분).
  // 재고 행 단위로 합쳐야 "같은 재료를 두 줄로 차감"하는 일이 없다.
  interface Accumulated {
    itemId: string
    name: string
    unit: string
    stock: number
    want: number
    mismatch: boolean
    /** 환산이 안 된 재료의 레시피 쪽 분량 표기(`1큰술`). 화면 문구에 그대로 들어간다. */
    from: string | null
  }
  const acc = new Map<string, Accumulated>()

  for (const ing of recipe.ingredients) {
    const row = matchInventoryRow(index, normalizeIngredientName(ing.normalizedName || ing.name))
    if (row === null || row.id === undefined) continue
    const itemId = row.id
    const stockUnit = row.unit ?? ''
    const needed = ing.amount === null || !Number.isFinite(ing.amount) ? null : ing.amount * servings
    // 같은 단위이거나 같은 계열이면 환산한다(180g 레시피 ↔ 0.2kg 재고). 계열이 다르면
    // `convertQuantity` 가 null 을 준다 — **그 null 을 0 으로 바꾸지 않는다.**
    const converted = needed === null || ing.unit === null ? null : convertQuantity(needed, ing.unit, stockUnit)

    const prev = acc.get(itemId)
    acc.set(itemId, {
      itemId,
      name: row.name,
      unit: stockUnit,
      stock: row.quantity,
      want: (prev?.want ?? 0) + (converted ?? 0),
      mismatch: (prev?.mismatch ?? false) || converted === null,
      from:
        converted !== null
          ? (prev?.from ?? null)
          : (prev?.from ?? (needed === null ? '분량 미상' : `${formatAmount(needed)}${ing.unit ?? ''}`)),
    })
  }

  const items: DeductSuggestionDto[] = [...acc.values()].map((entry) => {
    if (entry.mismatch) {
      return {
        itemId: entry.itemId,
        name: entry.name,
        unit: entry.unit,
        stock: entry.stock,
        quantity: null,
        checked: false,
        unitMismatch: true,
        note: `레시피는 ${entry.from ?? '분량 미상'} — 단위가 달라 직접 입력`,
      }
    }
    // 재고보다 많이 쓸 수는 없다 — 재고 전량으로 클램프하고 그 사실을 적어 준다.
    const clamped = Math.min(roundQuantity(entry.want), entry.stock)
    return {
      itemId: entry.itemId,
      name: entry.name,
      unit: entry.unit,
      stock: entry.stock,
      quantity: clamped,
      checked: clamped > 0,
      unitMismatch: false,
      note: entry.want > entry.stock ? '레시피 사용량보다 적어 재고만큼만' : null,
    }
  })

  return { recipeId, recipeTitle: recipe.title, servings, items }
}

export interface DeductEntry {
  itemId: string
  quantity: number
}

export function parseDeductBody(body: Record<string, unknown>): DeductEntry[] {
  if (!Array.isArray(body.items)) throw new InvalidInputError('items 는 배열이어야 합니다')
  const out: DeductEntry[] = []
  for (const raw of body.items) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvalidInputError('차감 항목은 객체여야 합니다')
    }
    const entry = raw as Record<string, unknown>
    if (typeof entry.itemId !== 'string' || entry.itemId.length === 0) {
      throw new InvalidInputError('itemId 는 문자열이어야 합니다')
    }
    out.push({ itemId: entry.itemId, quantity: parseQuantity(entry.quantity) })
  }
  if (out.length === 0) throw new InvalidInputError('차감할 항목을 골라 주세요')
  return out
}

/**
 * 확인된 항목을 일괄 `CONSUME` 한다.
 *
 * **없어진 항목은 조용히 건너뛴다** — 제안을 띄워 둔 사이에 그 재료를 다 썼거나
 * 유통기한으로 자동 폐기됐을 수 있다. 그 하나 때문에 나머지 차감을 통째로 실패시키면
 * 사용자는 무엇이 반영됐는지 알 수 없게 된다.
 */
export async function applyDeduction(
  userId: string,
  entries: readonly DeductEntry[],
): Promise<InventoryMutationDto> {
  await prisma.$transaction(async (tx) => {
    for (const entry of entries) {
      await takeFromItem(tx, userId, entry.itemId, {
        quantity: entry.quantity,
        type: 'CONSUME',
        reason: null,
        reasonNote: '레시피 기록',
      })
    }
  })
  const autoDiscarded = await sweepExpired(userId)
  return mutationResult(userId, null, autoDiscarded)
}
