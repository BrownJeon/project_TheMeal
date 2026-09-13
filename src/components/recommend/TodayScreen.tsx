'use client'

/**
 * S9 오늘 뭐먹지 `/recommend/today` — 조건 → 카드 생성 → 스와이프 덱.
 *
 * **한 라우트·한 스크롤 안에서 단계를 갈아 끼운다**(데모 1699~1701행과 같은 구조):
 *   `form`(조건) → `busy`(생성 중 + 취소) → `deck`(덱)
 *
 * ── 조건 요약은 **생성 시점에 얼린다** ──────────────────────────────────────
 * 실시간 파생으로 두면 `조건 변경` 으로 돌아갔다 온 뒤 덱 위 문구가 덱과 안 맞는다
 * (데모 `deckCond`, 1611행). `seen` 도 **화면 상태**다 — 새로고침하면 비는 게 맞다.
 *
 * ── 등록은 카드 → 레시피 → **레시피 상세**다 ────────────────────────────────
 * 카드에서 달력으로 직행하지 않는다(§7-4-5 ⑤ · Leader 판단 ③). 기록이 레시피를 참조해야
 * 나중에 영양·재료·조리법을 다시 볼 수 있다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, BtnRow, ErrorBlock } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { goBackOr } from '@/components/common/navigation'
import CardDetailSheet from './CardDetailSheet'
import GeneratingBlock from './GeneratingBlock'
import RegisterConfirmSheet from './RegisterConfirmSheet'
import SwipeDeck, { type SwipeDeckHandle } from './SwipeDeck'
import TodayFilterForm from './TodayFilterForm'
import {
  requestTodayCards,
  startDeadline,
  TIMEOUT_MESSAGE,
  warmUpModel,
} from './recommendActions'
import { useCardRegister } from './useCardRegister'
import { DEFAULT_TODAY_FILTERS, condLabel, toTodayInput, type TodayFilters } from './recommendView'
import type { RecommendCardDto, RecommendCardsDto } from '@/types/api'

type Phase = 'form' | 'busy' | 'deck'
type SheetState = { kind: 'detail' | 'confirm'; card: RecommendCardDto } | null

export default function TodayScreen() {
  const router = useRouter()
  const { message, show } = useToast()

  const [phase, setPhase] = useState<Phase>('form')
  const [filters, setFilters] = useState<TodayFilters>(DEFAULT_TODAY_FILTERS)
  const [cards, setCards] = useState<RecommendCardDto[]>([])
  const [index, setIndex] = useState(0)
  /** 이번 세션에서 이미 보여 준 음식 **이름**. '다시 추천'의 `exclude` 로 나간다. */
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [condText, setCondText] = useState('')
  const [sheet, setSheet] = useState<SheetState>(null)
  const [error, setError] = useState<string | null>(null)

  const deckRef = useRef<SwipeDeckHandle>(null)
  const jobRef = useRef<ReturnType<typeof startDeadline> | null>(null)

  // 조건을 고르는 동안 모델을 깨워 둔다 — 콜드 스타트 147초를 사용자 대기시간
  // 밖으로 밀어낸다(`warmUpModel` 주석의 실측). 실패해도 아무 일도 일어나지 않는다.
  useEffect(warmUpModel, [])

  useEffect(() => () => jobRef.current?.dispose(), [])

  // 등록이 성공했을 때만 덱을 넘긴다. 실패하면 그 카드가 그대로 남아 다시 시도할 수 있다.
  const advanceDeck = useCallback(() => setIndex((i) => i + 1), [])
  const {
    registering,
    error: sheetError,
    clearError,
    register,
  } = useCardRegister({ show, onRegistered: advanceDeck })

  const applyCards = useCallback(
    (data: RecommendCardsDto, serverMessage: string | null, restarted: boolean) => {
      const names = data.cards.map((c) => c.name)
      setCards(data.cards)
      setIndex(0)
      setCondText(condLabel(filters, data.cards.length))
      setSeen((prev) => (restarted ? new Set(names) : new Set([...prev, ...names])))
      setPhase('deck')
      if (restarted) {
        show('본 적 없는 음식이 떨어져서 처음부터 다시 뽑았어요')
      } else if (serverMessage) {
        // 서버가 이유를 안다(조건에 맞는 것이 적다 / 재료비를 몰라 걸렀다…). 그대로 띄운다.
        show(serverMessage)
      } else if (data.short) {
        show(`조건에 맞는 음식이 ${data.cards.length}개뿐이라 그만큼만 뽑았어요`)
      }
    },
    [filters, show],
  )

  async function generate(useExclude: boolean) {
    setPhase('busy')
    setError(null)
    jobRef.current?.dispose()
    const job = startDeadline()
    jobRef.current = job
    // 봉투 `message` 를 **상자에 담아** 받는다 — 지역 `let` 은 콜백 안의 대입을 TS 가
    // 추적하지 않아 `null` 로 좁혀진 채 굳는다.
    const box: { value: string | null } = { value: null }
    const onMessage = (m: string | null) => {
      box.value = m
    }

    try {
      const exclude = useExclude ? [...seen] : []
      const data = await requestTodayCards(toTodayInput(filters, exclude), {
        signal: job.signal,
        onMessage,
      })

      if (data.cards.length === 0) {
        // 못 본 음식이 떨어졌을 뿐일 수 있다 — **한 번만** 제외 목록을 비우고 다시 부른다.
        if (exclude.length > 0) {
          const retry = await requestTodayCards(toTodayInput(filters, []), {
            signal: job.signal,
            onMessage,
          })
          if (retry.cards.length > 0) {
            applyCards(retry, null, true)
            return
          }
        }
        setPhase('form')
        show(box.value ?? '조건에 맞는 음식이 없어요 — 조건을 줄여보세요')
        return
      }

      applyCards(data, box.value, false)
    } catch (e) {
      setPhase('form')
      if (isAbort(e)) {
        // 사용자가 누른 취소는 **오류가 아니다** — 조용히 폼으로 돌아간다.
        if (job.timedOut()) setError(TIMEOUT_MESSAGE)
        return
      }
      setError(errorMessage(e))
    } finally {
      job.dispose()
    }
  }

  function closeSheet() {
    setSheet(null)
    clearError()
    // ⚠️ 확인 시트를 닫는 **모든 경로**(아니요 / ✕ / 배경탭 / Esc)가 여기로 들어와야 한다.
    // 빠뜨리면 위로 밀린 카드가 화면 밖에 투명하게 남는다(가이드 §4-4).
    deckRef.current?.reset()
  }

  async function onRegister(card: RecommendCardDto) {
    const ok = await register(card)
    // 실패하면 시트를 열어 둔 채 `ErrorBlock` 을 보여준다(카드도 그대로 남는다).
    if (ok) closeSheet()
  }

  const progress = cards.length === 0 ? '' : `${Math.min(index + 1, cards.length)} / ${cards.length}`

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={() => goBackOr(router, '/recommend')}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">오늘 뭐먹지?</h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        {error ? (
          <div className="pt-2">
            <ErrorBlock message={error} onRetry={() => void generate(false)} />
          </div>
        ) : null}

        {phase === 'form' ? (
          <TodayFilterForm value={filters} onChange={setFilters} onSubmit={() => void generate(false)} />
        ) : null}

        {phase === 'busy' ? (
          <GeneratingBlock
            label="조건에 맞는 음식을 찾는 중이에요"
            onCancel={() => jobRef.current?.cancel()}
          />
        ) : null}

        {phase === 'deck' ? (
          <>
            <div className="mt-0.5 mb-2.5 flex min-w-0 items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] text-ink2">{condText}</span>
              <span aria-live="polite" className="flex-none text-xs text-ink3 tabular-nums">
                {progress}
              </span>
            </div>

            <SwipeDeck
              cards={cards}
              index={index}
              handleRef={deckRef}
              onIndex={setIndex}
              onTap={(card) => setSheet({ kind: 'detail', card })}
              onPick={(card) => setSheet({ kind: 'confirm', card })}
              onEdge={show}
            />

            {/* 화살표 기호를 읽어 봐야 소용없다 — 같은 내용이 덱의 `aria-label` 에 문장으로 있다.
                `← 다음` / `이전 →` 는 오타가 아니다: 카드를 **왼쪽으로 밀면 다음**이다. */}
            <div
              aria-hidden="true"
              className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-ink3"
            >
              <span>← 다음</span>
              <span className="text-accent">↑ 선택</span>
              <span>이전 →</span>
              <span>· 탭 상세</span>
            </div>

            <BtnRow>
              <Btn variant="ghost" onClick={() => setPhase('form')}>
                조건 변경
              </Btn>
              <Btn onClick={() => void generate(true)}>다시 추천</Btn>
            </BtnRow>
            <p className="mt-2 text-center text-xs leading-relaxed text-ink3 break-keep">
              다시 추천하면 <b className="font-semibold">같은 조건으로 새로 탐색</b>해 못 본 음식
              위주로 다시 뽑습니다.
            </p>
          </>
        ) : null}
      </div>

      <CardDetailSheet
        card={sheet?.kind === 'detail' ? sheet.card : null}
        registering={registering}
        error={sheetError}
        onRegister={(card) => void onRegister(card)}
        onClose={closeSheet}
      />
      <RegisterConfirmSheet
        card={sheet?.kind === 'confirm' ? sheet.card : null}
        registering={registering}
        error={sheetError}
        onConfirm={(card) => void onRegister(card)}
        onCancel={closeSheet}
      />

      <Toast message={message} />
    </>
  )
}
