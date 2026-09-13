/**
 * yt-dlp stderr → **사용자가 무엇을 해야 하는지 아는 한국어 한 줄**.
 * bjj `videoAnalysis.js`(task-033/034)의 정제·분류·번역 3단을 TS로 이식했다.
 *
 * ── 왜 정제가 필요한가(bjj 2026-09-11 실측) ─────────────────────────────────
 * yt-dlp 는 **성공할 때도** stderr 에 잡음을 쏟는다(Python deprecation 경고). 그런데 실패
 * 메시지로 stderr 원문을 그대로 보여 주면, 사용자는 맨 앞의 "파이썬 버전 만료"를 원인으로
 * 오진하고 진짜 원인(`No video formats found` = 사진만 있는 게시물)은 뒤에 묻힌다.
 *
 * 걷어내는 것은 **사용자에게 보이는 문장뿐**이다. 서버 로그에는 stderr 원문 전체가 남는다.
 *
 * 분류(`kind`)와 번역(문구)을 나눈 이유: 호출부가 "인스타 로그인 필요"를 판단할 때
 * **한국어 문장으로 분기하면 문구를 다듬는 순간 분기가 조용히 죽는다.**
 */
import type { IngestErrorKind } from '@/lib/ingest/errors'

/** (1) 줄 통째로 버리는 잡음. yt-dlp 가 문구를 바꾸면 여기만 고친다. */
const NOISE_LINE: readonly RegExp[] = [
  /^Deprecated Feature:/i,
  /^You will no longer receive updates on this version/i,
  /^please report this issue on/i,
  /^filling out the appropriate issue template/i,
  /^Confirm you are on the latest version using/i,
  /^\[debug\]/i,
  /^\[download\]/i,
]

/** (2) 줄 **안에** 붙는 상투 꼬리 — 줄은 남기고 꼬리만 잘라낸다. */
const NOISE_INLINE: readonly RegExp[] = [
  /;\s*please report this issue on[\s\S]*$/i,
  /\s*Confirm you are on the latest version using\s+yt-dlp -U\.?\s*$/i,
  /\s*See\s+https?:\/\/github\.com\/yt-dlp\/yt-dlp\/wiki\/FAQ\S*\s*for how to manually pass cookies\.?\s*$/i,
]

/**
 * 의미 있는 줄만 남긴다. 빈 배열이면 "전부 잡음이었다".
 *
 * `WARNING` 은 **진짜 ERROR 가 따로 있을 때만** 버린다 — 경고밖에 없으면 그게 유일한 단서다.
 */
export function cleanYtDlpStderr(raw: string): string[] {
  const lines = String(raw || '')
    .split('\n')
    .map((l) => l.replace(/\r$/, '').trim())
    .filter(Boolean)
    .filter((l) => !NOISE_LINE.some((re) => re.test(l)))
    .map((l) => NOISE_INLINE.reduce((s, re) => s.replace(re, ''), l).trim())
    .filter(Boolean)

  const hasError = lines.some((l) => /^ERROR:/i.test(l))
  return hasError ? lines.filter((l) => !/^WARNING:/i.test(l)) : lines
}

export function firstYtDlpError(lines: readonly string[]): string {
  return lines.find((l) => /^ERROR:/i.test(l)) ?? lines[0] ?? ''
}

interface Translation {
  kind: IngestErrorKind
  test: RegExp
  message: string
}

/**
 * 알려진 실패 목록. 순서가 의미를 갖는다 — **로그인 요구를 먼저** 본다(로그인이 필요한
 * 비공개 릴은 "찾을 수 없음" 문구도 함께 오는 경우가 있는데, 사용자가 할 일은 쿠키 등록이다).
 */
const TRANSLATIONS: readonly Translation[] = [
  {
    kind: 'auth-required',
    test: /login required|requested content is not available|rate-limit reached|use --cookies|cookies-from-browser|Sign in to confirm|age-restricted|This video is only available for registered users|Restricted Video/i,
    message:
      '로그인이 필요한 게시물입니다. 프로필 > Instagram 쿠키 인증에서 쿠키 파일을 올린 뒤 다시 시도해 주세요.',
  },
  {
    kind: 'no-video',
    test: /No video formats found|No video could be found in this|There's no video|Unsupported URL/i,
    message: '이 주소에서 영상을 찾지 못했습니다 — 사진만 있는 게시물이거나 지원하지 않는 주소예요.',
  },
  {
    kind: 'not-found',
    test: /Video unavailable|This post is not available|Post unavailable|no longer available|has been removed|Private video|HTTP Error 4\d\d|not a valid URL/i,
    message: '게시물을 찾을 수 없거나 비공개입니다. 주소가 맞는지, 공개 게시물인지 확인해 주세요.',
  },
  {
    kind: 'too-large',
    test: /File is larger than max-filesize|exceeds the maximum/i,
    message: '영상이 너무 커서 받을 수 없습니다. 더 짧은 영상으로 시도해 주세요.',
  },
  {
    kind: 'unknown',
    test: /HTTP Error 5\d\d|Unable to download|Temporary failure|Connection reset|timed out/i,
    message: '영상 서버가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.',
  },
]

/** 기계가 읽는 분류. 모르면 `'unknown'`. */
export function classifyYtDlpError(firstError: string): IngestErrorKind {
  const line = String(firstError || '').trim()
  if (!line) return 'unknown'
  const hit = TRANSLATIONS.find((t) => t.test.test(line))
  return hit ? hit.kind : 'unknown'
}

/**
 * 사용자용 한국어 문장. 아는 패턴이 없으면 **원문 첫 줄을 200자까지만** 덧붙인다 —
 * 완전히 감추면 "그냥 실패했습니다"만 남아 사용자도 우리도 아무것도 못 한다.
 */
export function translateYtDlpError(firstError: string): string {
  const line = String(firstError || '').trim()
  if (!line) return '영상을 받지 못했습니다. 주소를 확인한 뒤 다시 시도해 주세요.'
  const hit = TRANSLATIONS.find((t) => t.test.test(line))
  if (hit) return hit.message
  // **원문을 붙이지 않는다.** `IngestJob.error` 는 화면에 그대로 뜨는 사용자용 문구인데,
  // yt-dlp stderr 에는 쿠키 파일 경로·임시 디렉터리·내부 URL 이 섞여 나온다. 번역이 안 되는
  // 경우라도 원문은 서버 로그에만 남기고, 사용자에게는 다음에 뭘 하면 되는지만 말한다.
  console.warn('[ytdlp] 분류되지 않은 오류:', line.slice(0, 500))
  return '영상을 받지 못했습니다. 주소를 확인한 뒤 다시 시도해 주세요. 계속 안 되면 다른 링크로 시도해 주세요.'
}

/** stderr 원문 한 번에 → `{ kind, message }`. 호출부는 이 함수만 쓴다. */
export function describeYtDlpFailure(stderr: string): { kind: IngestErrorKind; message: string } {
  const first = firstYtDlpError(cleanYtDlpStderr(stderr))
  return { kind: classifyYtDlpError(first), message: translateYtDlpError(first) }
}
