'use client'

/**
 * 추천 카드·시트가 쓰는 재료 칩 (데모 `.chip.sm` / `.chip.sm.accent`).
 *
 * 덱 카드의 본문 예산은 **150px 이고 여유가 0px** 이다(가이드 §5-1). `.body` 가
 * `overflow-hidden` 이라 1px 만 넘쳐도 **말없이 잘린다** — 그래서 칩 줄은 높이를 못 박고
 * 넘치는 것은 `+N` 칩으로 접는다.
 *
 * 몇 개를 접을지는 `recommendView.fitChips` 가 정하는데 그 계산은 **글자 폭 추정**이다.
 * 컨테이너 폭만은 추정하지 않고 `ResizeObserver` 로 실측한다 — 360/390/412 에서 카드 폭이
 * 다르고, 고정값으로 잡으면 넓은 화면에서 필요 없이 접히거나 좁은 화면에서 넘친다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fitChips, type IngredientChip } from './recommendView'

export function IngChip({ accent = false, children }: { accent?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex h-[26px] max-w-full flex-none items-center overflow-hidden whitespace-nowrap rounded-full border px-2.5 text-[11.5px] ${
        accent ? 'border-accent-soft bg-accent-soft text-accent' : 'border-line bg-surface text-ink2'
      }`}
    >
      {children}
    </span>
  )
}

/** 전부 펼친다 — 상세 시트처럼 세로로 자랄 수 있는 자리에서 쓴다. */
export function ChipWrap({ chips }: { chips: readonly IngredientChip[] }) {
  if (chips.length === 0) return null
  return (
    <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
      {chips.map((c, i) => (
        <IngChip key={`${c.label}-${i}`} accent={c.accent}>
          {c.label}
        </IngChip>
      ))}
    </div>
  )
}

/**
 * 줄 수를 못 박고 넘치면 `+N`. **안 넘치면 `+N` 도 없다** — 넘치지 않는 줄의 생략 표시는
 * 그것대로 "잘린 것"으로 읽힌다(모바일 체크리스트 §2).
 */
export function ChipClamp({
  chips,
  lines = 1,
  className = '',
}: {
  chips: readonly IngredientChip[]
  lines?: number
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    setWidth((prev) => (prev === el.clientWidth ? prev : el.clientWidth))
  }, [])

  // 의존성 없이 매 렌더마다 잰다(`UnitInput` 의 `useLayoutEffect(fit)` 과 같은 방식) —
  // 값이 그대로면 같은 값을 돌려주므로 루프가 돌지 않는다.
  useLayoutEffect(measure)

  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure])

  // 아직 못 쟀으면 전부 그린다 — 컨테이너가 `overflow-hidden` 이라 넘친 것은 안 보이고,
  // 측정이 끝나면 바로 `+N` 으로 정리된다(빈 줄을 먼저 보여주는 것보다 낫다).
  const fit = width > 0 ? fitChips(chips.map((c) => c.label), width, lines) : { shown: chips.length, hidden: 0 }
  const height = lines * 26 + (lines - 1) * 6

  if (chips.length === 0) return <div ref={ref} className={className} style={{ height }} />

  return (
    <div
      ref={ref}
      className={`flex min-w-0 flex-wrap gap-1.5 overflow-hidden ${className}`}
      style={{ height }}
    >
      {chips.slice(0, fit.shown).map((c, i) => (
        <IngChip key={`${c.label}-${i}`} accent={c.accent}>
          {c.label}
        </IngChip>
      ))}
      {fit.hidden > 0 ? <IngChip>+{fit.hidden}</IngChip> : null}
    </div>
  )
}
