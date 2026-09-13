'use client'

/**
 * 공유 기록 저장 — `POST /api/recipes/:id/share-card` (설계안 §10 · Leader 판단 ③).
 *
 * **공유가 끝난 뒤 백그라운드로** 부른다. 순서를 뒤집으면 두 가지가 깨진다:
 *   ① 업로드 왕복(수백 KB~수 MB)이 **사용자 제스처를 소진**해 `navigator.share` 가 거절된다
 *   ② 사용자가 공유 시트에서 취소했는데 "내보냈다"는 기록이 남는다
 *
 * 그래서 **여기 실패는 공유 자체의 실패가 아니다.** 화면은 조용한 토스트로만 알리고
 * 되돌리지 않는다.
 */
import { apiUpload } from '@/components/common/api'
import type { ShareKind, SharePostDto } from '@/types/api'
import { recipeVideoUrl } from '@/types/api'

/**
 * `multipart/form-data` 하나로 두 갈래를 보낸다(서버가 한 엔드포인트로 받는다).
 *   IMAGE : `file` + `kind=IMAGE` + `caption`
 *   VIDEO : `kind=VIDEO` + `caption`   ← **파일을 올리지 않는다.** 영상은 이미 서버에 있다.
 */
export async function recordShare(
  recipeId: string,
  input: { kind: ShareKind; caption: string; file: File | null },
): Promise<SharePostDto> {
  const form = new FormData()
  form.append('kind', input.kind)
  // 빈 캡션은 서버가 `null` 로 접는다(`parseCaption`) — 화면이 따로 판단하지 않는다.
  form.append('caption', input.caption)
  if (input.file !== null) form.append('file', input.file, input.file.name)

  return apiUpload<SharePostDto>(
    `/api/recipes/${encodeURIComponent(recipeId)}/share-card`,
    form,
  )
}

/**
 * 영상 용량을 `HEAD` 로 묻는다(가이드 §6-3).
 *
 * 실패하면 `null` — **용량 줄만 생략**하고 공유는 그대로 간다. `Content-Length` 가 없는
 * 응답(청크 전송)도 `null` 이다.
 */
export async function fetchVideoBytes(
  recipeId: string,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    const res = await fetch(recipeVideoUrl(recipeId), {
      method: 'HEAD',
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return null
    const len = Number(res.headers.get('content-length'))
    return Number.isFinite(len) && len > 0 ? len : null
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    return null
  }
}

/** `31.0 MB`. 소수 한 자리 — 영상 용량은 자릿수가 흔들리면 줄이 들썩인다. */
export function fmtMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * 영상을 메모리로 받는다(공유 시트에 넘길 `File` 이 필요할 때만).
 *
 * `Content-Length` 가 있으면 진행률을 `onProgress` 로 흘리고, 없으면 `null` 을 흘려
 * 호출부가 **경과 초 + 취소**로 떨어지게 한다. `AbortController` 로 실제로 끊을 수 있다.
 */
export async function fetchVideoFile(
  recipeId: string,
  fileName: string,
  opts: { signal?: AbortSignal; onProgress?: (received: number, total: number | null) => void },
): Promise<File> {
  const res = await fetch(recipeVideoUrl(recipeId), {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: opts.signal,
  })
  if (!res.ok) throw new Error('영상을 받지 못했습니다')

  const lenHeader = Number(res.headers.get('content-length'))
  const total = Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : null

  const reader = res.body?.getReader()
  if (!reader) {
    // 스트림을 못 읽는 환경 — 통째로 받는다(진행률은 없다).
    const blob = await res.blob()
    return new File([blob], fileName, { type: blob.type || 'video/mp4' })
  }

  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      received += value.byteLength
      opts.onProgress?.(received, total)
    }
  }
  // `BlobPart[]` 로 넘기려면 각 조각이 `ArrayBuffer` 기반이어야 한다(TS 의 `Uint8Array`
  // 기본 제네릭은 `ArrayBufferLike` 라 그대로는 안 받는다 — 서버 쪽이 같은 함정을 기록해 뒀다).
  const blob = new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? 'video/mp4' })
  return new File([blob], fileName, { type: blob.type })
}
