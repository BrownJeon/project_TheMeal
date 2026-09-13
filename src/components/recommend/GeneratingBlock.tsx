'use client'

/**
 * 추천 3종이 공유하는 **생성 중** 블록 (가이드 §3-2 `busy`).
 *
 * 데모의 3단계 스테퍼(738~742행)는 700ms 타이머로 흐르는 **가짜 진행**이다 — 실제는 동기
 * 1회 호출이라 중간 단계를 알 방법이 없다. 없는 단계를 지어내지 않고 **경과 초 + 취소**만
 * 보여준다(가이드 §8-⑤).
 *
 * 경과 초는 `aria-hidden` 이다. `role="status"` 안에서 1초마다 바뀌는 숫자를 읽히면
 * 스크린리더가 초를 계속 낭독해 정작 무엇을 기다리는지 안 들린다 — 문장은 한 번만 읽히고
 * 숫자는 눈으로 보는 값이다.
 */
import { useEffect, useState } from 'react'
import { Btn, Card } from '@/components/common/ui'

export default function GeneratingBlock({
  label,
  hint = '보통 10~40초 걸립니다. 오래 걸리면 조건을 줄여 보세요.',
  onCancel,
}: {
  label: string
  hint?: string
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
    <Card flat className="mt-3">
      <div role="status" className="flex min-w-0 items-baseline justify-between gap-2">
        <span className="min-w-0 flex-1 text-[13.5px] font-medium">{label}</span>
        <span aria-hidden="true" className="flex-none text-xs text-ink3 tabular-nums">
          경과 {elapsed}초
        </span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-ink3">{hint}</p>
      <Btn variant="ghost" onClick={onCancel} className="mt-3 w-full">
        취소
      </Btn>
    </Card>
  )
}
