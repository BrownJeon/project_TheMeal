'use client'

/**
 * 홈 첫 카드 — 링 · 남은 칼로리 · 탄단지 (데모 S1).
 *
 * 값은 **서버가 준 하루치 그대로**다(합계 재계산 금지). 화면을 담당하는 부분만 떼어 둔
 * 이유는 데이터 로딩과 무관하게 세 폭(360/390/412)에서 그려 볼 수 있게 하기 위해서다.
 */
import Link from 'next/link'
import CalorieRing from './CalorieRing'
import MacroBar from './MacroBar'
import { Card } from '@/components/common/ui'
import { fmtNum } from '@/components/common/format'
import type { DaySummaryDto } from '@/types/api'

export default function DaySummaryCard({ day }: { day: DaySummaryDto }) {
  // 권장을 계산할 수 없으면 `target` 이 0 이고 `remaining` 은 섭취량만큼 음수로 온다
  // (계약 그대로다). 그대로 그리면 "초과 1,240 kcal" 이라는 거짓말이 되므로, 이때는
  // 남은 칼로리 대신 **섭취량**을 보여주고 아래 안내로 이어 준다.
  const incomplete = day.target.incomplete
  const over = !incomplete && day.remaining < 0

  return (
    <Card>
      <div className="flex min-w-0 items-center gap-3">
        <CalorieRing eaten={day.eaten.calories} target={incomplete ? 0 : day.target.target} />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-ink2">
            {incomplete ? '오늘 섭취' : over ? '초과' : '남은 칼로리'}
          </div>
          <div className="text-[28px] font-medium leading-tight tabular-nums">
            {fmtNum(incomplete ? day.eaten.calories : Math.abs(day.remaining))}
            <span className="text-xs font-normal text-ink3"> kcal</span>
          </div>
          <div className="mt-3">
            <MacroBar macros={day.eaten} />
          </div>
        </div>
      </div>
      {incomplete ? (
        <div className="mt-3 rounded-xl bg-warn-soft px-3 py-2.5 text-xs leading-relaxed text-warn">
          체중이 없어 권장 칼로리를 계산하지 못했습니다 —{' '}
          <Link href="/profile" className="font-semibold underline">
            프로필
          </Link>
          에서 신체 정보를 저장해 주세요.
        </div>
      ) : null}
    </Card>
  )
}
