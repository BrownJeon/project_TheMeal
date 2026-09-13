/**
 * 인제스트가 쓰는 `DATA_ROOT` 하위 경로 — **경로를 문자열로 조립하는 곳은 여기 하나뿐**이다.
 *
 * 왜 한 곳에 모으나(CLAUDE.md 금기 "DATA_ROOT 밖 경로 접근"):
 * 파이프라인은 사용자 id·잡 id·yt-dlp 가 정한 파일명으로 경로를 만든다. 그 조립이 모듈마다
 * 흩어지면 언젠가 한 곳이 검사를 빼먹고, 그 한 곳이 임의 파일 쓰기가 된다. 그래서
 *   ① id 는 `[A-Za-z0-9_-]` 만 허용한다 — 경로 구분자·`..` 가 **애초에 들어올 수 없다**
 *   ② 만든 경로는 전부 `resolveInsideDataRoot` 로 다시 검증한다(심볼릭 링크 포함)
 * 두 겹으로 막는다.
 *
 * 그리고 **프레임은 잡별 디렉터리 하나에만 쓴다**. `visionClient` 가 이미지들의 공통
 * 디렉터리를 Claude 의 cwd 로 넘기고 **그 cwd 가 곧 Read 권한 경계**이기 때문이다
 * ([[claude-cli-read-scope]]). 여러 잡·여러 사용자의 파일을 한 호출에 섞으면
 * `commonDirOf` 가 던지고, 안 던진다면 그게 더 나쁜 상황이다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { constants as FS } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

import { DataPathError, getDataRoot, resolveInsideDataRoot } from '@/lib/ai/visionClient'

/** cuid 와 우리가 만드는 파일명이 모두 이 집합 안에 있다. 경로 구분자·점 연속은 불가. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

export function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID.test(value)) {
    throw new DataPathError(
      `${label} 이(가) 경로에 쓸 수 없는 값입니다: ${String(value).slice(0, 80)}`,
      '요청을 처리할 수 없습니다.',
    )
  }
  return value
}

/** 잡 임시 루트. **잡이 끝나면 통째로 지운다**(성공·실패·취소 모두). */
export function jobTmpDir(jobId: string): string {
  return path.join(getDataRoot(), 'tmp', assertSafeId(jobId, 'jobId'))
}

/** 프레임 전용 디렉터리 — 이 디렉터리가 그 잡의 Claude Read 권한 경계가 된다. */
export function jobFramesDir(jobId: string): string {
  return path.join(jobTmpDir(jobId), 'frames')
}

export function userVideosDir(userId: string): string {
  return path.join(getDataRoot(), 'users', assertSafeId(userId, 'userId'), 'videos')
}

export function userThumbsDir(userId: string): string {
  return path.join(getDataRoot(), 'users', assertSafeId(userId, 'userId'), 'thumbs')
}

export function userCookiesDir(userId: string): string {
  return path.join(getDataRoot(), 'users', assertSafeId(userId, 'userId'), 'cookies')
}

/**
 * 사진(프로필 사진·식사 사진). `DATA_ROOT` 구조상 `users/<id>/photos` 다(CLAUDE.md).
 *
 * ⚠️ **이 디렉터리는 Claude 비전이 읽는 자리이기도 하다.** 사용자가 올린 파일을 여기 두면
 * 나중에 사진 칼로리(Phase 6)의 `commonDirOf` 가 이 디렉터리를 cwd 로 잡을 수 있다 —
 * 그래서 이 아래에는 **이미지만** 둔다(쿠키·텍스트는 `cookies/` 로).
 */
export function userPhotosDir(userId: string): string {
  return path.join(getDataRoot(), 'users', assertSafeId(userId, 'userId'), 'photos')
}

/**
 * 공유 산출물(§7-1(6) · Phase 7). 화면이 만든 1080×1350 카드 이미지가 여기 쌓인다.
 *
 * **`photos/` 와 나눠 둔다.** 그 디렉터리는 Claude 비전의 Read 권한 경계가 될 수 있는
 * 자리라(위 주석) 사용자가 올린 사진만 있어야 하고, 공유 산출물은 비전이 볼 일이 없다.
 * 섞어 두면 사진 칼로리 한 번에 공유본까지 모델에 넘어간다.
 *
 * ⚠️ 여기 파일은 **`SharePost` 행이 유일한 참조**다. 행이 사라지면(레시피 삭제 cascade)
 * 파일도 같이 지워야 한다 — `lib/recipes/service.ts` 의 `deleteRecipe` 가 그 일을 한다.
 */
export function userShareDir(userId: string): string {
  return path.join(getDataRoot(), 'users', assertSafeId(userId, 'userId'), 'share')
}

/** DATA_ROOT 안임을 확인한 뒤 만든다. 이미 있으면 아무것도 하지 않는다. */
export async function ensureDir(absDir: string): Promise<string> {
  const safe = resolveInsideDataRoot(absDir, { mustExist: false })
  await fs.mkdir(safe, { recursive: true, mode: 0o700 })
  // 생성 후 다시 검증한다 — 그 사이 누군가 심볼릭 링크를 심었을 가능성까지 닫는다.
  return resolveInsideDataRoot(safe, { mustExist: true })
}

/** 잡 임시 디렉터리 정리. 없어도 조용히 지나간다(정리는 몇 번 불려도 같아야 한다). */
export async function removeDirIfInside(absDir: string): Promise<void> {
  let safe: string
  try {
    safe = resolveInsideDataRoot(absDir, { mustExist: true })
  } catch {
    return
  }
  // DATA_ROOT 자체를 지우는 사고를 원천 차단한다.
  const root = getDataRoot()
  if (safe === root || !safe.startsWith(root + path.sep)) return
  await fs.rm(safe, { recursive: true, force: true }).catch(() => {})
}

/**
 * DB 에 저장할 상대 경로(`users/<id>/videos/x.mp4`).
 *
 * 절대 경로를 저장하지 않는 이유: `DATA_ROOT` 가 바뀌면(이사·마운트 변경) 저장된 경로가
 * 전부 무효가 된다. 상대 경로면 `resolveInsideDataRoot` 가 그때의 루트로 다시 해석한다.
 */
export function toDataRootRelative(absPath: string): string {
  const safe = resolveInsideDataRoot(absPath, { mustExist: false })
  return path.relative(getDataRoot(), safe)
}

/**
 * 파일을 DATA_ROOT 안의 다른 위치로 옮긴다.
 *
 * `rename` 이 다른 파일시스템 사이에서 `EXDEV` 로 실패하므로 복사+삭제로 떨어진다 —
 * tmp 와 users 가 같은 마운트인 지금은 안 타지만, 나중에 tmp 를 로컬 디스크로 옮기면
 * 그때 조용히 깨진다.
 */
export async function moveInsideDataRoot(srcAbs: string, destAbs: string): Promise<string> {
  const src = resolveInsideDataRoot(srcAbs, { mustExist: true })
  const dest = resolveInsideDataRoot(destAbs, { mustExist: false })
  await fs.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 })
  try {
    await fs.rename(src, dest)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    await fs.copyFile(src, dest, FS.COPYFILE_FICLONE)
    await fs.unlink(src).catch(() => {})
  }
  return dest
}

export async function copyInsideDataRoot(srcAbs: string, destAbs: string): Promise<string> {
  const src = resolveInsideDataRoot(srcAbs, { mustExist: true })
  const dest = resolveInsideDataRoot(destAbs, { mustExist: false })
  await fs.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 })
  await fs.copyFile(src, dest)
  return dest
}

/**
 * 디스크 여유 검사 — 다운로드 **전에** 본다.
 *
 * 검사 자체가 실패하면 **통과시킨다**. 여유 공간을 못 읽는다고 기능을 막으면, 실제로는
 * 멀쩡한 서버에서 인제스트가 통째로 죽는다(bjj 와 같은 판단).
 */
export async function hasFreeSpace(absDir: string, minBytes: number): Promise<boolean> {
  try {
    const stat = await fs.statfs(absDir)
    return Number(stat.bavail) * Number(stat.bsize) >= minBytes
  } catch (e) {
    console.warn('[ingest/paths] 디스크 여유 공간 확인 실패(통과 처리):', (e as Error).message)
    return true
  }
}
