import AnalysisScreen from '@/components/analysis/AnalysisScreen'

/**
 * `AppBar` 까지 화면 컴포넌트가 렌더한다 — 기간 칩·조회 상태가 전부 클라이언트에 있고,
 * 앱바만 서버에서 그리면 제목과 내용이 두 트리로 갈라진다(다른 탭과 같은 구조).
 */
export default function AnalysisPage() {
  return <AnalysisScreen />
}
