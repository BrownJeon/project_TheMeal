/**
 * **서버가 대신 보내는 HTTP 요청의 공통 관문**(SSRF).
 *
 * 이 파일이 따로 있는 이유: 블로그 본문(`webpage.ts`)과 플랫폼 대표이미지(`remoteThumb.ts`)가
 * 둘 다 "사용자가 준 주소로 서버가 요청을 보낸다"는 같은 위험을 진다. 같은 방어를 두 벌
 * 쓰면 언젠가 한쪽만 고쳐지고, **그 한쪽이 곧 내부망 스캐너가 된다.** 그래서 한 곳에 둔다.
 *
 * 방어의 핵심은 **리다이렉트를 자동으로 따라가지 않는 것**이다(`redirect:'manual'`).
 * `parseIngestUrl` 이 입구에서 리터럴 사설 IP 를 막아도, `https://공인.example/r` 이
 * `302` 로 `http://192.168.219.154:3306/` 을 가리키면 fetch 는 그대로 따라간다. 그래서
 * 홉마다 우리가 다시 검증한다.
 *
 * ⚠️ **TOCTOU 는 남는다** — 우리가 확인한 뒤 DNS 응답이 바뀌면(rebinding) 우회된다.
 * 완전히 막으려면 해석한 IP 로 직접 연결하고 Host 헤더를 고정해야 하는데, `fetch` 로는
 * 할 수 없다. 이 검사는 **장벽을 올리는 것**이지 없애는 것이 아니다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { IngestError } from '@/lib/ingest/errors'
import { assertHostResolvesPublic, parseIngestUrl } from '@/lib/ingest/urlGuard'

export const FETCH_TIMEOUT_MS = 15_000
export const MAX_REDIRECTS = 3

/** 브라우저를 흉내 낸다 — UA 없이 보내면 막는 블로그가 많다. */
export const BOT_USER_AGENT = 'Mozilla/5.0 (compatible; TheMealBot/1.0; +https://meal.example.invalid)'

export interface GuardedFetchOptions {
  /** `accept` 헤더. 받고 싶은 것을 분명히 적는다(HTML 인지 이미지인지). */
  accept: string
  timeoutMs?: number
  maxRedirects?: number
}

/**
 * 리다이렉트를 **직접** 따라간다. 홉마다 `parseIngestUrl` + `assertHostResolvesPublic` 을
 * 다시 태워 사설망으로 끌려가지 않게 한다.
 *
 * 응답 본문은 **읽지 않고** 그대로 돌려준다 — 크기 상한은 호출부마다 달라서(HTML 2MB,
 * 이미지 8MB) 여기서 정하지 않는다.
 */
export async function fetchFollowingGuarded(startUrl: URL, opts: GuardedFetchOptions): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS
  const maxRedirects = opts.maxRedirects ?? MAX_REDIRECTS
  let current = startUrl

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': BOT_USER_AGENT, accept: opts.accept },
    })
    if (res.status < 300 || res.status >= 400) return res

    const location = res.headers.get('location')
    if (!location) return res
    // 다음 홉으로 가기 전에 **이번 응답 본문을 버린다** — 리다이렉트 응답에도 본문이
    // 달려 올 수 있고, 안 버리면 소켓이 그대로 남는다.
    void res.body?.cancel().catch(() => {})

    let next: URL
    try {
      next = new URL(location, current)
    } catch {
      throw new IngestError(`잘못된 리다이렉트 대상: ${location}`, '페이지를 읽지 못했습니다.', 'not-found')
    }
    // 여기가 SSRF 방어의 핵심이다 — 홉마다 같은 검증을 다시 태운다.
    current = parseIngestUrl(next.toString())
    // 리터럴 검사만으로는 이름이 사설 주소로 해석되는 경우를 못 잡는다.
    await assertHostResolvesPublic(current.hostname)
  }

  throw new IngestError(
    `리다이렉트가 ${maxRedirects}회를 넘었습니다: ${startUrl.toString()}`,
    '주소가 너무 여러 번 이동합니다. 최종 주소를 직접 넣어 주세요.',
    'not-found',
  )
}

/**
 * 응답 본문을 **상한까지만** 읽는다.
 *
 * `res.arrayBuffer()` 를 먼저 부르면 200MB 짜리 응답을 통째로 메모리에 올린 뒤에야 상한을
 * 알게 된다. 그래서 스트림으로 받으며 센다.
 *
 * `onOverflow` 로 넘쳤을 때의 처리를 고른다:
 *  - `'truncate'`(HTML) — 앞부분만 쓴다. 잘린 태그가 있어도 텍스트 추출은 성립한다.
 *  - `'reject'`(이미지) — `null` 을 돌려준다. **잘린 이미지는 깨진 이미지**라 쓸 수 없다.
 */
export async function readBodyCapped(
  res: Response,
  maxBytes: number,
  onOverflow: 'truncate' | 'reject' = 'truncate',
): Promise<Buffer | null> {
  const body = res.body
  if (!body) return Buffer.alloc(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let overflowed = false

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        overflowed = true
        if (onOverflow === 'reject') break
        chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))))
        break
      }
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }

  if (overflowed && onOverflow === 'reject') return null
  return Buffer.concat(chunks)
}
