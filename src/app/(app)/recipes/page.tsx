import RecipesScreen from '@/components/recipes/RecipesScreen'

/**
 * 레시피 목록 — 설계안 §7-1(2) · §11 S2.
 * 데이터는 클라이언트가 `GET /api/recipes` 로 받는다(홈 '최근 레시피' 레일과 같은 API).
 */
export default function RecipesPage() {
  return <RecipesScreen />
}
