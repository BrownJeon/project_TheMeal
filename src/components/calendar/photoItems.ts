/**
 * 사진 추정 항목의 **값 규칙** — 순수 함수만 둔다(설계안 §7-5 · 가이드 §8-4, 데모 1890~2008행).
 *
 * ── 항목은 **1단위당 값(`perUnit`)** 을 들고 있다 ───────────────────────────
 * 표시값 = `round(perUnit × amount)` 다. 총량만 들고 있으면 양을 바꿀 때 **되돌릴 근거가
 * 사라진다** — `400g · 198kcal` 을 `300g` 으로 고칠 때 무엇을 곱해야 하는지 알 수 없다.
 * 사용자가 칼로리를 직접 고치면 그 값에서 `perUnit` 을 역산해 두므로, 그 뒤에 양을 바꿔도
 * **AI 원값이 아니라 사용자가 고친 기준**이 유지된다.
 *
 * ── 🔴 단위를 바꿀 때 기준값을 다시 잡지 않으면 수치가 무의미해진다 ──────────
 * `400g`(0.495kcal/g)에서 단위만 `인분` 으로 바꾸면 **"400인분 = 198kcal"** 이 된다
 * (2026-09-10 사용자 발견). `changeUnit` 의 세 규칙이 그것을 막는다. 눈으로는 안 잡히는
 * 종류라 **테스트로 고정**한다(`__tests__/photoItems.test.ts`).
 *
 * 이 파일은 브라우저에서 돈다 — `@/lib/recipes/taxonomy` 만 import 한다(그 파일 머리말이
 * 클라이언트 import 를 명시적으로 허용한다). Prisma·node 모듈을 끌어오지 마라.
 */
import { MASS_UNITS } from '@/lib/recipes/taxonomy'
import type { Macros, MealItemInput, NutritionLookupDto, PhotoItemDto } from '@/types/api'

export const MACRO_KEYS = ['calories', 'carbG', 'proteinG', 'fatG'] as const
export type MacroKey = (typeof MACRO_KEYS)[number]

/** 서버 `MEAL_ITEMS_MAX`(`lib/meals/day.ts`)와 같은 값 — 넘으면 400 이 돌아온다. */
export const PHOTO_ITEMS_MAX = 12
/** 서버 `MEAL_NAME_MAX` 와 같은 값. `김치찌개 외 2` 를 만들 때 여기서 먼저 자른다. */
export const MEAL_NAME_MAX = 100

/** 새 항목의 기본 단위 — 데모(`est-add`)와 같다. */
export const DEFAULT_ITEM_UNIT = '인분'

export interface PhotoEditItem {
  /**
   * 목록 key. **index 를 key 로 쓰지 않는 이유**: 가운데 항목을 지우면 아래 항목들이
   * 한 칸씩 당겨지면서 입력 칸의 로컬 상태(타이핑 중인 문자열)가 엉뚱한 줄로 옮겨 붙는다.
   */
  id: string
  /**
   * **바깥에서 값이 통째로 바뀐 횟수**(단위 변경·영양 검색). 항목 카드의 입력 칸은
   * 타이핑 중인 문자열을 로컬로 들고 있는데, 그 초기화 시점을 이 값으로 잡는다 —
   * 사용자가 칼로리를 고치는 중에는 절대 되돌려 쓰면 안 되고(커서·소수점이 날아간다),
   * 단위를 바꾸거나 검색으로 채웠을 때는 반드시 다시 그려야 한다.
   */
  rev: number
  name: string
  unit: string
  amount: number
  perUnit: Macros
  /** 영양 검색으로 채운 값의 **출처**. `null` 이면 AI 추정값이거나 직접 입력이다. */
  source: string | null
  /** `true` = 저장된 값, `false` = 방금 웹검색(계약 `NutritionLookupDto.cached`). */
  cached: boolean
}

/** 질량·부피 계열 안에서의 배수 관계. g↔kg, ml↔L 만 분명하다. */
const SCALE: Readonly<Record<string, number>> = { g: 1, ml: 1, kg: 1000, L: 1000 }

const isMass = (unit: string): boolean => MASS_UNITS.includes(unit)

/**
 * 소수 4자리. **1단위당 값은 아주 작을 수 있다**(밥 1g당 탄수화물 0.3524g) — 소수 1자리로
 * 접으면 210g 을 곱하는 순간 10% 넘게 틀어진다. 서버 `analysis/photo.toPerUnit` 과 같은 자리수다.
 */
export const round4 = (v: number): number =>
  Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : 0

const round4Macros = (m: Macros): Macros => ({
  calories: round4(m.calories),
  carbG: round4(m.carbG),
  proteinG: round4(m.proteinG),
  fatG: round4(m.fatG),
})

/**
 * 질량·부피 ↔ 개수 계열을 넘나들 때 **다시 잡는 기준 양**.
 * `g`·`ml` 을 1 로 두면 `1g = 540kcal` 처럼 또 이상해지므로 100 을 쓴다(데모와 같다).
 */
export const baseAmountFor = (unit: string): number => (unit === 'g' || unit === 'ml' ? 100 : 1)

let seq = 0
const nextId = (): string => {
  seq += 1
  return `pi-${seq}`
}

// ── 값 읽기 ──────────────────────────────────────────────────────────────────

/** 표시값 = `round(perUnit × amount)`. 화면의 네 칸이 전부 이 함수를 거친다. */
export const itemValue = (item: PhotoEditItem, key: MacroKey): number =>
  Math.round(item.perUnit[key] * item.amount)

export const itemMacros = (item: PhotoEditItem): Macros => ({
  calories: itemValue(item, 'calories'),
  carbG: itemValue(item, 'carbG'),
  proteinG: itemValue(item, 'proteinG'),
  fatG: itemValue(item, 'fatG'),
})

/**
 * 합계는 **항목별 표시값을 더한 것**이다(데모 `sumEst`). 실수값을 먼저 더하고 나중에
 * 반올림하면 화면의 네 칸을 손으로 더한 값과 합계가 1씩 어긋나 보인다.
 */
export function sumItems(items: readonly PhotoEditItem[]): Macros {
  return items.reduce<Macros>(
    (acc, it) => ({
      calories: acc.calories + itemValue(it, 'calories'),
      carbG: acc.carbG + itemValue(it, 'carbG'),
      proteinG: acc.proteinG + itemValue(it, 'proteinG'),
      fatG: acc.fatG + itemValue(it, 'fatG'),
    }),
    { calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
  )
}

// ── 값 바꾸기 (전부 새 객체를 돌려준다) ──────────────────────────────────────

export const withName = (item: PhotoEditItem, name: string): PhotoEditItem => ({ ...item, name })

/**
 * 양 변경 — `perUnit` 은 그대로다. 네 수치는 파생값이라 저절로 함께 바뀐다.
 * `rev` 를 올리지 **않는다**: 양 칸에 타이핑 중인 문자열(`1.`·`0.5`)을 되돌려 쓰면 안 된다.
 */
export const withAmount = (item: PhotoEditItem, amount: number): PhotoEditItem => ({
  ...item,
  amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
})

/**
 * 칼로리·탄·단·지를 **직접 고쳤을 때** — 고친 값을 새 기준으로 삼는다.
 * 양이 0이면 나눌 수 없으므로 값 자체를 1단위당 값으로 둔다(데모와 같다).
 */
export function withMacro(item: PhotoEditItem, key: MacroKey, value: number): PhotoEditItem {
  const v = Number.isFinite(value) && value > 0 ? value : 0
  return {
    ...item,
    perUnit: { ...item.perUnit, [key]: round4(item.amount > 0 ? v / item.amount : v) },
  }
}

/**
 * 단위 변경 — **총 영양값은 어느 경우에도 변하지 않는다.**
 *
 * ① 질량·부피(g·kg·ml·L) ↔ 개수 계열을 **넘나들면**: 총량을 유지한 채 기준 양을 다시 잡는다
 *    (g·ml = 100, kg·L = 1, 나머지 = 1). 되돌릴 근거가 없으므로 호출부가 토스트로 알린다.
 * ② g↔kg, ml↔L: 배수 관계가 분명하므로 **실제로 환산**한다(180g → 0.18kg).
 * ③ 그 밖의 같은 계열(인분↔조각 등): 단위 이름만 바꾼다.
 */
export function changeUnit(
  item: PhotoEditItem,
  next: string,
): { item: PhotoEditItem; crossed: boolean } {
  if (next === item.unit) return { item, crossed: false }
  const crossed = isMass(item.unit) !== isMass(next)
  const rev = item.rev + 1

  if (!crossed) {
    const from = SCALE[item.unit]
    const to = SCALE[next]
    if (from !== undefined && to !== undefined && from !== to) {
      const r = from / to
      return {
        item: {
          ...item,
          rev,
          unit: next,
          amount: round4(item.amount * r),
          perUnit: round4Macros({
            calories: item.perUnit.calories / r,
            carbG: item.perUnit.carbG / r,
            proteinG: item.perUnit.proteinG / r,
            fatG: item.perUnit.fatG / r,
          }),
        },
        crossed: false,
      }
    }
    return { item: { ...item, rev, unit: next }, crossed: false }
  }

  const total = itemMacros(item)
  const amount = baseAmountFor(next)
  return {
    item: {
      ...item,
      rev,
      unit: next,
      amount,
      perUnit: round4Macros({
        calories: total.calories / amount,
        carbG: total.carbG / amount,
        proteinG: total.proteinG / amount,
        fatG: total.fatG / amount,
      }),
    },
    crossed: true,
  }
}

/** 단위가 계열을 넘었을 때 안내(가이드 §13). 기준이 다시 잡혔다는 사실을 반드시 말한다. */
export const crossUnitMessage = (item: PhotoEditItem): string =>
  `총량은 유지하고 ${item.amount}${item.unit} 기준으로 다시 잡았어요 — 실제 양이 다르면 양을 고치거나 돋보기로 다시 검색하세요`

/**
 * 영양 검색 결과로 갈아끼운다. 응답은 **`amount` 기준값**이므로 1단위당으로 환산한다
 * (계약 `NutritionLookupDto` 주석과 같은 규칙).
 *
 * **이름은 사용자가 친 것을 그대로 둔다** — 검색어를 넣었더니 화면의 이름이 사이트 표기로
 * 바뀌면 무엇을 고쳤는지 알 수 없다.
 */
export function withLookup(item: PhotoEditItem, dto: NutritionLookupDto): PhotoEditItem {
  const amount = Number.isFinite(dto.amount) && dto.amount > 0 ? dto.amount : 1
  return {
    ...item,
    rev: item.rev + 1,
    unit: dto.unit,
    amount,
    perUnit: round4Macros({
      calories: dto.calories / amount,
      carbG: dto.carbG / amount,
      proteinG: dto.proteinG / amount,
      fatG: dto.fatG / amount,
    }),
    source: dto.source,
    cached: dto.cached,
  }
}

/** 출처 줄(가이드 §8-5). **`source` 는 반드시 화면에 보여야 한다**(계약이 못 박았다). */
export const sourceLabelOf = (item: PhotoEditItem): string | null =>
  item.source === null ? null : `${item.cached ? '저장된 값' : '웹검색'} · ${item.source}`

// ── 만들기 · 내보내기 ────────────────────────────────────────────────────────

export const emptyItem = (): PhotoEditItem => ({
  id: nextId(),
  rev: 0,
  name: '',
  unit: DEFAULT_ITEM_UNIT,
  amount: 1,
  perUnit: { calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
  source: null,
  cached: false,
})

/**
 * 직접 입력·기록 수정 폼의 **시작 항목** — 지금 칸에 있는 네 값을 `1 인분` 기준으로 둔다.
 *
 * 총량이 그대로라 폼을 열기만 하고 저장해도 값이 바뀌지 않는다. 그 뒤 영양 검색은
 * `withLookup` 이 기준을 통째로 갈아끼우고, 양·단위를 고치면 파생값이 다시 계산된다.
 * 빈 값·음수·NaN 은 0 이다(`withMacro` 와 같은 규칙).
 */
export function itemFromMacros(m: {
  calories?: number | null
  carbG?: number | null
  proteinG?: number | null
  fatG?: number | null
}): PhotoEditItem {
  const per = (v: number | null | undefined): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? round4(v) : 0
  return {
    ...emptyItem(),
    perUnit: {
      calories: per(m.calories),
      carbG: per(m.carbG),
      proteinG: per(m.proteinG),
      fatG: per(m.fatG),
    },
  }
}

export const itemsFromEstimate = (items: readonly PhotoItemDto[]): PhotoEditItem[] =>
  items.map((it) => ({
    id: nextId(),
    rev: 0,
    name: it.name,
    unit: it.unit,
    amount: it.amount,
    perUnit: it.perUnit,
    source: null,
    cached: false,
  }))

/** 이름이 있는 항목만. **빈 이름은 저장에서 제외**한다(가이드 §8-4). */
export const namedItems = (items: readonly PhotoEditItem[]): PhotoEditItem[] =>
  items.filter((it) => it.name.trim() !== '')

/** 저장용 변환 — 계약 `MealItemInput`. 서버가 `MealLog.items`(Json)에 그대로 넣는다. */
export const toMealItems = (items: readonly PhotoEditItem[]): MealItemInput[] =>
  items.map((it) => ({
    name: it.name.trim(),
    amount: it.amount,
    unit: it.unit,
    perUnit: round4Macros(it.perUnit),
  }))

/**
 * 기록 이름 — `김치찌개 외 2`(Leader 판단 ①). **한 사진 = 한 `MealLog`** 다.
 * 항목을 끼니마다 쪼개면 달력 한 칸에 여섯 줄이 생겨 하루를 읽을 수 없다.
 *
 * 첫 이름이 길면 꼬리말이 들어갈 만큼 **먼저 자른다** — 안 자르면 100자 상한에 걸려
 * 서버가 400 을 돌려주고, 사용자는 왜 저장이 안 되는지 알 수 없다.
 */
export function mealNameOf(items: readonly PhotoEditItem[]): string {
  const named = namedItems(items)
  if (named.length === 0) return ''
  const first = named[0].name.trim()
  if (named.length === 1) return first.slice(0, MEAL_NAME_MAX)
  const suffix = ` 외 ${named.length - 1}`
  return `${first.slice(0, MEAL_NAME_MAX - suffix.length)}${suffix}`
}
