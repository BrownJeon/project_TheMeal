import HistoryScreen from '@/components/fridge/HistoryScreen'

/**
 * 사용 · 폐기 이력 — 설계안 §7-3 · §11 S6c.
 *
 * `/fridge` 아래에 두는 이유: 하단 탭이 `pathname.startsWith('/fridge')` 로 활성 탭을
 * 고르므로, 이력·장보기에 들어가도 **냉장고 탭이 켜진 채**로 남는다. 별도 최상위 경로로
 * 빼면 탭이 꺼져 "다른 곳으로 나왔다"처럼 보인다.
 */
export default function FridgeHistoryPage() {
  return <HistoryScreen />
}
