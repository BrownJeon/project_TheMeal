'use client'

/**
 * S8b 「쓸 재료 고르기」 — 재고 칩 목록 (가이드 §5-3).
 *
 * ── 기본은 **전체 선택**이다(§7-4-2 ①) ─────────────────────────────────────
 * "냉장고를 턴다"는 있는 걸 다 쓰겠다는 뜻이고, 임박한 것 몇 개만 켜 두면 가능한 요리가
 * 0개로 시작해 화면이 아무것도 못 보여준다.
 *
 * ── 5줄(194px)에서 접는다 ───────────────────────────────────────────────────
 * 데모는 재고 전량을 펼친다(3078행). 12개일 땐 3줄이지만 **60개면 13줄(≈520px)** 이라
 * `AI로 레시피 찾기` 가 접히는 선(780px) 한참 밖으로 밀려 무엇을 눌러야 할지 안 보인다.
 *
 * 몇 개가 접혔는지는 **추정하지 않고 실측한다** — 칩 폭이 이름 길이·글꼴·화면 폭에 따라
 * 달라져서 계산으로는 틀린다. `offsetTop` 이 한계선을 넘는 칩을 센다.
 *
 * ── 선택 해제된 칩이 접힌 영역에 있으면 자동으로 펼친다 ─────────────────────
 * "12개 중 9개 선택"인데 꺼진 3개가 안 보이면 사용자는 이유를 알 수 없다.
 *
 * 임박 칩의 D-day 배지는 **선택 여부와 무관하게 항상** 붙인다. 데모(3081행)는 `soon && !on`
 * 일 때만 붙이는데, 기본이 전체 선택이라 그대로면 **첫 진입에서 임박 배지가 하나도 안
 * 보인다**(데모 결함 — 가이드 §8-④).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SectionHeader } from '@/components/common/ui'
import { ddayLabel, qtyUnit } from '@/components/fridge/fridgeView'
import {
  RAID_PROMPT_HINT_MAX,
  isSoon,
  raidCountLabel,
  sortRaidItems,
  type RaidPickItem,
} from './recommendView'

/** 칩 34px · 간격 6px → 5줄 = 34×5 + 6×4 = 194px. */
const COLLAPSE_MAX_H = 194

export default function RaidPickList({
  items,
  selected,
  onToggle,
  onSelectAll,
  onClearAll,
  onSoonOnly,
}: {
  items: readonly RaidPickItem[]
  selected: ReadonlySet<string>
  onToggle: (id: string) => void
  onSelectAll: () => void
  onClearAll: () => void
  onSoonOnly: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const [expanded, setExpanded] = useState(false)

  const sorted = sortRaidItems(items)
  const allOn = items.length > 0 && items.every((i) => selected.has(i.id))

  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const next: string[] = []
    for (const child of Array.from(box.children) as HTMLElement[]) {
      const id = child.dataset.itemId
      if (!id) continue
      if (child.offsetTop + child.offsetHeight > COLLAPSE_MAX_H) next.push(id)
    }
    setHiddenIds((prev) =>
      prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next,
    )
  }, [])

  // 의존성 없이 **매 렌더마다** 잰다(`UnitInput` 의 `useLayoutEffect(fit)` 과 같은 방식).
  // 바뀐 게 없으면 같은 배열을 그대로 돌려주므로 루프가 돌지 않는다.
  useLayoutEffect(measure)

  useEffect(() => {
    const box = boxRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [measure])

  useEffect(() => {
    if (expanded) return
    if (hiddenIds.some((id) => !selected.has(id))) setExpanded(true)
  }, [hiddenIds, selected, expanded])

  const pickedCount = items.filter((i) => selected.has(i.id)).length

  return (
    <div className="mt-4 min-w-0">
      <SectionHeader
        title="쓸 재료 고르기"
        right={
          <button
            type="button"
            onClick={allOn ? onClearAll : onSelectAll}
            className="relative -my-1 flex-none px-1 py-1 text-[13px] font-medium text-accent before:absolute before:-inset-x-2 before:-inset-y-[9px] before:content-['']"
          >
            {allOn ? '전체 해제' : '전체 선택'}
          </button>
        }
      />

      <div
        ref={boxRef}
        className={`relative flex min-w-0 flex-wrap gap-1.5 ${expanded ? '' : 'overflow-hidden'}`}
        style={expanded ? undefined : { maxHeight: COLLAPSE_MAX_H }}
      >
        {sorted.map((item) => {
          const on = selected.has(item.id)
          const soon = isSoon(item)
          return (
            <button
              key={item.id}
              type="button"
              data-item-id={item.id}
              aria-pressed={on}
              onClick={() => onToggle(item.id)}
              // 보이는 높이는 34px 로 두고 히트영역만 세로로 44px 넓힌다 — 가로로 넓히면
              // 6px 간격의 옆 칩과 겹쳐 엉뚱한 칩이 눌린다.
              className={`relative inline-flex h-[34px] max-w-full flex-none items-center gap-1 overflow-hidden whitespace-nowrap rounded-full border px-[13px] text-[13px] before:absolute before:inset-x-0 before:-inset-y-[5px] before:content-[''] ${
                on ? 'border-ink bg-ink font-medium text-surface' : 'border-line bg-surface text-ink2'
              }`}
            >
              {soon ? (
                <span
                  className={`flex-none rounded px-1 text-[10.5px] font-semibold ${
                    on ? 'bg-surface/25 text-surface' : 'bg-bad-soft text-bad'
                  }`}
                >
                  {ddayLabel(item.dday)}
                </span>
              ) : null}
              <span className="min-w-0 truncate">{item.name}</span>
              <span className={`flex-none text-[11px] ${on ? 'opacity-80' : 'text-ink3'}`}>
                {qtyUnit(item.quantity, item.unit)}
              </span>
            </button>
          )
        })}
      </div>

      {hiddenIds.length > 0 || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 h-11 w-full text-[13px] font-medium text-accent"
        >
          {expanded ? '접기' : `+ ${hiddenIds.length}개 더 보기`}
        </button>
      ) : null}

      <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink3">
          {raidCountLabel(items, selected)}
        </span>
        <button
          type="button"
          onClick={onSoonOnly}
          className="relative -my-1 flex-none px-1 py-1 text-[13px] font-medium text-accent before:absolute before:-inset-x-2 before:-inset-y-[9px] before:content-['']"
        >
          임박한 것만
        </button>
      </div>

      {pickedCount > RAID_PROMPT_HINT_MAX ? (
        <p className="mt-1 text-[11px] leading-relaxed text-ink3">
          재료가 많을수록 탐색이 오래 걸려요 — {RAID_PROMPT_HINT_MAX}개 이하를 권합니다.
        </p>
      ) : null}
    </div>
  )
}
