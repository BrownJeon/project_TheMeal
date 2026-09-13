/**
 * 레시피 목록 **보기 3종**의 단일 출처 (2026-09-12 실사용 피드백 1-2).
 *
 * - 순서는 화면에 보이는 토글 순서 그대로 **타일 · 카드 · 문구** 다.
 * - 기본은 **타일**(`DEFAULT_VIEW`). 데모(S2)는 기본이 카드(피드)였지만, 사용자가 실제로
 *   써 보고 "기본은 타일"이라고 했으므로 피드백이 데모를 이긴다.
 * - ⚠️ **이미 저장된 선택은 건드리지 않는다.** `parseView` 는 저장값이 유효하면 그대로
 *   돌려주고, 없/틀릴 때만 호출부가 기본값을 쓴다. 기본값을 바꾸면서 저장값까지 덮으면
 *   카드형으로 쓰던 사용자의 선택이 조용히 사라진다.
 *
 * 정렬 기준도 여기 둔다 — 타일은 큰 타일(별점 4.5↑)이 위로 와야 하므로 서버 정렬
 * `rating` 이 필요하고, 나머지는 최근 등록순이다. 화면에서 다시 정렬하면 다음 페이지를
 * 받았을 때 순서가 뒤섞인다.
 */
import type { RecipeSort } from '@/lib/recipes/taxonomy'

export const VIEW_KEY = 'themeal.recipes.view'

/** `feed` 는 화면에서 **카드**로 부른다. 저장값 호환 때문에 키 이름은 그대로 둔다. */
export const VIEWS = ['tile', 'feed', 'text'] as const
export type View = (typeof VIEWS)[number]

export const DEFAULT_VIEW: View = 'tile'

export const VIEW_LABEL: Readonly<Record<View, string>> = {
  tile: '타일형',
  feed: '카드형',
  text: '문구형',
}

export function parseView(saved: unknown): View | null {
  return typeof saved === 'string' && (VIEWS as readonly string[]).includes(saved)
    ? (saved as View)
    : null
}

export function sortForView(view: View): RecipeSort {
  return view === 'tile' ? 'rating' : 'recent'
}
