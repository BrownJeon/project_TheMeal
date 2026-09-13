'use client'

/**
 * S8b 냉장고 털기 `/recommend/fridge` (데모 733~757행).
 *
 * ── '오늘 뭐먹지?'와의 차이는 **하나**다 ────────────────────────────────────
 * 고른 재고 **밖의 재료를 쓰는 요리는 서버가 버린다**(§7-4-2 ③). 버린 수가 `dropped` 로
 * 오고, **화면은 그 숫자를 반드시 말한다** — 그것이 "서버가 LLM 의 말을 한 번 더 걸렀다"는
 * 사실이자 Phase 5 완료 기준이다.
 *
 * ── 입구는 냉장고 화면 하단 버튼 하나뿐이다 ─────────────────────────────────
 * 추천 허브에는 이 화면 링크가 없다(가이드 §3-1). 재료 고르기가 재고 화면 맥락 안에 있어야
 * 의미가 있어서 일부러 하나로 뒀다.
 *
 * 데모의 3단계 스테퍼는 **가짜 진행**(700ms 타이머)이다 — 실제는 동기 1회 호출이라
 * 경과 초 + 취소만 보여준다(가이드 §8-⑤).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, Card, EmptyBlock, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { goBackOr } from '@/components/common/navigation'
import { fetchInventory } from '@/components/fridge/inventoryActions'
import CardDetailSheet from './CardDetailSheet'
import GeneratingBlock from './GeneratingBlock'
import RaidPickList from './RaidPickList'
import RecommendCard from './RecommendCard'
import RegisterConfirmSheet from './RegisterConfirmSheet'
import {
  requestFridgeCards,
  startDeadline,
  TIMEOUT_MESSAGE,
  warmUpModel,
} from './recommendActions'
import { isSoon, type RaidPickItem } from './recommendView'
import { useCardRegister } from './useCardRegister'
import type { RecommendCardDto } from '@/types/api'

type Phase = 'pick' | 'busy' | 'result'
type SheetState = { kind: 'detail' | 'confirm'; card: RecommendCardDto } | null

export default function FridgeRaidScreen() {
  const router = useRouter()
  const { message, show } = useToast()

  const [phase, setPhase] = useState<Phase>('pick')
  const [items, setItems] = useState<RaidPickItem[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [cards, setCards] = useState<RecommendCardDto[]>([])
  const [dropped, setDropped] = useState(0)
  const [pickedCount, setPickedCount] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetState>(null)

  const jobRef = useRef<ReturnType<typeof startDeadline> | null>(null)
  const { registering, error: sheetError, clearError, register } = useCardRegister({ show })

  // 조건을 고르는 동안 모델을 깨워 둔다 — 콜드 스타트 147초를 사용자 대기시간
  // 밖으로 밀어낸다(`warmUpModel` 주석의 실측). 실패해도 아무 일도 일어나지 않는다.
  useEffect(warmUpModel, [])

  useEffect(() => () => jobRef.current?.dispose(), [])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const res = await fetchInventory('expiry')
      const next: RaidPickItem[] = res.items.map((i) => ({
        id: i.id,
        name: i.name,
        quantity: i.quantity,
        unit: i.unit,
        dday: i.dday,
      }))
      setItems(next)
      // 기본은 **전체 선택**(§7-4-2 ①).
      setSelected(new Set(next.map((i) => i.id)))
    } catch (e) {
      setItems(null)
      setLoadError(errorMessage(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function search() {
    const ids = [...selected]
    if (ids.length === 0) return
    setPhase('busy')
    setError(null)
    jobRef.current?.dispose()
    const job = startDeadline()
    jobRef.current = job
    const box: { value: string | null } = { value: null }

    try {
      const data = await requestFridgeCards(ids, {
        signal: job.signal,
        onMessage: (m) => {
          box.value = m
        },
      })
      setCards(data.cards)
      setDropped(data.dropped)
      setPickedCount(ids.length)
      setPhase('result')
      if (box.value) show(box.value)
      else if (data.cards.length > 0) show(`재고만으로 가능한 요리 ${data.cards.length}개를 찾았어요`)
    } catch (e) {
      setPhase('pick')
      if (isAbort(e)) {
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
  }

  async function onRegister(card: RecommendCardDto) {
    const ok = await register(card)
    if (ok) closeSheet()
  }

  const list = items ?? []
  const selectedCount = list.filter((i) => selected.has(i.id)).length

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={() => goBackOr(router, '/fridge')}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">냉장고 털기</h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        <Card flat className="mt-1.5">
          <p className="text-[12.5px] leading-relaxed text-ink2 break-keep">
            지금 <b className="font-semibold">냉장고에 있는 재료만으로</b> 만들 수 있는 요리를 AI가
            찾아옵니다. 부족한 재료가 하나라도 있으면 제외하고,{' '}
            <b className="font-semibold">유통기한이 임박한 재료를 쓰는 것</b>을 먼저 보여줍니다.
          </p>
        </Card>

        {error ? (
          <div className="mt-3">
            <ErrorBlock message={error} onRetry={() => void search()} />
          </div>
        ) : null}

        {loadError ? (
          <div className="mt-3">
            <ErrorBlock message={loadError} onRetry={() => void load()} />
          </div>
        ) : items === null ? (
          <LoadingBlock />
        ) : items.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock>
              냉장고가 비어 있어 털 것이 없습니다.
              <br />
              냉장고에서 재료를 담고 다시 와 주세요.
            </EmptyBlock>
            <Btn variant="ghost" className="mt-3 w-full" onClick={() => router.push('/fridge')}>
              냉장고로
            </Btn>
          </div>
        ) : phase === 'pick' ? (
          <>
            <RaidPickList
              items={list}
              selected={selected}
              onToggle={(id) =>
                setSelected((prev) => {
                  const next = new Set(prev)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              onSelectAll={() => setSelected(new Set(list.map((i) => i.id)))}
              onClearAll={() => setSelected(new Set())}
              onSoonOnly={() => setSelected(new Set(list.filter(isSoon).map((i) => i.id)))}
            />
            <Btn
              onClick={() => void search()}
              disabled={selectedCount === 0}
              className="mt-4 w-full text-[16px]"
              style={{ height: 54 }}
            >
              AI로 레시피 찾기
            </Btn>
          </>
        ) : phase === 'busy' ? (
          <GeneratingBlock
            label="재고만으로 가능한 요리를 찾는 중이에요"
            onCancel={() => jobRef.current?.cancel()}
          />
        ) : (
          <>
            <div className="mb-1 mt-3.5 flex min-w-0 items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] text-ink2">
                고른 재료 {pickedCount}개 · 가능한 요리 {cards.length}개
                {dropped > 0 ? ` · ${dropped}개는 재고 밖 재료를 써서 제외` : ''}
              </span>
              <button
                type="button"
                onClick={() => setPhase('pick')}
                className="relative -my-1 flex-none px-1 py-1 text-[13px] font-medium text-accent before:absolute before:-inset-x-2 before:-inset-y-[9px] before:content-['']"
              >
                재료 변경
              </button>
            </div>

            {cards.length === 0 ? (
              <EmptyBlock>
                고른 재료만으로 만들 수 있는 요리를 찾지 못했어요.
                <br />
                재료를 더 고르거나 장보기로 채워보세요.
                {dropped > 0 ? (
                  <>
                    <br />
                    {dropped}개는 재고 밖 재료를 써서 제외했어요.
                  </>
                ) : null}
              </EmptyBlock>
            ) : (
              cards.map((card) => (
                <RecommendCard
                  key={card.id}
                  card={card}
                  registering={registering}
                  onDetail={(c) => setSheet({ kind: 'detail', card: c })}
                  onRegister={(c) => setSheet({ kind: 'confirm', card: c })}
                />
              ))
            )}

            <Btn variant="ghost" className="mt-3.5 w-full" onClick={() => void search()}>
              다시 찾기
            </Btn>
            <p className="mt-2 text-center text-xs leading-relaxed text-ink3 break-keep">
              카드를 누르면 상세를, <b className="font-semibold">레시피로 등록</b>을 누르면 레시피
              목록에 저장됩니다.
            </p>
          </>
        )}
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
