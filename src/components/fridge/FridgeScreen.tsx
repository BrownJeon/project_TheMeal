'use client'

/**
 * 냉장고 재고 (데모 S6).
 *
 * **이 화면의 숫자는 하나도 저장돼 있지 않다.** 총액·D-day·자동 폐기 건수는 전부 서버가
 * 원장에서 파생해 준 값이고, 화면은 **응답이 준 목록으로 전량 다시 그린다** — 바뀐 줄만
 * 갈아 끼우면 되돌리는 경로가 빠진다([[derived-state-not-incremental]], 데모 v5 에서
 * 실제로 겪은 결함).
 *
 * 조회는 **`location=ALL`** 하나다. 탭마다 개수를 띄우려면 세 칸을 다 알아야 하고,
 * 변경 응답에는 위치·정렬 조건이 없어 어차피 전체가 오기 때문이다. 그래서 **거르고
 * 정렬하는 일만 화면이 맡는다**(`fridgeView.sortItems` — 조회 쿼리와 같은 규칙).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import AppBar from '@/components/shell/AppBar'
import Sheet from '@/components/common/Sheet'
import Toast, { useToast } from '@/components/common/Toast'
import { Badge, Card, EmptyBlock, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtNum, todayIso } from '@/components/common/format'
import { HistoryIcon, ShoppingIcon, SortIcon } from './icons'
import { DEFAULT_INVENTORY_SORT, INVENTORY_SORTS, expiringBadge, sortItems } from './fridgeView'
import { fetchHistory, fetchInventory } from './inventoryActions'
import InventoryFormSheet, { type InventoryFormTarget } from './InventoryFormSheet'
import ConsumeSheet from './ConsumeSheet'
import InventoryRow from './InventoryRow'
import DiscardSheet from './DiscardSheet'
import { fetchOpenShoppingList } from '@/components/shopping/shoppingActions'
import {
  STORAGE_LABEL,
  STORAGE_LOCATIONS,
  type InventoryItemDto,
  type InventoryMutationDto,
  type InventorySort,
  type ShoppingListDto,
  type StorageLocation,
} from '@/types/api'

const SORT_KEY = 'themeal.fridge.sort'

function IconBtn({
  label,
  onClick,
  href,
  children,
}: {
  label: string
  onClick?: () => void
  href?: string
  children: React.ReactNode
}) {
  const cls = 'grid h-11 w-11 flex-none place-items-center rounded-full text-ink2'
  if (href) {
    return (
      <Link href={href} aria-label={label} title={label} className={cls}>
        {children}
      </Link>
    )
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={cls}>
      {children}
    </button>
  )
}

export default function FridgeScreen() {
  const [items, setItems] = useState<InventoryItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [location, setLocation] = useState<StorageLocation>('FRIDGE')
  const [sort, setSort] = useState<InventorySort>(DEFAULT_INVENTORY_SORT)
  const [sortOpen, setSortOpen] = useState(false)

  /**
   * 자동 폐기 알림. **응답이 0 을 준다고 지우지 않는다** — sweep 은 멱등이라 두 번째
   * 조회부터는 0 이 오는데, 그때 배너를 내리면 "사라진 이유"를 한 번도 못 본 채로
   * 재고만 줄어 있게 된다. 사용자가 닫거나 화면을 떠날 때까지 남긴다.
   */
  const [autoDiscarded, setAutoDiscarded] = useState(0)
  const [monthSummary, setMonthSummary] = useState<string | null>(null)
  const [shopping, setShopping] = useState<ShoppingListDto | null>(null)

  const [form, setForm] = useState<InventoryFormTarget | null>(null)
  const [consuming, setConsuming] = useState<InventoryItemDto | null>(null)
  const [discarding, setDiscarding] = useState<InventoryItemDto | null>(null)

  const { message, show } = useToast()
  const today = todayIso()

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SORT_KEY)
      if (saved && INVENTORY_SORTS.some((s) => s.value === saved)) setSort(saved as InventorySort)
    } catch {
      // 시크릿 모드 등 저장소가 막힌 환경 — 기본 정렬로 둔다.
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await fetchInventory(sort)
      setItems(data.items)
      if (data.autoDiscarded > 0) setAutoDiscarded(data.autoDiscarded)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [sort])

  useEffect(() => {
    void load()
  }, [load])

  // 아래 두 가지는 **있으면 좋은 정보**다. 실패해도 재고 화면을 막지 않는다.
  useEffect(() => {
    void (async () => {
      try {
        const h = await fetchHistory('month', 'all')
        setMonthSummary(`이번 달 사용 ${h.summary.consume}건 · 폐기 ${h.summary.discard}건`)
      } catch {
        setMonthSummary(null)
      }
    })()
    void (async () => {
      try {
        setShopping(await fetchOpenShoppingList())
      } catch {
        setShopping(null)
      }
    })()
  }, [])

  /** 변경 응답 처리 — 목록을 통째로 갈아 끼운다. 부분 갱신은 하지 않는다. */
  const applyMutation = useCallback(
    (result: InventoryMutationDto, msg: string) => {
      setItems(result.items)
      if (result.autoDiscarded > 0) setAutoDiscarded(result.autoDiscarded)
      // 방금 담은 칸이 보이도록 위치 탭을 맞춘다(데모 `fr-save`).
      if (result.item) setLocation(result.item.location)
      setForm(null)
      setConsuming(null)
      setDiscarding(null)
      show(msg)
    },
    [show],
  )

  const counts = useMemo(() => {
    const map = new Map<StorageLocation, number>()
    for (const loc of STORAGE_LOCATIONS) map.set(loc, 0)
    for (const it of items) map.set(it.location, (map.get(it.location) ?? 0) + 1)
    return map
  }, [items])

  const rows = useMemo(
    () => sortItems(items.filter((i) => i.location === location), sort),
    [items, location, sort],
  )

  const totalPrice = useMemo(
    // 화면에 보이는 칸의 **합계**다. 곱셈은 서버가 이미 했다(`totalPrice`) — 여기서는
    // 아는 값만 더한다. 모르는 단가를 0 으로 세면 합계가 조용히 작아진다.
    () => rows.reduce((sum, it) => sum + (it.totalPrice ?? 0), 0),
    [rows],
  )
  const pricedCount = useMemo(() => rows.filter((it) => it.totalPrice !== null).length, [rows])

  // 배지는 **전체 재고**에서 낸다(보고 있는 탭이 아니라) — 냉장고 털기가 냉장·냉동·상온을
  // 다 쓰는데 냉장 탭만 보고 `임박 없음` 이라고 하면 거짓말이 된다.
  const raidBadge = useMemo(() => expiringBadge(items), [items])

  return (
    <>
      <AppBar
        title="냉장고"
        right={
          <span className="flex flex-none items-center gap-0.5">
            {shopping ? (
              <Link
                href={`/fridge/shopping/${encodeURIComponent(shopping.id)}?from=fridge`}
                className="inline-flex h-11 flex-none items-center gap-1 rounded-full border border-accent bg-surface px-2.5 text-xs font-medium text-accent"
              >
                <ShoppingIcon />
                {shopping.items.length}
              </Link>
            ) : null}
            <IconBtn label="사용·폐기 이력" href="/fridge/history">
              <HistoryIcon />
            </IconBtn>
            <IconBtn label="정렬" onClick={() => setSortOpen(true)}>
              <SortIcon />
            </IconBtn>
          </span>
        }
      />

      <div className="min-w-0 px-4 pb-28">
        {autoDiscarded > 0 ? (
          <div className="mb-3 flex min-w-0 items-center gap-2 rounded-xl bg-warn-soft px-3 py-2.5 text-[13px] leading-snug text-warn [word-break:keep-all]">
            <span className="min-w-0 flex-1">
              유통기한이 지나 <b>{autoDiscarded}건</b>이 자동 폐기됐습니다
            </span>
            {/* `보기` 는 이 배너의 본론이다 — 무엇이 사라졌는지 확인하는 유일한 경로라
                44px 를 지킨다. */}
            <Link
              href="/fridge/history"
              className="inline-flex h-11 flex-none items-center rounded-full bg-surface px-3 text-xs font-medium text-ink"
            >
              보기
            </Link>
            <button
              type="button"
              onClick={() => setAutoDiscarded(0)}
              aria-label="알림 닫기"
              className="grid h-11 w-11 flex-none place-items-center rounded-full text-base"
            >
              ✕
            </button>
          </div>
        ) : null}

        {/* 위치 탭. 개수는 목록에서 세는 표시값이라 저장하지 않는다. */}
        <div
          role="tablist"
          aria-label="보관 위치"
          className="mb-3 flex gap-[3px] rounded-xl bg-surface2 p-[3px]"
        >
          {STORAGE_LOCATIONS.map((loc) => {
            const on = loc === location
            return (
              <button
                key={loc}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setLocation(loc)}
                className={`min-h-[44px] min-w-0 flex-1 truncate rounded-[9px] px-1 text-[13.5px] ${
                  on ? 'bg-surface font-semibold text-ink shadow-sm' : 'font-medium text-ink2'
                }`}
              >
                {STORAGE_LABEL[loc]}{' '}
                <span className="font-normal text-ink3">{counts.get(loc) ?? 0}</span>
              </button>
            )
          })}
        </div>

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : rows.length ? (
          <>
            <Card className="px-3.5 py-0.5">
              <div className="flex flex-col">
                {rows.map((item) => (
                  <InventoryRow
                    key={item.id}
                    item={item}
                    today={today}
                    onEdit={() => setForm({ kind: 'edit', item })}
                    onConsume={() => setConsuming(item)}
                    onDiscard={() => setDiscarding(item)}
                  />
                ))}
              </div>
            </Card>
            {pricedCount > 0 ? (
              <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                이 칸의 재료값 <b className="tabular-nums">{fmtNum(totalPrice)}원</b> —{' '}
                {pricedCount}/{rows.length}개 기준입니다. 금액을 넣지 않은 재료는 빠져 있어요.
              </div>
            ) : null}
          </>
        ) : (
          <EmptyBlock>
            이 칸에는 재료가 없습니다.
            <br />
            오른쪽 아래 <b>+</b> 로 담아 두면 레시피의 <b>보유/부족</b> 표시가 채워집니다.
          </EmptyBlock>
        )}

        {/* 냉장고 털기(Phase 5, 데모 606행) — **재고 목록 바로 아래**가 자리다. 여기까지
            내려온 사용자는 "뭐가 남았나"를 이미 본 참이라, 그 재료로 뭘 할지 묻는 것이
            다음 동작이다. 배지는 가장 급한 재료 하나(`expiringBadge`) — 홈의 임박 칩과
            **같은 함수**라 두 화면이 다른 재료를 가리키지 않는다. */}
        <Link
          href="/recommend/fridge"
          className="mt-3.5 flex h-14 w-full min-w-0 items-center gap-2 rounded-xl bg-surface2 px-4 text-[15px] font-semibold"
        >
          <span className="flex-none">냉장고 털기</span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-normal text-ink3">
            — 남은 재료만으로 찾기
          </span>
          <Badge tone={raidBadge.tone}>
            {raidBadge.name === null ? (
              raidBadge.text
            ) : (
              // 재료 이름은 사용자가 친 문자열이라 길이 상한이 없다 — **이름만** 줄이고
              // D-day 는 남긴다(줄일 곳이 한 덩어리면 부제가 폭 0 으로 밀린다).
              <span className="flex min-w-0 items-center gap-1" title={raidBadge.text}>
                <span className="min-w-0 max-w-[88px] truncate">{raidBadge.name}</span>
                <span className="flex-none tabular-nums">{raidBadge.dday}</span>
              </span>
            )}
          </Badge>
        </Link>

        <div className="mt-4 flex min-w-0 items-center justify-between gap-2 text-xs text-ink3">
          <span className="min-w-0 truncate">{monthSummary ?? ''}</span>
          {/* 글자 높이가 16px 뿐이라 그대로 두면 손가락으로 못 누른다. 줄 간격을 벌리는
              대신 `::before` 로 **보이지 않는 히트영역만** 넓힌다 — 요약 줄의 레이아웃을
              건드리지 않으면서 44px 을 확보하는 이 코드베이스의 기존 방식이다. */}
          <Link
            href="/fridge/history"
            className="relative flex-none font-medium text-accent before:absolute before:-inset-[14px] before:content-['']"
          >
            사용·폐기 이력
          </Link>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setForm({ kind: 'create', location })}
        aria-label="재료 추가"
        className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-3xl leading-none text-on-accent shadow-lg"
        style={{ bottom: 'calc(86px + env(safe-area-inset-bottom))' }}
      >
        +
      </button>

      {/* 정렬은 `<select>` 로 두지 않는다 — 긴 옵션 하나가 페이지 최소폭을 밀어 올려
          화면 오른쪽이 통째로 잘린 적이 있다([[mobile-viewport-checklist]]). */}
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="정렬">
        <div className="mt-3 flex flex-col" role="radiogroup" aria-label="정렬 기준">
          {INVENTORY_SORTS.map((s) => {
            const on = s.value === sort
            return (
              <button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setSort(s.value)
                  try {
                    window.localStorage.setItem(SORT_KEY, s.value)
                  } catch {
                    // 저장 못 해도 이번 세션 동안은 그대로 쓴다.
                  }
                  setSortOpen(false)
                }}
                className={`flex min-h-[52px] items-center justify-between gap-2 border-b border-line px-1 text-left text-[15px] last:border-b-0 ${
                  on ? 'font-semibold text-accent' : 'text-ink'
                }`}
              >
                <span className="min-w-0 truncate">{s.label}</span>
                {on ? <span aria-hidden="true">✓</span> : null}
              </button>
            )
          })}
        </div>
      </Sheet>

      <InventoryFormSheet
        target={form}
        onClose={() => setForm(null)}
        onSaved={applyMutation}
        onToast={show}
      />
      <ConsumeSheet
        item={consuming}
        onClose={() => setConsuming(null)}
        onDone={applyMutation}
      />
      <DiscardSheet
        item={discarding}
        onClose={() => setDiscarding(null)}
        onDone={applyMutation}
      />
      <Toast message={message} />
    </>
  )
}
