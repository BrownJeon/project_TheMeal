import ShareScreen from '@/components/share/ShareScreen'

/**
 * SNS 공유 카드 — 설계안 §7-1(6) · §11 S5.
 *
 * 경로가 `/recipes/<id>/` **아래**인 이유는 `fridge/history` 와 같다: `TabBar` 가
 * `pathname.startsWith('/recipes/')` 로 활성 탭을 고르므로 공유 화면에서도 **레시피 탭이
 * 켜진 채**로 남는다. 최상위 `/share` 로 빼면 탭이 꺼져 "앱 밖으로 나왔다"처럼 읽힌다.
 *
 * Next 16 에서 동적 세그먼트의 `params` 는 Promise 다 — 여기서 풀어 id 만 넘긴다.
 */
export default async function RecipeSharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ShareScreen id={id} />
}
