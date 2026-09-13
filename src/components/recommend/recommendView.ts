/**
 * 추천 화면의 **표시 규칙**만 모은 순수 함수 — 조건 라벨·기간 프리셋·14일 클램프·칩 접기.
 *
 * DOM·React·fetch 가 없다. 그래야 `node --test` 로 그대로 고정할 수 있고(완료 기준 3·4),
 * 세 화면(S9·S8b·S9b)이 같은 규칙을 쓴다.
 *
 * ⚠️ **`src/lib/recommend/**` 를 import 하지 마라.** 그쪽은 서버 전용이라 `PrismaClient` 가
 * 딸려 와 브라우저 번들이 깨진다. 화면은 `@/types/api` 의 DTO 타입만 본다.
 */
import {
  CUISINES,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  type Cuisine,
} from '@/lib/recipes/taxonomy'
import { addDays, fmtNum, isoOf, parseIso, todayIso } from '@/components/common/format'
import {
  MEAL_PLAN_MAX_DAYS,
  MEAL_SLOTS,
  SLOT_LABEL,
  type CalorieCondition,
  type Difficulty,
  type MealPlanBulkCellInput,
  type MealPlanBulkInput,
  type MealSlot,
  type RecommendCardDto,
  type RecommendPlanCellDto,
  type RecommendPlanDto,
  type RecommendTodayInput,
} from '@/types/api'

// ── 조건 입력(S9) ────────────────────────────────────────────────────────────
//
// 칩 낱말은 **`taxonomy.ts` 에서 그려 낸다.** 여기에 손으로 적으면 등록 화면·목록 필터와
// 조용히 갈라지고, 그 순간 등록한 레시피가 어떤 조건으로도 안 걸린다(§7-1(4)).

export type CuisineFilter = Cuisine | 'ALL'
export type DifficultyFilter = Difficulty | 'ALL'
export type TimeChip = 'ALL' | '15' | '30' | '60' | 'custom'
export type KcalChip = 'ALL' | '600' | '900' | '1200+' | 'custom'
export type CountChip = '3' | '5' | '7' | 'custom'

export interface TodayFilters {
  cuisine: CuisineFilter
  timeChip: TimeChip
  timeCustom: number
  difficulty: DifficultyFilter
  kcalChip: KcalChip
  kcalCustom: number
  preferInventory: boolean
  budgetUnder10k: boolean
  countChip: CountChip
  countCustom: number
}

export const TIME_CUSTOM_MIN = 1
export const TIME_CUSTOM_MAX = 240
export const KCAL_CUSTOM_MIN = 100
export const KCAL_CUSTOM_MAX = 3000
export const COUNT_MIN = 1
export const COUNT_MAX = 12

/** 데모 777~796행의 초기 상태 그대로 — `냉장고 재료 우선`만 켜져 있다. */
export const DEFAULT_TODAY_FILTERS: TodayFilters = {
  cuisine: 'ALL',
  timeChip: 'ALL',
  timeCustom: 45,
  difficulty: 'ALL',
  kcalChip: 'ALL',
  kcalCustom: 750,
  preferInventory: true,
  budgetUnder10k: false,
  countChip: '3',
  countCustom: 4,
}

export const CUISINE_OPTIONS: readonly { value: CuisineFilter; label: string }[] = [
  { value: 'ALL', label: '전체' },
  ...CUISINES.map((c) => ({ value: c as CuisineFilter, label: c })),
]

export const DIFFICULTY_OPTIONS: readonly { value: DifficultyFilter; label: string }[] = [
  { value: 'ALL', label: '전체' },
  ...DIFFICULTIES.map((d) => ({ value: d.value as DifficultyFilter, label: d.label })),
]

export const TIME_OPTIONS: readonly { value: TimeChip; label: string }[] = [
  { value: 'ALL', label: '전체' },
  { value: '15', label: '15분 이내' },
  { value: '30', label: '30분 이내' },
  { value: '60', label: '1시간 이내' },
  { value: 'custom', label: '직접 입력' },
]

export const KCAL_OPTIONS: readonly { value: KcalChip; label: string }[] = [
  { value: 'ALL', label: '전체' },
  { value: '600', label: '600kcal 이하' },
  { value: '900', label: '900kcal 이하' },
  { value: '1200+', label: '1200kcal 이상' },
  { value: 'custom', label: '직접 입력' },
]

export const COUNT_OPTIONS: readonly { value: CountChip; label: string }[] = [
  { value: '3', label: '3장' },
  { value: '5', label: '5장' },
  { value: '7', label: '7장' },
  { value: 'custom', label: '직접 입력' },
]

function clampInt(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function cookTimeMaxOf(f: TodayFilters): number | null {
  if (f.timeChip === 'ALL') return null
  if (f.timeChip === 'custom') return clampInt(f.timeCustom, TIME_CUSTOM_MIN, TIME_CUSTOM_MAX, 45)
  return Number(f.timeChip)
}

/**
 * **칼로리만 연산자가 따라간다.** `1200kcal 이상`은 `gte`, 나머지·직접입력은 `lte` 다
 * (§7-4-5 ①, 데모 `readFilters()` 1570행과 같은 판정).
 */
export function calorieConditionOf(f: TodayFilters): CalorieCondition | null {
  if (f.kcalChip === 'ALL') return null
  if (f.kcalChip === '1200+') return { op: 'gte', v: 1200 }
  if (f.kcalChip === 'custom') {
    return { op: 'lte', v: clampInt(f.kcalCustom, KCAL_CUSTOM_MIN, KCAL_CUSTOM_MAX, 750) }
  }
  return { op: 'lte', v: Number(f.kcalChip) }
}

export function cardCountOf(f: TodayFilters): number {
  if (f.countChip === 'custom') return clampInt(f.countCustom, COUNT_MIN, COUNT_MAX, 4)
  return Number(f.countChip)
}

export function toTodayInput(f: TodayFilters, exclude: readonly string[]): RecommendTodayInput {
  return {
    cuisine: f.cuisine,
    cookTimeMaxMin: cookTimeMaxOf(f),
    difficulty: f.difficulty,
    calorie: calorieConditionOf(f),
    preferInventory: f.preferInventory,
    budgetUnder10k: f.budgetUnder10k,
    count: cardCountOf(f),
    exclude: [...exclude],
  }
}

/**
 * 덱 위에 얼려 두는 조건 요약(데모 `condLabel()` 1592행).
 *
 * `cardCount` 는 **실제로 뽑힌 장수**다 — 요청 장수를 적으면 `short` 인 덱에서 "5장"이라고
 * 써 놓고 3장만 보여주게 된다.
 */
export function condLabel(f: TodayFilters, cardCount: number): string {
  const parts: string[] = [f.cuisine === 'ALL' ? '전체' : f.cuisine]
  const time = cookTimeMaxOf(f)
  if (time !== null) parts.push(`${time}분 이내`)
  if (f.difficulty !== 'ALL') parts.push(DIFFICULTY_LABEL[f.difficulty])
  const kcal = calorieConditionOf(f)
  if (kcal) parts.push(`${fmtNum(kcal.v)}kcal ${kcal.op === 'gte' ? '이상' : '이하'}`)
  if (f.preferInventory) parts.push('냉장고 우선')
  if (f.budgetUnder10k) parts.push('1만원 이하')
  return `${parts.join(' · ')} · ${cardCount}장`
}

// ── 카드 표기 ────────────────────────────────────────────────────────────────

/**
 * `640 kcal · 25분 · 일반 · 한식` — **모르는 항목은 빠진다.** 덱 카드에서는 이 줄이
 * 절대 줄바꿈되면 안 된다(§5-1: 한 줄만 늘어도 본문 예산 150px 이 넘친다).
 */
export function cardMetaParts(card: RecommendCardDto, withCuisine = true): string[] {
  const parts: string[] = []
  if (card.calories !== null) parts.push(`${fmtNum(card.calories)} kcal`)
  if (card.cookTimeMin !== null) parts.push(`${card.cookTimeMin}분`)
  parts.push(DIFFICULTY_LABEL[card.difficulty])
  if (withCuisine) parts.push(card.cuisine)
  return parts
}

/** `0` 은 "공짜"로 읽힌다 — 모르면 숫자를 쓰지 않는다(§7-3 과 같은 규칙). */
export function cardCostText(cost: number | null): string {
  return cost === null ? '재료비 모름' : `약 ${fmtNum(cost)}원`
}

/** 덱 카드 칩 줄: 보유(최대 3) → 부족 순(데모 `cardHtml` 1615행). */
export interface IngredientChip {
  label: string
  accent: boolean
}

export function deckCardChips(card: RecommendCardDto): IngredientChip[] {
  const owned = card.ingredients.filter((i) => i.owned).slice(0, 3)
  const missing = card.ingredients.filter((i) => !i.owned)
  return [
    ...owned.map((i) => ({ label: i.name, accent: false })),
    ...missing.map((i) => ({ label: `${i.name} 부족`, accent: true })),
  ]
}

/** 냉장고 털기 결과 카드: 쓰는 재료 전부, 임박한 것만 accent(데모 3057행). */
export function raidCardChips(card: RecommendCardDto): IngredientChip[] {
  const soon = new Set(card.expiringUsed)
  return card.ingredients.map((i) => ({
    label: soon.has(i.name) ? `${i.name} 임박` : i.name,
    accent: soon.has(i.name),
  }))
}

// ── 칩 접기 ──────────────────────────────────────────────────────────────────
//
// **이 계산은 추정이다.** 진짜 방어는 `overflow-hidden` 이고(1px 만 넘쳐도 말없이 잘린다),
// 이 함수는 "몇 개를 `+N` 으로 접을까"만 정한다. 글꼴 metric 을 브라우저 없이 알 수 없어
// 글자 폭을 근사한다 — 한 칸 보수적으로 접히는 것은 괜찮고, 넘치는 것은 안 된다.

/** 칩 좌우 패딩 + 테두리(`px-2.5` + 1px×2). */
const CHIP_H_PADDING = 22
const CHIP_GAP = 6

function glyphWidth(ch: string, fontPx: number): number {
  if (ch === ' ') return fontPx * 0.32
  const code = ch.codePointAt(0) ?? 0
  // 한글·한자·가나·전각은 정사각에 가깝다. 그 밖(숫자·라틴)은 대략 절반.
  return code > 0x1100 ? fontPx : fontPx * 0.56
}

export function chipWidth(label: string, fontPx = 11.5): number {
  let w = CHIP_H_PADDING
  for (const ch of label) w += glyphWidth(ch, fontPx)
  return Math.ceil(w)
}

function fitsInLines(widths: readonly number[], maxWidth: number, maxLines: number): boolean {
  let line = 1
  let x = 0
  for (const w of widths) {
    if (x === 0) {
      x = Math.min(w, maxWidth)
      continue
    }
    if (x + CHIP_GAP + w <= maxWidth) {
      x += CHIP_GAP + w
      continue
    }
    line += 1
    if (line > maxLines) return false
    x = Math.min(w, maxWidth)
  }
  return line <= maxLines
}

export interface ChipFit {
  shown: number
  hidden: number
}

/**
 * 앞에서부터 몇 개까지 보여주고 몇 개를 `+N` 으로 접을지.
 * 넘치지 않으면 `hidden: 0` — **안 넘치는 줄에 `+0` 칩을 붙이지 않는다.**
 */
export function fitChips(
  labels: readonly string[],
  maxWidth: number,
  maxLines = 1,
  fontPx = 11.5,
): ChipFit {
  const widths = labels.map((l) => chipWidth(l, fontPx))
  if (fitsInLines(widths, maxWidth, maxLines)) return { shown: labels.length, hidden: 0 }
  for (let n = labels.length - 1; n >= 0; n -= 1) {
    const hidden = labels.length - n
    const test = [...widths.slice(0, n), chipWidth(`+${hidden}`, fontPx)]
    if (fitsInLines(test, maxWidth, maxLines)) return { shown: n, hidden }
  }
  return { shown: 0, hidden: labels.length }
}

// ── 냉장고 털기(S8b) ─────────────────────────────────────────────────────────

/** D-3 이내(오늘·지난 것 포함)를 '임박'으로 본다 — 냉장고 화면과 같은 기준. */
export const SOON_DDAY = 3

export interface RaidPickItem {
  id: string
  name: string
  quantity: number
  unit: string
  dday: number | null
}

export function isSoon(item: { dday: number | null }): boolean {
  return item.dday !== null && item.dday <= SOON_DDAY
}

/**
 * 임박한 것이 **항상 접힘 위쪽**에 오게 한다: dday 오름차순 → 기한 없음 → 이름(ko).
 * 기한 없는 것을 앞에 두면 "임박한 것부터"라는 이 화면의 목적이 깨진다.
 */
export function sortRaidItems<T extends { name: string; dday: number | null }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    if (a.dday === null && b.dday === null) return a.name.localeCompare(b.name, 'ko')
    if (a.dday === null) return 1
    if (b.dday === null) return -1
    if (a.dday !== b.dday) return a.dday - b.dday
    return a.name.localeCompare(b.name, 'ko')
  })
}

/** 카운트 줄은 **항상 전체 기준**이다 — 접혀 있어도 숫자는 전부를 센다(가이드 §5-3). */
export function raidCountLabel(items: readonly RaidPickItem[], selected: ReadonlySet<string>): string {
  const picked = items.filter((i) => selected.has(i.id))
  if (picked.length === 0) return '재료를 하나 이상 고르세요'
  const soon = picked.filter(isSoon).length
  return `${picked.length}개 선택 · 임박 ${soon}개 포함`
}

/** 프롬프트에 싣는 재료 상한(Leader 판단 ⑤). 넘으면 화면이 그 사실을 미리 말한다. */
export const RAID_PROMPT_HINT_MAX = 40

// ── 식단 계획표(S9b) ─────────────────────────────────────────────────────────

/** 서버도 같은 값으로 자른다(`lib/recommend/plan.ts`). **둘 다 필요하다.** */
/**
 * 계획표 최대 일수 — **서버 계약(`@/types/api`)에서 온다.**
 *
 * 예전에는 여기와 `lib/ai/prompts/mealPlan.ts` 에 `14` 가 따로 적혀 있었다. 한쪽만 고치면
 * 화면은 "최대 21일"이라 안내하는데 서버는 14일로 잘라 버리는, **사용자에게는 설명되지
 * 않는 불일치**가 된다. 숫자는 한 곳에만 산다.
 */
export const PLAN_MAX_DAYS = MEAL_PLAN_MAX_DAYS
export const PLAN_CLAMP_MESSAGE = `계획표는 최대 ${PLAN_MAX_DAYS}일까지 만듭니다`

export type PlanPreset = 'this' | 'next' | '7' | '14'

export const PLAN_PRESETS: readonly { value: PlanPreset; label: string }[] = [
  { value: 'this', label: '이번 주' },
  { value: 'next', label: '다음 주' },
  { value: '7', label: '오늘부터 7일' },
  { value: '14', label: '오늘부터 14일' },
]

/** 그 주의 **월요일**(데모 `applyPlanControls()` 2131행과 같은 계산). */
export function mondayOf(iso: string): string {
  const d = parseIso(iso)
  return addDays(iso, -((d.getDay() + 6) % 7))
}

export function presetRange(preset: PlanPreset, today: string = todayIso()): { from: string; to: string } {
  if (preset === 'this' || preset === 'next') {
    const from = preset === 'this' ? mondayOf(today) : addDays(mondayOf(today), 7)
    return { from, to: addDays(from, 6) }
  }
  return { from: today, to: addDays(today, Number(preset) - 1) }
}

/** `from`~`to`(포함)의 날짜 문자열 전부. 표의 행은 이 목록이 정한다. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = []
  const n = daysBetween(from, to)
  for (let i = 0; i < n; i += 1) out.push(addDays(from, i))
  return out
}

export function daysBetween(from: string, to: string): number {
  const a = parseIso(from)
  const b = parseIso(to)
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1
}

export interface PlanRange {
  from: string
  to: string
  days: number
  /** 14일을 넘겨 잘렸는가 — 화면이 토스트로 말해야 한다. */
  clamped: boolean
}

/** `to < from` 은 `to = from`, 14일 초과는 `to = from + 13`(데모 2153행). */
export function clampPlanRange(from: string, to: string): PlanRange {
  const start = parseIso(from)
  const end = parseIso(to)
  if (end.getTime() < start.getTime()) {
    return { from, to: from, days: 1, clamped: false }
  }
  const days = daysBetween(from, to)
  if (days > PLAN_MAX_DAYS) {
    return { from, to: addDays(from, PLAN_MAX_DAYS - 1), days: PLAN_MAX_DAYS, clamped: true }
  }
  return { from, to, days, clamped: false }
}

/** `9/7 – 9/20 · 14일 · 아침·점심·저녁` */
export function planRangeLabel(from: string, to: string, slots: readonly MealSlot[]): string {
  const a = parseIso(from)
  const b = parseIso(to)
  const head = `${a.getMonth() + 1}/${a.getDate()} – ${b.getMonth() + 1}/${b.getDate()} · ${daysBetween(from, to)}일`
  if (slots.length === 0) return head
  return `${head} · ${slots.map((s) => SLOT_LABEL[s]).join('·')}`
}

/** 끼니는 항상 아침→점심→저녁→간식 순서로 그린다(고른 순서대로면 표의 열이 흔들린다). */
export function orderSlots(slots: Iterable<MealSlot>): MealSlot[] {
  const chosen = new Set(slots)
  return MEAL_SLOTS.filter((s) => chosen.has(s))
}

/** 초안 한 줄(날짜 + 그날의 칸들). 화면이 직접 고치는 값이다. */
export type PlanDay = RecommendPlanDto['days'][number]

export function planCellOf(
  days: readonly PlanDay[],
  date: string,
  slot: MealSlot,
): RecommendPlanCellDto | null {
  const day = days.find((d) => d.date === date)
  if (!day) return null
  return day.cells.find((c) => c.slot === slot) ?? null
}

/**
 * 셀 갈아 끼우기 — **`days` 를 통째로 새로 만든다.**
 * "바뀐 칸만" 들고 있으면 되돌리는 경로가 빠진다([[derived-state-not-incremental]]).
 */
export function setPlanCell(
  days: readonly PlanDay[],
  date: string,
  slot: MealSlot,
  cell: RecommendPlanCellDto | null,
): PlanDay[] {
  return days.map((d) => {
    if (d.date !== date) return d
    const rest = d.cells.filter((c) => c.slot !== slot)
    return { date: d.date, cells: cell === null ? rest : [...rest, cell] }
  })
}

/** 하루 평균 칼로리. 아는 값만 더한다 — 모르는 칸을 0 으로 세면 평균이 조용히 낮아진다. */
export function planAverageCalories(days: readonly PlanDay[]): number | null {
  if (days.length === 0) return null
  let sum = 0
  let known = 0
  for (const d of days) {
    for (const c of d.cells) {
      if (c.calories !== null) {
        sum += c.calories
        known += 1
      }
    }
  }
  if (known === 0) return null
  return Math.round(sum / days.length)
}

/**
 * 저장 payload. **비운 칸은 여기 없다** — 지우는 일은 서버의 "그 구간 × 그 끼니 삭제"가
 * 한다(Leader 판단 ④). 그래서 `startDate`·`endDate`·`slots` 를 함께 보낸다.
 *
 * `recipeId` 가 있으면 `customName` 은 보내지 않는다 — 이름이 레시피 제목에서 파생되게
 * 두어야 레시피 제목을 고쳤을 때 계획도 따라온다.
 */
export function planBulkCells(
  slots: readonly MealSlot[],
  days: readonly PlanDay[],
): MealPlanBulkCellInput[] {
  const cells: MealPlanBulkCellInput[] = []
  for (const day of days) {
    for (const slot of slots) {
      const cell = day.cells.find((c) => c.slot === slot)
      if (!cell) continue
      const name = cell.name.trim()
      if (cell.recipeId === null && name === '') continue
      cells.push({
        date: day.date,
        slot,
        recipeId: cell.recipeId,
        customName: cell.recipeId === null ? name : null,
        calories: cell.calories,
      })
    }
  }
  return cells
}

export function toBulkInput(
  range: { from: string; to: string },
  slots: readonly MealSlot[],
  days: readonly PlanDay[],
): MealPlanBulkInput {
  return {
    startDate: range.from,
    endDate: range.to,
    slots: [...slots],
    cells: planBulkCells(slots, days),
  }
}

/** `<input type="date">` 이 준 값이 쓸 수 있는 날짜인가. 빈 값·형식 오류는 무시한다. */
export function isDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return isoOf(parseIso(value)) === value
}
