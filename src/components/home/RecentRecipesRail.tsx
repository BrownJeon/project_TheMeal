'use client'

/**
 * 홈 '최근 레시피' 레일 (데모 S1).
 *
 * **목록과 같은 API(`GET /api/recipes?sort=recent`)에서 파생한다.** 하드코딩하면
 * 썸네일 제목은 제각각인데 눌렀을 때 전부 같은 상세로 가는 상태가 된다(설계안 §7-1(2),
 * 데모 v13 에서 실제로 그랬다). 썸네일 비율도 목록·상세와 같은 `--media-ar` 토큰이다.
 *
 * 홈의 곁가지라 **실패해도 홈 전체를 막지 않는다** — 한 줄 안내로 끝낸다.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Section, SectionHeader } from '@/components/common/ui'
import { KcalTag, MediaSurface, RatingTag } from '@/components/recipes/RecipeMedia'
import { fetchRecipes } from '@/components/recipes/recipeActions'
import type { RecipeSummaryDto } from '@/types/api'

const LIMIT = 6

export default function RecentRecipesRail() {
  const [items, setItems] = useState<RecipeSummaryDto[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    fetchRecipes({ sort: 'recent', limit: LIMIT })
      .then((res) => {
        if (alive) setItems(res.items)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  if (!failed && items === null) return null

  return (
    <Section>
      <SectionHeader title="최근 레시피" href="/recipes" hrefLabel="전체" />
      {failed ? (
        <div className="text-xs text-ink3">최근 레시피를 불러오지 못했습니다</div>
      ) : items && items.length ? (
        // 가로 레일은 좌우 패딩을 상쇄해 화면 끝까지 흘린다 — 패딩 안쪽에서 잘리면
        // "비율이 안 맞아 잘렸다"로 보인다(데모 2026-09-10 지적).
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((r) => (
            <Link key={r.id} href={`/recipes/${r.id}`} className="w-32 flex-none">
              <MediaSurface
                id={r.id}
                label={r.title}
                hasThumb={r.hasThumb}
                version={r.thumbVersion}
                radius="rounded-xl"
                labelClass="text-[13px]"
              >
                <KcalTag calories={r.calories} />
                <RatingTag rating={r.rating} size={9} />
              </MediaSurface>
            </Link>
          ))}
        </div>
      ) : (
        <div className="text-xs text-ink3">
          등록한 레시피가 여기 모입니다 — 레시피 탭의 <b>+</b> 로 추가해 보세요.
        </div>
      )}
    </Section>
  )
}
