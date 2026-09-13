import FridgeRaidScreen from '@/components/recommend/FridgeRaidScreen'

/**
 * S8b 냉장고 털기 — 설계안 §7-4-2.
 *
 * 경로가 `/fridge/...` 가 아니라 `/recommend/fridge` 인 이유: 이 화면은 **추천**이고
 * (AI 가 요리를 찾는다), 냉장고 탭은 재고 원장을 보는 곳이다. 들어오는 입구는 냉장고
 * 화면 하단 버튼 하나뿐이고 복귀도 그리로 간다.
 */
export default function RecommendFridgePage() {
  return <FridgeRaidScreen />
}
