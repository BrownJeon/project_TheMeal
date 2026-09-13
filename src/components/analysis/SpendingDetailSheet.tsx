'use client'

/**
 * S12b 장보기 내역 상세 (데모 901~911행 · 가이드 §7-3·§7-4).
 *
 * ── **체크된(실제로 산) 품목만 보여 준다** ──────────────────────────────
 * 완료 시 재고에 반영된 것은 `checked === true` 뿐이고, 목록에는 안 산 항목이
 * `checked:false` 로 남아 있다. 그걸 같이 더하면 **시트 총액이 목록 줄의 금액과
 * 어긋난다.** 총액은 서버가 낸 `checkedTotal` 을 그대로 쓴다(화면이 더하지 않는다).
 *
 * 새 API 를 만들지 않는다 — `GET /api/shopping/:id`(`fetchShoppingList`)가 이미 품목과
 * `checkedTotal` 을 준다.
 */
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sheet from '@/components/common/Sheet'
import { Btn, BtnRow, Card, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import { fetchShoppingList } from '@/components/shopping/shoppingActions'
import type { AnalysisSpendingListDto, ShoppingItemDto } from '@/types/api'
import { fmtMd } from './analysisView'

/** `계란 490원/개` — 수량이 없거나 0 인 품목은 **건너뛴다**(0 으로 나누면 `Infinity원/개`). */
function unitPriceText(items: readonly ShoppingItemDto[]): string {
  return items
    .filter((it) => it.quantity !== null && it.quantity > 0 && it.totalPrice !== null)
    .map((it) => `${it.name} ${fmtNum((it.totalPrice ?? 0) / (it.quantity ?? 1))}원/${it.unit ?? '개'}`)
    .join(' · ')
}

export default function SpendingDetailSheet({
  row,
  onClose,
}: {
  /** 목록 줄에서 받은 값 — 시트가 열리는 순간 제목이 비어 있지 않게 한다 */
  row: AnalysisSpendingListDto | null
  onClose: () => void
}) {
  const router = useRouter()
  // 목록 id 에 **묶어서** 들고 표시 직전에 대조한다 — 다른 줄을 연 직후 이전 응답이
  // 도착해도 남의 품목이 얹히지 않는다(화면 본체와 같은 규칙).
  const [loaded, setLoaded] = useState<{ id: string; items: ShoppingItemDto[]; total: number } | null>(
    null,
  )
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null)
  const listId = row?.id ?? null

  const detail = loaded !== null && loaded.id === listId ? loaded : null
  const error = failed !== null && failed.id === listId ? failed.message : null

  useEffect(() => {
    if (listId === null) return
    let alive = true
    fetchShoppingList(listId)
      .then((list) => {
        if (!alive) return
        setLoaded({ id: listId, items: list.items.filter((it) => it.checked), total: list.checkedTotal })
      })
      .catch((e) => {
        if (!alive || isAbort(e)) return
        setFailed({ id: listId, message: errorMessage(e) })
      })
    return () => {
      alive = false
    }
  }, [listId])

  if (row === null) return null

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${fmtMd(row.date)} ${row.title ?? '장보기'}`}
      subtitle={`${row.itemCount}개 품목 · 재고에 반영됨`}
    >
      {error !== null ? (
        <ErrorBlock message={error} />
      ) : detail === null ? (
        <LoadingBlock label="구매 내역을 불러오는 중…" />
      ) : (
        <>
          <Card className="px-3.5 py-0.5">
            {detail.items.map((it) => (
              <div
                key={it.id}
                className="flex min-h-[44px] min-w-0 items-center gap-2 border-b border-line py-1.5 last:border-b-0"
              >
                {/* 품목 이름은 **사용자 입력**이라 길이 상한이 없다 — `min-w-0 truncate` 필수 */}
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {it.substitute ?? it.name}
                </span>
                <span className="flex-none text-[13px] text-ink2 tabular-nums">
                  {it.quantity === null ? '' : `${fmtNum(it.quantity)}${it.unit ?? ''}`}
                </span>
                <span className="flex-none text-[13.5px] tabular-nums">
                  {fmtNum(it.totalPrice ?? 0)}원
                </span>
              </div>
            ))}
          </Card>

          <Card flat className="mt-2.5">
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="flex-none text-[13px] text-ink2">총액</span>
              <span className="min-w-0 truncate text-right">
                <b className="text-lg tabular-nums">{fmtNum(detail.total)}</b>{' '}
                <span className="text-[13px] text-ink3">원</span>
              </span>
            </div>
            <p className="mt-2 min-w-0 break-keep text-[11px] leading-relaxed text-ink3">
              {unitPriceText(detail.items) || '수량을 적은 품목이 없어 단가를 낼 수 없습니다'}
            </p>
          </Card>

          <p className="mt-2.5 min-w-0 break-keep text-[11px] leading-relaxed text-ink3">
            이 금액이 각 재료의 단가로 들어가 레시피 재료 총액과 추천의 예산 조건에 쓰입니다.
          </p>

          <BtnRow>
            <Btn onClick={() => router.push('/fridge')}>냉장고에서 보기</Btn>
            <Btn variant="ghost" onClick={onClose}>
              닫기
            </Btn>
          </BtnRow>
        </>
      )}
    </Sheet>
  )
}
