/**
 * 조리 단계 ↔ 영상 구간 대응 (설계안 §7-1(1), 2026-09-12 실사용 피드백 1-5).
 *
 * 예전에는 단계 옆의 `▶ mm:ss` 배지만 눌렸다. 사용자가 누르려 한 것은 **단계 문구 자체**라
 * 배지를 못 찾으면 "안 눌리는 화면"이 된다. 그래서 문구 전체를 버튼으로 만들었고, 그때
 * **어떤 단계가 눌리는지**와 **지금 어느 단계가 재생 중인지**를 정하는 규칙이 필요해졌다.
 *
 * 참고: `bjj-trainning` 의 영상 목차(`StudyVideoDetailPage.resolveActiveChapterId`)도
 * 같은 구조다 — 재생 지점(초)을 구간 목록에 대조해 하이라이트를 따라가게 한다. 다만
 * bjj 는 챕터에 `start_sec`·`end_sec` 가 다 있고, 여기는 **시작 지점(`atSec`)만** 있다.
 * 그래서 구간의 끝은 "다음 단계의 시작"으로 본다.
 *
 * 순수 함수만 둔다 — 재생기 조작(seek·play)은 화면이 한다.
 */
import type { RecipeStepDto } from '@/types/api'

/**
 * 단계의 유효한 구간 시작(초). 음수·NaN·`null` 은 전부 **구간 없음**이다.
 * 서버가 0 을 주면 그건 "영상 맨 앞"이라는 뜻이라 유효한 값이다.
 */
export function stepAtSec(step: Pick<RecipeStepDto, 'atSec'>): number | null {
  const v = step.atSec
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

/**
 * 이 단계를 눌러 이동할 수 있는가.
 *
 * **영상이 없으면 구간이 있어도 누를 수 없다** — 웹페이지 등록 레시피는 본문에서 뽑은
 * 시간 표기가 들어올 수 있는데, 누를 수 있게 해 두면 눌러도 아무 일이 없어 고장으로 보인다.
 */
export function canSeekStep(step: Pick<RecipeStepDto, 'atSec'>, hasVideo: boolean): boolean {
  return hasVideo && stepAtSec(step) !== null
}

/**
 * 지금 재생 중인 지점이 속한 단계의 **배열 인덱스**. 없으면 `-1`.
 *
 * 규칙: `atSec` 이 있는 단계 중 **재생 지점을 넘지 않는 가장 늦은 것**. 첫 구간보다 앞을
 * 재생 중이면 `-1`(도입부라 아직 어떤 단계도 아니다) — 이때 1단계를 칠하면 "1단계를
 * 하는 중"이라고 거짓말을 하게 된다.
 *
 * `order` 로 정렬돼 있지 않아도 시간만 보고 고르므로 결과가 같다.
 */
export function activeStepIndex(
  steps: readonly Pick<RecipeStepDto, 'atSec'>[],
  currentSec: number | null,
): number {
  if (typeof currentSec !== 'number' || !Number.isFinite(currentSec)) return -1
  let best = -1
  let bestAt = -1
  steps.forEach((s, i) => {
    const at = stepAtSec(s)
    if (at === null || at > currentSec) return
    // 같은 초에 두 단계가 걸려 있으면 **뒤엣것**을 고른다 — 영상이 그 지점을 지나면서
    // 다음 단계로 넘어간 것으로 읽는 편이 자연스럽다.
    if (at >= bestAt) {
      best = i
      bestAt = at
    }
  })
  return best
}
