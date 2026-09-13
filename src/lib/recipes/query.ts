/**
 * 레시피 목록 조회 — 쿼리스트링 파싱 · `where` 조립 · 정렬 · 커서.
 *
 * **문자열 연결로 SQL 을 만들지 않는다.** 전부 Prisma 필터로 조립하므로 값은 항상
 * 바인딩 파라미터로 들어간다. 다만 파라미터 바인딩은 SQL 인젝션만 막을 뿐
 * **LIKE 메타문자는 막지 못한다** — 아래 `escapeLikePattern` 주석 참고.
 */
import { Prisma } from '@prisma/client'
import type { Difficulty, RecipeListDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { RECIPE_SUMMARY_SELECT, toRecipeSummary, type RecipeSummary } from '@/lib/recipes/dto'
import { loadInventoryIndex } from '@/lib/recipes/match'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import {
  DEFAULT_RECIPE_SORT,
  RATING_MAX,
  RATING_MIN,
  difficultyFrom,
  isCuisine,
  isRecipeSort,
  type Cuisine,
  type RecipeSort,
} from '@/lib/recipes/taxonomy'

export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 50
export const SEARCH_MAX_LEN = 100
/** 조리시간 상한 — 24시간. 이보다 큰 값은 오타로 본다. */
export const MAX_COOK_TIME_MIN = 1440
export const MAX_CALORIES_FILTER = 20_000

/**
 * 계약(`RecipeListQuery`)에 더해 **데모의 필터 칩 7개**가 필요로 하는 두 조건을 더 받는다.
 * `별점 4.5↑`(minRating)·`영상`(hasVideo)이 그것이다 — 계약에 없다고 빼면 그 칩들은
 * 눌러도 아무 일이 안 일어난다. `sort` 의 `time` 도 설계안 §10 에 있으나 계약에는 없다.
 * → Leader 에게 `src/types/api.ts` 보강을 보고했다.
 */
export interface ParsedRecipeQuery {
  q: string | null
  cuisine: Cuisine | null
  difficulty: Difficulty | null
  maxCookTimeMin: number | null
  maxCalories: number | null
  minRating: number | null
  hasVideo: boolean | null
  favorite: boolean | null
  sort: RecipeSort
  limit: number
  cursor: string | null
}

/**
 * LIKE 패턴 이스케이프.
 *
 * Prisma 의 `contains` 는 `LIKE CONCAT('%', ?, '%')` 로 번역되고 값만 바인딩한다 —
 * **값 안의 `%`·`_` 는 그대로 와일드카드로 동작한다.** 실측(2026-09-12): 검색어를 `%`
 * 하나로 주면 그 사용자의 레시피가 전부 걸렸다. MariaDB 의 LIKE 기본 이스케이프
 * 문자는 백슬래시이므로 `\` 를 앞에 붙이면 리터럴이 된다(같은 실측에서 `\%` 가
 * `100% 우유 라떼` 한 건만 걸리는 것을 확인).
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

function parseBoolParam(raw: string | null, field: string): boolean | null {
  if (raw === null || raw === '') return null
  if (raw === '1' || raw === 'true') return true
  if (raw === '0' || raw === 'false') return false
  throw new InvalidInputError(`${field} 는 true/false 여야 합니다`)
}

function parseIntParam(raw: string | null, field: string, max: number): number | null {
  if (raw === null || raw === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new InvalidInputError(`${field} 는 정수여야 합니다`)
  }
  if (value < 0) throw new InvalidInputError(`${field} 는 0 이상이어야 합니다`)
  if (value > max) throw new InvalidInputError(`${field} 는 ${max} 이하여야 합니다`)
  return value
}

/** 커서는 레시피 id(cuid)다. 형식이 아닌 값은 DB 까지 보내지 않는다. */
const CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export function parseListQuery(params: URLSearchParams): ParsedRecipeQuery {
  const rawQ = params.get('q')
  let q: string | null = null
  if (rawQ !== null) {
    const trimmed = rawQ.trim()
    if (trimmed.length > SEARCH_MAX_LEN) {
      throw new InvalidInputError(`검색어는 ${SEARCH_MAX_LEN}자 이하여야 합니다`)
    }
    // 빈 검색어는 "검색하지 않음"이다 — `contains:''` 는 전건을 훑는 LIKE '%%' 가 된다.
    q = trimmed.length === 0 ? null : trimmed
  }

  const rawCuisine = params.get('cuisine')
  let cuisine: Cuisine | null = null
  if (rawCuisine !== null && rawCuisine !== '' && rawCuisine !== '전체') {
    if (!isCuisine(rawCuisine)) throw new InvalidInputError('cuisine 값이 올바르지 않습니다')
    cuisine = rawCuisine
  }

  const rawDifficulty = params.get('difficulty')
  let difficulty: Difficulty | null = null
  if (rawDifficulty !== null && rawDifficulty !== '' && rawDifficulty !== '전체') {
    const parsed = difficultyFrom(rawDifficulty)
    if (parsed === null) throw new InvalidInputError('difficulty 값이 올바르지 않습니다')
    difficulty = parsed
  }

  const rawRating = params.get('minRating')
  let minRating: number | null = null
  if (rawRating !== null && rawRating !== '') {
    const value = Number(rawRating)
    if (!Number.isFinite(value) || value < RATING_MIN || value > RATING_MAX) {
      throw new InvalidInputError(`minRating 은 ${RATING_MIN}~${RATING_MAX} 여야 합니다`)
    }
    minRating = value
  }

  const rawSort = params.get('sort')
  if (rawSort !== null && rawSort !== '' && !isRecipeSort(rawSort)) {
    throw new InvalidInputError('sort 는 recent·rating·time 중 하나여야 합니다')
  }

  const rawLimit = params.get('limit')
  let limit = DEFAULT_LIMIT
  if (rawLimit !== null && rawLimit !== '') {
    const value = Number(rawLimit)
    if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
      throw new InvalidInputError(`limit 은 1~${MAX_LIMIT} 이어야 합니다`)
    }
    limit = value
  }

  const rawCursor = params.get('cursor')
  let cursor: string | null = null
  if (rawCursor !== null && rawCursor !== '') {
    if (!CURSOR_PATTERN.test(rawCursor)) throw new InvalidInputError('cursor 가 올바르지 않습니다')
    cursor = rawCursor
  }

  return {
    q,
    cuisine,
    difficulty,
    maxCookTimeMin: parseIntParam(params.get('maxCookTimeMin'), 'maxCookTimeMin', MAX_COOK_TIME_MIN),
    maxCalories: parseIntParam(params.get('maxCalories'), 'maxCalories', MAX_CALORIES_FILTER),
    minRating,
    hasVideo: parseBoolParam(params.get('hasVideo'), 'hasVideo'),
    favorite: parseBoolParam(params.get('favorite'), 'favorite'),
    sort: rawSort !== null && rawSort !== '' && isRecipeSort(rawSort) ? rawSort : DEFAULT_RECIPE_SORT,
    limit,
    cursor,
  }
}

/**
 * 검색어 → `where.OR`. **제목 · 재료명 · 태그**가 대상이다(§7-1(2)).
 *
 * 재료는 표시용 이름과 정규화 이름을 둘 다 본다 — `다진 마늘` 로 저장된 재료를
 * `다진마늘` 로 검색해도 걸리게 하려면 정규화 쪽 비교가 필요하다.
 *
 * 태그는 `array_contains`(JSON_CONTAINS) 로 **완전히 같은 태그**만 찾는다. MariaDB +
 * Prisma 조합에서 JSON 배열 안의 부분 문자열 검색은 지원되지 않는다(`string_contains`
 * 는 빈 결과를 준다 — 2026-09-12 실측). 태그 부분 일치가 필요해지면 태그를 별도 테이블로
 * 빼야 한다 → Leader 보고 항목.
 */
function searchClause(q: string): Prisma.RecipeWhereInput[] {
  const like = escapeLikePattern(q)
  const normalized = normalizeIngredientName(q)
  const clauses: Prisma.RecipeWhereInput[] = [
    { title: { contains: like } },
    { ingredients: { some: { name: { contains: like } } } },
    { tags: { array_contains: q } },
  ]
  if (normalized !== '') {
    clauses.push({ ingredients: { some: { normalizedName: { contains: escapeLikePattern(normalized) } } } })
  }
  return clauses
}

export function buildRecipeWhere(userId: string, query: ParsedRecipeQuery): Prisma.RecipeWhereInput {
  const where: Prisma.RecipeWhereInput = { userId }

  if (query.q !== null) where.OR = searchClause(query.q)
  if (query.cuisine !== null) where.cuisine = query.cuisine
  if (query.difficulty !== null) where.difficulty = query.difficulty
  if (query.favorite !== null) where.favorite = query.favorite
  // `<= 0` 은 "조건 없음"으로 본다(칩의 `전체` 가 0 을 보낸다).
  if (query.maxCookTimeMin !== null && query.maxCookTimeMin > 0) {
    where.cookTimeMin = { lte: query.maxCookTimeMin }
  }
  if (query.maxCalories !== null && query.maxCalories > 0) {
    where.calories = { lte: query.maxCalories }
  }
  if (query.minRating !== null && query.minRating > 0) {
    where.rating = { gte: query.minRating }
  }
  if (query.hasVideo === true) where.videoPath = { not: null }
  if (query.hasVideo === false) where.videoPath = null

  return where
}

/**
 * 정렬. **마지막 키는 항상 `id`** 다 — 동점이 있으면 순서가 매 요청마다 흔들리고,
 * 커서 페이징이 같은 행을 두 번 주거나 건너뛴다.
 *
 * 알려진 한계: `time` 정렬에서 조리시간이 없는(`null`) 레시피가 **앞에** 온다.
 * MySQL 은 ASC 에서 NULL 을 먼저 놓고, Prisma 의 `nulls: 'last'` 는 MySQL 미지원이다.
 */
export function buildRecipeOrderBy(sort: RecipeSort): Prisma.RecipeOrderByWithRelationInput[] {
  if (sort === 'rating') {
    return [{ rating: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
  }
  if (sort === 'time') {
    return [{ cookTimeMin: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }]
  }
  return [{ createdAt: 'desc' }, { id: 'desc' }]
}

export interface RecipeListResult extends RecipeListDto {
  items: RecipeSummary[]
}

/**
 * 목록 한 페이지.
 *
 * **N+1 을 만들지 않는다** — 레시피가 몇 건이든 쿼리는 고정 4개다:
 *   ① 레시피 페이지  ② (Prisma 가 묶어 내는) 그 레시피들의 재료 `WHERE recipeId IN (...)`
 *   ③ 조건에 맞는 전체 건수  ④ **사용자 재고 한 벌**
 * 재고를 재료마다 조회하면 20건짜리 목록이 수백 번 왕복한다. 한 번 읽어 인덱스로
 * 만들고 메모리에서 대조한다(`match.ts`).
 *
 * `take` 를 하나 더 가져와 다음 페이지 유무를 판단한다 — 별도 count 로 판단하면
 * 그 사이 등록된 레시피 때문에 "다음 페이지가 있다는데 비어 있는" 상태가 생긴다.
 */
export async function listRecipes(
  userId: string,
  query: ParsedRecipeQuery,
): Promise<RecipeListResult> {
  const where = buildRecipeWhere(userId, query)
  const orderBy = buildRecipeOrderBy(query.sort)

  if (query.cursor !== null) {
    // 커서가 남의 레시피이거나 이미 지워진 경우. Prisma 에 그대로 넘기면 조용히 빈
    // 페이지가 되어 "스크롤하면 목록이 사라지는" 증상이 된다.
    const anchor = await prisma.recipe.findFirst({
      where: { id: query.cursor, userId },
      select: { id: true },
    })
    if (anchor === null) throw new InvalidInputError('cursor 가 올바르지 않습니다')
  }

  const [rows, total, inventory] = await Promise.all([
    prisma.recipe.findMany({
      where,
      orderBy,
      take: query.limit + 1,
      ...(query.cursor === null ? {} : { cursor: { id: query.cursor }, skip: 1 }),
      select: RECIPE_SUMMARY_SELECT,
    }),
    prisma.recipe.count({ where }),
    loadInventoryIndex(userId),
  ])

  const hasMore = rows.length > query.limit
  const page = hasMore ? rows.slice(0, query.limit) : rows
  return {
    items: page.map((row) => toRecipeSummary(row, inventory)),
    nextCursor: hasMore ? page[page.length - 1].id : null,
    total,
  }
}
