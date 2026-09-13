/**
 * `AI가 채운 값` 배지 (설계안 §7-1(4)).
 *
 * **화면은 이 목록을 절대 고치지 않는다.** 사용자가 그 필드를 고치면 서버가 목록에서 빼고
 * 다음 응답에 반영한다 — 화면이 먼저 지우면 저장이 실패했을 때 "고쳤다고 했는데 안 고쳐진"
 * 상태가 되고, 배지가 영원히 남으면 아무도 안 읽는 경고가 된다.
 *
 * 필드 이름은 `RecipeDetailDto` 의 키를 그대로 쓴다 — 별도 이름표를 두면 서버가 보내는
 * 이름과 갈라져 배지가 통째로 안 붙는다.
 */

/** 추천 조건(§7-1(4))을 이루는 네 값 — 분류 블록에서 한 번에 고칠 수 있는 것들. */
export const CLASSIFY_FIELDS = ['cuisine', 'difficulty', 'cookTimeMin', 'calories'] as const
export type ClassifyField = (typeof CLASSIFY_FIELDS)[number]

/** 영양 4칸 — 상세의 `영양` 섹션 배지 판단용. */
export const NUTRITION_FIELDS = ['calories', 'carbG', 'proteinG', 'fatG'] as const

export const AI_FIELD_LABEL: Readonly<Record<string, string>> = {
  title: '이름',
  summary: '요약',
  cuisine: '나라',
  difficulty: '난이도',
  cookTimeMin: '조리 시간',
  servings: '분량',
  calories: '칼로리',
  carbG: '탄수화물',
  proteinG: '단백질',
  fatG: '지방',
  steps: '조리 순서',
  ingredients: '재료',
  tags: '태그',
  method: '조리 방법',
}

export function isAiFilled(aiFilled: readonly string[] | null | undefined, field: string): boolean {
  return Array.isArray(aiFilled) && aiFilled.includes(field)
}

export function anyAiFilled(
  aiFilled: readonly string[] | null | undefined,
  fields: readonly string[],
): boolean {
  return Array.isArray(aiFilled) && fields.some((f) => aiFilled.includes(f))
}

/** 분류 블록에 넘길 집합. `ClassifyBlock` 이 칩마다 배지를 붙일지 판단한다. */
export function classifyAiSet(aiFilled: readonly string[] | null | undefined): Set<string> {
  return new Set<string>(CLASSIFY_FIELDS.filter((f) => isAiFilled(aiFilled, f)))
}

/**
 * `aiFilled` 가 아직 안 오는 서버(배포 중 옛 응답)에서도 화면이 죽지 않게 항상 배열로 만든다.
 * `recipe.aiFilled.length` 를 그대로 읽으면 상세가 통째로 흰 화면이 된다.
 */
export function aiFilledOf(aiFilled: readonly string[] | null | undefined): readonly string[] {
  return Array.isArray(aiFilled) ? aiFilled : []
}

/**
 * `나라 · 칼로리` 처럼 **무엇이 AI 값인지** 사람 말로. 모르는 필드 이름이 와도(서버가
 * 새 필드를 추가해도) 그 이름을 그대로 보여 준다 — 조용히 빼면 배지 개수와 안 맞는다.
 */
export function aiFilledLabels(aiFilled: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(aiFilled)) return []
  return aiFilled.map((f) => AI_FIELD_LABEL[f] ?? f)
}
