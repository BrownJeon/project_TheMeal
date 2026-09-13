'use client'

/**
 * S9-1 카드 상세 시트 — **'오늘 뭐먹지'와 '냉장고 털기'가 같은 시트를 쓴다**(§7-4-2 ⑤).
 * 카드 모양이 `RecommendCardDto` 하나로 통일돼 있어 시트를 두 벌 만들 이유가 없다.
 *
 * ── 하단에 `닫기` 를 두지 않는다 ────────────────────────────────────────────
 * `Sheet` 가 ✕(44px)·배경탭·Esc 세 경로를 이미 준다. 데모(813행)는 `닫기` 를 두었지만
 * `Sheet.tsx` 의 계약이 우선이다(가이드 §8-③) — 버튼이 셋이 되면 각각이 좁아진다.
 *
 * ── 여기서 누르면 **S9-2 를 거치지 않고 바로 등록한다** ──────────────────────
 * 상세를 열어 읽은 것 자체가 이미 한 번의 확인이고(데모 `card-register`), 무엇보다
 * **키보드·스크린리더 사용자의 유일한 등록 경로**가 이 버튼이다(가이드 §4-6).
 */
import Sheet from '@/components/common/Sheet'
import { Badge, Btn, BtnRow, ErrorBlock, SectionHeader } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import { ChipWrap } from './IngredientChips'
import { cardCostText, cardMetaParts } from './recommendView'
import type { RecommendCardDto } from '@/types/api'

/**
 * 영양 4칸 — **탄·단·지는 카드에 없다.**
 *
 * `RecommendCardDto` 는 `calories` 만 들고 있다(계약 §추천). 카드는 "무엇을 만들지" 고르는
 * 미리보기고, 탄·단·지는 `POST /api/recipes/from-card` 가 전체 레시피를 만들 때 계산된다.
 * 그래서 **지어내지 않고 `—`** 로 두고, 언제 채워지는지 한 줄로 말한다(§7-4 "모르면 모른다고").
 */
function NutritionGrid({ calories }: { calories: number | null }) {
  const cells: { value: string; label: string; accent?: boolean }[] = [
    { value: calories === null ? '—' : fmtNum(calories), label: 'kcal', accent: true },
    { value: '—', label: '탄수화물' },
    { value: '—', label: '단백질' },
    { value: '—', label: '지방' },
  ]
  return (
    <>
      <div className="mt-2.5 grid grid-cols-[repeat(4,minmax(0,1fr))] gap-1.5">
        {cells.map((c) => (
          <div key={c.label} className="min-w-0 rounded-xl bg-surface2 px-1 py-2 text-center">
            <div
              className={`truncate text-[17px] font-semibold tabular-nums ${c.accent ? 'text-accent' : ''}`}
            >
              {c.value}
            </div>
            <div className="truncate text-[11px] text-ink3">{c.label}</div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-ink3">
        탄·단·지는 <b className="font-semibold">레시피로 등록</b>할 때 AI가 함께 계산합니다.
      </p>
    </>
  )
}

export default function CardDetailSheet({
  card,
  registering,
  error,
  onRegister,
  onClose,
}: {
  card: RecommendCardDto | null
  registering: boolean
  error: string | null
  onRegister: (card: RecommendCardDto) => void
  onClose: () => void
}) {
  if (!card) return null

  const owned = card.ingredients.filter((i) => i.owned)
  const missing = card.ingredients.filter((i) => !i.owned)
  const meta = [...cardMetaParts(card), cardCostText(card.estimatedCost)]

  return (
    <Sheet open onClose={onClose} title={card.name}>
      <div className="mt-1 max-w-full text-[12.5px] text-ink2 [overflow-wrap:anywhere]">
        {meta.join(' · ')}
      </div>

      <NutritionGrid calories={card.calories} />

      <div className="mt-3.5">
        <SectionHeader
          title="재료"
          right={
            <span className="flex flex-none gap-1">
              <Badge tone="good">보유 {owned.length}</Badge>
              {missing.length > 0 ? <Badge tone="bad">부족 {missing.length}</Badge> : null}
            </span>
          }
        />
        {/* 보유/부족은 **서버가 `lib/recipes/match.ts` 로 낸 값**이다(판단 ②).
            화면이 이름을 비교하면 카드·상세·장보기의 배지가 서로 달라진다. */}
        <ChipWrap
          chips={[
            ...owned.map((i) => ({ label: i.amount ? `${i.name} ${i.amount}` : i.name, accent: false })),
            ...missing.map((i) => ({ label: `${i.name} 부족`, accent: true })),
          ]}
        />
      </div>

      {card.steps.length > 0 ? (
        <div className="mt-3.5">
          <SectionHeader
            title="조리 순서"
            right={<span className="flex-none text-[11px] text-ink3">AI 요약</span>}
          />
          <ol className="flex min-w-0 flex-col gap-2">
            {card.steps.map((s, i) => (
              <li key={`${i}-${s.slice(0, 8)}`} className="flex min-w-0 items-start gap-2">
                <span className="w-5 flex-none text-[13px] text-ink3 tabular-nums">{i + 1}</span>
                {/* LLM 이 만든 문자열은 **사용자 입력과 같게** 취급한다 — 띄어쓰기 없는 긴 줄이
                    프레임을 뚫은 적이 있다(가이드 §6-3). */}
                <span className="min-w-0 flex-1 text-[13.5px] leading-relaxed [overflow-wrap:anywhere]">
                  {s}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {registering ? (
        <p className="mt-3 text-xs text-ink3">
          AI가 재료·조리법·영양을 만들고 있어요 (최대 40초)
        </p>
      ) : null}
      {error ? (
        <div className="mt-3">
          <ErrorBlock message={error} />
        </div>
      ) : null}

      <BtnRow>
        <Btn onClick={() => onRegister(card)} disabled={registering}>
          {registering ? '등록하는 중…' : '레시피로 등록'}
        </Btn>
      </BtnRow>
    </Sheet>
  )
}
