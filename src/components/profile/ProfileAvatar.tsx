'use client'

/**
 * 프로필 사진 (피드백 3-3 · 데모 S13 상단).
 *
 * ── 사진 유무는 **서버가 알려 준다**(`ProfileDto.hasAvatar`) ────────────────
 * 처음엔 `<img>` 를 걸고 `onError` 로 판정했는데, 그러면 **사진이 없을 때마다 404 요청이
 * 한 번씩 나가고** 콘솔에 오류가 쌓인다. "없는 것"과 "네트워크가 끊겨 못 불러온 것"도
 * 구분되지 않는다 — 후자에서 이니셜로 바뀌면 사진이 사라진 것처럼 보인다.
 * 방금 올린 사진은 서버 응답을 기다리지 않고 바로 보여 준다(`justUploaded`).
 *
 * ── 캐시 ────────────────────────────────────────────────────────────────────
 * 주소가 같고 내용만 바뀌므로 바꾼 직후에는 `?v=` 를 붙여 새로 받게 한다(서버도
 * `no-cache` 를 보낸다). 둘 중 하나만으로는 WebView 에서 옛 사진이 남는다.
 *
 * ── 앱 분기 ────────────────────────────────────────────────────────────────
 * `Capacitor.isNativePlatform()` 분기를 두지 않는다. `<input type="file" accept="image/*">`
 * 는 안드로이드 WebView 에서도 **카메라·갤러리 선택지를 그대로** 띄운다 — 세 곳(로그인·
 * 카메라·공유)의 네이티브 분기는 그 폴백이 통하지 않을 때만 만든다(CLAUDE.md 모바일 원칙).
 */
import { useRef, useState } from 'react'
import ConfirmButton from '@/components/common/ConfirmButton'
import { apiDelete, apiUpload, errorMessage } from '@/components/common/api'

const AVATAR_URL = '/api/profile/avatar'

/** 서버 상한과 같은 값. 여기서 먼저 걸러 큰 파일을 업로드하다 실패하는 왕복을 없앤다. */
const MAX_BYTES = 5 * 1024 * 1024

export default function ProfileAvatar({
  fallbackText,
  hasAvatar,
  onToast,
}: {
  /** 사진이 없을 때 보여 줄 이니셜 한 글자. */
  fallbackText: string
  /** 서버가 판정한 사진 유무(`ProfileDto.hasAvatar`). */
  hasAvatar: boolean
  onToast: (message: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [version, setVersion] = useState(0)
  // 서버 값이 기준이고, 방금 올린/지운 것만 화면이 앞질러 반영한다(왕복을 기다리지 않게).
  const [justUploaded, setJustUploaded] = useState(false)
  const [justRemoved, setJustRemoved] = useState(false)
  const hasPhoto = justUploaded || (hasAvatar && !justRemoved)
  const [busy, setBusy] = useState(false)

  function pick(file: File | null | undefined) {
    if (!file) return
    if (file.size > MAX_BYTES) {
      onToast(`사진은 ${Math.round(MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
      return
    }
    setBusy(true)
    void (async () => {
      try {
        const form = new FormData()
        form.append('file', file)
        await apiUpload(AVATAR_URL, form)
        setJustUploaded(true)
        setJustRemoved(false)
        setVersion(Date.now())
        onToast('프로필 사진을 바꿨습니다')
      } catch (e) {
        onToast(errorMessage(e))
      } finally {
        setBusy(false)
        // 같은 파일을 다시 고를 수 있게 비운다 — 안 비우면 `change` 가 안 뜬다.
        if (fileRef.current) fileRef.current.value = ''
      }
    })()
  }

  function remove() {
    setBusy(true)
    void (async () => {
      try {
        await apiDelete(AVATAR_URL)
        setJustRemoved(true)
        setJustUploaded(false)
        setVersion(Date.now())
        onToast('프로필 사진을 지웠습니다')
      } catch (e) {
        onToast(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <div className="flex flex-none items-center gap-1.5">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        aria-label={hasPhoto ? '프로필 사진 바꾸기' : '프로필 사진 올리기'}
        // 48px — 44px 터치 타겟을 넘긴다(행 높이가 아니라 **눌리는 요소**의 높이다).
        className="relative grid h-12 w-12 flex-none place-items-center overflow-hidden rounded-full bg-good text-lg font-semibold text-white disabled:opacity-50"
      >
        {hasPhoto ? (
          // 쿠키 인증이 걸린 라우트라 `next/image` 의 최적화 프록시를 태울 수 없다
          // (프록시는 쿠키를 안 실어 보내 404 가 된다). 48px 짜리라 최적화 이득도 없다.
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={version === 0 ? AVATAR_URL : `${AVATAR_URL}?v=${version}`}
            alt=""
            className="h-full w-full object-cover"
            onError={() => setJustRemoved(true)}
          />
        ) : (
          <span aria-hidden="true">{fallbackText}</span>
        )}
        <span
          aria-hidden="true"
          className="absolute bottom-0 right-0 grid h-[18px] w-[18px] place-items-center rounded-full bg-surface text-[10px] text-ink2 shadow-sm"
        >
          ✎
        </span>
      </button>

      {hasPhoto ? (
        <ConfirmButton
          label="✕"
          confirmLabel="삭제"
          disabled={busy}
          resetKey={version}
          onArm={() => onToast('한 번 더 누르면 프로필 사진이 지워집니다')}
          onConfirm={remove}
          ariaLabel="프로필 사진 삭제"
          className="inline-flex h-11 w-9 flex-none items-center justify-center rounded-[10px] text-xs text-ink3 disabled:opacity-40"
        />
      ) : null}

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => pick(e.target.files?.[0])}
      />
    </div>
  )
}
