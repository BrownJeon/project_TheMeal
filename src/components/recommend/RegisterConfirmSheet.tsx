'use client'

/**
 * S9-2 등록 확인 시트 — **위로 민 다음 한 번 더 묻는 곳**(§7-4-5 ③).
 *
 * 등록은 레시피 목록에 영구히 남아 되돌리는 비용이 크다. 그래서 스와이프가 곧바로
 * 등록으로 이어지지 않는다(이식 원본 `SwipeCardDeck.jsx` 95행은 바로 `onPick` 을 부른다 —
 * 그 부분은 옮기지 않았다).
 *
 * ── `아니요` 는 남긴다 ──────────────────────────────────────────────────────
 * `Sheet` 규약상 하단 취소는 보통 두지 않지만(§8-③), 여기서는 취소가 **"카드를 제자리로
 * 되돌린다"** 는 고유한 뜻을 갖는다(단순 닫기가 아니다). ✕·배경탭·Esc 도 같은 처리로 묶여
 * 있어야 하고, 그 묶는 일은 호출부의 `onCancel` 하나가 한다.
 */
import Sheet from '@/components/common/Sheet'
import { Btn, BtnRow, Card, ErrorBlock } from '@/components/common/ui'
import { MediaSurface } from '@/components/recipes/RecipeMedia'
import { cardMetaParts } from './recommendView'
import type { RecommendCardDto } from '@/types/api'

export default function RegisterConfirmSheet({
  card,
  registering,
  error,
  onConfirm,
  onCancel,
}: {
  card: RecommendCardDto | null
  registering: boolean
  error: string | null
  onConfirm: (card: RecommendCardDto) => void
  /** ✕·배경탭·Esc·`아니요` **전부 이 하나로 들어온다** — 카드를 제자리로 되돌려야 한다. */
  onCancel: () => void
}) {
  if (!card) return null

  const missing = card.ingredients.filter((i) => !i.owned)

  return (
    <Sheet open onClose={onCancel} title="이 레시피로 등록할까요?">
      <Card flat className="mt-1.5">
        <div className="flex min-w-0 items-start gap-3">
          <div className="h-16 w-16 flex-none overflow-hidden rounded-xl">
            <MediaSurface
              id={card.id}
              label={card.name}
              ratio={false}
              radius="rounded-xl"
              labelClass="text-[11px]"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="max-w-full truncate font-semibold [overflow-wrap:anywhere]">
              {card.name}
            </div>
            <div className="mt-0.5 max-w-full truncate text-[12.5px] text-ink2">
              {cardMetaParts(card, false).join(' · ')}
            </div>
            <div
              className={`mt-0.5 text-[12.5px] [overflow-wrap:anywhere] ${
                missing.length > 0 ? 'text-ink2' : 'text-ink3'
              }`}
            >
              {missing.length > 0
                ? `부족한 재료 ${missing.length}개: ${missing.map((i) => i.name).join(', ')}`
                : '재료가 모두 있어요'}
            </div>
          </div>
        </div>
      </Card>

      <p className="mt-2.5 text-xs leading-relaxed text-ink3 break-keep">
        등록하면 레시피 목록에 저장되고, 상세에서{' '}
        <b className="font-semibold">달력에 추가</b>로 식사 기록·계획에 넣을 수 있어요.
      </p>

      {registering ? (
        <p className="mt-2 text-xs text-ink3">AI가 재료·조리법·영양을 만들고 있어요 (최대 40초)</p>
      ) : null}
      {error ? (
        <div className="mt-2.5">
          <ErrorBlock message={error} />
        </div>
      ) : null}

      <BtnRow>
        <Btn onClick={() => onConfirm(card)} disabled={registering}>
          {registering ? '등록하는 중…' : '레시피로 등록'}
        </Btn>
        <Btn variant="ghost" onClick={onCancel} disabled={registering}>
          아니요
        </Btn>
      </BtnRow>
    </Sheet>
  )
}
