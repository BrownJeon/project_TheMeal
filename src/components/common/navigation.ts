/**
 * 화면 안의 `←` 버튼 동작 — **뒤로가기는 `push` 가 아니다**(피드백 2-5).
 *
 * ── 무엇이 틀렸었나 ─────────────────────────────────────────────────────────
 * 장보기 화면의 `←` 가 `router.push(복귀경로)` 였다. 그러면 히스토리가
 * `[레시피, 장보기, 레시피]` 로 **쌓인다**. 그 상태에서 기기 뒤로가기를 누르면 장보기로
 * 돌아가고, 거기서 또 `←` 를 누르면 레시피가 다시 쌓인다 — 사용자가 보고한
 * **"두 화면을 도는"** 증상이 정확히 이것이다. 나가려면 앱을 닫는 수밖에 없다.
 *
 * ── 처방 ────────────────────────────────────────────────────────────────────
 * 화면 안의 `←` 는 **히스토리를 하나 되감는다**(`router.back()`). 되감을 것이 없을 때만
 * (딥링크·앱 콜드스타트·새 탭) 대체 경로로 이동한다. `RecipeDetailScreen`·`HistoryScreen`
 * 이 이미 이 패턴을 쓰고 있어 구현이 세 곳에 복사돼 있었다 — 여기 한 곳으로 모은다.
 *
 * `window.history.length` 는 **이 탭의 전체 방문 수**라 이전 사이트까지 센다. 완벽한
 * 판정은 브라우저가 주지 않으므로(같은 출처인지 알 수 없다) 이 근사치를 쓴다 —
 * 코드베이스가 이미 두 곳에서 쓰고 있는 기준이고, 틀렸을 때의 결과가 "한 화면 더 뒤로"
 * 정도라 도는 것보다 낫다.
 */
export interface BackCapableRouter {
  back: () => void
  push: (href: string) => void
}

export function goBackOr(router: BackCapableRouter, fallback: string): void {
  if (typeof window !== 'undefined' && window.history.length > 1) {
    router.back()
    return
  }
  router.push(fallback)
}
