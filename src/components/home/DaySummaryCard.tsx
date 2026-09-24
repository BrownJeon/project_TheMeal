'use client'

/**
 * 홈 첫 카드 — 링 · 탄단지 목표 대비 (데모 S1).
 *
 * 값은 **서버가 준 하루치 그대로**다(합계 재계산 금지). 화면을 담당하는 부분만 떼어 둔
 * 이유는 데이터 로딩과 무관하게 세 폭(360/390/412)에서 그려 볼 수 있게 하기 위해서다.
 *
 * ── task-017 (시안 A) ────────────────────────────────────────────────
 * 링 옆에 있던 **"남은 칼로리 / 초과" 큰 숫자와 `MacroBar`(구성비)를 걷어내고**, 그 자리에
 * 탄단지 **목표 대비** 압축 막대를 넣었다. 셋 다 같은 공간을 놓고 다투는데, 구성비(탄 45%)는
 * "오늘 뭘 더 먹어야 하나"에 답하지 못하고 남은 칼로리는 링이 이미 말하고 있다.
 */
import Link from 'next/link'
import CalorieRing from './CalorieRing'
import MacroTargetBarsCompact from '@/components/nutrition/MacroTargetBarsCompact'
import { Card } from '@/components/common/ui'
import type { DaySummaryDto } from '@/types/api'

export default function DaySummaryCard({ day }: { day: DaySummaryDto }) {
  // 권장을 계산할 수 없으면 `target` 이 0 으로 온다(계약 그대로다). 링은 채우지 않고
  // 막대도 트랙만 남으며, 아래 안내가 프로필로 이어 준다 — **값을 지어내지 않는다.**
  const incomplete = day.target.incomplete

  return (
    <Card>
      <div className="flex min-w-0 items-center gap-3">
        <CalorieRing eaten={day.eaten.calories} target={incomplete ? 0 : day.target.target} />
        <MacroTargetBarsCompact target={day.target} actual={day.eaten} />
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
