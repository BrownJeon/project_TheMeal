/**
 * `DATA_ROOT` 안의 저장 파일을 지운다.
 *
 * **왜 따로 필요한가**: Prisma 의 `onDelete: Cascade` 는 **행만** 지운다. 레시피를 지워도
 * `users/<id>/videos/*.mp4` 는 그대로 남는다 — 영상 한 건이 30MB 라(2026-09-12 실측)
 * 지우고 다시 받는 것을 반복하면 디스크만 계속 찬다.
 *
 * **지우기는 실패해도 삭제를 되돌리지 않는다.** 사용자가 원한 것은 "레시피를 지우는 것"이고,
 * 파일이 안 지워졌다고 레시피를 되살리면 그게 더 이상하다. 실패는 로그로 남긴다.
 *
 * ⚠️ 서버 전용 모듈이다.
 */
import { unlink } from 'node:fs/promises'

import { resolveInsideDataRoot } from '@/lib/ai/visionClient'

export async function removeStoredFiles(paths: readonly (string | null | undefined)[]): Promise<void> {
  for (const p of paths) {
    if (!p) continue
    try {
      // DB 에서 읽은 값이라도 검증을 거친다 — 경로가 오염됐을 때 `DATA_ROOT` 밖을
      // 지우는 일만은 없어야 한다.
      const abs = resolveInsideDataRoot(p, { mustExist: true })
      await unlink(abs)
    } catch (e) {
      // 이미 없는 파일(ENOENT)도 여기로 온다 — 그건 정상이므로 조용히 넘어가도 되지만,
      // 원인을 구분하려면 로그가 있어야 한다.
      console.warn('[storage] 저장 파일 삭제 실패(무시하고 진행):', p, (e as Error).message)
    }
  }
}
