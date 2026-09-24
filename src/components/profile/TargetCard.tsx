'use client'

/**
 * 권장 칼로리 카드 (데모 S13) — 값과 **계산 근거**(기초대사 × 활동계수 ± 목표)를 함께 보인다.
 * 근거 없이 결과만 보이면 왜 그 숫자인지 알 수 없어 사용자가 값을 신뢰하지 못한다.
 *
 * `dirty` 일 때는 입력한 값으로 **즉시 다시 계산한 미리보기**를 보여주되, 저장 전에는
 * 그날 목표가 바뀌지 않는다는 사실을 함께 적는다(§7-7 — 저장은 명시적이다).
 */
import MacroTargetBars from '@/components/nutrition/MacroTargetBars'
import { fmtNum } from '@/components/common/format'
import { Card } from '@/components/common/ui'
import { macroGramTargets } from '@/lib/nutrition/target'
import type { TargetPreview } from './targetFormula'

export default function TargetCard({
  value,
  dirty,
}: {
  value: TargetPreview
  dirty: boolean
}) {
  const goalText =
    value.goalAdjust === 0
      ? '목표 유지'
      : value.goalAdjust < 0
        ? `− 감량 ${-value.goalAdjust}`
        : `+ 증량 ${value.goalAdjust}`

  return (
    <Card>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-ink2">{dirty ? '바꾼 값 기준 권장 칼로리' : '오늘 권장 칼로리'}</div>
          <div
            className={`text-[34px] font-medium leading-tight tabular-nums ${
              value.clampedToMinimum ? 'text-warn' : ''
            }`}
          >
            {value.incomplete ? '—' : fmtNum(value.target)}
            <span className="text-xs font-normal text-ink3"> kcal</span>
          </div>
        </div>
        <div className="flex-none text-right text-xs leading-relaxed text-ink2">
          {value.overridden ? (
            <>직접 지정한 값</>
          ) : value.incomplete ? (
            <>계산에 필요한 값이 없습니다</>
          ) : (
            <>
              기초대사 <span className="tabular-nums">{fmtNum(value.bmr)}</span>
              <br />× 활동 <span className="tabular-nums">{value.activityFactor}</span>
              <br />
              {goalText}
            </>
          )}
        </div>
      </div>
      {/**
       * 권장 탄단지 — **목표만** 보여준다(task-017).
       *
       * 프로필에는 비교할 "그날 실제"가 없다. 여기서 오늘 섭취를 끌어와 채우면 날짜가
       * 없는 화면이 갑자기 오늘에 매이고, 저장 전 미리보기(`dirty`)와 오늘 기록이 한
       * 막대에서 섞인다. 부족·초과 비교는 날짜가 있는 홈·달력이 맡는다.
       *
       * 그램은 **서버와 같은 함수**(`macroGramTargets`)로 낸다 — 미리보기라 `TargetDto`
       * 가 아직 없을 뿐, 산식이 갈라지면 저장 직후 숫자가 튄다.
       */}
      <div className="mt-3.5 border-t border-line pt-3">
        <div className="mb-2.5 text-[11px] text-ink3">권장 탄단지</div>
        <MacroTargetBars target={macroGramTargets(value.incomplete ? 0 : value.target)} />
        <div className="mt-2.5 text-[10.5px] leading-relaxed text-ink3">
          KDRI 에너지적정비율 중앙값(탄 60% · 단 13.5% · 지 나머지) 기준입니다. 오늘 먹은 양과의
          비교는 홈·달력에서 볼 수 있어요.
        </div>
      </div>

      <div className="mt-3 text-[11px] leading-relaxed text-ink3">
        {value.incomplete
          ? '키·체중·나이·성별을 채우면 Mifflin-St Jeor 공식으로 계산됩니다.'
          : value.clampedToMinimum
            ? '계산값이 하한 1,200 kcal 보다 낮아 하한으로 맞췄습니다.'
            : 'Mifflin-St Jeor 공식 · 아래 값을 바꾸면 즉시 다시 계산됩니다(저장해야 반영)'}
      </div>
    </Card>
  )
}
