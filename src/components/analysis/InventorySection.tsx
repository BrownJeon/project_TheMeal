'use client'

/**
 * 식재료 현황 (데모 974~982행 · 가이드 §6-2).
 *
 * 숫자는 전부 서버가 준 것이다 — 되돌린 폐기(`revertedAt`)를 빼는 규칙이 서버에 있고,
 * 화면이 따로 세면 냉장고 이력 화면과 어긋난다.
 *
 * **`discardRate === null` 이면 `-`**(계약의 `formatDiscardRate`). 소비도 폐기도 없는
 * 기간에 `0%` 를 쓰면 "안 버렸다"와 구별되지 않는다. 그리고 이 값은 **0~1 비율이지
 * 퍼센트가 아니다** — 그대로 찍으면 32% 가 0.32% 로 나간다.
 */
import Link from 'next/link'
import { DISCARD_REASON_LABEL, formatDiscardRate, type AnalysisInventoryDto } from '@/types/api'

function Tile({
  label,
  value,
  unit,
  sub,
  subClassName = 'text-ink3',
}: {
  label: string
  value: number
  unit: string
  sub: string
  subClassName?: string
}) {
  return (
    <div className="min-w-0 rounded-xl bg-surface2 px-3.5 py-3">
      <div className="truncate text-xs text-ink2">{label}</div>
      <div className="mt-0.5 text-[26px] font-medium leading-[1.15] tabular-nums">
        {value}
        <small className="ml-0.5 text-[13px] font-normal text-ink3">{unit}</small>
      </div>
      <div className={`mt-0.5 truncate text-[11.5px] ${subClassName}`}>{sub}</div>
    </div>
  )
}

export default function InventorySection({ inv }: { inv: AnalysisInventoryDto }) {
  // 순서는 **서버가 정한 순서**(많은 사유부터) 그대로다. 화면이 다시 정렬하면 냉장고
  // 이력의 배열과 갈라진다. 낱말은 계약의 `DISCARD_REASON_LABEL` 에서 읽는다.
  const reasons =
    inv.discardReasons.length === 0
      ? '폐기 없음'
      : inv.discardReasons.map((r) => `${DISCARD_REASON_LABEL[r.reason]} ${r.count}`).join(' · ')

  return (
    <section className="mt-[18px] min-w-0">
      <div className="mb-2 flex min-w-0 items-baseline justify-between gap-2">
        <h3 className="min-w-0 truncate text-[15px] font-semibold">식재료 현황</h3>
        {/* 글자 링크는 높이가 19px 이라 44px 에 못 미친다 — `::before` 로 히트영역만 넓힌다
            (레이아웃은 그대로). 옆에 다른 누를 수 있는 요소가 없어 가로채기 문제도 없다. */}
        <Link
          href="/fridge/history"
          className="relative flex-none text-[13px] font-medium text-accent before:absolute before:-inset-[14px] before:content-['']"
        >
          자세히
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Tile label="추가" value={inv.added} unit="건" sub="이 기간에 담은 재료" />
        <Tile label="사용" value={inv.consumed} unit="건" sub="요리·차감으로 쓴 것" />
        <Tile
          label="폐기"
          value={inv.discarded}
          unit="건"
          sub={`폐기율 ${formatDiscardRate(inv.discardRate)}`}
          subClassName="text-bad"
        />
        {/* 임박만은 **기간이 아니라 "지금"** 의 사실이다(계약 주석) — 과거 기간을 보고
            있어도 오늘 냉장고에 남은 것을 말한다. 부제로 그 기준을 밝혀 둔다. */}
        <Tile label="유통기한 임박" value={inv.expiringSoon} unit="개" sub="지금 · D-3 이내" />
      </div>

      <p className="mt-2 min-w-0 break-keep text-[13px] text-ink3">{reasons}</p>
    </section>
  )
}
