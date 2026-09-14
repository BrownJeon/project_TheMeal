'use client'

/**
 * 레시피 **사진·영상 첨부** 필드 (task-014 가이드 §3).
 *
 * ── 붙이기 전에는 한 줄, 붙이면 커진다 ─────────────────────────────────────
 * 4:5 미리보기 칸을 상시로 두면 410px 을 먹어 **재료가 통째로 접히는 선 밖으로 나간다**
 * (시트의 가시 높이는 화면 전체가 아니라 `88dvh` ≈ 686px 이다). 그래서 첨부 전에는
 * 버튼 한 줄이고, 사용자가 쓴 만큼만 자리를 낸다.
 *
 * ── 등록과 수정이 다르다. 그 차이를 화면이 말한다 ───────────────────────────
 *   수정: 파일을 고르는 즉시 `POST /api/recipes/:id/photo|video` (레시피가 이미 있다)
 *   등록: **들고만 있다가** 저장 직후에 붙인다 (`POST /api/recipes` 는 JSON 전용이다)
 * `ProfileAvatar`(즉시) / `PhotoPane`(저장 시 이어붙임)이 이미 가진 비대칭과 같다.
 *
 * ── 앱/웹 분기를 만들지 않는다 ─────────────────────────────────────────────
 * `capture` 를 **붙이지 않는다**(붙이면 갤러리 선택지가 사라진다). 안드로이드 WebView 는
 * `capture` 없는 file input 에서 카메라·갤러리 선택지를 스스로 띄운다
 * (`ProfileAvatar.tsx:16-19` 가 실측으로 확인한 사실). 그래서 입구는 종류당 하나면 된다.
 */
import { useEffect, useRef, useState } from 'react'
import ConfirmButton from '@/components/common/ConfirmButton'
import { ApiError, errorMessage, isAbort } from '@/components/common/api'
import { Field } from '@/components/common/ui'
import { RECIPE_PHOTO_MAX_BYTES, recipeThumbUrl } from '@/types/api'
import {
  deleteRecipePhoto,
  deleteRecipeVideo,
  uploadRecipePhoto,
  uploadRecipeVideo,
} from './recipeActions'
import type { RecipeDetailDto } from '@/types/api'

export type MediaKind = 'photo' | 'video'

/**
 * 413 은 **우리 봉투가 아닐 수 있다.** nginx 가 `client_max_body_size`(운영 32m) 를 넘는
 * 요청을 먼저 끊으면 HTML 이 돌아오고, `errorMessage(e)` 는 그때 `요청을 처리하지 못했습니다
 * (413)` 이라는 엉뚱한 말을 한다. 반대로 우리 라우트의 413 은 `MAX_VIDEO_MB`(기본 300MB)를
 * 말하는데 **운영에서 실제로 통과하는 상한은 32MB** 라 그 숫자도 사용자를 속인다.
 * 그래서 숫자를 말하지 않고, 사용자가 할 수 있는 일만 말한다.
 */
function mediaErrorMessage(e: unknown, kind: MediaKind): string {
  if (e instanceof ApiError && e.status === 413) {
    return kind === 'photo'
      ? '사진이 너무 커서 올리지 못했어요 — 더 작은 사진을 올려 주세요'
      : '영상이 너무 커서 올리지 못했어요 — 더 짧은 영상을 올려 주세요'
  }
  return errorMessage(e)
}

const MB = 1024 * 1024
const sizeText = (bytes: number): string =>
  bytes >= MB ? `${(bytes / MB).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`

const PHOTO_MAX_MB = Math.round(RECIPE_PHOTO_MAX_BYTES / MB)

export default function RecipeMediaField({
  recipeId,
  hasThumb,
  hasVideo,
  version,
  photoFile,
  videoFile,
  onPhotoFile,
  onVideoFile,
  onRecipe,
  onBusy,
  disabled = false,
  onToast,
}: {
  /** `null` 이면 **등록 모드** — 파일을 들고만 있다가 저장 직후에 붙인다. */
  recipeId: string | null
  hasThumb: boolean
  hasVideo: boolean
  /** 캐시 무효화 값(`RecipeDetailDto.updatedAt`). **빼면 한 시간 동안 옛 사진이 보인다.** */
  version: string | null
  photoFile: File | null
  videoFile: File | null
  onPhotoFile: (file: File | null) => void
  onVideoFile: (file: File | null) => void
  /** 수정 모드에서 업로드·삭제가 끝났을 때 — 응답의 레시피를 그대로 올려 보낸다. */
  onRecipe: (recipe: RecipeDetailDto) => void
  onBusy: (busy: boolean) => void
  disabled?: boolean
  onToast: (message: string) => void
}) {
  const photoInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  /** `URL.createObjectURL` 은 **직접 해제해야** 한다 — state 로만 들면 해제 시점을 놓친다. */
  const previewRef = useRef<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busyKind, setBusyKind] = useState<MediaKind | null>(null)
  const abortRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      abortRef.current?.()
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    },
    [],
  )

  // 등록 모드에서 시트가 초기화되면(`photoFile` 이 밖에서 null 로) 미리보기도 접는다.
  useEffect(() => {
    if (photoFile === null && previewRef.current) {
      URL.revokeObjectURL(previewRef.current)
      previewRef.current = null
      setPreview(null)
    }
  }, [photoFile])

  function setPreviewFor(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = file ? URL.createObjectURL(file) : null
    setPreview(previewRef.current)
  }

  function startBusy(kind: MediaKind) {
    setBusyKind(kind)
    onBusy(true)
  }
  function endBusy() {
    setBusyKind(null)
    onBusy(false)
    abortRef.current = null
  }

  function pickPhoto(file: File | null | undefined) {
    if (!file) return
    // **고르는 즉시 거른다** — 12MB 를 올리다 실패하는 왕복을 없앤다(`ProfileAvatar` 와 같다).
    if (file.size > RECIPE_PHOTO_MAX_BYTES) {
      onToast(`사진은 ${PHOTO_MAX_MB}MB 이하여야 합니다`)
      return
    }
    setPreviewFor(file)
    if (recipeId === null) {
      onPhotoFile(file)
      return
    }
    const had = hasThumb
    startBusy('photo')
    const controller = new AbortController()
    abortRef.current = () => controller.abort()
    void (async () => {
      try {
        const recipe = await uploadRecipePhoto(recipeId, file, { signal: controller.signal })
        onRecipe(recipe)
        onPhotoFile(null)
        setPreviewFor(null)
        onToast(had ? '사진을 바꿨어요 — 옛 사진은 지워졌어요' : '사진을 올렸어요')
      } catch (e) {
        setPreviewFor(null)
        if (!isAbort(e)) onToast(mediaErrorMessage(e, 'photo'))
      } finally {
        endBusy()
        if (photoInput.current) photoInput.current.value = ''
      }
    })()
  }

  function pickVideo(file: File | null | undefined) {
    if (!file) return
    // **영상 상한은 화면이 정하지 않는다**(계약 780-784행) — 서버·nginx 가 정한다.
    if (recipeId === null) {
      onVideoFile(file)
      return
    }
    const had = hasVideo
    startBusy('video')
    const controller = new AbortController()
    abortRef.current = () => controller.abort()
    void (async () => {
      try {
        const recipe = await uploadRecipeVideo(recipeId, file, { signal: controller.signal })
        onRecipe(recipe)
        onVideoFile(null)
        onToast(had ? '영상을 바꿨어요 — 옛 영상은 지워졌어요' : '영상을 올렸어요')
      } catch (e) {
        if (!isAbort(e)) onToast(mediaErrorMessage(e, 'video'))
      } finally {
        endBusy()
        if (videoInput.current) videoInput.current.value = ''
      }
    })()
  }

  function removePhoto() {
    if (recipeId === null) {
      onPhotoFile(null)
      setPreviewFor(null)
      return
    }
    startBusy('photo')
    void (async () => {
      try {
        onRecipe(await deleteRecipePhoto(recipeId))
        onPhotoFile(null)
        setPreviewFor(null)
        onToast('사진을 지웠어요')
      } catch (e) {
        onToast(mediaErrorMessage(e, 'photo'))
      } finally {
        endBusy()
      }
    })()
  }

  function removeVideo() {
    if (recipeId === null) {
      onVideoFile(null)
      return
    }
    startBusy('video')
    void (async () => {
      try {
        onRecipe(await deleteRecipeVideo(recipeId))
        onVideoFile(null)
        onToast('영상을 지웠어요')
      } catch (e) {
        onToast(mediaErrorMessage(e, 'video'))
      } finally {
        endBusy()
      }
    })()
  }

  const storedThumb = hasThumb ? recipeThumbUrl(recipeId ?? '', version) : null
  const photoShown = photoFile !== null || hasThumb
  const videoShown = videoFile !== null || hasVideo
  const locked = disabled || busyKind !== null

  return (
    <Field label="사진 · 영상">
      <div className="flex min-w-0 flex-col gap-2">
        {photoShown ? (
          <MediaRow
            kind="photo"
            label="사진"
            detail={
              photoFile
                ? recipeId === null
                  ? `${sizeText(photoFile.size)} · 저장할 때 함께 올립니다`
                  : sizeText(photoFile.size)
                : '저장된 사진'
            }
            thumb={preview ?? storedThumb}
            busy={busyKind === 'photo'}
            disabled={locked}
            resetKey={version ?? 'new'}
            onReplace={() => photoInput.current?.click()}
            onRemove={removePhoto}
            onArm={() => onToast('한 번 더 누르면 사진이 지워집니다')}
            onCancel={() => abortRef.current?.()}
          />
        ) : null}

        {videoShown ? (
          <MediaRow
            kind="video"
            label="영상"
            detail={
              videoFile
                ? recipeId === null
                  ? `${sizeText(videoFile.size)} · 저장할 때 함께 올립니다`
                  : sizeText(videoFile.size)
                : '저장된 영상'
            }
            // 방금 고른 영상은 클라이언트에서 프레임을 못 뽑는다 — 지어내지 않고 색면을 쓴다.
            thumb={videoFile === null ? storedThumb : null}
            play
            busy={busyKind === 'video'}
            disabled={locked}
            resetKey={version ?? 'new'}
            onReplace={() => videoInput.current?.click()}
            onRemove={removeVideo}
            onArm={() => onToast('한 번 더 누르면 영상이 지워집니다')}
            onCancel={() => abortRef.current?.()}
          />
        ) : null}

        {photoShown && videoShown ? null : (
          <div className="flex min-w-0 gap-2">
            {photoShown ? null : (
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={locked}
                className="inline-flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface text-[13px] font-medium disabled:opacity-40"
              >
                사진 추가
              </button>
            )}
            {videoShown ? null : (
              <button
                type="button"
                onClick={() => videoInput.current?.click()}
                disabled={locked}
                className="inline-flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface text-[13px] font-medium disabled:opacity-40"
              >
                영상 추가
              </button>
            )}
          </div>
        )}
      </div>

      {/* `capture` 를 붙이지 않는다 — 붙이면 갤러리 선택지가 사라진다. */}
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => pickPhoto(e.target.files?.[0])}
      />
      <input
        ref={videoInput}
        type="file"
        accept="video/mp4,video/webm"
        hidden
        onChange={(e) => pickVideo(e.target.files?.[0])}
      />
    </Field>
  )
}

function MediaRow({
  kind,
  label,
  detail,
  thumb,
  play = false,
  busy,
  disabled,
  resetKey,
  onReplace,
  onRemove,
  onArm,
  onCancel,
}: {
  kind: MediaKind
  label: string
  detail: string
  thumb: string | null
  play?: boolean
  busy: boolean
  disabled: boolean
  resetKey: string
  onReplace: () => void
  onRemove: () => void
  onArm: () => void
  onCancel: () => void
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="grid h-[70px] w-14 flex-none place-items-center overflow-hidden rounded-[10px] bg-surface2">
        {thumb ? (
          // 쿠키 인증이 걸린 라우트라 `next/image` 의 최적화 프록시를 태울 수 없다
          // (프록시는 쿠키를 안 실어 보내 404 가 된다). 56px 짜리라 최적화 이득도 없다.
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={thumb} alt="" className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden="true" className="text-base text-ink3">
            {play ? '▶' : '🖼'}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="min-w-0 truncate text-[12px] text-ink2">
          {label} · {detail}
        </div>
        {busy ? (
          <div className="flex min-w-0 items-center gap-2">
            <span role="status" className="min-w-0 flex-1 truncate text-[12px] text-ink2">
              올리는 중…
            </span>
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-11 flex-none items-center rounded-[10px] border border-line bg-surface px-3 text-[12.5px] font-medium"
            >
              취소
            </button>
          </div>
        ) : (
          <div className="flex min-w-0 gap-2">
            <button
              type="button"
              onClick={onReplace}
              disabled={disabled}
              className="inline-flex h-11 flex-none items-center rounded-[10px] border border-line bg-surface px-3 text-[12.5px] font-medium disabled:opacity-40"
            >
              바꾸기
            </button>
            {/* 파일 삭제는 되돌릴 수 없다 — 두 번 묻는다(§7-5 · §11). 교체는 파일 선택
                대화상자 자체가 확인 단계라 한 번이다. */}
            <ConfirmButton
              label="삭제"
              confirmLabel="정말 지울까요?"
              disabled={disabled}
              resetKey={`${kind}-${resetKey}`}
              onArm={onArm}
              onConfirm={onRemove}
              className="inline-flex h-11 flex-none items-center rounded-[10px] border border-line bg-surface px-3 text-[12.5px] font-medium text-bad disabled:opacity-40"
            />
          </div>
        )}
      </div>
    </div>
  )
}
