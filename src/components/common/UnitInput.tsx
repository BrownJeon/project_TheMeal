'use client'

/**
 * 접미 단위가 붙는 숫자 입력 (설계안 §7-7 · §11).
 *
 * 단위(cm·kg·kcal·세…)는 **입력값이 아니라 표기**다 — 값에 단위를 섞으면 숫자 키패드
 * 입력·수정이 망가진다. 그래서 오른쪽에 절대배치한 `<span>` 으로 얹는다.
 *
 * **패딩을 고정값으로 잡지 않는 이유**: 단위 문자열 길이가 제각각이라(`cm` 12px vs
 * `kcal 이하` 50px) 고정 padding 을 쓰면 우측정렬된 숫자가 긴 단위 아래로 파고든다
 * (2026-09-11 실기기에서 `750` + `kcal 이하` 겹침 발견). **단위 span 의 실제 폭을 재서**
 * `padding-right = 단위폭 + right + 8px` 로 채운다.
 *
 * 재측정 시점(설계안이 요구하는 7가지: 화면 전환·시트 열기·시트 내 탭 전환·조건칩
 * 토글·목록 재렌더·리사이즈·초기화)은 두 장치로 전부 덮는다.
 *   ① `useLayoutEffect`(의존성 없음) — 이 입력이 다시 렌더될 때마다(목록 재렌더·값 변경)
 *   ② `ResizeObserver` — 숨어 있던 요소가 드러나는 순간(0 → 실제 폭)에도 발화하므로
 *      시트 열기·탭 전환·칩 토글·글꼴 로드·리사이즈가 전부 여기서 잡힌다.
 * 숨은 상태(폭 0)에서는 건드리지 않고 **인라인 폴백 패딩**을 그대로 둔다 — 보이는
 * 시점에 다시 채워진다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

const FALLBACK_PAD = 40
const FALLBACK_PAD_TIGHT = 24
const UNIT_RIGHT = 12
const UNIT_RIGHT_TIGHT = 7
/** 숫자와 단위 사이 최소 간격 */
const GAP = 8

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className'> & {
  unit: string
  /** 좁은 칸(탄·단·지처럼 3칸이 나란한 자리) — 단위를 더 붙이고 글자를 줄인다. */
  tight?: boolean
  /**
   * 낮은 칸(46px → 38px). **목록 행처럼 한 항목이 여러 줄인 자리**에서 쓴다 — 46px 이
   * 그 줄의 높이를 통째로 정해 버려, 옆의 칩을 아무리 줄여도 행이 안 줄어든다.
   *
   * **기본값을 바꾸지 않는 이유**: 시트(등록·수정)에서는 46px 이 맞다. 거기서는 입력칸이
   * 주인공이고 손가락으로 정확히 짚어야 한다. 줄일 곳만 골라서 줄인다.
   */
  compact?: boolean
  invalid?: boolean
}

export default function UnitInput({
  unit,
  tight = false,
  compact = false,
  invalid = false,
  ...inputProps
}: Props) {
  const unitRef = useRef<HTMLSpanElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const fit = useCallback(() => {
    const u = unitRef.current
    const i = inputRef.current
    if (!u || !i) return
    const w = u.offsetWidth
    if (!w) return // 아직 화면에 없음 — 폴백 패딩을 유지하고 다음 호출에 맡긴다
    const right = tight ? UNIT_RIGHT_TIGHT : UNIT_RIGHT
    i.style.paddingRight = `${Math.ceil(w + right + GAP)}px`
  }, [tight])

  useLayoutEffect(fit)

  useEffect(() => {
    const u = unitRef.current
    if (!u || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(u)
    return () => ro.disconnect()
  }, [fit])

  return (
    // `data-unit-input` 은 검증용 손잡이다 — 단위 겹침은 눈으로만 잡히는 종류라
    // QA·스크린샷 확인에서 이 선택자로 실제 패딩을 잰다.
    <div data-unit-input className="relative flex w-full items-center">
      <input
        {...inputProps}
        ref={inputRef}
        // 인라인 값은 **폴백**이다 — 측정 전·숨은 상태에서만 쓰이고 fit() 이 덮어쓴다.
        style={{ paddingRight: tight ? FALLBACK_PAD_TIGHT : FALLBACK_PAD }}
        className={`w-full rounded-xl border bg-surface text-right tabular-nums outline-none focus:border-accent ${
          // `compact` 의 왼쪽 여백이 기본(14px)보다 훨씬 좁은 6px 인 이유: 값이 **우측정렬**
          // 이라 왼쪽 여백은 짧은 값에서는 아무 일도 안 하고, 값이 칸을 꽉 채우는 순간
          // (장보기 금액 6자리) **앞자리를 잘라 먹는 유일한 범인**이 된다. 좁은 칸에서만
          // 줄인다 — 46px 짜리 기본 칸은 입력이 주인공이라 여백이 필요하다.
          compact ? 'h-[38px] pl-1.5 text-[13px]' : 'h-[46px] pl-3.5'
        } ${invalid ? 'border-bad' : 'border-line'}`}
      />
      <span
        ref={unitRef}
        data-unit
        aria-hidden="true"
        className={`pointer-events-none absolute whitespace-nowrap text-ink3 ${
          tight ? 'right-[7px] text-xs' : 'right-3 text-[13px]'
        }`}
      >
        {unit}
      </span>
    </div>
  )
}
