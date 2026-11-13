/**
 * URL 인제스트 API 호출 — 등록 시트·목록 배너가 **같은 함수**를 쓴다.
 *
 * 두 곳이 각자 `fetch('/api/recipes/ingest')` 를 적으면 배너와 시트가 서로 다른 잡을
 * 보여주는 상태가 된다(Phase 2 의 홈 레일↔목록과 같은 실패).
 */
import { apiDelete, apiGet, apiPost } from '@/components/common/api'
import type {
  IngestJobDto,
  IngestJobMutationDto,
  IngestListDto,
  IngestStartInput,
  VideoSearchDto,
  VideoSearchInput,
} from '@/types/api'

/**
 * 계약은 `{ job }` 봉투다. 옛 bare 응답도 받아 넘기는 것은 **의도된 관용** —
 * 배포 중 새 화면이 옛 서버를 만나는 순간에 진행 화면이 통째로 죽는 것보다 낫다
 * (`recipeActions.unwrapRecipe` 와 같은 판단).
 */
function unwrapJob(payload: IngestJobMutationDto | IngestJobDto): IngestJobDto {
  if (payload && typeof payload === 'object' && 'job' in payload) {
    return (payload as IngestJobMutationDto).job
  }
  return payload as IngestJobDto
}

type JobEnvelope = IngestJobMutationDto | IngestJobDto

/**
 * 잡 시작. **사용자당 동시 1건**이라 이미 도는 잡이 있으면 서버가 그 잡을 그대로
 * 돌려준다(멱등) — 화면은 새 잡인지 기존 잡인지 구분하지 않고 받은 것을 따라간다.
 */
export const startIngest = async (url: string): Promise<IngestJobDto> =>
  unwrapJob(await apiPost<JobEnvelope>('/api/recipes/ingest', { url } satisfies IngestStartInput))

export const fetchIngestJob = async (id: string): Promise<IngestJobDto> =>
  unwrapJob(await apiGet<JobEnvelope>(`/api/recipes/ingest/${encodeURIComponent(id)}`))

/**
 * 취소(task-021 수정 5). 서버 `DELETE` 는 **이미 멱등**이고 소유자 검사(남의 잡은 404)도
 * 끝나 있다 — 화면이 부르지 않는 것이 문제였다.
 *
 * ── 🔴 **돌려주는 값이 없다**(QA-L1) ─────────────────────────────────────────
 * 라우트의 `message` 가 **고정 문구**라서 **이미 끝난 잡에 취소를 걸어도**
 * `200 + "분석을 취소했습니다"` 가 온다(상태는 그대로 `DONE`). 그 응답을 화면 상태로 쓰면
 * **끝난 분석을 취소했다고 사용자에게 거짓말한다.** 그래서 여기서 응답을 **버리고**,
 * 진실은 항상 **다시 읽은 GET**(`fetchIngestJob`)에서 가져온다. 타입으로 막아 두는 이유가
 * 이것이다 — 반환값이 없으면 누구도 그 거짓 응답을 쓸 수 없다.
 *
 * 응답을 받지 못해 던져도 **서버는 취소에 성공했을 수 있다**. 그래서 호출부는 성공·실패
 * 양쪽에서 다시 읽고(`IngestPanel` 의 `finally { reload() }`), 다시 눌러도 안전하다(멱등).
 */
export const cancelIngest = async (id: string): Promise<void> => {
  await apiDelete<JobEnvelope>(`/api/recipes/ingest/${encodeURIComponent(id)}`)
}

/** 진행 중인 잡 목록 — 화면을 떠났다 돌아왔을 때 배너를 되살리는 용도. */
export const fetchActiveIngests = () => apiGet<IngestListDto>('/api/recipes/ingest')

/**
 * 영상 찾기(Phase 5, §7-2) — 검색 결과가 없을 때 유튜브 후보 5개를 받아 온다.
 *
 * **여기 두는 이유**: 고른 후보는 곧바로 `startIngest()` 로 넘어간다. 검색과 인제스트가
 * 한 흐름이라 호출이 다른 파일로 갈라지면 "찾았는데 어디로 넘기는지" 를 두 곳에서 봐야 한다.
 *
 * 인제스트와 달리 **동기 호출**이다(잡이 아니다). 실측 2초지만 네트워크에 따라 더 걸릴 수
 * 있어 호출부가 로딩 상태를 갖는다. 결과 0건은 **예외가 아니라 빈 배열**이다.
 */
export const searchRecipeVideos = (keyword: string, signal?: AbortSignal) =>
  apiPost<VideoSearchDto>('/api/recipes/video-search', { keyword } satisfies VideoSearchInput, {
    signal,
  })
