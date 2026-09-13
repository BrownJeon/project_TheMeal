/**
 * 프로필 사진 저장 (피드백 3-3, 참고: `bjj-trainning`).
 *
 * ── 어디에 두고, 어떻게 내보내나 ────────────────────────────────────────────
 * 파일은 `DATA_ROOT/users/<userId>/photos/` 안에만 있고 **경로를 URL 로 노출하지 않는다.**
 * 그 트리를 정적 서빙으로 열면 바로 옆 `users/<남의id>/cookies/instagram.txt`(그 계정 전체에
 * 대한 로그인 자격)까지 열린다. 그래서 레시피 썸네일과 **같은 방식**으로 라우트가 세션의
 * userId 로만 경로를 만들어 내보낸다(`api/files/recipes/:id/thumb`).
 *
 * 소유자 검사는 **경로 자체가 한다** — 요청 본문·쿼리에서 사용자 id 를 받지 않는다
 * (`instagramCookie.ts` 와 같은 판단).
 *
 * ── 저장 위치를 DB 에 남기는 이유 ───────────────────────────────────────────
 * `UserSetting`(userId+key) 한 행에 **DATA_ROOT 상대 경로**를 적는다. 디렉터리를 뒤져
 * `avatar.*` 를 찾는 방법도 있지만, 그러면 확장자마다 파일이 남아 **어느 것이 현재 사진인지**
 * 파일시스템이 답해야 한다. 행 하나면 그 질문이 사라지고, 이전 파일을 지울 대상도 분명해진다.
 * `ProfileDto` 에 필드를 넣지 않은 것은 계약(`src/types/api.ts`)이 Leader 소유라서다
 * → **Leader 보고 항목**.
 *
 * ── 파일명에 난수를 붙이는 이유 ─────────────────────────────────────────────
 * 같은 이름으로 덮어쓰면 브라우저·WebView 가 **한 시간 동안 옛 사진을 보여 준다**(`serveFile`
 * 의 `max-age=3600`). 새 이름으로 쓰고 옛 파일을 지우면 캐시 문제가 구조적으로 없어진다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { resolveInsideDataRoot } from '@/lib/ai/visionClient'
import { ensureDir, toDataRootRelative, userPhotosDir } from '@/lib/ingest/paths'
import { removeStoredFiles } from '@/lib/storage/removeStored'

export const AVATAR_SETTING_KEY = 'profile.avatar'

/**
 * 5MB. 요즘 폰 사진은 그보다 크지만 **프로필 사진은 화면에서 48px 로 보인다** — 원본을
 * 그대로 받아 두면 개인 NAS 디스크만 찬다. 넘으면 사용자에게 줄여 달라고 말한다.
 */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

/** 확장자는 **선언이 아니라 판정 결과**다(아래 `sniffImageType` 참고). */
const TYPE_EXT: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/**
 * 파일 앞머리 바이트로 실제 형식을 본다.
 *
 * **`file.type`·파일명 확장자를 믿지 않는다.** 둘 다 클라이언트가 자유롭게 적는 값이라
 * `image/png` 라고 말하는 HTML 파일을 그대로 저장할 수 있다. 저장된 파일은 나중에 이
 * 서버가 내보내므로(`serveFile`), 이미지가 아닌 것을 이미지 자리에 두면 안 된다.
 *
 * 알 수 없는 형식이면 `null` → 호출부가 400.
 */
export function sniffImageType(head: Uint8Array): string | null {
  const at = (i: number) => (i < head.length ? head[i] : -1)
  // JPEG: FF D8 FF
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.every((b, i) => at(i) === b)) return 'image/png'
  // WebP: "RIFF" .... "WEBP"
  const riff = [0x52, 0x49, 0x46, 0x46]
  const webp = [0x57, 0x45, 0x42, 0x50]
  if (riff.every((b, i) => at(i) === b) && webp.every((b, i) => at(8 + i) === b)) return 'image/webp'
  return null
}

/** 지금 저장된 프로필 사진의 DATA_ROOT 상대 경로. 없으면 null. */
export async function readAvatarPath(userId: string): Promise<string | null> {
  const row = await prisma.userSetting.findUnique({
    where: { userId_key: { userId, key: AVATAR_SETTING_KEY } },
    select: { value: true },
  })
  const value = row?.value?.trim()
  return value ? value : null
}

export interface AvatarState {
  present: boolean
  /** 캐시 무효화용 — 화면이 `?v=` 에 실어 새 사진을 즉시 보게 한다. */
  updatedAt: string | null
}

export async function readAvatarState(userId: string): Promise<AvatarState> {
  const row = await prisma.userSetting.findUnique({
    where: { userId_key: { userId, key: AVATAR_SETTING_KEY } },
    select: { value: true, updatedAt: true },
  })
  if (!row || row.value.trim() === '') return { present: false, updatedAt: null }
  return { present: true, updatedAt: row.updatedAt.toISOString() }
}

/**
 * 업로드 저장. **새 파일을 먼저 쓰고, 성공한 뒤에 옛 파일을 지운다** — 순서를 뒤집으면
 * 쓰기가 실패했을 때 사진이 통째로 사라진다.
 *
 * Prisma 의 cascade 는 행만 지운다(파일은 남는다) — 그래서 지우기를 여기서 직접 한다
 * (`removeStored.ts` 머리말과 같은 이유).
 */
export async function saveAvatar(userId: string, file: File): Promise<AvatarState> {
  if (file.size <= 0) throw new InvalidInputError('빈 파일입니다')
  if (file.size > AVATAR_MAX_BYTES) {
    throw new InvalidInputError(`사진은 ${Math.round(AVATAR_MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  // `file.size` 는 클라이언트가 말한 값이 아니라 실제로 받은 바이트지만, 스트림을 다 읽은
  // 뒤 한 번 더 본다(멀티파트 파싱이 다른 길이를 줄 가능성을 닫는다).
  if (bytes.byteLength > AVATAR_MAX_BYTES) {
    throw new InvalidInputError(`사진은 ${Math.round(AVATAR_MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
  }

  const type = sniffImageType(bytes)
  if (type === null) {
    throw new InvalidInputError('이미지 파일(JPG·PNG·WebP)만 올릴 수 있습니다')
  }

  const previous = await readAvatarPath(userId)
  const dir = await ensureDir(userPhotosDir(userId))
  // 파일명은 **우리가 만든다** — 사용자가 보낸 이름은 경로 조작·확장자 위장의 손잡이다.
  const abs = resolveInsideDataRoot(
    path.join(dir, `avatar-${randomBytes(8).toString('hex')}${TYPE_EXT[type]}`),
    { mustExist: false },
  )
  await fs.writeFile(abs, bytes, { mode: 0o600 })

  const relative = toDataRootRelative(abs)
  await prisma.userSetting.upsert({
    where: { userId_key: { userId, key: AVATAR_SETTING_KEY } },
    create: { userId, key: AVATAR_SETTING_KEY, value: relative },
    update: { value: relative },
  })

  if (previous !== null && previous !== relative) await removeStoredFiles([previous])
  return readAvatarState(userId)
}

/** 삭제. 없어도 200 이다(지우기는 몇 번 눌러도 같은 결과여야 한다). */
export async function deleteAvatar(userId: string): Promise<AvatarState> {
  const previous = await readAvatarPath(userId)
  await prisma.userSetting.deleteMany({ where: { userId, key: AVATAR_SETTING_KEY } })
  if (previous !== null) await removeStoredFiles([previous])
  return { present: false, updatedAt: null }
}
