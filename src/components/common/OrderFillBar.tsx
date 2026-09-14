'use client'

/**
 * 영양 채우기 **진행 줄** (task-013 · Leader 판단 ①-정정).
 *
 * 한 번에 하나씩 찾으므로 *어디까지 왔는지*와 *지금 무엇을 기다리는지*를 반드시 보여 준다 —
 * 메뉴 3개면 100초 가까이 걸린다. 그 사이 화면이 아무 말도 안 하면 사용자는 멈춘 줄 안다.
 *
 * **두 줄 + 오른쪽 버튼**으로 묶는다. 취소를 아래에 전폭으로 깔면 이 줄이 137px 이 되고,
 * 그만큼 "무엇을 읽었는지"(첫 항목 카드)가 첫 화면 밖으로 밀린다 — 하네스 실측(412px)에서
 * 이 줄이 137px, 첫 카드 하단이 924px 이었다. 이 배치는 74px · 860px 이다. 읽은 메뉴가 안
 * 보이는 것이 이 화면에서 가장 나쁜 결과라 세로를 아낀다.
 *
 * 경과 초는 `GeneratingBlock` 과 같은 이유로 `role="status"` **밖**의 `aria-hidden` 이다 —
 * 1초마다 바뀌는 숫자를 읽히면 정작 무엇을 기다리는지 안 들린다. 항목이 넘어갈 때마다
 * 0 부터 다시 세는 초기화는 호출부의 `key={run.index}` 가 한다(effect 안에서 setState 로
 * 되돌리면 항목마다 렌더가 한 번씩 더 돈다).
 */
import { useEffect, useState } from 'react'
import { Card } from '@/components/common/ui'
import { fillProgressLabel } from './nutritionActions'
import type { FillRunState } from './useNutritionFill'

export default function OrderFillBar({
  run,
  onCancel,
}: {
  run: FillRunState
  onCancel: () => void
}) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const started = Date.now()
    // 1초 간격 setInterval 은 탭이 백그라운드로 가면 밀린다 — 실제 경과 시각으로 다시 잰다.
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <Card flat>
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <div role="status" className="truncate text-[13.5px] font-medium">
            {fillProgressLabel(run.index, run.total, run.name)}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-ink3">
            <span aria-hidden="true" className="tabular-nums">
              경과 {elapsed}초
            </span>{' '}
            · 메뉴 하나에 30초쯤 걸려요
          </div>
        </div>
        {/* 이미 채운 값은 그대로 남는다 — 그 사실을 `나머지` 로 말하지 않으면 누르기 무서워
            2분을 그냥 기다리게 된다. */}
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-11 flex-none items-center rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold"
        >
          나머지 취소
        </button>
      </div>
    </Card>
  )
}
