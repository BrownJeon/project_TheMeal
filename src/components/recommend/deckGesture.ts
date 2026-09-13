/**
 * 스와이프 덱 제스처 판정 — **DOM 없이 테스트할 수 있게** 순수 함수로 뺀다
 * (task-010 완료 기준 3, 가이드 §4-5).
 *
 * 임계값은 설계안 §7-4-5 가 확정한 값이고 이식 원본(`bjj-trainning` 의
 * `SwipeCardDeck.jsx` 87·95·104행)·데모(1657행)와 같다. **바꾸지 마라.**
 *
 * ── 두 가지가 직관과 다르다 ─────────────────────────────────────────────────
 * ① 탭 판정은 **맨해튼 거리**(`|dx|+|dy|`)다. 유클리드가 아니다.
 * ② 판정 순서는 **탭 → 위 → 좌우**다. 대각선으로 밀면 "선택"이 이긴다 — 뒤에 되돌릴 수
 *    있는 확인 시트가 있어서 위쪽이 이기는 편이 안전하다.
 */
export type DeckGesture = 'tap' | 'pick' | 'next' | 'prev' | 'none'

/** 이 합보다 적게 움직였으면 탭이다(**미만**). */
export const TAP_MAX_DISTANCE = 10
/** 이보다 더 위로 밀면 선택(**미만**, dy 는 음수). */
export const PICK_DY = -80
/** 가로로 이 값을 **넘어야** 카드가 넘어간다(같으면 제자리). */
export const SWIPE_DX = 60

/**
 * `dx`·`dy` 는 pointerdown 지점에서의 **총 이동량**이다.
 *
 * - `tap`  카드 상세 시트(S9-1)
 * - `pick` 등록 확인 시트(S9-2) — **바로 등록하지 않는다**
 * - `next` 다음 카드 (**왼쪽으로 미는 것이 다음**이다)
 * - `prev` 이전 카드
 * - `none` 어느 임계값도 못 넘음 → 카드를 제자리로 되돌린다
 */
export function classifyGesture(dx: number, dy: number): DeckGesture {
  if (Math.abs(dx) + Math.abs(dy) < TAP_MAX_DISTANCE) return 'tap'
  if (dy < PICK_DY) return 'pick'
  if (Math.abs(dx) > SWIPE_DX) return dx < 0 ? 'next' : 'prev'
  return 'none'
}

/**
 * 키보드 대체 경로 (가이드 §4-6).
 *
 * ⚠️ **화살표 방향은 스와이프 방향의 반대다.** 스와이프는 "카드를 왼쪽으로 민다 = 다음"
 * 이지만 키보드의 `→` 는 "앞으로 간다 = 다음"이 캐러셀의 보편 규약이다. 손가락과 키보드가
 * 각자 자연스러운 쪽을 따른다.
 */
export function classifyKey(key: string): DeckGesture {
  switch (key) {
    case 'Enter':
    case ' ':
    case 'Spacebar':
      return 'tap'
    case 'ArrowUp':
      return 'pick'
    case 'ArrowRight':
      return 'next'
    case 'ArrowLeft':
      return 'prev'
    default:
      return 'none'
  }
}
