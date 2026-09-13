import ShoppingScreen from '@/components/shopping/ShoppingScreen'

/**
 * 장보기 — 설계안 §7-3 · §11 S7.
 *
 * `from`·`recipeId` 는 **완료 후 돌아갈 곳**을 정한다(냉장고 / 레시피 상세 / 추천).
 * 경로 자체를 주소에 싣지 않고 **출처 이름만** 받는다 — `?back=//evil.com` 같은 값으로
 * 엉뚱한 데로 보내는 손잡이를 만들지 않기 위해서다(`shoppingView.returnPathOf`).
 *
 * `searchParams` 를 서버에서 풀어 넘기는 이유: 클라이언트에서 `useSearchParams()` 를 쓰면
 * Suspense 경계를 요구해 빌드가 막힌다.
 */
export default async function ShoppingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const query = await searchParams
  const one = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v

  return <ShoppingScreen id={id} from={one(query.from)} recipeId={one(query.recipeId)} />
}
