/**
 * Instagram 쿠키 — 비공개 릴을 yt-dlp 로 받기 위한 사용자별 쿠키 파일(설계안 §7-1(1)).
 *
 * ── 두 가지 원칙 ─────────────────────────────────────────────────────────────
 * 1. **응답에 내용을 절대 싣지 않는다**(계약 주석). `sessionid` 는 그 계정 전체에 대한
 *    로그인 자격이다. 화면에는 "있는가 · 유효한가 · 언제 확인했는가"만 돌려준다.
 * 2. **파일이 있다 ≠ 로그인돼 있다.** bjj 2026-09-10 실측: `sessionid` 가 하나도 없는 쿠키
 *    파일이 저장돼 있는데 화면은 "인증됨"을 띄웠고 실제 분석은 "로그인 필요"로 실패했다.
 *    릴은 로그인 없이도 받아지는 경우가 많아 평소엔 티가 안 나다가 비공개 게시물에서만
 *    터져 원인 파악이 어려웠다. 그래서 **저장할 때도, 읽을 때도 `sessionid` 를 검사**한다.
 *
 * 파일은 `DATA_ROOT/users/<userId>/cookies/instagram.txt` 하나뿐이고 권한은 0600 이다.
 * 같은 트리의 사진·프레임을 Claude 가 읽지만, `visionClient` 의 확장자 화이트리스트가
 * `.txt` 를 막는다(이미지만 허용).
 *
 * ⚠️ 서버 전용 모듈.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

import type { InstagramCookieDto } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { resolveInsideDataRoot } from '@/lib/ai/visionClient'
import { ensureDir, userCookiesDir } from '@/lib/ingest/paths'

export const COOKIE_FILE_NAME = 'instagram.txt'
/** Netscape 쿠키 파일은 보통 수 KB 다. 그보다 크면 엉뚱한 파일을 올린 것이다. */
export const COOKIE_MAX_BYTES = 256 * 1024

export type CookieReason = 'none' | 'unreadable' | 'malformed' | 'no-session' | 'expired' | 'ok'

export interface CookieInspection {
  present: boolean
  valid: boolean
  reason: CookieReason
  /** `sessionid` 만료 시각. 세션 쿠키(만료 0)면 null. */
  expiresAt: Date | null
}

export function cookieFilePath(userId: string): string {
  return path.join(userCookiesDir(userId), COOKIE_FILE_NAME)
}

/**
 * Netscape 형식 파싱: `domain \t flag \t path \t secure \t expiry \t name \t value`.
 *
 * 만료된 `sessionid` 를 만나도 **바로 포기하지 않는다** — 파일에 여러 줄이 있을 수 있고
 * 그중 하나만 살아 있으면 로그인은 유효하다. 살아 있는 줄을 다 본 뒤에 판정한다.
 */
export function inspectCookieText(text: string, nowMs: number = Date.now()): CookieInspection {
  const now = Math.floor(nowMs / 1000)
  let sawCookieLine = false
  let expiredAt: Date | null = null

  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    const f = trimmed.split('\t')
    if (f.length < 7) continue
    sawCookieLine = true
    if (f[5] !== 'sessionid') continue
    const domain = f[0].replace(/^\./, '')
    if (!/(^|\.)instagram\.com$/i.test(domain)) continue
    const exp = Number.parseInt(f[4], 10) || 0
    if (exp !== 0 && exp <= now) {
      expiredAt = new Date(exp * 1000)
      continue
    }
    return { present: true, valid: true, reason: 'ok', expiresAt: exp === 0 ? null : new Date(exp * 1000) }
  }

  if (!sawCookieLine) return { present: true, valid: false, reason: 'malformed', expiresAt: null }
  if (expiredAt !== null) return { present: true, valid: false, reason: 'expired', expiresAt: expiredAt }
  return { present: true, valid: false, reason: 'no-session', expiresAt: null }
}

/** 사용자가 무엇을 해야 하는지 아는 한국어 한 줄. 유효하면 `null`(안내할 것이 없다). */
export function cookieMessage(ins: CookieInspection): string | null {
  switch (ins.reason) {
    case 'none':
      return '저장된 Instagram 쿠키가 없습니다. 로그인한 브라우저에서 내보낸 쿠키 파일을 올려 주세요.'
    case 'unreadable':
      return '저장된 쿠키 파일을 읽을 수 없습니다. 다시 올려 주세요.'
    case 'malformed':
      return '쿠키 파일 형식이 올바르지 않습니다 — Netscape 형식(cookies.txt)으로 내보낸 파일이어야 합니다.'
    case 'expired':
      return `로그인 세션이 만료되었습니다${
        ins.expiresAt ? `(${ins.expiresAt.toLocaleDateString('ko-KR')})` : ''
      }. 로그인한 상태에서 쿠키를 다시 내보내 올려 주세요.`
    case 'no-session':
      return '쿠키 파일에 로그인 세션(sessionid)이 없습니다 — 로그아웃 상태에서 내보낸 파일입니다. Instagram 에 로그인한 브라우저에서 다시 내보내 주세요.'
    default:
      return null
  }
}

const ABSENT: CookieInspection = { present: false, valid: false, reason: 'none', expiresAt: null }

export async function inspectInstagramCookie(userId: string): Promise<CookieInspection> {
  const target = cookieFilePath(userId)
  let text: string
  try {
    // 존재 확인 겸 DATA_ROOT 안임을 다시 확인한다(심볼릭 링크 포함).
    const safe = resolveInsideDataRoot(target, { mustExist: true })
    const stat = await fs.stat(safe)
    if (!stat.isFile() || stat.size === 0) return { ...ABSENT }
    if (stat.size > COOKIE_MAX_BYTES) return { present: true, valid: false, reason: 'malformed', expiresAt: null }
    text = await fs.readFile(safe, 'utf8')
  } catch {
    // 파일이 없으면 '없음', 있는데 못 읽으면 '읽기 실패' — 둘을 구분할 수 없으면 '없음'이
    // 안전한 기본값이다(있다고 말했다가 분석이 실패하는 쪽이 더 나쁘다).
    return { ...ABSENT }
  }
  return inspectCookieText(text)
}

/**
 * 쿠키 저장. **유효하지 않은 파일은 저장하지 않는다.**
 *
 * 저장해 두고 "형식이 이상합니다"를 보여 주는 방법도 있지만, 그러면 `present=true` 인 채로
 * 쓸 수 없는 파일이 남아 다음 분석에서 `--cookies` 인자로 붙는다. 붙은 쿠키가 오히려
 * 요청을 실패시키는 경우가 있어(yt-dlp 가 로그인 시도로 해석) **문 앞에서 막는다.**
 */
export async function saveInstagramCookie(userId: string, raw: unknown): Promise<CookieInspection> {
  if (typeof raw !== 'string') throw new InvalidInputError('cookie 는 문자열이어야 합니다')
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (text.length === 0) throw new InvalidInputError('쿠키 내용이 비어 있습니다')
  if (Buffer.byteLength(text, 'utf8') > COOKIE_MAX_BYTES) {
    throw new InvalidInputError(`쿠키 파일이 너무 큽니다(${Math.floor(COOKIE_MAX_BYTES / 1024)}KB 이하)`)
  }

  const ins = inspectCookieText(text)
  if (!ins.valid) {
    throw new InvalidInputError(cookieMessage(ins) ?? '쿠키 파일을 사용할 수 없습니다')
  }

  const dir = await ensureDir(userCookiesDir(userId))
  const target = path.join(dir, COOKIE_FILE_NAME)
  // 0600 — 같은 서버의 다른 프로세스가 읽지 못하게 한다. 끝에 개행을 붙인다(yt-dlp 가
  // 마지막 줄을 잃는 판본이 있다).
  await fs.writeFile(target, `${text}\n`, { encoding: 'utf8', mode: 0o600 })
  await fs.chmod(target, 0o600).catch(() => {})
  return ins
}

/** 삭제. 없어도 성공이다 — 지우기는 몇 번 눌러도 같은 결과여야 한다. */
export async function deleteInstagramCookie(userId: string): Promise<void> {
  const target = cookieFilePath(userId)
  try {
    const safe = resolveInsideDataRoot(target, { mustExist: true })
    await fs.unlink(safe)
  } catch {
    /* 없으면 이미 목적 달성 */
  }
}

/** 화면용 DTO. **내용은 절대 담지 않는다**(계약 주석). */
export function toCookieDto(ins: CookieInspection, checkedAt: Date = new Date()): InstagramCookieDto {
  return {
    present: ins.present,
    valid: ins.valid,
    // 파일이 없으면 '언제 확인했는지'가 의미 없다 — 화면이 "없음"만 보여주면 된다.
    checkedAt: ins.present ? checkedAt.toISOString() : null,
    message: cookieMessage(ins),
  }
}

/**
 * yt-dlp 에 붙일 쿠키 인자. **Instagram 주소이고 쿠키가 유효할 때만** 붙인다.
 * 유효하지 않은 쿠키를 붙이면 공개 릴까지 실패하는 경우가 있다.
 */
export async function instagramCookieArgs(userId: string, url: URL): Promise<string[]> {
  if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return []
  const ins = await inspectInstagramCookie(userId)
  if (!ins.valid) return []
  return ['--cookies', cookieFilePath(userId)]
}

/** 쿠키 파일 경로만 필요할 때(러너가 `YtDlpCallOptions.cookieFile` 로 넘긴다). */
export async function instagramCookieFileFor(userId: string, url: URL): Promise<string | null> {
  const args = await instagramCookieArgs(userId, url)
  return args.length === 2 ? args[1] : null
}
