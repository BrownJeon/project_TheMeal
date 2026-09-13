'use client'

/**
 * 덱 카드 한 장 (가이드 §5-1).
 *
 * ── 본문 예산은 **150px 이고 여유가 0px** 이다 ──────────────────────────────
 * 폭 236px · 전체 445px · 미디어 4:5(295px) → 본문 150px. 내역(실측 근거는 가이드 §5-1 표):
 *   pt 12 + 제목 2줄 40 + 6 + 메타 19 + 6 + 한 줄 소개 19 + 칩 위 8 + 칩 26 + pb 14 = 150
 * `overflow-hidden` 이라 1px 만 넘쳐도 **말없이 잘린다.** 그래서 네 개를 못박는다:
 *   ① 제목 `line-clamp-2` ② 메타 `truncate whitespace-nowrap`(**줄바꿈 금지**)
 *   ③ 한 줄 소개 `truncate` ④ 칩 26px 한 줄(`ChipClamp`, 넘치면 `+N`)
 * 미디어 비율이나 글자 크기를 바꿀 일이 생기면 **위 표로 다시 계산하고 `aspect-[236/445]`
 * 를 같이 고친다.**
 *
 * 칩 줄은 `mt-auto` 로 바닥에 붙인다 — 제목이 1줄인 카드와 2줄인 카드의 칩 높이가 같아져
 * 스택이 흔들리지 않는다.
 */
import { Badge } from '@/components/common/ui'
import { MediaSurface } from '@/components/recipes/RecipeMedia'
import { ChipClamp } from './IngredientChips'
import { cardMetaParts, deckCardChips } from './recommendView'
import type { RecommendCardDto } from '@/types/api'

export default function DeckCard({ card, stack }: { card: RecommendCardDto; stack: number }) {
  return (
    <div
      // `[&_img]:pointer-events-none` — 데스크톱 Chrome 은 이미지에서 **네이티브 드래그**를
      // 시작해 포인터 스트림을 끊는다. `RecipeMedia.tsx` 는 전 화면 공용이라 고치지 않고
      // 카드 쪽에서 덮는다(가이드 §4-3).
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-lg [&_img]:pointer-events-none"
    >
      <MediaSurface
        id={card.id}
        label={card.name}
        ratio
        showLabel={false}
        radius="rounded-none"
        className="flex-none"
      >
        {/* 절대배치가 빠지면 배지가 흐름에 남아 제목 위로 겹친다(데모 353행의 사고). */}
        <span className="absolute left-2.5 top-2.5">
          {card.missingCount > 0 ? (
            <Badge tone="warn">부족 {card.missingCount}</Badge>
          ) : (
            <Badge tone="good">전부 보유</Badge>
          )}
        </span>
      </MediaSurface>

      <div
        data-deck-body
        aria-hidden={stack > 0 ? 'true' : undefined}
        className="flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 pb-3.5 pt-3"
      >
        <h4 className="max-w-full text-[16px] font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2">
          {card.name}
        </h4>
        {/* **절대 줄바꿈 금지** — 한 줄만 늘어도 20px 이 날아가 칩 줄이 잘린다. */}
        <div className="mt-1.5 max-w-full truncate whitespace-nowrap text-[12.5px] leading-normal text-ink2">
          {cardMetaParts(card).join(' · ')}
        </div>
        <div className="mt-1.5 max-w-full truncate text-[12.5px] leading-normal text-ink3">
          {card.summary}
        </div>
        <div className="min-h-0 flex-1" />
        <ChipClamp chips={deckCardChips(card)} lines={1} className="mt-2" />
      </div>
    </div>
  )
}
