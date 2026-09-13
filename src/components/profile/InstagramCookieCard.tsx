'use client'

/**
 * 프로필 > **Instagram 인증** (데모 S13 · 설계안 §7-1(1)).
 *
 * 비공개 게시물·스토리는 로그인 세션 없이는 yt-dlp 가 못 받는다. 그래서 로그인한
 * 브라우저에서 내보낸 쿠키 파일을 받아 둔다.
 *
 * **화면은 쿠키 내용을 절대 보여주지도, 들고 있지도 않는다.** 파일을 읽어 곧장 서버로
 * 보내고 버린다 — 상태(있음·유효·확인시각)만 서버에서 받아 그린다. 무효 안내 문구도
 * 서버가 준 `message` 를 그대로 쓴다(왜 못 쓰는지는 서버만 안다).
 */
import { useEffect, useRef, useState } from 'react'
import ConfirmButton from '@/components/common/ConfirmButton'
import { Badge, Btn, Card, Section, SectionHeader } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtMonthDay } from '@/components/common/format'
import {
  MAX_COOKIE_BYTES,
  deleteInstagramCookie,
  fetchInstagramCookie,
  uploadInstagramCookie,
} from './instagramCookieActions'
import type { InstagramCookieDto } from '@/types/api'

/** `2026-09-12T…` → `9월 12일 확인`. 날짜만 쓰는 이유는 초 단위가 의미 없어서다. */
function checkedLabel(checkedAt: string | null): string | null {
  if (!checkedAt) return null
  const iso = checkedAt.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${fmtMonthDay(iso)} 확인` : null
}

export default function InstagramCookieCard({ onToast }: { onToast: (msg: string) => void }) {
  const [cookie, setCookie] = useState<InstagramCookieDto | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // 조회는 효과 안에서 바로 돈다. `useCallback` 으로 뺀 `load()` 를 효과가 호출하는 형태는
  // 이 저장소의 다른 화면들이 쓰지만, 그 경우 **언마운트 취소 경로가 없어** 프로필을 빨리
  // 벗어나면 사라진 카드에 setState 가 날아간다.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const next = await fetchInstagramCookie()
        if (!cancelled) setCookie(next)
      } catch (e) {
        // 이 카드가 실패해도 프로필의 나머지는 멀쩡해야 한다 — 카드 안에서만 오류를 보여준다.
        if (!cancelled) setError(errorMessage(e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function onPick(file: File) {
    if (file.size > MAX_COOKIE_BYTES) {
      setError('쿠키 파일이 너무 큽니다. 브라우저 확장으로 내보낸 cookies.txt 를 골라 주세요.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const next = await uploadInstagramCookie(await file.text())
      setCookie(next)
      // 무효 판정도 **서버 문구**를 그대로 띄운다. 화면이 "유효합니다"를 지어내면 거짓말이 된다.
      onToast(next.valid ? '쿠키를 등록했습니다' : (next.message ?? '쿠키를 확인하지 못했습니다'))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const present = cookie?.present ?? false
  const valid = cookie?.valid ?? false
  const checked = checkedLabel(cookie?.checkedAt ?? null)

  return (
    <Section>
      <SectionHeader
        title="Instagram 인증"
        right={
          cookie ? (
            <span className="flex flex-none items-center gap-1">
              <Badge tone={present ? (valid ? 'good' : 'bad') : 'neutral'}>
                {present ? (valid ? '세션 유효' : '만료됨') : '없음'}
              </Badge>
            </span>
          ) : undefined
        }
      />
      <Card flat>
        <div className="text-[13px] leading-relaxed text-ink2">
          비공개 게시물·스토리 링크를 분석하려면 <b>로그인한 브라우저에서 내보낸 쿠키 파일</b>이
          필요합니다. 공개 릴은 없어도 됩니다.
        </div>

        {checked ? <div className="mt-1.5 text-[11.5px] text-ink3">{checked}</div> : null}

        {/* 안내 문구는 서버가 만든 것을 그대로 — 무엇이 잘못됐는지는 서버만 안다 */}
        {cookie?.message && present ? (
          <div
            className={`mt-2 max-w-full rounded-lg px-3 py-2 text-[12px] leading-relaxed [overflow-wrap:anywhere] ${
              valid ? 'bg-surface2 text-ink2' : 'bg-bad-soft text-bad'
            }`}
          >
            {cookie.message}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mt-2 max-w-full rounded-lg bg-bad-soft px-3 py-2 text-[12px] leading-relaxed text-bad [overflow-wrap:anywhere]"
          >
            {error}
          </div>
        ) : null}

        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            // 같은 파일을 다시 골라도 change 가 발화하도록 값을 비운다(다시 올리기가 잦다).
            e.target.value = ''
            if (file) void onPick(file)
          }}
        />

        {/* 확정 → 취소·삭제 순서(§11) */}
        <div className="mt-3 flex gap-2 [&>*]:min-w-0 [&>*]:flex-1">
          <Btn disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? '올리는 중…' : present ? '쿠키 다시 올리기' : '쿠키 파일 올리기'}
          </Btn>
          {present ? (
            <ConfirmButton
              label="삭제"
              confirmLabel="정말 지울까요?"
              disabled={busy}
              resetKey={cookie?.checkedAt ?? 'none'}
              onArm={() => onToast('한 번 더 누르면 쿠키가 지워집니다')}
              onConfirm={() => {
                setBusy(true)
                void deleteInstagramCookie()
                  .then((next) => {
                    setCookie(next)
                    onToast('쿠키를 지웠습니다')
                  })
                  .catch((e) => setError(errorMessage(e)))
                  .finally(() => setBusy(false))
              }}
              className="inline-flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
            />
          ) : null}
        </div>

        <div className="mt-2 text-[11px] leading-relaxed text-ink3">
          쿠키는 서버에만 저장되고 <b>화면에 다시 보이지 않습니다</b>. 인스타그램에서
          로그아웃하면 만료되니 그때 다시 올려 주세요.
        </div>
      </Card>
    </Section>
  )
}
