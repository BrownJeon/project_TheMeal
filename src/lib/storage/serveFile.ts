/**
 * `DATA_ROOT` 안의 파일을 **소유자 검사를 거쳐** 내보내는 공용 핸들러.
 *
 * 왜 라우트가 필요한가: `Recipe.videoPath`·`thumbPath` 는 서버 파일 경로다. 이 디렉터리를
 * 정적 서빙으로 열면 `users/<다른사람id>/` 까지 열린다 — 심지어 `cookies/` 도 그 아래 있다.
 * 그래서 **경로를 URL 로 노출하지 않고**, 레시피 id 로만 접근하게 한다(계약의
 * `recipeVideoUrl()`·`recipeThumbUrl()`).
 *
 * ⚠️ 서버 전용 모듈이다.
 */
import { createReadStream, statSync } from 'node:fs'
import { extname } from 'node:path'
import { Readable } from 'node:stream'

import { resolveInsideDataRoot } from '@/lib/ai/visionClient'

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

/** `Range: bytes=start-end` 만 해석한다. 다중 범위·`suffix-length` 는 쓰지 않으므로 무시한다. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return null
  const [, rawStart, rawEnd] = m
  if (rawStart === '' && rawEnd === '') return null

  // `bytes=-500` = 마지막 500바이트
  if (rawStart === '') {
    const len = Number(rawEnd)
    if (!Number.isFinite(len) || len <= 0) return null
    return { start: Math.max(0, size - len), end: size - 1 }
  }
  const start = Number(rawStart)
  const end = rawEnd === '' ? size - 1 : Number(rawEnd)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null
  return { start, end: Math.min(end, size - 1) }
}

/**
 * 저장 파일 응답. `storedPath` 는 **DB 에서 읽은 값**이어야 한다 — 요청에서 온 경로를 넘기면
 * 이 함수의 검증(`resolveInsideDataRoot`)이 유일한 방어선이 되고, 그건 설계 의도가 아니다.
 *
 * 파일이 없으면 `null` 을 돌려준다 → 호출부가 404 로 만든다. **500 이 아니다** — 영상이
 * 아직 안 만들어졌거나 정리된 경우가 정상적으로 존재한다.
 */
export function serveStoredFile(storedPath: string | null, rangeHeader: string | null): Response | null {
  if (!storedPath) return null

  let abs: string
  try {
    abs = resolveInsideDataRoot(storedPath, { mustExist: true })
  } catch {
    // 경로가 DATA_ROOT 밖이거나 파일이 사라졌다. 어느 쪽이든 사용자에게는 "없음"이다.
    return null
  }

  const stat = statSync(abs)
  if (!stat.isFile()) return null

  const type = MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream'
  const common = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    // 사용자별 파일이라 공용 캐시에 들어가면 안 된다.
    'Cache-Control': 'private, max-age=3600',
    // 파일명·확장자를 브라우저가 추측해 실행형으로 해석하지 않게 한다.
    'X-Content-Type-Options': 'nosniff',
  }

  const range = parseRange(rangeHeader, stat.size)
  if (range) {
    const { start, end } = range
    const stream = createReadStream(abs, { start, end })
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers: {
        ...common,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': String(end - start + 1),
      },
    })
  }

  // Range 가 없어도 `Accept-Ranges` 를 붙여 둔다 — 안 붙이면 안드로이드 크롬이 영상
  // 탐색(seek)을 포기하고 처음부터 다시 받는다.
  return new Response(Readable.toWeb(createReadStream(abs)) as ReadableStream, {
    status: 200,
    headers: { ...common, 'Content-Length': String(stat.size) },
  })
}

export { parseRange as __parseRangeForTest }
