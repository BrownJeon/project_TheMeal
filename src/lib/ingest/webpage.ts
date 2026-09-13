/**
 * 일반 웹페이지(블로그) 폴백 — yt-dlp 로 못 여는 주소는 HTML 본문을 읽어 텍스트 LLM 에
 * 넘긴다(설계안 §7-1(1) "웹페이지 URL(블로그 등)"). 영상은 없다.
 *
 * ── 서버가 대신 요청을 보내는 경로다(SSRF) ────────────────────────────────────
 * 리다이렉트를 홉마다 다시 검증하는 실제 코드는 `safeFetch.ts` 에 있다 — 대표이미지
 * 내려받기와 **같은 방어를 두 벌 쓰지 않기 위해서**다.
 *
 * 그리고 **본문을 통째로 신뢰하지 않는다** — 여기서 나온 텍스트는 `recipeFromText` 의
 * 봉인 블록 안으로 들어간다(프롬프트 인젝션).
 *
 * ── 2026-09-12 실사용 피드백 1-9 로 세 가지가 바뀌었다 ────────────────────────
 * 1. **본문 컨테이너를 먼저 찾는다**(`pickMainContainer`). 예전에는 문서 전체를 텍스트로
 *    바꿔 넘겼고, 그래서 **본문 한가운데 섞인 광고·배너·공유 버튼 문구가 그대로 LLM 에
 *    갔다.** 광고는 거의 언제나 에디터 본문 컨테이너 **밖**에 있으므로, 안쪽만 떼면
 *    지우는 규칙을 늘리지 않고도 대부분이 사라진다.
 * 2. **iframe 본문 폴백.** 네이버 블로그는 껍데기 프레임셋 하나(2.8KB)만 주고 본문은
 *    `<iframe id="mainFrame" src="/PostView.naver?...">` 안에 있다(2026-09-12 실측).
 *    예전 방식으로는 본문을 **한 글자도** 못 읽었다. 같은 호스트의 프레임이면 한 번 더 들어간다.
 * 3. **너무 짧으면 실패시킨다**(200자). 껍데기만 분석해 엉뚱한 레시피를 만드는 것보다 낫다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { IngestError } from '@/lib/ingest/errors'
import { fetchFollowingGuarded, readBodyCapped, FETCH_TIMEOUT_MS, MAX_REDIRECTS } from '@/lib/ingest/safeFetch'
import { assertHostResolvesPublic, parseIngestUrl } from '@/lib/ingest/urlGuard'

export { FETCH_TIMEOUT_MS, MAX_REDIRECTS }
export const MAX_HTML_BYTES = 2 * 1024 * 1024

/**
 * 이보다 짧으면 **본문을 못 읽은 것으로 본다**(피드백 1-9).
 *
 * 예전 값은 100자였다. 네이버 껍데기 프레임셋조차 태그를 걷어내면 100자를 넘기고, 로그인
 * 안내 페이지도 마찬가지다 — 그 상태로 분석에 넘기면 "로그인하세요"가 조리법이 된다.
 * 레시피 글이 200자 미만인 경우는 사실상 없다.
 */
export const MIN_ARTICLE_CHARS = 200

/** 브라우저를 흉내 낸 accept — HTML 을 받겠다고 분명히 말한다. */
const ACCEPT_HTML = 'text/html,application/xhtml+xml,text/plain;q=0.9'

export interface Article {
  title: string | null
  text: string
  /**
   * `og:image` 등 페이지가 스스로 내건 대표이미지 URL(있으면).
   *
   * **외부 URL 이며 아직 검증되지 않았다** — 쓰는 쪽이 `remoteThumb` 를 거쳐야 한다.
   * 블로그 레시피는 영상이 없어 지금까지 사진이 아예 없었다.
   */
  imageUrl: string | null
}

function isHtmlLike(contentType: string | null): boolean {
  if (contentType === null) return true // 안 알려주면 시도해 본다
  return /text\/html|application\/xhtml|text\/plain/i.test(contentType)
}

/**
 * 리다이렉트만 따라가 **최종 주소**를 돌려준다(본문은 읽지 않는다).
 *
 * **왜 필요한가**: yt-dlp 는 리다이렉트를 자기 안에서 따라가므로 홉마다 우리 검증을
 * 끼워 넣을 수 없다. `https://공인.example/r` → `302` → `http://192.168.219.154:3306/`
 * 이면 우리가 넘긴 주소는 공인인데 **실제로 열리는 것은 NAS** 다(REV-004/005 High-1).
 * 그래서 넘기기 전에 우리가 먼저 끝까지 따라가 보고, **검증을 통과한 최종 주소**를
 * yt-dlp 에 준다.
 *
 * 알려진 영상 플랫폼에는 쓰지 않는다 — 이들이 사설망으로 보낼 일이 없고, 요청 한 번이
 * 더 붙으면 rate limit 만 축낸다.
 *
 * ⚠️ 여기서도 TOCTOU 는 남는다(우리가 본 뒤 yt-dlp 가 다시 열 때 응답이 바뀔 수 있다).
 * 이 검사는 장벽을 올리는 것이지 없애는 것이 아니다.
 */
export async function resolveRedirects(startUrl: URL): Promise<URL> {
  let current = startUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response
    try {
      res = await fetch(current, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; TheMealBot/1.0; +https://meal.example.invalid)' },
      })
    } catch {
      // 못 열어 봤으면 **원래 주소 그대로** 돌려준다. 여기서 막으면 HEAD 를 거부하는
      // 사이트가 통째로 등록 불가가 된다 — 실제 실패는 yt-dlp 가 더 정확히 말해 준다.
      return current
    }
    void res.body?.cancel().catch(() => {})
    if (res.status < 300 || res.status >= 400) return current

    const location = res.headers.get('location')
    if (!location) return current
    let next: URL
    try {
      next = new URL(location, current)
    } catch {
      throw new IngestError(`잘못된 리다이렉트 대상: ${location}`, '페이지를 읽지 못했습니다.', 'not-found')
    }
    current = parseIngestUrl(next.toString())
    await assertHostResolvesPublic(current.hostname)
  }
  throw new IngestError(
    `리다이렉트가 ${MAX_REDIRECTS}회를 넘었습니다: ${startUrl.toString()}`,
    '주소가 너무 여러 번 이동합니다. 최종 주소를 직접 넣어 주세요.',
    'not-found',
  )
}

// ── HTML → 텍스트 ────────────────────────────────────────────────────────────

/** `<title>` → 문서 제목. 엔티티는 흔한 다섯 개만 되돌린다(본문 추출도 같은 규칙). */
function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/**
 * 본문을 담고 있을 법한 컨테이너 후보.
 *
 * **순서가 곧 우선순위**다. 위쪽일수록 "이 안이 본문"이라는 근거가 강하다 — 에디터가 직접
 * 붙이는 클래스이기 때문이다. `<article>` 은 가장 약한 근거라 맨 아래에 둔다.
 */
const MAIN_CONTAINERS: readonly { tag: string; open: RegExp; why: string }[] = [
  {
    tag: 'div',
    open: /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bse-main-container\b[^"']*["'][^>]*>/i,
    why: '네이버 스마트에디터 ONE',
  },
  { tag: 'div', open: /<div\b[^>]*\bid\s*=\s*["']postViewArea["'][^>]*>/i, why: '네이버 구 에디터' },
  {
    tag: 'div',
    open: /<div\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:entry-content|post-content|article-content|article_view|tt_article_useless_p_margin)\b[^"']*["'][^>]*>/i,
    why: '티스토리·워드프레스 계열',
  },
  { tag: 'article', open: /<article\b[^>]*>/i, why: 'HTML5 본문 요소' },
]

/**
 * 태그처럼 생긴 **문자열**이 들어 있는 구간을 먼저 걷어낸다.
 *
 * 컨테이너 탐색과 iframe 탐색은 `<div` 의 **개수**를 세거나 `<iframe>` 을 찾는 일이라,
 * `document.write('<div>')` 같은 스크립트 속 문자열 하나에 셈이 어긋난다. 그러면 본문이
 * 엉뚱한 데서 잘린다. 그래서 두 탐색은 항상 이 함수를 통과한 HTML 위에서 한다.
 */
export function stripInert(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
}

/**
 * 여는 태그 다음 위치에서 **짝이 맞는 닫는 태그**를 찾는다(중첩을 센다).
 *
 * 정규식 하나로 `<div ...>...</div>` 를 잡으면 **첫 번째 `</div>` 에서 끊겨** 본문이
 * 통째로 잘린다 — 블로그 본문은 거의 항상 div 가 여러 겹이다. 그래서 깊이를 센다.
 * 못 찾으면 `null` 이고, 호출부는 그때 컨테이너를 쓰지 않는다(문서 전체로 떨어진다).
 */
function matchingCloseIndex(html: string, tag: string, searchFrom: number): number | null {
  const re = new RegExp(`<(/?)${tag}\\b`, 'gi')
  re.lastIndex = searchFrom
  let depth = 1
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    depth += m[1] === '/' ? -1 : 1
    if (depth === 0) return m.index
  }
  return null
}

/**
 * 문서에서 **본문 컨테이너만** 떼어 낸다. 못 찾으면 받은 HTML 을 그대로 돌려준다.
 *
 * ⚠️ **보수적으로 동작해야 한다.** 후보를 잘못 고르면 본문이 통째로 날아가므로,
 * 떼어 낸 조각의 텍스트가 `MIN_ARTICLE_CHARS` 에 못 미치면 **그 후보를 버리고** 다음으로
 * 넘어간다. 마지막까지 못 고르면 문서 전체를 쓴다 — 즉 **이 함수는 결과를 나쁘게 만들 수 없다.**
 */
export function pickMainContainer(html: string): string {
  const clean = stripInert(html)
  for (const candidate of MAIN_CONTAINERS) {
    const open = candidate.open.exec(clean)
    if (open === null) continue
    const bodyStart = open.index + open[0].length
    const closeAt = matchingCloseIndex(clean, candidate.tag, bodyStart)
    if (closeAt === null) continue
    const slice = clean.slice(bodyStart, closeAt)
    if (htmlToText(slice).length >= MIN_ARTICLE_CHARS) return slice
  }
  return clean
}

/**
 * 본문이 아닌 것이 확실한 **UI 낱말 줄**. 태그가 아니라 **줄 단위**로 지운다.
 *
 * 왜 태그가 아니라 줄인가: `class` 에 `ad`·`banner` 가 든 블록을 정규식으로 지우려면 중첩된
 * 닫는 태그를 짝지어야 하는데, 한 번 어긋나면 **본문이 통째로 날아간다.** 반면 줄 단위
 * 정확 일치는 "간장 2큰술" 같은 본문을 절대 건드릴 수 없다 — 지우는 것이 확실히 안전하다.
 *
 * 정확히 일치할 때만 지운다(부분 일치 금지). `공유하기` 는 지우지만 `공유하기 좋은 반찬` 은 남는다.
 */
const BOILERPLATE_LINES: ReadonlySet<string> = new Set([
  '공유하기', '공유', 'URL 복사', 'URL복사', '주소 복사', '링크 복사', '신고하기', '신고', '인쇄',
  '카카오톡', '카카오스토리', '페이스북', '트위터', '밴드', '라인', '네이버', '블로그',
  '댓글', '댓글쓰기', '댓글 쓰기', '공감', '좋아요', '스크랩', '이웃추가', '서로이웃추가',
  '구독', '구독하기', '팔로우', '팔로잉', '알림받기',
  '이전글', '다음글', '이전', '다음', '관련글', '연관글', '목록', '더보기', '접기', '펼치기',
  '맨 위로', '위로', '화면 최상단으로 이동', '본문 바로가기', '메뉴', '검색', '전체보기', '전체글 보기',
  '로그인', '로그아웃', '회원가입', '내 블로그', '이 블로그',
  '광고', 'AD', 'ad', 'Sponsored', '스폰서', '협찬', '배너',
  '저작자 표시', '저작자 명시 필수', '영리적 사용 불가', '내용 변경 불가',
  '태그', '취소', '확인', '닫기', '레이어 닫기', '열기', '열고 닫기',
])

/** 이 길이를 넘는 줄은 아무리 목록에 있어도 지우지 않는다 — UI 낱말은 짧다. */
const BOILERPLATE_MAX_LEN = 24

/**
 * 스크립트가 흘린 기계 문자열인가.
 *
 * 네이버 본문 뒤에 `[{&#034;title&#034;:...}]` 같은 JSON 이 그대로 딸려 온다(2026-09-12 실측).
 * 사람이 읽는 문장이 `[{"` · `{"` 로 시작할 일은 없다.
 */
function isMachineLine(line: string): boolean {
  // 여는 괄호가 **연달아** 올 수 있다 — 실측 사례가 바로 `[{"title":…` 다(배열 안 객체).
  // `^[[{]\s*["&]` 는 괄호 하나만 허용해 그 형태를 놓쳤다(테스트가 잡았다).
  // 괄호를 최소 하나는 요구한다 — `"맛있다"` 처럼 따옴표로 시작하는 사람 문장을 지우지 않기 위해서다.
  if (/^[[{][[{\s]*["&]/.test(line)) return true
  if (/^(?:var|const|let|function|window\.|document\.)\s/.test(line)) return true
  return false
}

/**
 * HTML → 본문 텍스트.
 *
 * 파서를 붙이지 않는 이유: 의존성 하나(`cheerio` 등)를 늘리는 대신, **레시피 본문은 태그를
 * 걷어내고 공백을 정리하면 대부분 읽힌다**. 통째로 버리는 태그는 **본문 글이 들어갈 일이
 * 없는 것들만** 고른다 — 그 안의 JSON 설정값·아이콘·위젯이 본문에 섞이면 LLM 이 그걸
 * 재료로 착각한다.
 *
 * ⚠️ **`<form>` 은 일부러 남긴다.** 레시피 본문이 폼 안에 들어 있는 사이트가 있어서,
 * 지우면 본문째 사라진다(피드백 1-9 검토). `<table>`·`<ul>` 도 같은 이유로 남긴다 —
 * 재료 목록이 대부분 표·리스트다.
 */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ')
      // 피드백 1-9 에서 추가한 것들. 전부 **본문 글이 들어갈 일이 없는** 태그다:
      //   iframe — 광고·지도·영상 위젯(본문 프레임은 `fetchArticle` 이 먼저 따라간다)
      //   svg    — 아이콘. `<title>` 을 품고 있어 "공유" 같은 낱말이 본문에 섞인다
      //   button/select/textarea — 위젯 라벨("더보기"·"구독")
      //   template — 브라우저가 렌더하지 않는 조각
      .replace(/<(iframe|svg|button|select|textarea|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      // 줄바꿈이 의미를 갖는 태그는 개행으로 바꾼다 — 조리 순서가 한 줄로 붙으면 못 읽는다.
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !(line.length <= BOILERPLATE_MAX_LEN && BOILERPLATE_LINES.has(line)))
    .filter((line) => !isMachineLine(line))
    .join('\n')
    .trim()
}

/** 본문 컨테이너를 먼저 고르고 텍스트로 바꾼다 — 페이지 전체를 넘길 때 쓰는 진입점. */
export function extractArticleText(html: string): string {
  return htmlToText(pickMainContainer(html))
}

export function extractTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (!m) return null
  const title = decodeEntities(m[1]).replace(/\s+/g, ' ').trim()
  return title.length > 0 ? title.normalize('NFC') : null
}

/** `og:image` / `twitter:image` — 블로그가 스스로 내건 대표이미지. 없으면 null. */
export function extractOgImage(html: string, base: URL): string | null {
  const patterns = [
    /<meta\b[^>]*\b(?:property|name)\s*=\s*["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*>/gi,
  ]
  for (const re of patterns) {
    for (const tag of html.matchAll(re)) {
      const content = tag[0].match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]
      if (!content) continue
      try {
        const url = new URL(decodeEntities(content).trim(), base)
        if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString()
      } catch {
        /* 못 읽는 값은 없는 것으로 본다 */
      }
    }
  }
  return null
}

/**
 * 본문을 싣고 있을 법한 **같은 호스트의 iframe** 주소.
 *
 * 네이버 블로그가 정확히 이 모양이다 — 바깥 문서는 2.8KB 짜리 프레임셋이고 본문은
 * `<iframe id="mainFrame" src="/PostView.naver?blogId=…&logNo=…">` 안에 있다(실측).
 *
 * **같은 호스트만** 따라간다. 두 가지를 동시에 얻는다:
 *  ① 광고 iframe(거의 항상 다른 도메인)을 본문으로 읽지 않는다
 *  ② 페이지가 심어 둔 임의의 주소로 서버가 요청을 보내는 일이 없다(SSRF 표면을 안 늘린다)
 */
export function findMainFrameUrl(html: string, base: URL): URL | null {
  const tags = [...stripInert(html).matchAll(/<iframe\b[^>]*>/gi)].map((m) => m[0])
  // `mainFrame` 처럼 **이름이 본문이라고 말하는** 프레임을 먼저 본다.
  const ordered = [...tags.filter((t) => /mainFrame|postView|content/i.test(t)), ...tags]

  for (const tag of ordered) {
    const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]
    if (!src) continue
    let next: URL
    try {
      next = new URL(decodeEntities(src).trim(), base)
    } catch {
      continue
    }
    if (next.protocol !== 'http:' && next.protocol !== 'https:') continue
    if (next.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue
    if (next.toString() === base.toString()) continue // 자기 자신을 다시 부르지 않는다
    return next
  }
  return null
}

// ── 가져오기 ─────────────────────────────────────────────────────────────────

interface LoadedPage {
  html: string
  /** 리다이렉트를 따라간 뒤의 실제 주소. 상대 경로(iframe·og:image) 해석 기준이다. */
  finalUrl: URL
}

/**
 * 주소 → HTML. 실패는 전부 사용자용 한국어를 든 `IngestError` 다.
 *
 * 응답 크기를 **스트림으로** 자른다 — `res.text()` 를 먼저 부르면 200MB 짜리 페이지를
 * 통째로 메모리에 올린 뒤에야 상한을 알게 된다.
 */
async function loadPage(url: URL): Promise<LoadedPage> {
  let res: Response
  try {
    res = await fetchFollowingGuarded(url, { accept: ACCEPT_HTML })
  } catch (e) {
    if (e instanceof IngestError) throw e
    throw new IngestError(
      `웹페이지 요청 실패: ${(e as Error)?.message ?? String(e)}`,
      '페이지를 열지 못했습니다. 주소를 확인한 뒤 다시 시도해 주세요.',
      'not-found',
      { cause: e },
    )
  }

  if (!res.ok) {
    throw new IngestError(
      `웹페이지 HTTP ${res.status}: ${url.toString()}`,
      res.status === 403 || res.status === 401
        ? '이 페이지는 로그인해야 볼 수 있습니다.'
        : '페이지를 찾을 수 없습니다. 주소가 맞는지 확인해 주세요.',
      res.status === 403 || res.status === 401 ? 'auth-required' : 'not-found',
    )
  }
  const contentType = res.headers.get('content-type')
  if (!isHtmlLike(contentType)) {
    throw new IngestError(
      `HTML 이 아닌 응답(content-type=${contentType})`,
      '이 주소에서는 레시피 글을 찾지 못했습니다.',
      'unsupported',
    )
  }

  const buffer = (await readBodyCapped(res, MAX_HTML_BYTES, 'truncate')) ?? Buffer.alloc(0)
  let finalUrl = url
  try {
    if (res.url) finalUrl = new URL(res.url)
  } catch {
    /* 못 읽으면 요청 주소를 기준으로 둔다 */
  }
  return { html: buffer.toString('utf8'), finalUrl }
}

/**
 * 주소 → 본문.
 *
 * **본문이 짧으면 iframe 안을 한 번 더 본다.** 네이버 블로그가 그 경우다(모듈 주석 2번).
 * 그래도 짧으면 **실패시킨다** — 껍데기만 분석해 엉뚱한 레시피를 만드는 것보다 낫다(1-9).
 */
export async function fetchArticle(url: URL): Promise<Article> {
  const page = await loadPage(url)
  let title = extractTitle(page.html)
  let text = extractArticleText(page.html)
  let imageUrl = extractOgImage(page.html, page.finalUrl)

  if (text.length < MIN_ARTICLE_CHARS) {
    const inner = await loadMainFrame(page)
    if (inner !== null) {
      const innerText = extractArticleText(inner.html)
      // **더 긴 쪽만** 채택한다. 프레임을 잘못 골랐을 때 원래 결과를 잃지 않는다.
      if (innerText.length > text.length) {
        text = innerText
        // 프레임 쪽 제목이 진짜 글 제목이다 — 바깥 프레임셋 제목은 블로그 이름뿐이다
        // (실측: 바깥 `네이버 공식블로그 : 네이버 블로그` / 안쪽 `‘네이버 AI 디깅클럽’ …`).
        title = extractTitle(inner.html) ?? title
        imageUrl = extractOgImage(inner.html, inner.finalUrl) ?? imageUrl
      }
    }
  }

  if (text.length < MIN_ARTICLE_CHARS) {
    // 자바스크립트로 본문을 그리는 사이트(인스타 로그인 페이지 포함)가 여기 걸린다.
    throw new IngestError(
      `본문이 너무 짧습니다(${text.length}자 < ${MIN_ARTICLE_CHARS}): ${url.toString()}`,
      '이 페이지에서 레시피 본문을 읽지 못했습니다. 글 본문이 보이는 주소로 다시 시도해 주세요.',
      'unsupported',
    )
  }
  return { title, text, imageUrl }
}

/**
 * 본문 프레임을 한 번만 더 가져온다. **실패는 전부 `null`** — 폴백이 원래 결과를 죽이면 안 된다.
 */
async function loadMainFrame(page: LoadedPage): Promise<LoadedPage | null> {
  const frameUrl = findMainFrameUrl(page.html, page.finalUrl)
  if (frameUrl === null) return null
  try {
    // 같은 호스트만 골랐지만 **입구 검증을 생략하지 않는다** — 프레임 주소도 결국
    // 페이지가 준 외부 문자열이다.
    const guarded = parseIngestUrl(frameUrl.toString())
    await assertHostResolvesPublic(guarded.hostname)
    return await loadPage(guarded)
  } catch (e) {
    console.warn('[ingest/webpage] 본문 프레임을 읽지 못했습니다(바깥 문서로 진행):', (e as Error).message)
    return null
  }
}
