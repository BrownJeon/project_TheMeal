'use client'

/**
 * 홈 '유통기한 임박' (데모 S1 `#home-exp`).
 *
 * **임박 판정은 냉장고와 같은 함수**(`fridgeView.expiringItems`)를 쓴다 — 화면마다 세면
 * 홈에는 칩이 셋인데 냉장고의 '냉장고 털기' 배지는 `임박 없음` 인 상태가 만들어진다.
 * 자르는 장수(4개)만 이 화면이 정한다.
 *
 * **자동 폐기 알림을 여기서도 띄운다**(⚠️ 이 화면이 처음 만든 규칙).
 * 유통기한 sweep 은 `GET /api/inventory` **조회할 때** 도는 지연 평가라, 홈이 재고를
 * 조회하는 순간 자동 폐기가 일어난다. 그런데 알림을 냉장고 화면에만 두면 sweep 은 홈에서
 * 끝나고 냉장고는 `autoDiscarded:0` 을 받아 **배너가 영영 안 뜬다** — 사용자는 재고가 왜
 * 줄었는지 모른 채로 남는다. 그래서 조회한 화면이 그 사실을 말한다.
 *
 * 홈의 곁가지라 **실패해도 홈 전체를 막지 않는다** — 한 줄 안내로 끝낸다(레일과 같은 판단).
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Section, SectionHeader } from '@/components/common/ui'
import { fetchInventory } from '@/components/fridge/inventoryActions'
import {
  DEFAULT_INVENTORY_SORT,
  type DdayTone,
  ddayLabel,
  ddayTone,
  expiringItems,
  qtyUnit,
} from '@/components/fridge/fridgeView'
import type { InventoryItemDto } from '@/types/api'

/** 데모와 같은 4칸. 더 있으면 머리말의 `냉장고` 링크로 간다. */
const SHOW = 4

const DDAY_TEXT: Record<DdayTone, string> = {
  bad: 'text-bad',
  warn: 'text-warn',
  neutral: 'text-ink3',
}

export default function ExpiringSoon() {
  const [items, setItems] = useState<InventoryItemDto[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [autoDiscarded, setAutoDiscarded] = useState(0)

  useEffect(() => {
    let alive = true
    fetchInventory(DEFAULT_INVENTORY_SORT)
      .then((res) => {
        if (!alive) return
        setItems(res.items)
        if (res.autoDiscarded > 0) setAutoDiscarded(res.autoDiscarded)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const rows = items ? expiringItems(items, SHOW) : []

  return (
    <Section>
      <SectionHeader title="유통기한 임박" href="/fridge" hrefLabel="냉장고" />

      {autoDiscarded > 0 ? (
        <div className="mb-2 flex min-w-0 items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn [word-break:keep-all]">
          <span className="min-w-0 flex-1">
            유통기한이 지나 <b>{autoDiscarded}건</b>이 자동 폐기됐습니다
          </span>
          <Link
            href="/fridge/history"
            className="inline-flex h-11 flex-none items-center rounded-full bg-surface px-3 text-xs font-medium text-ink"
          >
            보기
          </Link>
        </div>
      ) : null}

      {failed ? (
        <div className="text-xs text-ink3">냉장고 재고를 불러오지 못했습니다</div>
      ) : items === null ? (
        // 로딩 중에도 자리를 지킨다 — 칩 줄이 나중에 끼어들면 아래 CTA 가 한 번 튄다.
        <div className="text-xs text-ink3">불러오는 중…</div>
      ) : rows.length ? (
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {rows.map((it) => (
            // 칩 자체가 44px 이다 — 글자 높이만 한 칩은 눌러도 반응이 없다(Phase 4 실측).
            <Link
              key={it.id}
              href="/fridge"
              className="inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px]"
            >
              <span
                className={`flex-none text-[11.5px] font-semibold tabular-nums ${
                  DDAY_TEXT[ddayTone(it.dday)]
                }`}
              >
                {ddayLabel(it.dday)}
              </span>
              {/* 재료 이름은 사용자·AI 가 만든 문자열이라 길이 상한이 없다 — 반드시 줄인다. */}
              <span className="min-w-0 truncate">{it.name}</span>
              <span className="flex-none text-[11.5px] tabular-nums text-ink3">
                {qtyUnit(it.quantity, it.unit)}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="text-xs text-ink3">
          임박한 재료가 없습니다 — 냉장고에 유통기한을 적어 두면 여기로 올라옵니다.
        </div>
      )}
    </Section>
  )
}
