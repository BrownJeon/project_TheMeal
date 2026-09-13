import HomeScreen from '@/components/home/HomeScreen'

/**
 * 홈(오늘) — 설계안 §7-5 · §11 S1.
 * 데이터는 클라이언트가 `GET /api/meals?date=` 로 받는다(달력과 같은 응답).
 */
export default function HomePage() {
  return <HomeScreen />
}
