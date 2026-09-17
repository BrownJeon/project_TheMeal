/**
 * 레시피 분류 낱말 — **이 파일이 단 하나의 출처다**(설계안 §7-1(4)).
 *
 * 등록 화면(직접 입력·URL·바코드)의 선택지와 목록/추천의 필터 칩을 **둘 다 여기서**
 * 만들어 낸다. 마크업에 각각 적어 두면 조용히 갈라지고(예: 등록은 '이탈리안',
 * 필터는 '양식'), 그 순간 등록한 레시피는 **어떤 조건으로도 안 걸린다.**
 *
 * 그래서 이 모듈은 **서버 전용이 아니다** — 클라이언트 컴포넌트가 직접 import 한다.
 * Prisma·node 모듈을 import 하지 마라(타입만 `@/types/api` 에서 가져온다).
 */
import type { Difficulty } from '@/types/api'

// ── 나라(cuisine) ───────────────────────────────────────────────────────
//
// `Recipe.cuisine` 은 enum 이 아니라 `String?` 이다 — 한글 라벨을 그대로 저장한다.
// 값과 라벨이 같으므로 왕복 변환이 필요 없고, 새 나라를 추가할 때 DB 마이그레이션이
// 따라붙지 않는다. 대신 **저장 전에 반드시 이 목록으로 검증**해야 오타가 들어오지 않는다.

export const CUISINES = ['한식', '일식', '양식', '중식', '동남아', '기타'] as const
export type Cuisine = (typeof CUISINES)[number]

export const DEFAULT_CUISINE: Cuisine = '한식'

export function isCuisine(value: unknown): value is Cuisine {
  return typeof value === 'string' && (CUISINES as readonly string[]).includes(value)
}

// ── 난이도(difficulty) ──────────────────────────────────────────────────
//
// 이쪽은 Prisma enum(`EASY|NORMAL|HARD`)이라 저장값과 화면 낱말이 다르다.
// 그 대응을 여기 한 곳에만 둔다.

export interface DifficultyOption {
  value: Difficulty
  label: string
}

export const DIFFICULTIES: readonly DifficultyOption[] = [
  { value: 'EASY', label: '초간단' },
  { value: 'NORMAL', label: '일반' },
  { value: 'HARD', label: '복잡' },
] as const

export const DIFFICULTY_VALUES: readonly Difficulty[] = DIFFICULTIES.map((d) => d.value)

export const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  EASY: '초간단',
  NORMAL: '일반',
  HARD: '복잡',
}

export const DEFAULT_DIFFICULTY: Difficulty = 'NORMAL'

export function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && (DIFFICULTY_VALUES as readonly string[]).includes(value)
}

/** 화면 낱말 → enum. 모르는 낱말은 `null`(호출부가 400 으로 바꾼다). */
export function difficultyFromLabel(label: unknown): Difficulty | null {
  if (typeof label !== 'string') return null
  const hit = DIFFICULTIES.find((d) => d.label === label.trim())
  return hit ? hit.value : null
}

/**
 * enum 값이든 화면 낱말이든 받아 enum 으로 돌려준다.
 *
 * 두 표현을 다 받는 이유: 등록 폼은 칩 라벨('초간단')을 그대로 보내기 쉽고, 목록 필터는
 * 계약대로 enum('EASY')을 보낸다. 한쪽만 받으면 나머지 한쪽이 조용히 실패한다.
 */
export function difficultyFrom(value: unknown): Difficulty | null {
  if (isDifficulty(value)) return value
  return difficultyFromLabel(value)
}

// ── 단위 ────────────────────────────────────────────────────────────────
//
// **냉장고 재료 추가와 같은 목록**을 쓴다(§7-1 직접 입력). 두 화면이 다른 단위를 쓰면
// 재고 매칭과 단가 환산이 어긋난다. 조리에 필요한 큰술·작은술·컵·줌도 함께 둔다.

export const UNITS = [
  '개',
  'g',
  'kg',
  'ml',
  'L',
  '모',
  '대',
  '포기',
  '병',
  '팩',
  '큰술',
  '작은술',
  '컵',
  '줌',
  '인분',
  '조각',
  '줄',
] as const
export type Unit = (typeof UNITS)[number]

export const DEFAULT_UNIT: Unit = '개'

/**
 * **레시피 재료 줄**의 기본 단위 — `DEFAULT_UNIT`(`개`)과 일부러 다르다.
 *
 * 🔴 이 값은 취향이 아니라 **기능이 성립하는 조건**이다. 재료 줄의 돋보기·영양 전체 검색은
 * `POST /api/nutrition/lookup` 이 주는 값을 받는데, 그 응답은 거의 전부 **질량·부피 기준**
 * 이다(캐시 실측 10건 전부 `g` — 양배추 100g · 믹스너트 100g · 떡볶이 270g …).
 * 새 줄이 계수 단위(`개`)로 시작하면 `convertPerUnit` 이 계열을 못 넘어 **찾아온 값을
 * 버린다** — 사용자는 30~90초를 기다린 끝에 아무것도 안 채워진 화면을 본다
 * (2026-09-15 사용자 보고, 재현됨).
 *
 * 억지 환산으로 메우는 길은 없다 — `양배추 1개` 가 몇 g 인지 우리는 모르고, 지어내면
 * `계란 2개 = 2kcal` 같은 값이 저장된다(task-015 판단 ①과 같은 이유).
 * 그래서 **받을 수 있는 단위로 시작**하고, 계수로 세는 재료(계란·김)는 사용자가 바꾼다.
 *
 * ⚠️ `DEFAULT_UNIT` 을 바꿔서 해결하지 않는다 — 그쪽은 냉장고·장보기의 기본값이자
 * **서버가 단위 없는 옛 데이터를 읽을 때의 폴백**(`inventory/dto.ts`·`shopping.ts`)이라,
 * 바꾸면 이미 저장된 행의 뜻이 조용히 달라진다.
 */
export const DEFAULT_INGREDIENT_UNIT: Unit = 'g'

/** 질량·부피 계열. 개수 계열과 서로 넘나들면 기준량을 다시 잡아야 한다(§7-1 단위 변경 규칙). */
export const MASS_UNITS: readonly string[] = ['g', 'kg', 'ml', 'L']

export function isKnownUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value)
}

// ── 필터 구간 ───────────────────────────────────────────────────────────
//
// 숫자(12분)와 필터 구간(15분 이내)의 대응. **등록 화면이 "이 값이 어떤 조건으로
// 걸리는지" 그 자리에서 보여주는 문구도 여기서 만든다**(§7-1(4)) — 문구와 실제 필터가
// 다른 표를 보면 사용자가 암산으로 대조하게 되고, 그 둘은 언젠가 갈라진다.

export const COOK_TIME_BUCKETS: readonly { max: number; label: string }[] = [
  { max: 15, label: '15분 이내' },
  { max: 30, label: '30분 이내' },
  { max: 60, label: '1시간 이내' },
] as const

export const CALORIE_BUCKETS: readonly { max: number; label: string }[] = [
  { max: 600, label: '600kcal 이하' },
  { max: 900, label: '900kcal 이하' },
] as const

/** 이 점수 이상이면 타일을 2×2 로 키운다. `별점 4.5↑` 필터 칩과 **같은 값**을 쓴다. */
export const BIG_TILE_MIN_RATING = 4.5

/** `저칼로리` 칩의 기준. */
export const LOW_CALORIE_MAX = 500

/** 별점은 0~5 의 0.5 배수(§7-1(5)). 검증 구현은 `@/lib/meals/day` 의 `parseRating` 하나뿐이다. */
export const RATING_MIN = 0
export const RATING_MAX = 5
export const RATING_STEP = 0.5

export function cookTimeBucketLabel(min: number | null | undefined): string | null {
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return null
  const hit = COOK_TIME_BUCKETS.find((b) => min <= b.max)
  return hit ? hit.label : `${min}분`
}

export function calorieBucketLabel(kcal: number | null | undefined): string | null {
  if (typeof kcal !== 'number' || !Number.isFinite(kcal) || kcal <= 0) return null
  const hit = CALORIE_BUCKETS.find((b) => kcal <= b.max)
  if (hit) return hit.label
  return kcal >= 1200 ? '1200kcal 이상' : `${Math.round(kcal)}kcal`
}

/**
 * "추천 '오늘 뭐먹지?'에서 **한식 · 초간단 · 15분 이내 · 600kcal 이하** 조건으로 걸립니다"
 * 의 가운뎃 부분. 값이 비어 있으면 그 항목은 빠진다 — **모르는 것을 지어내지 않는다.**
 */
export function recommendMatchParts(input: {
  cuisine?: string | null
  difficulty?: Difficulty | null
  cookTimeMin?: number | null
  calories?: number | null
}): string[] {
  const parts: string[] = []
  if (isCuisine(input.cuisine)) parts.push(input.cuisine)
  if (isDifficulty(input.difficulty)) parts.push(DIFFICULTY_LABEL[input.difficulty])
  const time = cookTimeBucketLabel(input.cookTimeMin)
  if (time !== null) parts.push(time)
  const kcal = calorieBucketLabel(input.calories)
  if (kcal !== null) parts.push(kcal)
  return parts
}

// ── 목록 필터 칩 ────────────────────────────────────────────────────────
//
// 데모의 칩 7개(전체·즐겨찾기·별점 4.5↑·영상·15분 이내·초간단·저칼로리)를 **정의 하나로**
// 둔다. 화면은 `label` 로 칩을 그리고 `query` 를 그대로 쿼리스트링에 실으면 된다 —
// 칩 낱말과 실제 조건이 다른 곳에 적히면 "누르면 아무것도 안 나오는 칩"이 생긴다.
//
// **한 번에 하나만 선택**(라디오 방식)이고, 복수 조건은 검색어와 조합한다(§7-1(2)).

export interface RecipeFilterChip {
  key: string
  label: string
  /** `GET /api/recipes` 쿼리스트링에 그대로 실리는 값 */
  query: Readonly<Record<string, string>>
}

export const RECIPE_FILTER_CHIPS: readonly RecipeFilterChip[] = [
  { key: 'all', label: '전체', query: {} },
  { key: 'fav', label: '즐겨찾기', query: { favorite: '1' } },
  { key: 'top', label: `별점 ${BIG_TILE_MIN_RATING}↑`, query: { minRating: String(BIG_TILE_MIN_RATING) } },
  { key: 'video', label: '영상', query: { hasVideo: '1' } },
  { key: 'fast', label: '15분 이내', query: { maxCookTimeMin: '15' } },
  { key: 'easy', label: '초간단', query: { difficulty: 'EASY' } },
  { key: 'low', label: '저칼로리', query: { maxCalories: String(LOW_CALORIE_MAX) } },
] as const

/** 정렬 — 즐겨찾기 화면이 세 가지를 다 쓴다(§7-1(5)). */
export const RECIPE_SORTS = [
  { value: 'recent', label: '최근 등록순' },
  { value: 'rating', label: '별점순' },
  { value: 'time', label: '조리시간순' },
] as const
export type RecipeSort = (typeof RECIPE_SORTS)[number]['value']

export const DEFAULT_RECIPE_SORT: RecipeSort = 'recent'

export function isRecipeSort(value: unknown): value is RecipeSort {
  return typeof value === 'string' && RECIPE_SORTS.some((s) => s.value === value)
}
