/**
 * 목록 보기 3종 — **카드(피드) · 타일 · 문구**. 한 파일에 모아 두는 이유는 셋이 같은
 * `RecipeSummaryDto` 배열 하나에서 파생되기 때문이다. 파일을 쪼개면 어느 보기에만
 * 새 필드가 붙는 일이 생긴다.
 *
 * 피드형 (데모 S2 — 인스타 홈 스타일의 세로 큰 카드).
 *
 * 카드마다 **제 재료 보유 개수**를 보여준다(설계안 §11 S2). 보유 판정은 서버가 재고와
 * 대조해 준 `ownedCount` 를 그대로 쓴다 — 화면이 다시 판정하면 냉장고가 바뀌었을 때
 * 되돌리는 경로를 빠뜨린다(`derived-state-not-incremental`).
 * **냉장고 등록이 Phase 4 라 지금은 전부 `0/n` 이 정상**이다.
 */
import Link from 'next/link'
import Stars from './Stars'
import { FavoriteTag, KcalTag, MediaSurface, PlayTag, RatingTag } from './RecipeMedia'
import { difficultyLabel, sourceLabel } from './recipeLabels'
import { Badge } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import { BIG_TILE_MIN_RATING } from '@/lib/recipes/taxonomy'
import type { RecipeSummaryDto } from '@/types/api'

export function metaLine(r: RecipeSummaryDto): string {
  return [
    r.calories == null ? null : `${fmtNum(r.calories)} kcal`,
    r.cookTimeMin == null ? null : `${r.cookTimeMin}분`,
    difficultyLabel(r.difficulty),
    r.cuisine,
  ]
    .filter(Boolean)
    .join(' · ')
}

export default function RecipeFeed({ items }: { items: RecipeSummaryDto[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {items.map((r) => (
        <article key={r.id} className="min-w-0">
          <Link href={`/recipes/${r.id}`} className="block min-w-0">
            {/* 카드형은 사진 **아래에 제목 줄(`<h4>`)이 따로** 있다 — 오버레이까지 켜면
                같은 제목이 두 번 보인다. 타일·홈 레일은 제목 줄이 없어 오버레이가 유일한
                단서이므로 거기서는 켜 둔다. */}
            <MediaSurface id={r.id} label={r.title} hasThumb={r.hasThumb} version={r.thumbVersion} showLabel={false}>
              <span className="absolute left-3 top-3">
                <Badge tone={r.sourceType === 'MANUAL' ? 'neutral' : 'accent'}>
                  {sourceLabel(r.sourceType, r.platform)}
                </Badge>
              </span>
              <PlayTag show={r.hasVideo} />
            </MediaSurface>
            <div className="min-w-0 pt-2.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <h4 className="min-w-0 flex-1 truncate text-[16px] font-semibold">{r.title}</h4>
                {r.favorite ? (
                  <span className="flex-none text-warn" aria-label="즐겨찾기">
                    ★
                  </span>
                ) : null}
                <Badge tone={r.ownedCount === r.ingredientCount && r.ingredientCount > 0 ? 'good' : 'warn'}>
                  재료 {r.ownedCount}/{r.ingredientCount}
                </Badge>
              </div>
              <div className="mt-1 truncate text-xs text-ink2 tabular-nums">{metaLine(r)}</div>
              <div className="mt-1">
                <Stars value={r.rating} size={15} />
              </div>
            </div>
          </Link>
        </article>
      ))}
    </div>
  )
}

/**
 * 타일형 목록 — 인스타 explore 처럼 **별점 4.5 이상만 2×2**, 큰 타일이 위로 오도록
 * 별점 내림차순(설계안 §7-1(2)). 정렬은 호출부가 해서 넘긴다(서버 `sort=rating`과
 * 같은 기준을 두 곳에서 각각 정하지 않게).
 */
export function RecipeTiles({ items }: { items: RecipeSummaryDto[] }) {
  return (
    // 화면 끝까지 흘린다 — 16px 인셋이면 타일이 125px 로 작아지고 좌우 여백만 뜬다(데모).
    // `dense` 가 큰 타일 옆에 생긴 빈칸을 뒤 타일로 메운다.
    <div className="-mx-4 grid grid-cols-3 gap-[3px] [grid-auto-flow:dense]">
      {items.map((r) => {
        const big = (r.rating ?? 0) >= BIG_TILE_MIN_RATING
        return (
          <Link
            key={r.id}
            href={`/recipes/${r.id}`}
            className={`relative block min-w-0 ${big ? 'col-span-2 row-span-2' : ''}`}
          >
            <MediaSurface
              id={r.id}
              label={r.title}
              hasThumb={r.hasThumb}
              version={r.thumbVersion}
              ratio={!big}
              radius="rounded"
              labelClass={big ? 'text-[20px]' : 'text-[13px]'}
              className={big ? 'h-full' : ''}
            >
              <FavoriteTag favorite={r.favorite} />
              <KcalTag calories={r.calories} />
              <RatingTag rating={r.rating} size={big ? 12 : 10} />
              <PlayTag show={r.hasVideo} corner="tl" size={22} />
            </MediaSurface>
          </Link>
        )
      })}
    </div>
  )
}

/**
 * 문구형 목록 — 사진 없이 **제목 · 칼로리 · 평점 · 조리시간** 만 보는 게시판형
 * (2026-09-12 실사용 피드백 1-2).
 *
 * 사진을 빼는 것이 목적이라 `MediaSurface` 를 쓰지 않는다. 한 건이 56px 이라 카드형
 * (한 건 ≈570px)의 10배를 한 화면에 담는다 — "많이 모아 놓고 훑는" 용도다.
 *
 * 값이 없는 항목은 **자리만 비우지 않고 통째로 뺀다**(`filter(Boolean)`). `— kcal` 처럼
 * 빈 자리를 그리면 "0kcal 인 요리"로 읽힌다 — 모르는 것을 지어내지 않는다.
 */
export function RecipeTextList({ items }: { items: RecipeSummaryDto[] }) {
  return (
    <ul className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-surface">
      {items.map((r) => (
        <li key={r.id} className="min-w-0 border-b border-line last:border-b-0">
          {/* 행 전체가 링크다 — 제목 글자만 링크면 44px 터치 타겟을 못 채운다
              ([[mobile-viewport-checklist]] 터치 타겟: 44px 은 행 높이가 아니라
              **눌리는 요소**의 높이다). */}
          <Link
            href={`/recipes/${r.id}`}
            className="flex min-h-[56px] min-w-0 items-center gap-2 px-3.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 truncate text-[15px] font-medium">{r.title}</span>
                {r.favorite ? (
                  <span className="flex-none text-[13px] text-warn" aria-label="즐겨찾기">
                    ★
                  </span>
                ) : null}
              </div>
              {/* 순서는 사용자가 말한 그대로 **칼로리 · 평점 · 조리시간** 이다. */}
              {/* `flex-wrap` 은 안전장치다 — 칼로리가 다섯 자리이거나 글꼴이 커진
                  기기에서 한 줄에 안 들어가면 잘리는 대신 다음 줄로 내려간다. */}
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 text-[11.5px] text-ink3">
                {r.calories == null ? null : (
                  <span className="flex-none tabular-nums">{fmtNum(r.calories)}kcal</span>
                )}
                {r.calories != null && r.rating ? <span className="flex-none">·</span> : null}
                {r.rating ? <Stars value={r.rating} size={11} /> : null}
                {(r.calories != null || r.rating) && r.cookTimeMin != null ? (
                  <span className="flex-none">·</span>
                ) : null}
                {r.cookTimeMin == null ? null : (
                  <span className="flex-none tabular-nums">{r.cookTimeMin}분</span>
                )}
              </div>
            </div>
            <span className="flex-none text-ink3">›</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
