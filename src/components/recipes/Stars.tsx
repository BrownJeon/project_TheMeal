'use client'

/**
 * 별점 표시·입력 (설계안 §7-1(5) — 0~5점, **0.5 단위**).
 *
 * 반쪽 별은 채워진 별을 회색 별 위에 `width:%` 로 잘라 겹쳐 만든다. 아이콘 두 벌(꽉 찬 별/
 * 반 별)을 따로 두지 않는 이유는 **소수점이 그대로 보이게** 하기 위해서다 — 4.5 와 4.4 를
 * 같은 그림으로 그리면 "왜 4.5 만 타일이 커지나"를 화면이 설명하지 못한다.
 *
 * ── 글자 `★` 를 쓰지 않고 SVG 를 직접 그리는 이유 (2026-09-13 실기기 보고) ──────
 * 사용자 보고: *"0.5점인데 별이 반이 넘도록 칠해진다."*
 *
 * 예전에는 텍스트 `★`(U+2605)를 `fontSize: size` 로 그리고 **컨테이너 폭의 50%** 에서
 * 잘랐다. 그런데 **글자의 잉크는 그 상자와 일치하지 않는다** — 글꼴마다 별이 상자 안에서
 * 좌우로 치우치고 여백도 다르다. 별이 왼쪽으로 치우쳐 있으면 상자의 50% 가 별의 절반보다
 * **많이** 덮는다. 화면에서 본 그대로다.
 *
 * 더 나쁜 것은 **이 앱에 웹폰트가 하나도 없다**는 점이다(`layout.tsx`·`globals.css` 확인).
 * 즉 `★` 는 기기 기본 글꼴로 그려지고, **반쪽 위치가 폰마다 달라진다.** 고칠 수 있는
 * 종류의 오차가 아니다.
 *
 * 그래서 별을 **직접 그린다.** 아래 `STAR_PATH` 는 24×24 viewBox 의 **x=12 에 대해 좌우
 * 대칭**이라, 폭 50% 에서 자르면 정확히 별의 절반이다 — 글꼴과 무관하게 언제나.
 */

/**
 * 정오각별. 중심 (12,12) · 바깥 반지름 11 · 안쪽 반지름 4.2(정오각별 비율 0.382).
 * 꼭짓점을 −90°부터 72°씩 돌려 찍었고 **가로 범위는 1.54~22.46 으로 x=12 대칭**이다.
 */
export const STAR_PATH =
  'M12 1 L14.47 8.6 L22.46 8.6 L15.99 13.3 L18.47 20.9 L12 16.2 L5.53 20.9 L8.01 13.3 L1.54 8.6 L9.53 8.6 Z'

/** 별 하나. `absolute inset-0` 로 겹치므로 자르는 상자가 곧 채움 폭이 된다. */
function StarSvg({ size, className }: { size: number; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      // 자르는 상자가 좁아져도 **별은 줄어들지 않아야** 한다 — 줄어들면 반쪽이 아니라
      // 작은 별이 그려진다. 그래서 폭을 명시하고 `flex-none` 으로 고정한다.
      className={`absolute left-0 top-0 flex-none ${className}`}
      style={{ width: size, height: size }}
    >
      <path d={STAR_PATH} />
    </svg>
  )
}

const clampFill = (value: number, index: number) => Math.max(0, Math.min(1, value - (index - 1)))

function StarShape({ fill, size, dark }: { fill: number; size: number; dark: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block flex-none leading-none"
      style={{ width: size, height: size }}
    >
      <StarSvg size={size} className={dark ? 'text-white/40' : 'text-line'} />
      <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
        <StarSvg size={size} className="text-warn" />
      </span>
    </span>
  )
}

export default function Stars({
  value,
  size = 15,
  dark = false,
  showValue = true,
}: {
  value: number | null
  size?: number
  /** 썸네일 위처럼 어두운 바탕에 얹을 때 — 빈 별과 숫자를 밝게 바꾼다 */
  dark?: boolean
  showValue?: boolean
}) {
  const v = value ?? 0
  return (
    <span
      className="inline-flex items-center gap-px"
      role="img"
      aria-label={v ? `별점 5점 만점에 ${v.toFixed(1)}점` : '평가 없음'}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <StarShape key={i} fill={clampFill(v, i)} size={size} dark={dark} />
      ))}
      {showValue ? (
        <span
          className={`ml-1 text-xs font-semibold tabular-nums ${dark ? 'text-white' : 'text-ink2'}`}
        >
          {v ? v.toFixed(1) : '—'}
        </span>
      ) : null}
    </span>
  )
}

/**
 * 보이는 별 크기 **48px**. 절반 히트영역이 24px 이 되어 **WCAG 2.5.8(AA) 최소 크기**를
 * 채운다 — 34px 이면 절반이 17px 이라 AA 에 못 미쳤다(REV-003 Medium-3).
 *
 * 폭 계산: 48 × 5 + gap 2 × 4 = **248px**. 가장 좁은 360px 화면의 콘텐츠 폭(≈328px)
 * 안에 `지우기` 버튼까지 함께 들어간다.
 */
const RATE_STAR = 48

/**
 * 별점 입력 — 별 하나를 **좌·우 절반 히트영역**으로 갈라 0.5 단위를 받는다.
 *
 * 히트영역은 **24(가로) × 60(세로)**. 세로는 별(48) + 위아래 6px 이다.
 *
 * 가로 44px(AAA 권장)은 기하학적으로 불가능하다 — 절반마다 44px 이면 별 하나가 88px,
 * 다섯 개면 440px 라 412px 폭을 넘는다. 그래서 **AA 기준(24px)을 충족하는 선까지** 키웠고,
 * 설계안 §7-1(5)이 터치 타겟을 "별 높이 전체 + 상하 6px" 이라는 **세로 기준**으로 규정한
 * 것도 같은 제약 때문이다.
 */
export function RateStars({
  value,
  onChange,
  disabled = false,
}: {
  value: number | null
  onChange: (v: number) => void
  disabled?: boolean
}) {
  const v = value ?? 0
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="별점">
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="relative inline-block flex-none leading-none"
          style={{ width: RATE_STAR, height: RATE_STAR }}
        >
          <StarSvg size={RATE_STAR} className="text-line" />
          <span
            className="absolute inset-0 overflow-hidden"
            style={{ width: `${clampFill(v, i) * 100}%` }}
            aria-hidden="true"
          >
            <StarSvg size={RATE_STAR} className="text-warn" />
          </span>
          {[i - 0.5, i].map((point, half) => (
            <button
              key={point}
              type="button"
              role="radio"
              aria-checked={v === point}
              aria-label={`${point.toFixed(1)}점`}
              disabled={disabled}
              onClick={() => onChange(point)}
              className={`absolute -top-1.5 -bottom-1.5 z-10 w-1/2 ${half === 0 ? 'left-0' : 'right-0'}`}
            />
          ))}
        </span>
      ))}
      <span className="ml-1.5 text-[15px] font-semibold tabular-nums text-ink2">
        {v ? v.toFixed(1) : '—'}
      </span>
    </div>
  )
}
