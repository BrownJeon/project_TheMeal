'use client'

/**
 * `말로 고치기` 입력창 (task-019 · 데모 v2 §6-1).
 *
 * ── 🔴 **제안이 떠 있는 동안에도 남는다** ───────────────────────────────────
 * v1 은 제안이 뜨면 입력창이 사라졌다. 그러면 AI 가 의도를 잘못 읽었을 때 길이 둘뿐이다 —
 * 체크를 꺼서 **틀린 것을 빼거나**, 취소하고 **처음부터 다시 쓰거나**. 앞은 "그게 아니라
 * 이렇게"를 말할 수 없고 뒤는 맞은 것까지 버린다(2026-10-31 사용자 요청).
 *
 * ── 두 모드가 **값을 돌려쓰지 않는다** ──────────────────────────────────────
 * `first`(첫 지시문)와 `correct`(보정)는 서로 다른 값을 들고 있다. 한 칸을 돌려쓰면 보정
 * 중에 원래 지시문이 사라져 **"내가 뭐라고 말했더라"** 를 확인할 수 없다 — 그 문장이 제안을
 * 거부할 판단의 근거다.
 *
 * ── 자리 ────────────────────────────────────────────────────────────────────
 * 데모는 이 칸을 폰 프레임 하단에 **고정**했다. 앱 셸에는 하단 탭 5개가 이미 있어
 * `position: fixed` 로 올리면 탭을 덮으므로, **`sticky bottom-0`** 로 같은 동작을 만든다 —
 * 본문 스크롤 영역(`<main>`) 안에 머물러 **화면당 세로 스크롤 1곳** 규칙도 지킨다.
 */
import { useId } from 'react'
import { Badge, Btn } from '@/components/common/ui'

export default function AiEditComposer({
  mode,
  value,
  max,
  busy,
  correctionCount,
  canUndo,
  onChange,
  onSubmit,
  onCancel,
  onUndo,
}: {
  mode: 'first' | 'correct'
  value: string
  max: number
  busy: boolean
  correctionCount: number
  /** `보정 전으로` 를 그릴지 — 직전 한 벌이 있을 때만. */
  canUndo: boolean
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
  onUndo: () => void
}) {
  const id = useId()
  const correcting = mode === 'correct'
  const over = value.length > max
  const empty = value.trim().length === 0

  return (
    <div
      // `sticky bottom-0` — 위 머리말 "자리" 참고. 실제 레이아웃 공간을 차지하므로 본문을
      // 가리지 않고, 하단 탭 위에 정확히 얹힌다.
      //
      // 하단 여백에 `env(safe-area-inset-bottom)` 을 **넣지 않는다** — 이 칸은 뷰포트 바닥이 아니라
      // **하단 탭 위**에 있고, 인셋은 탭(`TabBar` 의 `max(10px, env(...))`)이 이미 흡수한다. 여기서
      // 또 더하면 인셋 34px 기기에서 접히는 선 안쪽을 그만큼 공짜로 잃는다(데모가 `env()` 를 쓴
      // 것은 데모 프레임에 탭이 없었기 때문이다 — 2026-11-14 Leader 판정).
      className="sticky bottom-0 z-10 -mx-4 mt-3 min-w-0 border-t border-line bg-surface px-4 pb-2.5 pt-2.5"
    >
      {correcting ? (
        <div className="mb-1.5 flex min-w-0 items-center gap-2">
          <b className="min-w-0 flex-1 text-[12.5px]">다르게 바꾸고 싶으면 여기 적으세요</b>
          {correctionCount > 0 ? <Badge>보정 {correctionCount}회</Badge> : null}
        </div>
      ) : null}

      <textarea
        id={id}
        value={value}
        rows={correcting ? 2 : 3}
        onChange={(e) => onChange(e.target.value)}
        aria-label={correcting ? '제안을 다르게 바꾸고 싶은 내용' : '레시피에 무엇을 바꿀지 적어 주세요'}
        placeholder={
          correcting
            ? '잘못 읽은 곳을 짚어 주세요 (예: 마늘 뺐으면 2단계 문구에서도 빼줘)'
            : '예: 두부 반 모 더 넣었고 참기름은 안 썼어'
        }
        className="min-h-[44px] w-full min-w-0 resize-none rounded-xl border border-line bg-surface2 px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-accent"
      />

      {/* 세 버튼은 **44px 이상**이다(터치 타겟 규칙 · 승인 데모 `.cmp .send{min-height:44px}`).
          `size="sm"`(`h-[38px]`)의 **글자 크기·폭은 유지**하고 `min-h-[44px]` 로 높이만 올린다 —
          `md` 로 바꾸면 폭이 늘어 360px 에서 세 버튼 + 글자 수가 한 줄에 안 들어갈 수 있다.
          (`min-height` 는 `height` 를 이기므로 클래스 순서와 무관하게 44px 가 된다.)
          앱 공통 `Btn size="sm"` 은 건드리지 않는다 — 전 화면에 번진다. */}
      <div className="mt-2 flex min-w-0 items-center gap-2">
        <span
          aria-live="polite"
          className={`min-w-0 flex-1 text-[11px] tabular-nums ${over ? 'text-bad' : 'text-ink3'}`}
        >
          {value.length} / {max}자
        </span>
        {correcting ? (
          canUndo ? (
            <Btn variant="ghost" size="sm" onClick={onUndo} disabled={busy} className="min-h-[44px] flex-none">
              보정 전으로
            </Btn>
          ) : null
        ) : (
          <Btn variant="ghost" size="sm" onClick={onCancel} disabled={busy} className="min-h-[44px] flex-none">
            취소
          </Btn>
        )}
        <Btn size="sm" onClick={onSubmit} disabled={busy || empty || over} className="min-h-[44px] flex-none">
          {correcting ? (busy ? '고치는 중…' : '이대로 고치기') : busy ? '찾는 중…' : '보내기'}
        </Btn>
      </div>

      {over ? (
        <div
          role="alert"
          className="mt-2 rounded-xl border border-bad-soft bg-bad-soft px-3 py-2 text-[12px] text-bad"
        >
          지시문은 {max}자까지입니다 — {value.length - max}자를 줄여 주세요.
        </div>
      ) : null}
    </div>
  )
}
