import RecipeDetailScreen from '@/components/recipes/RecipeDetailScreen'

/**
 * 레시피 상세 — 설계안 §7-1(4)(5) · §11 S4.
 *
 * Next 16 에서 동적 세그먼트의 `params` 는 Promise 다 — 여기서 풀어 클라이언트 화면에
 * id 만 넘긴다(데이터는 클라이언트가 `GET /api/recipes/:id` 로 받는다).
 */
export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return <RecipeDetailScreen id={id} />
}
