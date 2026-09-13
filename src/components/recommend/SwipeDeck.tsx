'use client'

/**
 * 스와이프 카드 덱 — `bjj-trainning/web/src/components/SwipeCardDeck.jsx` 이식(가이드 §4).
 * **규칙만 가져오고 구현은 대부분 바꿨다.**
 *
 * ── 원본에서 바꾼 것 ────────────────────────────────────────────────────────
 * ① 마우스/터치 6벌 → **Pointer Events 4벌 + `setPointerCapture`**. 캡처를 걸면 원본의
 *    `handleMouseLeave` 우회(118행)가 통째로 필요 없다.
 * ② `setDrag({x,y})` 로 pointermove 마다 리렌더 → **`el.style.transform` 직접 쓰기**.
 *    445px 카드 + 그라데이션 + shadow 를 60fps 로 리렌더할 이유가 없다.
 * ③ 위 스와이프 → **즉시 등록(원본 95행)이 아니라 확인 시트**(§7-4-5 ③). `index` 는
 *    건드리지 않는다 — 취소하면 카드가 제자리로 돌아와야 한다.
 * ④ 좌우 경계에서 조용히 클램프(원본 104~107행) → **제자리 + 토스트**. "밀었는데 아무 일도
 *    안 난다"가 되면 고장으로 읽힌다.
 * ⑤ 힌트 문구는 데모를 따른다 — 원본(237~239행)은 **자기 동작과 반대로** 적혀 있다.
 *
 * ── ⚠️ 가장 물리기 쉬운 함정: 취소했는데 카드가 안 돌아온다 ──────────────────
 * 데모는 `renderDeck()` 이 `innerHTML=''` 로 DOM 을 다시 만들어 인라인 `translateY(-130%)`
 * 가 같이 지워진다. **React 에서는 저절로 되지 않는다** — `index` 가 안 바뀌었으니 리렌더도
 * 없고, 리렌더가 돼도 직접 쓴 `el.style` 을 React 는 모른다. 카드가 화면 밖에 투명하게 남는다.
 * 그래서 ⓐ `reset()` 을 확인 시트가 닫히는 **모든 경로**에 걸고(호출부), ⓑ `index` 가 바뀔
 * 때 `useLayoutEffect` 로 모든 카드의 인라인 스타일을 비운다.
 *
 * 그 ⓑ 가 성립하려면 **스택 카드의 변형을 React `style` prop 으로 주면 안 된다** — `style`
 * prop 도 결국 같은 `el.style` 이라 함께 지워진다. 그래서 스택 오프셋은 **클래스**로 준다.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import DeckCard from './DeckCard'
import { classifyGesture, classifyKey, type DeckGesture } from './deckGesture'
import type { RecommendCardDto } from '@/types/api'

export interface SwipeDeckHandle {
  /** 맨 앞 카드를 제자리로. 확인 시트를 닫는 **모든 경로**에서 부른다. */
  reset: () => void
}

/** 위로 빠지는 연출 시간 — 데모 1662행과 같은 260ms. */
const FLY_OUT_MS = 260

/** 스택 3장: `scale(1 - i*0.04) translateY(i*8px)`(원본 179행). **클래스로만** 준다. */
const STACK_CLASS = [
  'z-30',
  'z-20 scale-[0.96] translate-y-2',
  'z-10 scale-[0.92] translate-y-4',
] as const

export default function SwipeDeck({
  cards,
  index,
  handleRef,
  onIndex,
  onTap,
  onPick,
  onEdge,
}: {
  cards: readonly RecommendCardDto[]
  index: number
  handleRef?: React.Ref<SwipeDeckHandle>
  onIndex: (next: number) => void
  onTap: (card: RecommendCardDto) => void
  /** 위로 밀었다 — **등록이 아니라 확인 시트**를 연다. */
  onPick: (card: RecommendCardDto) => void
  onEdge: (message: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  // 캡처 + ref 면 상태를 읽을 일이 없다 — 원본의 `activeRef` stale closure 우회가 필요 없다.
  const dragRef = useRef<{ id: number | null; sx: number; sy: number }>({ id: null, sx: 0, sy: 0 })
  const flyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cardEls = useCallback(
    (): HTMLElement[] => Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-deck-card]') ?? []),
    [],
  )
  const topEl = useCallback(
    (): HTMLElement | null =>
      rootRef.current?.querySelector<HTMLElement>('[data-deck-card][data-stack="0"]') ?? null,
    [],
  )

  const clearInline = (el: HTMLElement | null) => {
    if (!el) return
    el.style.transform = ''
    el.style.opacity = ''
    el.style.transition = ''
  }

  const reset = useCallback(() => clearInline(topEl()), [topEl])

  useImperativeHandle(handleRef, () => ({ reset }), [reset])

  // 카드가 바뀔 때(등록 성공·좌우 이동) 같은 DOM 노드가 재사용될 수 있으므로 전부 비운다.
  useLayoutEffect(() => {
    for (const el of cardEls()) clearInline(el)
  }, [index, cards, cardEls])

  useEffect(
    () => () => {
      if (flyTimer.current) clearTimeout(flyTimer.current)
    },
    [],
  )

  const current = cards[index] ?? null
  const done = index >= cards.length

  function apply(gesture: DeckGesture) {
    if (!current) return
    if (gesture === 'tap') {
      reset()
      onTap(current)
      return
    }
    if (gesture === 'pick') {
      const el = topEl()
      if (el) {
        el.style.transform = 'translateY(-130%)'
        el.style.opacity = '0'
      }
      const card = current
      if (flyTimer.current) clearTimeout(flyTimer.current)
      flyTimer.current = setTimeout(() => onPick(card), FLY_OUT_MS)
      return
    }
    if (gesture === 'next') {
      reset()
      if (index >= cards.length - 1) {
        onEdge('마지막 카드예요')
        return
      }
      onIndex(index + 1)
      return
    }
    if (gesture === 'prev') {
      reset()
      if (index <= 0) {
        onEdge('첫 카드예요')
        return
      }
      onIndex(index - 1)
      return
    }
    reset()
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return // 마우스 우/가운데 버튼 무시
    if (dragRef.current.id !== null) return // 두 번째 손가락 무시 — 안 막으면 sx/sy 가 덮여 카드가 튄다
    const el = e.currentTarget
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // 캡처가 안 걸려도 드래그 자체는 된다(포인터가 카드를 벗어나면 끊길 뿐이다).
    }
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY }
    el.style.transition = 'none'
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (d.id !== e.pointerId) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    const el = e.currentTarget
    el.style.transform = `translate(${dx}px,${dy}px) rotate(${dx * 0.05}deg)`
    el.style.opacity = dy < -40 ? String(Math.max(0.5, 1 + dy / 400)) : '1'
  }

  function finish(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const d = dragRef.current
    if (d.id !== e.pointerId) return
    dragRef.current = { id: null, sx: 0, sy: 0 }
    e.currentTarget.style.transition = ''
    // 전화·알림·시스템 제스처로 끊긴 것은 **판정 없이 제자리 복귀**다.
    if (cancelled) {
      reset()
      return
    }
    apply(classifyGesture(e.clientX - d.sx, e.clientY - d.sy))
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const gesture = classifyKey(e.key)
    if (gesture === 'none') return
    e.preventDefault()
    apply(gesture)
  }

  const label = current
    ? `${current.name}. ${index + 1}번째 카드, 전체 ${cards.length}장. 좌우 화살표로 넘기고, 위 화살표로 등록합니다.`
    : `카드를 모두 확인했어요. 전체 ${cards.length}장.`

  return (
    <div className="mt-2 flex min-w-0 justify-center">
      <div
        ref={rootRef}
        tabIndex={0}
        role="group"
        aria-roledescription="추천 카드 덱"
        aria-label={label}
        onKeyDown={onKeyDown}
        // `touch-action:none` 이 없으면 브라우저가 세로 드래그를 페이지 스크롤로 먹어
        // **위 스와이프가 영영 안 걸린다.** 덱 바깥은 그대로 스크롤되므로(폭 84%)
        // 이 화면에도 세로 스크롤 자리가 남는다 — **덱을 `w-full` 로 넓히지 마라.**
        className="relative aspect-[236/445] w-[84%] max-w-[236px] touch-none select-none outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {done ? (
          <div className="grid h-full w-full place-items-center rounded-2xl border border-dashed border-line text-center">
            <div>
              <div className="text-[30px]" aria-hidden="true">
                ✓
              </div>
              <div className="text-[13px] text-ink2">카드를 모두 확인했어요</div>
              <div className="text-xs text-ink3">다시 추천을 눌러보세요</div>
            </div>
          </div>
        ) : (
          // 뒤에서 앞으로 그린다 — 맨 앞(`stack 0`)이 DOM 마지막이라 겹침 순서가 자연스럽다.
          [2, 1, 0].map((stack) => {
            const card = cards[index + stack]
            if (!card) return null
            return (
              <div
                key={card.id}
                data-deck-card
                data-stack={stack}
                // 핸들러를 **스프레드로 묶지 않는다** — prop 이름이 가려지면 린트가 이것을
                // 이벤트 핸들러로 못 알아보고 "렌더 중 ref 접근"으로 읽는다.
                onPointerDown={stack === 0 ? onPointerDown : undefined}
                onPointerMove={stack === 0 ? onPointerMove : undefined}
                onPointerUp={stack === 0 ? (e) => finish(e, false) : undefined}
                onPointerCancel={stack === 0 ? (e) => finish(e, true) : undefined}
                onLostPointerCapture={stack === 0 ? (e) => finish(e, true) : undefined}
                className={`absolute inset-0 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${
                  STACK_CLASS[stack]
                } ${stack === 0 ? '' : 'pointer-events-none'}`}
              >
                <DeckCard card={card} stack={stack} />
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
