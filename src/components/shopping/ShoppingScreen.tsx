'use client'

/**
 * 장보기 (데모 S7).
 *
 * **완료는 증분이 아니라 전량 재계산이다**(설계안 §7-3). 체크를 풀고 다시 완료하면 재고·
 * 단가가 장보기 이전 값으로 정확히 돌아간다 — 그 일은 서버가 하고, 화면은 완료 응답이 준
 * 목록·재고로 **통째로 다시 그리기만** 한다. "바뀐 것만 갱신"으로 만들면 되돌리는 경로가
 * 빠져 요약 카운트만 바뀌고 개별 재료 배지는 `보유` 에 남는다(데모 v5 에서 실제로 발생).
 *
 * **완료 후에는 들어온 화면으로 돌아간다** — 냉장고 / 레시피 상세 / 추천 세 경로가 있고,
 * 복귀 대상을 한 곳으로 고정하면 냉장고에서 들어온 사람이 엉뚱한 곳으로 튄다.
 *
 * ── 뒤로가기 (피드백 2-5) ────────────────────────────────────────────────────
 * 화면을 **떠나는 모든 경로는 히스토리를 되감는다**(`goBackOr`). 예전에는 `←` 가
 * `router.push(복귀경로)` 라 `[레시피, 장보기, 레시피]` 로 쌓였고, 기기 뒤로가기를 누르면
 * 장보기로 되돌아가 **두 화면을 도는** 상태가 됐다(사용자 보고). 앞으로 나아가는 것은
 * `CreateShoppingListButton` 의 `push` 하나뿐이다.
 *
 * ── 대체 재료 제안 (피드백 2-4) ─────────────────────────────────────────────
 * 목록이 뜬 **뒤에** 따로 받아 온다. 목록 생성(`POST /api/shopping`)은 동기 경로라 거기서
 * LLM 을 부르면 버튼이 수십 초 멎는다. 실패하면 조용히 비워 둔다 — 제안이 없어도 장보기는
 * 성립하고, 부가 기능이 화면을 빨간 오류로 덮으면 안 된다.
 * 제안은 **목록 줄이 아니라 수정 시트로** 넘긴다(아래).
 *
 * ── 목록은 보는 곳, 고치는 곳은 시트 (피드백 라운드1 후속) ─────────────────
 * 줄에서 받는 입력은 **금액 하나뿐**이고 나머지(이름·수량·단위·대체 재료·삭제)는 전부
 * `ShoppingItemSheet` 다. 그래서 이 화면이 드는 편집 상태도 `prices` 하나로 줄었다 —
 * 대체 재료 draft·즉시 PATCH 경로가 사라져, 같은 값을 화면과 서버가 따로 들고 있다가
 * 어긋날 자리가 하나 없어졌다.
 *
 * 금액은 **포커스를 뗄 때 저장**한다. 글자마다 보내면 모바일에서 왕복이 쌓이고, 응답이
 * 목록을 통째로 주므로 치는 중에 값이 되돌아간다. 저장 전까지는 화면이 들고 있는
 * 값(draft)이 보이고, 합계도 그 값으로 따라온다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Toast, { useToast } from '@/components/common/Toast'
import ConfirmButton from '@/components/common/ConfirmButton'
import { Btn, BtnRow, Card, EmptyBlock, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import { goBackOr } from '@/components/common/navigation'
import { toNum } from '@/components/recipes/numText'
import ShoppingItemRow from './ShoppingItemRow'
import ShoppingItemSheet from './ShoppingItemSheet'
import { checkedCount, displayTotal, originLabel, returnPathOf } from './shoppingView'
import {
  completeShopping,
  deleteShoppingItem,
  deleteShoppingList,
  fetchShoppingList,
  fetchSubstituteSuggestions,
  patchShoppingItem,
} from './shoppingActions'
import type { SubstituteSuggestionDto } from '@/types/api'
import type { ShoppingItemDto, ShoppingListDto } from '@/types/api'

/** 완료 토스트를 읽을 시간. 데모(700ms)보다 조금 길게 잡았다 — 문구가 더 길다. */
const LEAVE_DELAY_MS = 900

export default function ShoppingScreen({
  id,
  from,
  recipeId,
}: {
  id: string
  /** 어디서 들어왔는지 — 완료 후 여기로 돌아간다. 경로가 아니라 **출처 이름**이다. */
  from?: string
  recipeId?: string
}) {
  const router = useRouter()
  const [list, setList] = useState<ShoppingListDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<ShoppingItemDto | null>(null)
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [suggestions, setSuggestions] = useState<Record<string, SubstituteSuggestionDto>>({})
  const { message, show } = useToast()

  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current)
    },
    [],
  )

  const backTo = returnPathOf(from, recipeId)
  const leave = useCallback(() => goBackOr(router, backTo), [router, backTo])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setList(await fetchShoppingList(id))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  /**
   * 제안은 **목록 조회와 분리해서** 한 번만 받는다. 화면을 막지 않고, 실패해도 조용하다.
   * `ignore` 는 언마운트 뒤 setState 를 막는다 — 이 호출은 수십 초 걸릴 수 있어서 사용자가
   * 먼저 나가는 경우가 실제로 있다.
   */
  useEffect(() => {
    let ignore = false
    void (async () => {
      try {
        const result = await fetchSubstituteSuggestions(id)
        if (ignore) return
        const next: Record<string, SubstituteSuggestionDto> = {}
        for (const s of result.items) if (s.substitute !== null) next[s.itemId] = s
        setSuggestions(next)
      } catch {
        // 제안은 부가 기능이다 — 실패를 화면에 띄우지 않는다(원문은 서버 로그).
      }
    })()
    return () => {
      ignore = true
    }
  }, [id])

  /** 변경 응답으로 목록을 통째로 갈아 끼운다. draft 는 건드리지 않는다(치던 값이 사라진다). */
  const applyList = useCallback((next: ShoppingListDto) => setList(next), [])

  const run = useCallback(
    (action: () => Promise<ShoppingListDto>, after?: () => void) => {
      setBusy(true)
      void (async () => {
        try {
          applyList(await action())
          after?.()
        } catch (e) {
          show(errorMessage(e))
        } finally {
          setBusy(false)
        }
      })()
    },
    [applyList, show],
  )

  const priceMap = useMemo(() => {
    const map = new Map<string, number | null>()
    for (const [itemId, text] of Object.entries(prices)) map.set(itemId, toNum(text))
    return map
  }, [prices])

  /** draft 를 거둔다 — 서버 값이 다시 화면의 주인이 된다. */
  const dropDraft = (
    set: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    itemId: string,
  ) =>
    set((prev) => {
      if (!(itemId in prev)) return prev
      const next = { ...prev }
      delete next[itemId]
      return next
    })

  function commitPrice(item: ShoppingItemDto) {
    const draft = prices[item.id]
    if (draft === undefined) return
    const next = toNum(draft)
    // 값이 같으면 왕복하지 않고 draft 만 거둔다 — 포커스만 스쳐도 PATCH 가 나가면
    // 목록 응답이 매번 새로 와서 화면이 깜빡인다.
    if (next === item.totalPrice) {
      dropDraft(setPrices, item.id)
      return
    }
    run(
      () => patchShoppingItem(id, item.id, { totalPrice: next }),
      () => dropDraft(setPrices, item.id),
    )
  }

  /**
   * 줄의 `✕` — **두 번째 탭**에서만 여기로 온다(`ConfirmButton`, 설계안 §11).
   *
   * 지운 뒤에는 그 항목의 금액 draft 도 같이 버린다. 안 버리면 `prices` 에 죽은 id 가
   * 남아 합계(`displayTotal`)가 없는 항목의 금액을 계속 더한다 — 화면에는 그 줄이 없는데
   * 총액만 크다.
   */
  function removeItem(item: ShoppingItemDto) {
    run(
      () => deleteShoppingItem(id, item.id),
      () => {
        dropDraft(setPrices, item.id)
        show(`'${item.name}' 을(를) 목록에서 뺐습니다`)
      },
    )
  }

  function complete() {
    if (!list) return
    setBusy(true)
    void (async () => {
      try {
        const result = await completeShopping(id)
        setList(result.list)
        show(
          result.applied > 0
            ? `${result.applied}개를 냉장고에 담았습니다 → ${originLabel(from)}로 이동`
            : `체크한 항목이 없습니다 — 앞서 담았던 재료는 재고에서 되돌렸어요 → ${originLabel(from)}로 이동`,
        )
        // 데모와 같은 순서: 무슨 일이 일어났는지 먼저 읽히고 나서 옮긴다.
        leaveTimer.current = setTimeout(leave, LEAVE_DELAY_MS)
      } catch (e) {
        show(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  /**
   * **장보기 취소**(피드백 2-1) — 목록을 지운다. 되돌릴 수 없어 두 번 묻는다(§11).
   * 이미 완료 반영된 목록이면 서버가 **반영을 먼저 되돌린 뒤** 지운다.
   */
  function cancelList() {
    setBusy(true)
    void (async () => {
      try {
        const result = await deleteShoppingList(id)
        show(
          result.undone > 0
            ? `장보기를 취소했습니다 — 냉장고에 담았던 ${result.undone}개를 되돌렸습니다`
            : '장보기를 취소했습니다',
        )
        // 지워진 목록이라 **뒤로 남겨 두면 안 된다** — 되감아서 이 주소를 히스토리에서 뺀다.
        leaveTimer.current = setTimeout(leave, LEAVE_DELAY_MS)
      } catch (e) {
        show(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  const total = list ? displayTotal(list, priceMap) : 0
  const done = list ? checkedCount(list.items) : 0
  /** 이미 완료 반영된 목록인가 — 취소 안내 문구가 달라진다(재고까지 되돌린다). */
  const applied = list !== null && list.completedAt !== null

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={leave}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">
          장보기{list?.recipeTitle ? ` · ${list.recipeTitle}` : ''}
        </h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : list ? (
          <>
            <p className="mb-2.5 mt-1 max-w-full break-keep text-xs leading-relaxed text-ink2 [overflow-wrap:anywhere]">
              {list.recipeTitle ? (
                <>
                  <b>{list.recipeTitle}</b> 에서 <b>부족한 재료</b>만 담겼습니다. 이미 갖고 있는
                  재료는 빠져 있어요. <b>양념</b>은 레시피 사용량이 아니라 <b>포장 단위</b>로
                  채워 뒀고, 유추하지 못한 수량은 비어 있습니다. 목록에서는 <b>금액</b>만 적고,{' '}
                  <b>줄을 누르면</b> 수량·단위·대체 재료를 고칠 수 있습니다. 안 살 것은 오른쪽{' '}
                  <b>✕</b> 를 두 번 누르면 빠집니다.
                </>
              ) : (
                <>
                  살 것을 적어 두고, 사 온 것만 체크해 완료하면 냉장고 재고로 들어갑니다. 목록에서는{' '}
                  <b>금액</b>만 적고, <b>줄을 누르면</b> 나머지를 고칠 수 있습니다. 안 살 것은
                  오른쪽 <b>✕</b> 를 두 번 누르면 빠집니다.
                </>
              )}
            </p>

            {list.items.length ? (
              // 이 카드만 좌우 여백을 좁힌다(14 → 6px). 처음에는 항목을 **한 줄**로 세우려고
              // 벌었던 것이고(360px 실측), 줄이 단순해진 지금은 벌어 둔 16px 이 전부
              // **재료명 폭**으로 간다 — 이름이 눌리는 것이 이번 정리의 출발점이었고,
              // `✕` 가 줄로 돌아오면서 32px 을 다시 내줘야 했다.
              // 다른 카드는 읽는 글이라 여백이 필요하지만 여기는 줄 세우기가 목적이다.
              <Card className="px-1.5 py-0.5">
                <div className="flex flex-col">
                  {list.items.map((item) => (
                    <ShoppingItemRow
                      key={item.id}
                      item={item}
                      priceDraft={prices[item.id]}
                      onToggle={() =>
                        run(() => patchShoppingItem(id, item.id, { checked: !item.checked }))
                      }
                      onEdit={() => setEditing(item)}
                      onPriceDraft={(v) => setPrices((p) => ({ ...p, [item.id]: v }))}
                      onPriceCommit={() => commitPrice(item)}
                      // 무장 안내는 **토스트**로 낸다 — 32px 짜리 기호 버튼은 글자가
                      // `✕` → `삭제` 로 바뀌는 것만으로는 눈에 잘 안 들어온다.
                      onDeleteArm={() => show('한 번 더 누르면 목록에서 빠집니다')}
                      onDelete={() => removeItem(item)}
                    />
                  ))}
                </div>
              </Card>
            ) : (
              <EmptyBlock>
                담긴 항목이 없습니다.
                <br />
                아래 <b>+ 항목 추가</b> 로 살 것을 적어 보세요.
              </EmptyBlock>
            )}

            <button
              type="button"
              onClick={() => setAdding(true)}
              // 글자만 있는 버튼이라 실제 높이가 32px 밖에 안 됐다 — 44px 로 올린다.
              className="mt-1.5 inline-flex h-11 items-center text-[13px] font-medium text-accent"
            >
              + 항목 추가
            </button>

            <Card flat className="mt-3">
              <div className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[13px] text-ink2">
                  구매 완료 <span className="tabular-nums">{done}</span>/
                  <span className="tabular-nums">{list.items.length}</span>
                </span>
                <span className="flex-none whitespace-nowrap">
                  총액{' '}
                  <b className="text-[22px] font-medium tabular-nums">{fmtNum(total)}</b>{' '}
                  <span className="text-xs text-ink3">원</span>
                </span>
              </div>
            </Card>

            {/* 확정이 왼쪽, 취소가 오른쪽(설계안 §11). */}
            <BtnRow>
              <Btn onClick={complete} disabled={busy}>
                장보기 완료 → 재고에 추가
              </Btn>
              <ConfirmButton
                label="장보기 취소"
                confirmLabel="정말 지울까요?"
                disabled={busy}
                resetKey={id}
                onArm={() =>
                  show(
                    applied
                      ? '한 번 더 누르면 목록이 지워지고, 냉장고에 담았던 재료도 되돌립니다'
                      : '한 번 더 누르면 이 장보기 목록이 지워집니다',
                  )
                }
                onConfirm={cancelList}
                className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
              />
            </BtnRow>

            <p className="mt-2.5 max-w-full break-keep text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
              완료하면 체크한 항목이 냉장고 재고로 들어가고, 그 재료를 쓰는 레시피의 표시가{' '}
              <b>부족</b> → <b>보유</b>로 바뀝니다. 같은 재료가 이미 있으면 <b>가중평균 단가</b>로
              합쳐집니다. 체크를 풀고 다시 완료하면 <b>되돌아갑니다</b>. <b>장보기 취소</b>는
              목록을 지웁니다 — 이미 반영한 것이 있으면 <b>함께 되돌립니다</b>.
            </p>
          </>
        ) : null}
      </div>

      <ShoppingItemSheet
        listId={id}
        open={adding || editing !== null}
        item={editing}
        // 제안은 **화면이 들고 있는 후보**다 — 시트가 칩으로 보여줄 뿐, 사용자가 고르고
        // `저장` 을 눌러야 `substituteName` 이 된다(미리 저장하면 원래 재료를 샀는데
        // 제안품이 냉장고에 들어간다).
        suggestion={editing ? (suggestions[editing.id] ?? null) : null}
        onClose={() => {
          setAdding(false)
          setEditing(null)
        }}
        onSaved={(next, msg) => {
          setAdding(false)
          setEditing(null)
          applyList(next)
          show(msg)
        }}
      />
      <Toast message={message} />
    </>
  )
}
