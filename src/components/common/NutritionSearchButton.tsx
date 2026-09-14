'use client'

/**
 * 영양정보 재검색 **돋보기** (§8-1 · Leader 판단 ⑧).
 *
 * **세 자리가 같은 부품을 쓴다** — 사진 탭 항목 카드 · 직접 입력 탭 · 기록 수정 시트
 * (데모 883·921·1942행이 전부 같은 `.nsearch` 다). 자리마다 따로 만들면 "못 찾음을
 * 어떻게 다루는가" 같은 규약이 조용히 갈라진다.
 *
 * ── 이 버튼이 지키는 규약 ────────────────────────────────────────────────────
 * - **404 는 실패가 아니라 '못 찾음'** 이다. 안내만 하고 **입력값을 그대로 둔다** —
 *   빈 값·추측값으로 덮어쓰지 않는 것이 이 기능의 존재 이유다.
 * - **503(AI 도구 로그인 만료)은 서버 문구를 그대로** 띄운다. 재시도를 권하지 않는다.
 * - **실측 32.9초**(2026-09-13, `김치찌개`·`그릭요거트`)다. 캐시에 있으면 0.01초로 끝난다.
 * - 오래 걸리는 호출이라 **이 버튼만 비활성**이고 시트 전체를 잠그지 않는다 —
 *   그동안에도 다른 항목은 계속 고칠 수 있어야 한다.
 * - 데모의 `.nsearch` 는 40px 이라 터치 타겟에 미달한다 → **44px**(`h-11 w-11`).
 */
import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '@/components/common/api'
import {
  LOOKUP_TIMEOUT_MS,
  isNotFound,
  lookupNutrition,
  startDeadline,
} from './nutritionActions'
import type { NutritionLookupDto } from '@/types/api'

export default function NutritionSearchButton({
  name,
  onFound,
  onToast,
  disabled = false,
}: {
  /** 검색어 — 사용자가 **방금 고친 이름**을 넘긴다. */
  name: string
  onFound: (dto: NutritionLookupDto) => void
  onToast: (message: string) => void
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  // 시트가 닫히거나 항목이 지워지면 진행 중인 호출을 끊는다 — 안 끊으면 사라진 항목에
  // 값을 채우려다 React 경고가 나고, 서버는 쓸모없는 웹검색을 끝까지 태운다.
  const abortRef = useRef<(() => void) | null>(null)
  useEffect(() => () => abortRef.current?.(), [])

  function search() {
    const q = name.trim()
    if (q === '') {
      onToast('음식 이름을 먼저 입력해 주세요')
      return
    }
    const deadline = startDeadline(LOOKUP_TIMEOUT_MS)
    abortRef.current = deadline.cancel
    setBusy(true)
    void (async () => {
      try {
        const dto = await lookupNutrition(q, { signal: deadline.signal })
        onFound(dto)
        onToast(`'${q}' 영양정보를 채웠습니다`)
      } catch (e) {
        if (isNotFound(e)) {
          onToast(`'${q}' 영양정보를 찾지 못했어요 — 기존 값을 그대로 둡니다`)
        } else if (e instanceof DOMException && e.name === 'AbortError') {
          // 시간 초과만 말한다. 시트가 닫혀서 끊긴 경우는 띄울 화면이 없다.
          if (deadline.timedOut()) onToast('영양정보 검색이 너무 오래 걸려 멈췄어요')
        } else {
          // 503(도구 로그인 만료) 포함 — 서버 문구를 그대로 띄운다.
          onToast(errorMessage(e))
        }
      } finally {
        deadline.dispose()
        abortRef.current = null
        setBusy(false)
      }
    })()
  }

  return (
    <button
      type="button"
      onClick={search}
      disabled={disabled || busy}
      aria-label="영양정보 검색"
      title="이름을 고치고 눌러 웹에서 영양정보 찾기 (약 30초)"
      className="grid h-11 w-11 flex-none place-items-center rounded-[10px] border border-line bg-surface text-ink2 disabled:opacity-55"
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        aria-hidden="true"
        className={busy ? 'animate-spin motion-reduce:animate-none' : ''}
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
    </button>
  )
}
