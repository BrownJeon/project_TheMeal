/**
 * 레시피 사진·영상 업로드(task-014) — 직접 등록·수정에서 미디어를 붙이는 경로.
 *
 * ── 저장 자리: 왜 `savePhoto` 를 그대로 부르지 않았나 ───────────────────────────
 * 지시는 `lib/analysis/photo.ts` 의 `savePhoto` 재사용이었고, **그 함수가 하는 안전 검사는
 * 전부 그대로 가져왔다**(12MB 상한 · 선언이 아닌 **앞머리 바이트**로 형식 판정 ·
 * `resolveInsideDataRoot` 경계 · 소유자 디렉터리 · 파일명은 서버가 난수로 만든다).
 *
 * 다만 **저장 디렉터리만 다르다.** `savePhoto` 는 `users/<id>/photos/` 에 쓰는데, 그 함수는
 * 저장할 때마다 `sweepOrphanPhotos` 를 띄우고 그 청소는 **`MealLog.photoPath` 가 참조하지
 * 않는 24시간 지난 파일을 전부 지운다**(`lib/analysis/photo.ts:168`). 레시피 사진은
 * `Recipe.thumbPath` 가 참조하므로 그 목록에 없다 — **올린 다음 날 식사 사진을 한 장
 * 올리는 순간 레시피 사진이 조용히 사라진다.**
 *
 * 그래서 사진도 영상과 같은 `Recipe` 의 자리(`users/<id>/thumbs/`)에 둔다. URL 인제스트가
 * 썸네일을 저장하는 바로 그 디렉터리이고(`ingest/paths.userThumbsDir`), 청소 대상이 아니며,
 * 레시피 삭제 시 `deleteRecipe` 가 이미 `thumbPath` 를 지운다.
 *
 * ⚠️ **Leader 확인 항목**: 같은 구멍에 `users/<id>/photos/avatar-*.jpg`(프로필 사진)가
 * 이미 들어가 있다 — `UserSetting` 이 참조하므로 `sweepOrphanPhotos` 의 참조 목록에 없고,
 * 24시간이 지난 뒤 식사 사진을 올리면 지워진다. `lib/analysis/**` 는 이번 담당 범위 밖이라
 * 손대지 않았다.
 *
 * ── 교체는 덮어쓰기가 아니다 ─────────────────────────────────────────────────
 * 새 파일을 **먼저 쓰고**, DB 를 바꾸고, 그다음 옛 파일을 지운다. 순서를 뒤집으면 쓰기가
 * 실패했을 때 원본이 이미 날아간 뒤다. 파일명에 난수를 붙이는 이유는 `saveAvatar` 와 같다 —
 * 같은 이름으로 덮어쓰면 `serveStoredFile` 의 `max-age=3600` 탓에 한 시간 동안 옛 파일이
 * 보인다(그래서 계약은 `recipeThumbUrl(id, updatedAt)` 로 `?v=` 를 함께 준다).
 *
 * ⚠️ 서버 전용 모듈.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import type { RecipeDetailDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { resolveInsideDataRoot } from '@/lib/ai/visionClient'
import { probeDurationSec } from '@/lib/ingest/frames'
import { ensureDir, toDataRootRelative, userThumbsDir, userVideosDir } from '@/lib/ingest/paths'
import { readMaxVideoMb, readMaxVideoSec } from '@/lib/ingest/ytdlp'
import { sniffImageType } from '@/lib/storage/avatar'
import { removeStoredFiles } from '@/lib/storage/removeStored'
import { getRecipeDetail } from '@/lib/recipes/service'

/** 식사 사진(`PHOTO_MAX_BYTES`)과 같은 12MB — 요즘 폰 기본 화질이 4~8MB 다. */
export const RECIPE_PHOTO_MAX_BYTES = 12 * 1024 * 1024

const IMAGE_EXT: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/** 스트리밍 쓰기의 읽기 단위가 아니라 **형식 판정에 필요한 앞머리 길이**다. */
const SNIFF_BYTES = 16

/**
 * 영상 형식을 **앞머리 바이트로** 판정한다(`file.type`·확장자는 클라이언트가 자유롭게 적는다).
 *
 * `serveStoredFile` 의 MIME 표가 `.mp4`·`.webm` 둘뿐이라 그 둘만 받는다. QuickTime(`qt  `)은
 * ISO-BMFF 라 `ftyp` 검사를 통과하지만 `video/mp4` 로 내보내면 브라우저가 못 여는 경우가
 * 있어 **명시적으로 거절한다** — 받아 두고 안 열리는 것보다 업로드할 때 말해 주는 편이 낫다.
 */
export function sniffVideoExt(head: Uint8Array): string | null {
  const at = (i: number) => (i < head.length ? head[i] : -1)

  // EBML(WebM · Matroska): 1A 45 DF A3
  if (at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3) return '.webm'

  // ISO-BMFF(MP4 · M4V · MOV): 4~7 바이트가 'ftyp'
  const ftyp = [0x66, 0x74, 0x79, 0x70]
  if (ftyp.every((b, i) => at(4 + i) === b)) {
    const brand = String.fromCharCode(at(8), at(9), at(10), at(11))
    if (brand.startsWith('qt')) return null
    return '.mp4'
  }
  return null
}

function concatChunks(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

/**
 * 업로드를 **스트리밍으로** 디스크에 쓴다. 형식 판정에 필요한 앞머리만 모아 확장자를 정하고,
 * 나머지는 받는 대로 흘려보낸다.
 *
 * `arrayBuffer()` 를 쓰지 않는 이유: 영상 상한이 `MAX_VIDEO_MB`(기본 300MB)라 통째로
 * `Uint8Array` 에 올리면 개인 NAS 서버의 메모리를 그만큼 한 번에 먹는다.
 *
 * ⚠️ **그럼에도 완전한 스트리밍은 아니다** — Next 의 `request.formData()` 가 멀티파트 본문을
 * 먼저 버퍼링한다. 그래서 라우트가 `Content-Length` 로 **미리 잘라 낸다**(413). 여기서
 * 다시 세는 것은 그 헤더가 거짓말일 수 있기 때문이다.
 *
 * 상한을 넘기거나 형식이 아니면 **쓰다 만 파일을 지우고** 던진다.
 */
async function writeUpload(
  file: File,
  dir: string,
  prefix: string,
  maxBytes: number,
  sniff: (head: Uint8Array) => string | null,
  onBadType: () => never,
): Promise<string> {
  if (file.size <= 0) throw new InvalidInputError('빈 파일입니다')
  if (file.size > maxBytes) throw new InvalidInputError(tooBigMessage(maxBytes))

  const reader = file.stream().getReader()
  const head: Uint8Array[] = []
  let headLen = 0
  let streamDone = false

  try {
    while (headLen < SNIFF_BYTES) {
      const r = await reader.read()
      if (r.done) {
        streamDone = true
        break
      }
      head.push(r.value)
      headLen += r.value.byteLength
    }
  } catch {
    await reader.cancel().catch(() => {})
    throw new InvalidInputError('파일을 읽을 수 없습니다')
  }

  const ext = sniff(concatChunks(head, headLen))
  if (ext === null) {
    await reader.cancel().catch(() => {})
    onBadType()
  }

  const abs = resolveInsideDataRoot(path.join(dir, `${prefix}-${randomBytes(8).toString('hex')}${ext}`), {
    mustExist: false,
  })

  let written = 0
  const handle = await fs.open(abs, 'w', 0o600)
  try {
    for (const chunk of head) {
      written += chunk.byteLength
      if (written > maxBytes) throw new InvalidInputError(tooBigMessage(maxBytes))
      await handle.write(chunk)
    }
    while (!streamDone) {
      const r = await reader.read()
      if (r.done) break
      written += r.value.byteLength
      // 헤더(`Content-Length`)가 아니라 **실제로 받은 바이트**로 자른다.
      if (written > maxBytes) throw new InvalidInputError(tooBigMessage(maxBytes))
      await handle.write(r.value)
    }
  } catch (e) {
    await handle.close()
    await reader.cancel().catch(() => {})
    await fs.unlink(abs).catch(() => {})
    throw e
  }
  await handle.close()

  if (written <= 0) {
    await fs.unlink(abs).catch(() => {})
    throw new InvalidInputError('빈 파일입니다')
  }
  return toDataRootRelative(abs)
}

function tooBigMessage(maxBytes: number): string {
  return `파일은 ${Math.round(maxBytes / (1024 * 1024))}MB 이하여야 합니다`
}

// ── 저장·교체 ────────────────────────────────────────────────────────────────

/**
 * 소유자 확인 → 저장 → 경로 교체 → **옛 파일 정리**.
 *
 * 소유자 조건은 **읽기와 쓰기 양쪽 모두 쿼리 안에** 있다(`where: { id, userId }`). 가져온 뒤
 * 비교하면 한 곳만 빠뜨려도 뚫리고, 두 쿼리 사이에 소유자가 바뀔 여지도 없어진다.
 * 남의 레시피·없는 레시피는 `null` → 라우트가 **404** 로 바꾼다(403 은 존재를 알려 준다).
 *
 * 파일 정리는 **DB 반영이 끝난 뒤**, 트랜잭션 밖에서 한다 — `deleteRecipe` 와 같은 규약이다.
 * 파일 삭제 실패가 저장을 되돌리지는 않는다.
 */
async function replaceMedia(
  userId: string,
  recipeId: string,
  field: 'thumbPath' | 'videoPath',
  save: () => Promise<string>,
): Promise<RecipeDetailDto | null> {
  const before = await prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: { [field]: true } as { thumbPath: true } | { videoPath: true },
  })
  // 파일을 쓰기 **전에** 소유자를 본다 — 남의 id 로 부른 요청이 디스크를 쓰게 두지 않는다.
  if (before === null) return null

  const stored = await save()
  const updated = await prisma.recipe.updateMany({
    where: { id: recipeId, userId },
    data: { [field]: stored },
  })
  if (updated.count === 0) {
    // 확인과 갱신 사이에 레시피가 사라졌다. 방금 쓴 파일은 아무도 참조하지 않는다.
    await removeStoredFiles([stored])
    return null
  }

  const previous = (before as Record<string, string | null>)[field]
  if (previous && previous !== stored) await removeStoredFiles([previous])
  return getRecipeDetail(userId, recipeId)
}

async function clearMedia(
  userId: string,
  recipeId: string,
  field: 'thumbPath' | 'videoPath',
): Promise<RecipeDetailDto | null> {
  const before = await prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: { [field]: true } as { thumbPath: true } | { videoPath: true },
  })
  if (before === null) return null

  const updated = await prisma.recipe.updateMany({
    where: { id: recipeId, userId },
    data: { [field]: null },
  })
  if (updated.count === 0) return null

  const previous = (before as Record<string, string | null>)[field]
  // 이미 없어도 성공이다 — 지우기는 몇 번 눌러도 같은 결과여야 한다.
  if (previous) await removeStoredFiles([previous])
  return getRecipeDetail(userId, recipeId)
}

export async function setRecipePhoto(
  userId: string,
  recipeId: string,
  file: File,
): Promise<RecipeDetailDto | null> {
  return replaceMedia(userId, recipeId, 'thumbPath', async () => {
    const dir = await ensureDir(userThumbsDir(userId))
    return writeUpload(
      file,
      dir,
      'recipe',
      RECIPE_PHOTO_MAX_BYTES,
      (head) => {
        const type = sniffImageType(head)
        return type === null ? null : IMAGE_EXT[type]
      },
      () => {
        // 아이폰 기본 포맷(HEIC)이 여기로 온다 — "이미지가 아니다"로 끝내면 사용자는
        // 왜인지 모른다(`savePhoto` 와 같은 문구).
        throw new InvalidInputError(
          '사진은 JPG · PNG · WebP 만 올릴 수 있습니다(HEIC 는 지원하지 않습니다)',
        )
      },
    )
  })
}

export async function clearRecipePhoto(userId: string, recipeId: string): Promise<RecipeDetailDto | null> {
  return clearMedia(userId, recipeId, 'thumbPath')
}

/**
 * 업로드 영상의 **실제 상한**. `MAX_VIDEO_MB`(기본 300MB)가 아니다.
 *
 * ── 두 경로는 같은 문이 아니다 (Leader 판단, 2026-09-14) ────────────────────
 * `MAX_VIDEO_MB` 는 **yt-dlp 가 서버에서 직접 내려받을 때**의 상한이다. 그 경로는 nginx 를
 * 지나지 않으므로 300MB 가 말이 된다. 그런데 **사용자 업로드는 nginx 를 통과**하고, 운영
 * 설정은 `client_max_body_size 32m` 이다(vhost 를 직접 읽어 확인했다).
 *
 * 앱이 300MB 를 받겠다고 해 봐야 **32MB 를 넘는 순간 nginx 가 먼저 끊는다.** 그때 돌아오는
 * 것은 우리 `{success,data,message}` 봉투가 아니라 **nginx 의 HTML 413** 이라 화면의
 * `errorMessage` 가 엉뚱한 말을 한다 — 사용자는 왜 안 되는지 끝내 알 수 없다.
 *
 * 그래서 **앱이 먼저, 더 낮게** 막는다. 30MB 인 이유: `client_max_body_size` 는 파일이 아니라
 * **요청 본문 전체**에 걸린다 — 멀티파트 경계·다른 필드가 함께 실리므로 32MB 짜리 파일은
 * 32m 를 넘는다. 여유를 2MB 둔다.
 *
 * ⚠️ 더 큰 영상을 받으려면 **nginx 와 이 값을 함께** 올려야 한다(sudo 필요).
 *    한쪽만 올리면 같은 증상으로 되돌아온다.
 */
const UPLOAD_VIDEO_MAX_BYTES = 30 * 1024 * 1024

/**
 * 영상 저장. 길이 상한은 URL 인제스트와 같은 `MAX_VIDEO_SEC` 이고, **크기 상한은 위의
 * 업로드 전용 값**이다(nginx 가 먼저 끊는 것을 막는다).
 *
 * 길이는 파일을 다 받은 **뒤에** 본다(앞머리만으로는 알 수 없다). 길면 지우고 400 이다.
 * ffprobe 가 실패하면(`null`) **통과시킨다** — 길이를 못 읽는다고 업로드를 막으면 멀쩡한
 * 영상이 통째로 거절된다(`hasFreeSpace` 와 같은 판단).
 */
export async function setRecipeVideo(
  userId: string,
  recipeId: string,
  file: File,
): Promise<RecipeDetailDto | null> {
  // `readMaxVideoMb()` 를 쓰지 않는다 — 위 주석 참고(그건 yt-dlp 경로의 상한이다).
  const maxBytes = UPLOAD_VIDEO_MAX_BYTES
  const maxSec = readMaxVideoSec()

  return replaceMedia(userId, recipeId, 'videoPath', async () => {
    const dir = await ensureDir(userVideosDir(userId))
    const stored = await writeUpload(file, dir, 'upload', maxBytes, sniffVideoExt, () => {
      throw new InvalidInputError('영상은 MP4 · WebM 만 올릴 수 있습니다')
    })

    const abs = resolveInsideDataRoot(stored, { mustExist: true })
    const duration = await probeDurationSec(abs).catch(() => null)
    if (duration !== null && duration > maxSec) {
      await removeStoredFiles([stored])
      throw new InvalidInputError(`영상은 ${Math.floor(maxSec / 60)}분 이하여야 합니다`)
    }
    return stored
  })
}

export async function clearRecipeVideo(userId: string, recipeId: string): Promise<RecipeDetailDto | null> {
  return clearMedia(userId, recipeId, 'videoPath')
}

/**
 * `Content-Length` 로 **미리** 자른다.
 *
 * Next 의 `request.formData()` 는 멀티파트 본문을 먼저 버퍼링한다 — 상한을 넘는 업로드를
 * 그대로 받아 들이면 파싱이 끝난 뒤에야 거절하게 되고, 그동안 그 바이트가 전부 메모리에
 * 올라간다. 헤더가 거짓일 수 있으므로 `writeUpload` 가 실제 바이트로 한 번 더 센다.
 *
 * 헤더가 없으면 `null`(통과) — 있는 값만 믿고 자른다.
 */
export function declaredTooLarge(request: Request, maxBytes: number): boolean {
  const raw = request.headers.get('content-length')
  if (raw === null) return false
  const n = Number(raw)
  return Number.isFinite(n) && n > maxBytes
}

export function recipeVideoMaxBytes(): number {
  return readMaxVideoMb() * 1024 * 1024
}
