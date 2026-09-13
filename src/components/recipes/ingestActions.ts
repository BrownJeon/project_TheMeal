/**
 * URL 인제스트 API 호출 — 등록 시트·목록 배너가 **같은 함수**를 쓴다.
 *
 * 두 곳이 각자 `fetch('/api/recipes/ingest')` 를 적으면 배너와 시트가 서로 다른 잡을
 * 보여주는 상태가 된다(Phase 2 의 홈 레일↔목록과 같은 실패).
 */
import { apiGet, apiPost } from '@/components/common/api'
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
