/**
 * **플랫폼 대표이미지**를 내려받아 레시피 썸네일로 쓴다(2026-09-12 실사용 피드백 1-1).
 *
 * ── 왜 필요한가 ──────────────────────────────────────────────────────────────
 * 지금까지 썸네일은 `frames.ts` 가 영상의 30% 지점에서 기계적으로 고른 한 장이었다. 실제로
 * '초간단 간장계란김밥' 레시피에 **김치 써는 중간 장면**이 잡혔다. yt-dlp 는 플랫폼이 직접
 * 고른 대표이미지(`thumbnail`)를 이미 주고 있었는데 우리는 그걸 받아만 두고 버렸다.
 * 사람이 목록에서 알아보는 그림은 그쪽이다.
 *
 * ── 이 파일이 지키는 것 ──────────────────────────────────────────────────────
 * 1. **SSRF.** 이 URL 은 **외부에서 온 값**이다(yt-dlp 가 페이지에서 긁어 온다). 우리가
 *    서버에서 직접 GET 하므로 `parseIngestUrl` + `assertHostResolvesPublic` 을 반드시 태우고,
 *    리다이렉트도 홉마다 다시 검증한다(`safeFetch`).
 * 2. **크기·형식 상한.** Content-Type 을 보고, 그 말을 믿지 않고 **매직 바이트로 다시**
 *    확인한다. 8MB 를 넘으면 **버린다**(잘라 쓰면 깨진 이미지가 된다).
 * 3. **항상 다시 인코딩한다.** 받은 바이트를 그대로 `.jpg` 로 저장하지 않는다 —
 *    ① 확장자와 실제 형식이 어긋나면 서빙 라우트가 틀린 Content-Type 을 붙이고
 *    ② EXIF·색프로필·거대한 원본 해상도가 그대로 남는다.
 *    ffmpeg 로 프레임과 **같은 규격**(긴 변 768px·q4 jpeg)으로 맞춘다.
 * 4. **실패하면 조용히 `null`.** 썸네일 하나 때문에 2분짜리 분석 전체를 버리지 않는다.
 *    호출부는 `null` 이면 프레임 방식으로 떨어진다.
 *
 * ⚠️ 받은 파일은 **프레임 디렉터리에 두지 않는다.** 그 디렉터리는 Claude 의 cwd 이자 Read
 * 권한 경계다([[claude-cli-read-scope]]) — 외부에서 받은 바이트를 거기 섞으면 비전 호출이
 * 읽는 대상이 늘어나고 `MAX_IMAGES_PER_CALL` 계산도 어긋난다. 잡 임시 디렉터리에 둔다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

import { IngestCancelledError } from '@/lib/ingest/errors'
import { FRAME_JPEG_QUALITY, FRAME_MAX_WIDTH, ffmpegBin } from '@/lib/ingest/frames'
import { ensureDir } from '@/lib/ingest/paths'
import { run } from '@/lib/ingest/proc'
import { fetchFollowingGuarded, readBodyCapped } from '@/lib/ingest/safeFetch'
import { assertHostResolvesPublic, parseIngestUrl } from '@/lib/ingest/urlGuard'

export const THUMB_FETCH_TIMEOUT_MS = 15_000
export const THUMB_ENCODE_TIMEOUT_MS = 20_000
/** 8MB. 플랫폼 대표이미지는 보통 100KB 안팎이라 이 상한에 닿을 일이 없다. */
export const MAX_THUMB_BYTES = 8 * 1024 * 1024
/** 매직 바이트를 보려면 앞 12바이트면 충분하다(WebP 가 가장 길다). */
const SNIFF_BYTES = 12

/**
 * 파일 이름 몸통. 받은 원본은 `.src`(아직 무엇인지 모르므로 **`.jpg` 를 붙이지 않는다**),
 * 다시 인코딩한 결과가 `.jpg` 다.
 */
export const PLATFORM_THUMB_STEM = 'platform-thumb'

/**
 * Content-Type 을 **믿지 않고** 앞 바이트로 형식을 판정한다.
 *
 * CDN 이 `application/octet-stream` 을 주는 경우가 흔하고, 반대로 `image/jpeg` 라고 하면서
 * HTML 오류 페이지를 주는 경우도 있다. 둘 다 여기서 걸린다.
 */
export function sniffImageType(head: Uint8Array): 'jpeg' | 'png' | 'webp' | 'gif' | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg'
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png'
  if (head.length >= 6 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38) return 'gif'
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && // "RIFF"
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50 // "WEBP"
  ) {
    return 'webp'
  }
  return null
}

/**
 * Content-Type 이 이미지일 여지가 있는가.
 *
 * 헤더가 없거나 `application/octet-stream` 이면 통과시킨다 — 실제 판정은 매직 바이트가
 * 한다. 반대로 `text/html` 처럼 **분명히 이미지가 아닌 것**은 바이트를 받기 전에 끊는다.
 */
export function mayBeImageContentType(contentType: string | null): boolean {
  if (contentType === null) return true
  const value = contentType.toLowerCase()
  if (value.startsWith('image/')) return true
  return value.startsWith('application/octet-stream') || value.startsWith('binary/octet-stream')
}

export interface DownloadThumbOptions {
  cancelCheck?: () => boolean
  /** 파일 이름(확장자 제외). 같은 디렉터리에 두 장이 필요할 때만 쓴다. */
  basename?: string
}

/**
 * 원격 이미지 → `destDir/platform-thumb.jpg`(절대 경로). **어떤 실패든 `null`** 이다.
 *
 * 호출부는 `null` 이면 프레임 썸네일로 떨어진다 — 그래서 여기서 던지지 않는다.
 * 취소만 예외다: 취소는 "실패"가 아니라 "그만두라"이므로 위로 올린다.
 */
export async function downloadPlatformThumb(
  rawUrl: string | null | undefined,
  destDir: string,
  opts: DownloadThumbOptions = {},
): Promise<string | null> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) return null

  const stem = opts.basename ?? PLATFORM_THUMB_STEM
  let rawPath: string | null = null

  try {
    // ① 입구 검증 — 사용자가 붙여넣은 주소와 **똑같은 문을 통과시킨다**.
    const url = parseIngestUrl(rawUrl.trim())
    await assertHostResolvesPublic(url.hostname)

    const safeDir = await ensureDir(destDir)
    rawPath = path.join(safeDir, `${stem}.src`)
    const outPath = path.join(safeDir, `${stem}.jpg`)

    // ② 받기 — 리다이렉트는 홉마다 다시 검증된다.
    const res = await fetchFollowingGuarded(url, {
      accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8',
      timeoutMs: THUMB_FETCH_TIMEOUT_MS,
    })
    if (!res.ok) {
      void res.body?.cancel().catch(() => {})
      console.warn(`[ingest/remoteThumb] 대표이미지 HTTP ${res.status} — 프레임으로 떨어집니다`)
      return null
    }
    if (!mayBeImageContentType(res.headers.get('content-type'))) {
      void res.body?.cancel().catch(() => {})
      console.warn(`[ingest/remoteThumb] 이미지가 아닌 응답(${res.headers.get('content-type')}) — 프레임으로 떨어집니다`)
      return null
    }

    // 상한을 넘기면 **자르지 않고 버린다** — 잘린 이미지는 깨진 이미지다.
    const bytes = await readBodyCapped(res, MAX_THUMB_BYTES, 'reject')
    if (bytes === null || bytes.byteLength === 0) {
      console.warn('[ingest/remoteThumb] 대표이미지가 비었거나 상한을 넘었습니다 — 프레임으로 떨어집니다')
      return null
    }

    // ③ 형식 확인 — 헤더 말이 아니라 바이트를 본다.
    const kind = sniffImageType(bytes.subarray(0, SNIFF_BYTES))
    if (kind === null) {
      console.warn('[ingest/remoteThumb] 이미지 매직 바이트가 아닙니다 — 프레임으로 떨어집니다')
      return null
    }

    await fs.writeFile(rawPath, bytes, { mode: 0o600 })

    // ④ 프레임과 같은 규격으로 다시 인코딩한다. 바이트를 그대로 `.jpg` 로 저장하면
    //    PNG·WebP 가 `.jpg` 이름을 달게 되고, 서빙 라우트는 확장자로 Content-Type 을 정한다.
    await run(
      ffmpegBin(),
      [
        '-y',
        '-i',
        rawPath,
        // 움직이는 WebP·GIF 가 와도 **첫 장만** 쓴다.
        '-frames:v',
        '1',
        '-q:v',
        FRAME_JPEG_QUALITY,
        // 원본보다 키우지 않는다(`min`). `-2` 는 짝수 보정.
        '-vf',
        `scale='min(${FRAME_MAX_WIDTH},iw)':-2`,
        outPath,
      ],
      { timeoutMs: THUMB_ENCODE_TIMEOUT_MS, cancelCheck: opts.cancelCheck },
    )

    // ffmpeg 는 실패해도 0바이트 파일을 남기는 경우가 있다 — 크기로 확인한다(frames.ts 와 같다).
    const stat = await fs.stat(outPath).catch(() => null)
    if (stat === null || stat.size === 0) {
      await fs.unlink(outPath).catch(() => {})
      console.warn('[ingest/remoteThumb] 대표이미지 인코딩 결과가 비었습니다 — 프레임으로 떨어집니다')
      return null
    }
    return outPath
  } catch (e) {
    if (e instanceof IngestCancelledError) throw e
    console.warn('[ingest/remoteThumb] 대표이미지 사용 실패(프레임으로 떨어집니다):', (e as Error).message)
    return null
  } finally {
    // 원본은 남길 이유가 없다. 잡 임시 디렉터리는 어차피 통째로 지워지지만, 8MB 를
    // 분석이 끝날 때까지 들고 있을 필요는 없다.
    if (rawPath !== null) await fs.unlink(rawPath).catch(() => {})
  }
}
