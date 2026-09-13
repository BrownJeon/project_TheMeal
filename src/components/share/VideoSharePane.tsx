'use client'

/**
 * 원본 영상 공유 (가이드 §6-3).
 *
 * **새 미디어 파이프라인을 만들지 않는다**(Leader 판단 ③). Phase 3 이 저장해 둔 원본 mp4 를
 * `recipeVideoUrl(id)`(소유자 검사 + Range)로 그대로 내보내고, 서버도 그 경로를 기록만 한다
 * (`kind=VIDEO` 는 **파일을 올리지 않는다**).
 *
 * 저장과 공유가 다른 길을 쓰는 이유:
 *   - **저장**은 `<a download>` 로 브라우저가 스트리밍해 받는다. `MAX_VIDEO_MB=300` 인데
 *     Blob 으로 메모리에 올리면 모바일 WebView 가 조용히 죽는다.
 *   - **공유**는 `File` 객체가 있어야 해서 그때만 받아 온다. 그래서 진행률과 취소가 필요하다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import GeneratingBlock from '@/components/recommend/GeneratingBlock'
import { Btn, BtnRow, Card } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { recipeThumbUrl, recipeVideoUrl, type RecipeDetailDto } from '@/types/api'
import { fetchVideoBytes, fetchVideoFile, fmtMegabytes, recordShare } from './shareActions'
import { fileNameOf } from './shareCardView'
import { detectShareMode, downloadFromUrl, shareFile, type ShareMode } from './shareTargets'

/**
 * 이 크기를 넘으면 `navigator.share` 를 **시도하지 않는다**. 모바일 WebView 에서 큰 Blob 을
 * 만들면 탭이 조용히 죽어서, 실패보다 나쁜 "아무 일도 안 일어남"이 된다.
 */
const SHARE_MAX_BYTES = 80 * 1024 * 1024

export default function VideoSharePane({
  recipe,
  caption,
  onToast,
}: {
  recipe: RecipeDetailDto
  caption: string
  onToast: (message: string) => void
}) {
  const [bytes, setBytes] = useState<number | null>(null)
  const [mode, setMode] = useState<ShareMode | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ received: number; total: number | null } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const fileName = useMemo(() => fileNameOf(recipe.title, 'mp4'), [recipe.title])

  useEffect(() => {
    const ac = new AbortController()
    fetchVideoBytes(recipe.id, ac.signal)
      .then(setBytes)
      // HEAD 실패는 **용량 줄만 생략**한다 — 공유는 그대로 간다.
      .catch(() => {})
    return () => ac.abort()
  }, [recipe.id])

  useEffect(() => {
    // **형식이 바뀌면 다시 묻는다**(가이드 §6-4): `image/png` 는 되고 `video/mp4` 는 안 되는
    // 안드로이드가 있다. 30MB 를 받아 보고 물을 수는 없으니 **같은 MIME 의 빈 파일**로
    // 묻는다 — `canShare` 는 바이트가 아니라 형식을 본다.
    const probe = new File([new Uint8Array(0)], fileName, { type: 'video/mp4' })
    setMode(detectShareMode(probe))
  }, [fileName])

  useEffect(() => () => abortRef.current?.abort(), [])

  const record = useCallback(() => {
    // 기록 실패는 **공유의 실패가 아니다** — 되돌리지 않고 조용히 알리기만 한다.
    void recordShare(recipe.id, { kind: 'VIDEO', caption, file: null }).catch(() =>
      onToast('공유 기록을 남기지 못했습니다'),
    )
  }, [caption, onToast, recipe.id])

  const tooBig = bytes !== null && bytes > SHARE_MAX_BYTES
  const canShare = mode !== null && mode !== 'download' && !tooBig

  function onSave() {
    downloadFromUrl(recipeVideoUrl(recipe.id), fileName)
    onToast('영상을 저장하고 있어요')
    record()
  }

  async function onShare() {
    if (busy) return
    setBusy(true)
    const ac = new AbortController()
    abortRef.current = ac
    setProgress({ received: 0, total: bytes })
    try {
      const file = await fetchVideoFile(recipe.id, fileName, {
        signal: ac.signal,
        onProgress: (received, total) => setProgress({ received, total }),
      })
      const outcome = await shareFile(file, { title: recipe.title, text: caption })
      if (outcome.kind === 'cancelled') return
      if (outcome.kind === 'retry') {
        onToast('다시 눌러 주세요')
        return
      }
      if (outcome.kind === 'downloaded') {
        onToast(
          outcome.fallback ? '공유 시트를 열지 못해 영상을 저장했습니다' : '영상을 저장했어요',
        )
      }
      record()
    } catch (e) {
      if (!isAbort(e)) onToast(errorMessage(e))
    } finally {
      abortRef.current = null
      setProgress(null)
      setBusy(false)
    }
  }

  return (
    <>
      {/* 상세화면의 영상 블록과 **같은 마크업**이다 — 같은 영상이 화면마다 다르게 잘리면 안 된다. */}
      {/* 자막 트랙이 없다 — 사용자가 올린 SNS 영상이라 자막이 존재하지 않는다. */}
      <video
        src={recipeVideoUrl(recipe.id)}
        poster={recipe.hasThumb ? recipeThumbUrl(recipe.id) : undefined}
        controls
        playsInline
        preload="metadata"
        className="mt-3 aspect-[var(--media-ar)] w-full rounded-[14px] bg-black object-contain"
      />

      <p className="mt-2 text-center text-[12.5px] text-ink3">
        원본 영상을 그대로 내보냅니다{bytes === null ? '' : ` · 약 ${fmtMegabytes(bytes)}`}
      </p>

      {progress !== null ? (
        progress.total === null ? (
          <GeneratingBlock
            label="영상을 받는 중…"
            hint="공유 시트에 넘기려면 파일을 한 번 받아야 합니다."
            onCancel={() => abortRef.current?.abort()}
          />
        ) : (
          <Card flat className="mt-3">
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 text-[13.5px] font-medium">영상을 받는 중…</span>
              <span className="flex-none text-xs tabular-nums text-ink3">
                {fmtMegabytes(progress.received)} / {fmtMegabytes(progress.total)}
              </span>
            </div>
            <Btn variant="ghost" onClick={() => abortRef.current?.abort()} className="mt-3 w-full">
              취소
            </Btn>
          </Card>
        )
      ) : null}

      <BtnRow>
        <Btn variant={canShare ? 'ghost' : 'primary'} onClick={onSave} disabled={busy}>
          영상 저장
        </Btn>
        {canShare ? (
          <Btn onClick={() => void onShare()} disabled={busy}>
            {busy ? '준비 중…' : '공유하기'}
          </Btn>
        ) : null}
      </BtnRow>

      <p className="mt-2 text-[12px] leading-relaxed text-ink3">
        {tooBig
          ? `영상이 커서(${fmtMegabytes(bytes ?? 0)}) 공유 시트로 보내면 실패할 수 있습니다 — 저장 후 올려 주세요`
          : canShare
            ? '앱에서는 공유 시트로 바로 올릴 수 있습니다'
            : '이 브라우저는 파일 공유를 지원하지 않습니다 — 영상을 저장해 올려 주세요'}
      </p>
    </>
  )
}
