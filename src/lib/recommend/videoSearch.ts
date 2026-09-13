/**
 * 영상 찾기 — 레시피 검색 결과가 없을 때 후보 영상을 뽑는다(설계안 §7-4 "영상 찾기").
 *
 * **고른 뒤에는 기존 URL 인제스트로 넘어간다**(`POST /api/recipes/ingest`) — 여기서 새
 * 파이프라인을 만들지 않는다. 이 모듈이 하는 일은 "후보 5개를 보여 주는 것"까지다.
 *
 * yt-dlp 호출은 **반드시 `lib/ingest/ytdlp.ts` 를 경유한다**(CLAUDE.md 금기: 라우트에서
 * spawn 금지). 인자 조립·`-J` 금지·출력 잘림 검사가 전부 거기 있다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { VideoSearchDto } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { IngestError } from '@/lib/ingest/errors'
import { normalizeSearchKeyword, searchVideos } from '@/lib/ingest/ytdlp'
import { RecommendError } from '@/lib/recommend/http'

/**
 * 검색어로 후보를 찾는다. 결과가 없으면 **빈 목록**이다(오류가 아니다 — 화면은
 * "검색 결과가 없습니다"를 보여주면 된다).
 *
 * `IngestError` 를 그대로 흘려보내지 않는 이유: 그 클래스는 인제스트 잡의 실패 표현이라
 * 라우트가 상태 코드를 정할 근거가 없다. 여기서 `kind` 를 상태 코드로 옮긴다.
 */
export async function searchRecipeVideos(rawKeyword: unknown): Promise<VideoSearchDto> {
  const keyword = normalizeSearchKeyword(rawKeyword)
  if (keyword === '') throw new InvalidInputError('검색어를 입력하세요')

  try {
    return { results: await searchVideos(keyword) }
  } catch (e) {
    if (e instanceof IngestError) {
      console.error('[recommend/videoSearch] yt-dlp 검색 실패', e)
      throw new RecommendError(statusForKind(e.kind), e.userMessage, e.message)
    }
    throw e
  }
}

function statusForKind(kind: IngestError['kind']): number {
  if (kind === 'invalid-url') return 400
  if (kind === 'timeout') return 504
  if (kind === 'tool-missing' || kind === 'no-space') return 500
  return 502
}
