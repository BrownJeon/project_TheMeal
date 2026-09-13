/**
 * 인제스트 대상 URL 검증 — 사용자가 붙여넣은 주소가 파이프라인으로 들어가는 **유일한 문**.
 *
 * 막는 것 셋:
 * 1. **형식**. `http(s)` 만. `file:`·`data:`·`javascript:` 는 yt-dlp 가 실제로 해석할 수
 *    있는 스킴이 있어(로컬 파일 경로 등) 애초에 통과시키지 않는다.
 * 2. **사설망(SSRF)**. yt-dlp 와 블로그 HTML fetch 는 **서버가 대신 요청을 보낸다.**
 *    `http://192.168.219.154:3306` 같은 주소를 넣으면 내부망을 스캔하는 도구가 된다.
 *    DNS 이름 뒤에 숨은 사설 IP 까지는 못 막지만(이름 해석은 도구가 한다), 리터럴 IP 와
 *    루프백 이름은 여기서 끊는다. **완전한 차단이 아니라 비용 대비 가장 큰 한 겹**이다.
 * 3. **길이**. 2,000자를 넘는 주소는 정상 경로가 아니다.
 *
 * 순수 함수만 둔다 — 라우트·러너·테스트가 모두 같은 판정을 쓴다.
 */
import { lookup } from 'node:dns/promises'

import { InvalidInputError } from '@/lib/dates'
import { IngestError } from '@/lib/ingest/errors'

export const INGEST_URL_MAX = 2_000

/**
 * yt-dlp 로 다뤄야 하는 호스트. 여기 걸리면 **HTML 폴백을 쓰지 않는다** —
 * 인스타 로그인 페이지 HTML 을 레시피로 분석하면 "로그인하세요"가 조리법이 된다.
 */
const VIDEO_HOSTS: readonly { pattern: RegExp; platform: string }[] = [
  { pattern: /(^|\.)instagram\.com$/i, platform: 'Instagram' },
  { pattern: /(^|\.)youtube\.com$/i, platform: 'YouTube' },
  { pattern: /(^|\.)youtu\.be$/i, platform: 'YouTube' },
  { pattern: /(^|\.)tiktok\.com$/i, platform: 'TikTok' },
  { pattern: /(^|\.)facebook\.com$/i, platform: 'Facebook' },
  { pattern: /(^|\.)fb\.watch$/i, platform: 'Facebook' },
  { pattern: /(^|\.)twitter\.com$/i, platform: 'X' },
  { pattern: /(^|\.)x\.com$/i, platform: 'X' },
]

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

/**
 * IPv6 리터럴을 **8개 16비트 그룹으로 펼친다**. 못 읽으면 `null`.
 *
 * **문자열 패턴 매칭으로는 못 막는다.** `new URL()` 이 리터럴을 정규화하기 때문이다 —
 * `http://[::ffff:169.254.169.254]/` 의 `hostname` 은 **`[::ffff:a9fe:a9fe]`** 로 바뀌어
 * 나온다(2026-09-12 실측). 점 표기만 찾던 예전 구현은 이걸 놓쳐 NAS(`192.168.219.154`)와
 * 클라우드 메타데이터(`169.254.169.254`)가 **난독화 없이 그대로 통과**했다(REV-004 Critical).
 * 그래서 표기를 보지 말고 **값을 펼쳐서** 판정한다.
 */
function expandIpv6(host: string): number[] | null {
  let rest = host

  // 끝이 점 표기 IPv4 면(`::ffff:1.2.3.4`) **16진 두 그룹 문자열로 바꿔** 이어 붙인다.
  // 앞부분에서 콜론을 떼면 `::` 표시가 깨져( `64:ff9b::` → `64:ff9b:` ) 축약 복원이
  // 통째로 틀어진다 — 실제로 `64:ff9b::8.8.8.8` 이 그렇게 오판됐다.
  const dotted = rest.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/)
  if (dotted) {
    const octets = dotted[2].split('.').map(Number)
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null
    const hi = ((octets[0] << 8) | octets[1]).toString(16).padStart(4, '0')
    const lo = ((octets[2] << 8) | octets[3]).toString(16).padStart(4, '0')
    rest = `${dotted[1]}${hi}:${lo}`
  }

  const halves = rest.split('::')
  if (halves.length > 2) return null
  const toGroups = (part: string): number[] | null => {
    if (part === '') return []
    const out: number[] = []
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null
      out.push(parseInt(g, 16))
    }
    return out
  }

  const head = toGroups(halves[0])
  const tail = halves.length === 2 ? toGroups(halves[1]) : []
  if (head === null || tail === null) return null

  if (halves.length === 1) return head.length === 8 ? head : null
  const fill = 8 - head.length - tail.length
  // `::` 는 **한 그룹 이상**을 줄인 표기다. 0 개를 채우는 `1:2:3:4:5:6:7::8` 같은 것은
  // 규격상 올바르지 않으므로 판독 불가로 둔다(= 막는다).
  if (fill < 1) return null
  return [...head, ...Array(fill).fill(0), ...tail]
}

/** 펼친 IPv6 의 마지막 두 그룹을 점 표기 IPv4 로 되돌린다. */
function embeddedIpv4(g: number[]): string {
  return `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`
}

/** 리터럴 IPv4/IPv6 가 사설·루프백·링크로컬 대역인가. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home')) return true

  // IPv6
  if (host.includes(':')) {
    const g = expandIpv6(host)
    // 펼치지 못하는 IPv6 리터럴은 **막는다**. 읽을 수 없는 주소를 "공인일 것"이라고
    // 낙관하면, 파서가 우리보다 관대한 표기가 하나만 있어도 그게 곧 구멍이 된다.
    if (g === null) return true

    if (g.every((x) => x === 0)) return true // :: 미지정
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true // ::1 루프백
    if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 링크로컬
    if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 유니크 로컬

    // IPv4 를 품은 표기들은 **품은 주소로** 다시 판정한다.
    const zeroHead6 = g.slice(0, 5).every((x) => x === 0)
    if (zeroHead6 && g[5] === 0xffff) return isPrivateHost(embeddedIpv4(g)) // ::ffff:a.b.c.d
    if (zeroHead6 && g[5] === 0 && !(g[6] === 0 && g[7] <= 1)) return isPrivateHost(embeddedIpv4(g)) // ::a.b.c.d (구식)
    if (g[0] === 0x0064 && g[1] === 0xff9b) return isPrivateHost(embeddedIpv4(g)) // 64:ff9b::/96 NAT64
    if (g[0] === 0x2002) return isPrivateHost(`${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`) // 2002::/16 6to4
    return false
  }

  const m = host.match(IPV4)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a >= 224) return true // 멀티캐스트·예약
  return false
}

/**
 * 공백·제어문자 검사. 정규식 리터럴에 제어문자를 박지 않는 이유: 소스에 눈에 안 보이는
 * 바이트가 들어가면 diff·리뷰에서 사라진다. 코드포인트로 비교한다.
 */
export function hasWhitespaceOrControl(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * 사용자 입력 → 검증된 `URL`. 실패는 전부 `InvalidInputError`(라우트가 400 으로 바꾼다).
 *
 * 정규화는 **하지 않는다** — 추적 파라미터를 지우는 식으로 손대면 yt-dlp 가 못 여는
 * 주소가 되는 플랫폼이 있다(인스타 `?img_index=`). 받은 그대로 넘긴다.
 */
export function parseIngestUrl(raw: unknown): URL {
  if (typeof raw !== 'string') throw new InvalidInputError('url 은 문자열이어야 합니다')
  const trimmed = raw.trim()
  if (trimmed.length === 0) throw new InvalidInputError('주소를 입력하세요')
  if (trimmed.length > INGEST_URL_MAX) {
    throw new InvalidInputError(`주소가 너무 깁니다(${INGEST_URL_MAX}자 이하)`)
  }
  if (hasWhitespaceOrControl(trimmed)) {
    throw new InvalidInputError('주소에 공백이나 제어문자가 들어 있습니다')
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new InvalidInputError('주소 형식이 올바르지 않습니다 — http로 시작하는 링크를 넣어 주세요')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidInputError('http 또는 https 주소만 등록할 수 있습니다')
  }
  if (url.username !== '' || url.password !== '') {
    // `http://user:pass@host` 는 사용자가 의도한 레시피 링크가 아니다.
    throw new InvalidInputError('주소에 로그인 정보를 넣을 수 없습니다')
  }
  if (isPrivateHost(url.hostname)) {
    throw new InvalidInputError('내부망 주소는 등록할 수 없습니다')
  }
  return url
}

/** 알려진 영상 플랫폼이면 표시 이름, 아니면 `null`. `Recipe.platform` 에 그대로 들어간다. */
export function platformOf(url: URL): string | null {
  const hit = VIDEO_HOSTS.find((h) => h.pattern.test(url.hostname))
  return hit ? hit.platform : null
}

/** 영상 플랫폼인가 — `false` 면 yt-dlp 실패 시 HTML 본문 폴백을 시도한다(§7-1(1)). */
export function isVideoPlatform(url: URL): boolean {
  return platformOf(url) !== null
}

export function isInstagram(url: URL): boolean {
  return /(^|\.)instagram\.com$/i.test(url.hostname)
}

/** 호스트 이름을 화면용 출처 문구로. 영상 플랫폼이 아니면 도메인을 그대로 쓴다. */
export function displaySource(url: URL): string {
  return platformOf(url) ?? url.hostname.replace(/^www\./i, '')
}

/**
 * 호스트 이름을 **실제로 해석해서** 사설 대역을 가리키는지 본다.
 *
 * `isPrivateHost` 는 URL 에 **리터럴 IP 가 적힌 경우**만 막는다. `http://evil.example/`
 * 가 `192.168.219.154`(NAS)로 해석되면 문자열 검사로는 아무것도 못 잡는다. yt-dlp 는
 * 리다이렉트를 내부에서 따라가므로 홉마다 우리 검증을 끼워 넣을 수도 없다(`webpage.ts`
 * 의 `fetchFollowing` 과 달리). 그래서 **이름 → 주소** 단계에서 한 번 막는다.
 *
 * ⚠️ **완전한 방어가 아니다(TOCTOU).** 확인한 뒤 도구가 다시 해석할 때 DNS 응답이
 * 바뀌면(DNS rebinding) 우회된다. 완전히 막으려면 해석한 IP 로 직접 연결하고 호스트
 * 헤더를 고정해야 하는데, yt-dlp 를 쓰는 한 그럴 수 없다. 이 검사는 **장벽을 올리는
 * 것**이지 없애는 것이 아니며, 그래서 리터럴 검사(`isPrivateHost`)를 대체하지 않고
 * 함께 쓴다.
 */
export async function assertHostResolvesPublic(hostname: string): Promise<void> {
  const host = hostname.trim().replace(/^\[|\]$/g, '')
  // 리터럴 IP 는 이미 `isPrivateHost` 가 봤다. 해석할 것이 없다.
  if (host.includes(':') || IPV4.test(host)) return

  let addrs: { address: string }[]
  try {
    addrs = await lookup(host, { all: true, verbatim: true })
  } catch {
    // 해석 실패는 SSRF 가 아니라 그냥 없는 주소다 — 도구가 같은 실패를 더 좋은 메시지로
    // 알려 주므로 여기서 막지 않는다.
    return
  }
  const bad = addrs.find((a) => isPrivateHost(a.address))
  if (bad) {
    throw new IngestError(
      `호스트 ${host} 가 사설 주소 ${bad.address} 로 해석됩니다`,
      '내부망 주소는 등록할 수 없습니다',
      'invalid-url',
    )
  }
}
