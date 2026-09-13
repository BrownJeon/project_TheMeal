/**
 * 공유 산출물 저장 — 화면이 만든 카드 이미지를 `users/<id>/share/` 에 둔다(§7-1(6)).
 *
 * ── 업로드 파일을 믿지 않는다 ────────────────────────────────────────────────
 * 확장자·`Content-Type` 은 클라이언트가 자유롭게 적는 값이다. **형식은 앞머리 바이트로만
 * 판정**하고(`sniffImageType`), **파일명은 우리가 만든다** — 사용자가 보낸 이름은 경로
 * 조작·확장자 위장의 손잡이다(`saveAvatar`·`savePhoto` 와 같은 규약).
 *
 * 이 파일은 나중에 **우리가 다시 내보낸다**(`GET /api/files/share/:id`). 이미지가 아닌 것을
 * 이미지 자리에 두면 그 서빙이 곧 임의 파일 배포가 된다.
 *
 * ── PNG·JPEG 만 ─────────────────────────────────────────────────────────────
 * 프로필 사진(`saveAvatar`)은 WebP 도 받지만 여기는 **우리 화면이 만든 것만** 들어온다.
 * Leader 판단 ④ 가 정한 두 형식뿐이다 — 썸네일이 있으면 JPEG(q0.92), 색면 카드는 PNG.
 * 받는 형식을 좁혀 두면 나중에 "WebP 공유본은 왜 인스타가 안 받지" 같은 일이 생기지 않는다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { SHARE_IMAGE_MAX_BYTES } from '@/types/api'
import { InvalidInputError } from '@/lib/dates'
import { resolveInsideDataRoot } from '@/lib/ai/visionClient'
import { ensureDir, toDataRootRelative, userShareDir } from '@/lib/ingest/paths'
import { sniffImageType } from '@/lib/storage/avatar'

/** 확장자는 **선언이 아니라 판정 결과**다. */
const TYPE_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
} as const

export type ShareImageType = keyof typeof TYPE_EXT

/**
 * 앞머리 바이트로 형식을 보고 **PNG·JPEG 만** 통과시킨다. 그 외(WebP·GIF·HTML·mp4…)는 `null`.
 *
 * 판정 자체는 `sniffImageType` 하나뿐이다 — 매직 바이트 표를 여기 다시 적으면 두 벌이
 * 갈라져 한쪽만 고쳐진다.
 */
export function sniffShareImageType(head: Uint8Array): ShareImageType | null {
  const type = sniffImageType(head)
  return type === 'image/png' || type === 'image/jpeg' ? type : null
}

/**
 * 업로드된 카드 이미지를 `users/<userId>/share/` 에 저장하고 **DATA_ROOT 상대 경로**를
 * 돌려준다(절대 경로를 DB 에 넣지 않는 이유는 `toDataRootRelative` 주석 참고).
 *
 * 저장만 한다 — `SharePost` 행을 만드는 것은 호출부(`createSharePost`)이고, **행을 만들지
 * 못하면 호출부가 이 파일을 지운다**(아무도 참조할 수 없는 파일을 남기지 않는다).
 */
export async function saveShareImage(userId: string, file: File): Promise<string> {
  if (file.size <= 0) throw new InvalidInputError('빈 파일입니다')
  const limitMb = Math.round(SHARE_IMAGE_MAX_BYTES / (1024 * 1024))
  if (file.size > SHARE_IMAGE_MAX_BYTES) {
    throw new InvalidInputError(`공유 이미지는 ${limitMb}MB 이하여야 합니다`)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  // `file.size` 는 클라이언트가 말한 값이 아니라 실제로 받은 바이트지만, 스트림을 다 읽은
  // 뒤 한 번 더 본다(멀티파트 파싱이 다른 길이를 줄 가능성을 닫는다 — `saveAvatar` 와 동일).
  if (bytes.byteLength > SHARE_IMAGE_MAX_BYTES) {
    throw new InvalidInputError(`공유 이미지는 ${limitMb}MB 이하여야 합니다`)
  }

  const type = sniffShareImageType(bytes)
  if (type === null) {
    throw new InvalidInputError('공유 카드는 PNG · JPEG 이미지만 저장할 수 있습니다')
  }

  const dir = await ensureDir(userShareDir(userId))
  const abs = resolveInsideDataRoot(
    path.join(dir, `card-${randomBytes(8).toString('hex')}${TYPE_EXT[type]}`),
    { mustExist: false },
  )
  await fs.writeFile(abs, bytes, { mode: 0o600 })
  return toDataRootRelative(abs)
}
