'use client'

/**
 * 냉장고 털기 결과 카드 (데모 `.rec-card`, 349~356행).
 *
 * ── 배지는 반드시 `MediaSurface` 의 children 으로 **절대배치**한다 ──────────
 * 데모 353행이 정확히 이 사고를 적어 뒀다 — `.rec-card .media .tag` 에 위치 지정이 빠져
 * 배지가 흐름에 남아 **제목 위로 겹쳤다.** `MediaSurface` 는 이미 `relative` 라 children 에
 * `absolute left-2.5 top-2.5` 만 주면 된다.
 *
 * ── 한 줄에 두 동작을 겹치지 않는다 ─────────────────────────────────────────
 * 가이드 §6-6 은 "카드 전체 = 상세 / 안의 버튼 = 등록"에 `stopPropagation` 을 처방했다.
 * 여기서는 **카드 위쪽(미디어+본문)만 하나의 `<button>`** 으로 묶고 동작 버튼 두 개는
 * 그 바깥 형제로 두었다 — 눌리는 결과는 같으면서 버튼 안에 버튼이 들어가지 않는다
 * (중첩 인터랙티브는 스크린리더가 아예 못 읽는다). 전파를 막을 일 자체가 없어진다.
 */
import { Badge, Btn, BtnRow } from '@/components/common/ui'
import { MediaSurface } from '@/components/recipes/RecipeMedia'
import { ChipClamp } from './IngredientChips'
import { cardMetaParts, raidCardChips } from './recommendView'
import type { RecommendCardDto } from '@/types/api'

export default function RecommendCard({
  card,
  registering,
  onDetail,
  onRegister,
}: {
  card: RecommendCardDto
  registering: boolean
  onDetail: (card: RecommendCardDto) => void
  onRegister: (card: RecommendCardDto) => void
}) {
  const soon = card.expiringUsed
  return (
    <div className="mt-2 min-w-0 overflow-hidden rounded-[14px] border border-line bg-surface">
      <button
        type="button"
        onClick={() => onDetail(card)}
        className="block w-full min-w-0 text-left"
        aria-label={`${card.name} 상세 보기`}
      >
        <MediaSurface id={card.id} label={card.name} ratio showLabel={false} radius="rounded-none">
          <span className="absolute left-2.5 top-2.5">
            {soon.length > 0 ? (
              <Badge tone="bad">{soon[0]} 소진</Badge>
            ) : (
              <Badge tone="good">재고만으로 가능</Badge>
            )}
          </span>
        </MediaSurface>

        <div className="min-w-0 px-3.5 pt-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <h4 className="min-w-0 flex-1 text-[15px] font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2">
              {card.name}
            </h4>
            <span className="flex-none">
              {card.missingCount === 0 ? (
                <Badge tone="good">부족 0</Badge>
              ) : (
                <Badge tone="bad">부족 {card.missingCount}</Badge>
              )}
            </span>
          </div>
          <div className="mt-0.5 max-w-full truncate text-[12.5px] text-ink2">
            {cardMetaParts(card, false).join(' · ')}
          </div>
          {card.summary ? (
            <div className="mt-0.5 max-w-full truncate text-[12.5px] text-ink3">{card.summary}</div>
          ) : null}
          <ChipClamp chips={raidCardChips(card)} lines={2} className="mt-2" />
        </div>
      </button>

      <div className="min-w-0 px-3.5 pb-3.5">
        {/* 가이드가 못박은 44px 그대로. `Btn` 기본(48px)을 쓰면 카드가 4px 높아지는데,
            412px 에서 첫 카드 하단이 접히는 선(780px)과 8px 차이라 그만큼이 실제로 문제가
            된다(아래 실측). 클래스로 겹치면 CSS 출력 순서에 따라 달라지므로 인라인으로 준다. */}
        <BtnRow>
          <Btn onClick={() => onRegister(card)} disabled={registering} style={{ height: 44 }}>
            레시피로 등록
          </Btn>
          <Btn variant="ghost" onClick={() => onDetail(card)} style={{ height: 44 }}>
            상세
          </Btn>
        </BtnRow>
      </div>
    </div>
  )
}
