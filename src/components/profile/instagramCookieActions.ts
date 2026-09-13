/**
 * Instagram 쿠키 API.
 *
 * **응답에는 내용이 절대 실리지 않는다**(계약) — 있는지·유효한지·언제 확인했는지뿐이다.
 * 그래서 화면도 내용을 들고 있지 않는다: 파일을 읽어 바로 보내고 버린다.
 *
 * ⚠️ 업로드 본문 모양(`{ content }` JSON)은 **계약에 없어 화면이 정한 것**이다.
 * 나머지 API 가 전부 `{success,data,message}` JSON 봉투라 multipart 대신 JSON 을 골랐다.
 * 서버 구현이 multipart 를 쓴다면 **이 파일 한 곳만** 고치면 된다 → Leader 확인 필요.
 */
import { apiDelete, apiGet, apiPost } from '@/components/common/api'
import type { InstagramCookieDto, InstagramCookieMutationDto } from '@/types/api'

const PATH = '/api/settings/instagram-cookie'

/** 쿠키 파일은 수십 KB 다. 이보다 크면 엉뚱한 파일을 고른 것이라 왕복하지 않고 막는다. */
export const MAX_COOKIE_BYTES = 256 * 1024

function unwrap(payload: InstagramCookieMutationDto | InstagramCookieDto): InstagramCookieDto {
  if (payload && typeof payload === 'object' && 'cookie' in payload) {
    return (payload as InstagramCookieMutationDto).cookie
  }
  return payload as InstagramCookieDto
}

type Envelope = InstagramCookieMutationDto | InstagramCookieDto

export const fetchInstagramCookie = async (): Promise<InstagramCookieDto> =>
  unwrap(await apiGet<Envelope>(PATH))

export const uploadInstagramCookie = async (content: string): Promise<InstagramCookieDto> =>
  unwrap(await apiPost<Envelope>(PATH, { content }))

export const deleteInstagramCookie = async (): Promise<InstagramCookieDto> =>
  unwrap(await apiDelete<Envelope>(PATH))
