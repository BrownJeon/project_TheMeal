import FridgeScreen from '@/components/fridge/FridgeScreen'

/**
 * 냉장고 재고 — 설계안 §7-3 · §11 S6.
 * 데이터는 클라이언트가 `GET /api/inventory` 로 받는다(자동 폐기 sweep 이 이 조회에서 돈다).
 */
export default function FridgePage() {
  return <FridgeScreen />
}
