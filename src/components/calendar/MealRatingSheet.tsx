'use client'

/**
 * 식사 평가 시트 (데모 S11b · 설계안 §7-1(5)).
 *
 * 레시피로 끼니를 저장한 **직후**에 뜬다 — 먹은 직후가 만족도를 가장 정확히 기억하는
 * 시점이기 때문이다. 사진·직접 입력으로 남긴 끼니는 레시피가 없으므로 **묻지 않는다**
 * (호출부가 아예 이 시트를 만들지 않는다).
 *
 * 점수는 두 곳에 남는다 — `MealLog.rating`(끼니별 점수)과 `Recipe.rating`(레시피의 **최신**
 * 점수). 둘을 **서버가 한 트랜잭션으로** 묶는다(`PUT /api/meals/:id/rating`, 설계안 §10).
 * 화면이 두 번 부르면 둘째가 실패했을 때 끼니 점수만 남고, 목록 타일 크기·정렬·즐겨찾기는
 * `Recipe.rating` 에서 파생되므로 사용자에게는 "별점을 줬는데 목록이 그대로"로 보인다.
 *
 * **건너뛰어도 다음(재료 차감 제안)으로 이어진다**(설계안 §11 S11b). 데모의 `나중에` 는
 * 시트만 닫고 끝나 차감 제안이 영영 안 뜨는데, 그러면 차감을 부르는 경로가 없어진다.
 */
import { useState } from 'react'
import Sheet from '@/components/common/Sheet'
import { RateStars } from '@/components/recipes/Stars'
import { Btn, BtnRow, Card, ErrorBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { rateLog } from '@/components/common/mealActions'
import { fmtServings, type RecipeMealTarget } from './mealFlow'

export default function MealRatingSheet({
  target,
  position,
  onSkip,
  onSaved,
}: {
  target: RecipeMealTarget
  /** 한 끼니에 레시피를 여러 개 남겼을 때만 `2개 중 1번째` 를 띄운다. */
  position: { index: number; total: number } | null
  onSkip: (message: string | null) => void
  onSaved: (message: string) => void
}) {
  // 호출부가 **끼니마다 새로 마운트**한다(`key={logId}`) — 앞 레시피의 별점이 남을 수 없다.
  // 되채우는 effect 를 따로 두면 "같은 대상으로 다시 열었을 때 방금 고친 값이 되돌아가는"
  // 반대쪽 사고가 생긴다.
  const [value, setValue] = useState<number | null>(target.rating)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function save() {
    if (value === null || value === 0) {
      // 0 점은 "평가 없음"과 구별되지 않는다(계약 `RecipeRatingInput` 은 지우기를 null 로 쓴다).
      // 별을 안 건드린 채 저장을 누른 경우이므로 건너뛰기와 같게 취급한다.
      onSkip('평가 없이 저장했어요')
      return
    }
    const score = value
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        // 한 번이면 끝난다 — 서버가 끼니 점수와 레시피 최신 점수를 함께 쓴다.
        await rateLog(target.logId, score)
        onSaved(`'${target.title}' ${score.toFixed(1)}점으로 기록했어요`)
      } catch (e) {
        setError(errorMessage(e))
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet
      open
      onClose={() => onSkip(null)}
      title="맛은 어땠나요?"
      subtitle={
        position
          ? `${position.total}개 중 ${position.index}번째 · ${fmtServings(target.servings)}`
          : fmtServings(target.servings)
      }
    >
      {/* 제목은 사용자 입력이다 — 띄어쓰기 없는 긴 제목이 시트를 넓히지 않게 셋을 함께 건다. */}
      <p className="mt-1 max-w-full truncate text-[13px] font-semibold [overflow-wrap:anywhere]">
        {target.title}
      </p>

      <Card className="mt-3">
        <RateStars value={value} onChange={setValue} disabled={busy} />
      </Card>

      <div className="mt-2.5 text-[11px] leading-relaxed text-ink3">
        이 점수는 <b className="font-semibold">레시피의 평가</b>로 저장되어 목록·즐겨찾기 정렬에
        쓰입니다. 나중에 레시피 상세에서 바꿀 수 있어요.
      </div>

      {error ? (
        <div className="mt-2.5">
          <ErrorBlock message={error} />
        </div>
      ) : null}

      <BtnRow>
        <Btn onClick={save} disabled={busy}>
          저장
        </Btn>
        <Btn variant="ghost" onClick={() => onSkip('평가 없이 저장했어요')} disabled={busy}>
          건너뛰기
        </Btn>
      </BtnRow>
    </Sheet>
  )
}
