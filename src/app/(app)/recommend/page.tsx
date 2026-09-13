import RecommendHubScreen from '@/components/recommend/RecommendHubScreen'

/**
 * S8 추천 허브 — 설계안 §7-4 · §11.
 *
 * 하단 탭 5개 중 어느 것도 `/recommend` 로 시작하지 않으므로 **탭은 하나도 켜지지 않는다**
 * — 프로필과 같은 스택 화면이고, 그래서 화면 자체가 `←` 헤더를 갖는다.
 */
export default function RecommendPage() {
  return <RecommendHubScreen />
}
