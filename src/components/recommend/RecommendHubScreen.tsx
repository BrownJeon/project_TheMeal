'use client'

/**
 * S8 추천 허브 `/recommend` — 추천 3종의 입구(데모 760~770행).
 *
 * ── 항목 순서는 **오늘뭐먹지 → 즐겨찾기 → 식단계획표**다 ─────────────────────
 * 설계안 §11·task-010 범위표는 계획표를 먼저 적고 있지만 **데모가 화면 합의 기준**이다
 * (CLAUDE.md·가이드 §8-①). 설계안 쪽 문구 정리는 설계 세션 몫이다.
 *
 * ── 냉장고 털기는 여기 없다 ─────────────────────────────────────────────────
 * 입구는 **냉장고 화면 하단 버튼 하나뿐**이고(데모 606행), 여기서는 안내문 둘째 단락이
 * 길만 알려 준다. 재료 고르기가 재고 화면 맥락 안에 있어야 의미가 있어서 일부러 입구를
 * 하나로 둔 것이다 — 링크를 추가하지 마라.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/common/ui'
import { goBackOr } from '@/components/common/navigation'
import { fetchFavoriteCount } from './recommendActions'

function HubItem({
  href,
  title,
  desc,
  right,
}: {
  href: string
  title: string
  desc: string
  right: React.ReactNode
}) {
  // `<Card>` 를 `<Link>` 로 감싸지 않고 **`<Link>` 자체에 카드 스타일**을 준다 —
  // 중첩 인터랙티브 요소를 만들지 않기 위해서다. 높이는 자연히 72px 이 나온다(≥56px).
  return (
    <Link
      href={href}
      className="mt-2 flex min-h-[72px] min-w-0 items-center justify-between gap-3 rounded-[14px] border border-line bg-surface px-3.5 py-3"
    >
      <span className="min-w-0">
        <span className="block text-[16px] font-semibold">{title}</span>
        <span className="mt-0.5 block text-[13px] text-ink2 [overflow-wrap:anywhere]">{desc}</span>
      </span>
      <span className="flex-none text-ink3">{right}</span>
    </Link>
  )
}

export default function RecommendHubScreen() {
  const router = useRouter()
  /** `null` = 아직 못 받았거나 실패. **`0` 으로 표시하지 않는다** — 그건 거짓말이다. */
  const [favCount, setFavCount] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const n = await fetchFavoriteCount()
        if (alive) setFavCount(n)
      } catch {
        // 배지만 비운다. 이 화면의 본 기능(세 입구)은 조회와 무관하다.
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={() => goBackOr(router, '/home')}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">추천</h1>
      </header>

      <div className="min-w-0 px-4 pb-10 pt-2">
        <HubItem
          href="/recommend/today"
          title="오늘 뭐먹지?"
          desc="카드 고르고 스와이프로 골라 담기"
          right="›"
        />
        <HubItem
          href="/recipes?filter=fav"
          title="즐겨찾기"
          desc="별표한 레시피만 모아보기"
          right={favCount === null ? null : <Badge>{favCount}</Badge>}
        />
        <HubItem
          href="/recommend/plan"
          title="식단 계획표 만들기"
          desc="기간·끼니 골라 한 번에"
          right="›"
        />

        <div className="my-4 h-px bg-line" />

        <p className="text-[12.5px] leading-relaxed text-ink3 break-keep">
          추천은 home-m4-api(로컬 LLM)가 만들고, 보유/부족은 냉장고 재고와 이름을 맞춰
          계산합니다. 카드를 고르면 전체 레시피가 생성되어 등록됩니다.
        </p>
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink3 break-keep">
          <b className="font-semibold">냉장고에 남은 재료만으로</b> 찾고 싶다면 냉장고 화면의{' '}
          <b className="font-semibold">냉장고 털기</b>를 쓰세요.
        </p>
      </div>
    </>
  )
}
