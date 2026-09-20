/**
 * 레시피 미디어 면 — **비율은 토큰 하나(`--media-ar`)에서만 온다**(설계안 §7-1(2)).
 *
 * 목록 피드·타일·상세 히어로·홈 레일이 전부 이 컴포넌트를 쓴다. 화면마다 `aspect-[4/5]`
 * 를 손으로 적으면 한 곳만 고쳐졌을 때 같은 요리가 화면마다 다르게 잘린다.
 *
 * 썸네일 이미지는 Phase 3(URL 인제스트)에서 생긴다 — 그때까지는 **제목을 얹은 색면**이
 * 자리를 지킨다. 빈 회색 칸으로 두면 "이미지 로딩 실패"로 읽힌다.
 *
 * **제목은 사진이 있든 없든 항상 얹는다**(2026-09-12 실사용 피드백 1-1). 예전에는 색면일
 * 때만 제목을 그려서, 인제스트로 썸네일이 붙는 순간 제목이 사라졌다 — 사용자가 본
 * 증상이 정확히 이것이다("제목은 보이지 않고"). 사진 위에서는 **그라데이션 스크림**을
 * 깔아 밝은 사진에서도 읽히게 한다. 글자 그림자만으로는 흰 접시·밝은 조명 위에서 묻힌다.
 */
import Stars from './Stars'
import { fmtNum } from '@/components/common/format'
import { recipeThumbUrl } from '@/types/api'

/**
 * 색면 팔레트 — 사진 대신 쓰는 자리라 **다크모드에서도 같은 색**이어야 한다(사진이
 * 테마 따라 변하지 않는 것과 같다). 그래서 토큰이 아니라 고정 hex 다(데모와 동일).
 */
const GRADIENTS = [
  'linear-gradient(135deg,#B84A2B,#E28A5C)',
  'linear-gradient(135deg,#2E5E8E,#6AA7D6)',
  'linear-gradient(135deg,#3E6B3A,#8AB36A)',
  'linear-gradient(135deg,#8B3E54,#D27C93)',
  'linear-gradient(135deg,#A56A12,#E2B451)',
  'linear-gradient(135deg,#4F4A8A,#9A93D2)',
  'linear-gradient(135deg,#2E6E66,#6FB8AE)',
  'linear-gradient(135deg,#7A4B1E,#C08B55)',
] as const

/** 같은 레시피는 어느 화면에서나 같은 색이어야 한다 — id 로 정한다(무작위 금지). */
export function gradientOf(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return GRADIENTS[h % GRADIENTS.length]
}

/**
 * 제목 글자 — **색면과 사진 위가 같은 줄바꿈 규칙**을 쓴다.
 *
 * 띄어쓰기 없는 200자 제목이 360px 프레임을 뚫은 적이 있다([[mobile-viewport-checklist]]).
 * `place-items-center` 그리드/절대배치의 자식은 min-content 로 부풀기 때문에
 * **max-w-full + overflow-wrap:anywhere + 줄수 제한** 세 개가 모두 있어야 한다.
 */
function LabelText({
  text,
  labelClass,
  lines,
  onPhoto,
}: {
  text: string
  labelClass: string
  lines: number
  onPhoto: boolean
}) {
  return (
    <span
      className={`max-w-full px-2 text-center font-semibold leading-tight [overflow-wrap:anywhere] ${labelClass} ${
        onPhoto ? 'text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.8)]' : 'text-white/95'
      }`}
      style={{
        display: '-webkit-box',
        WebkitBoxOrient: 'vertical',
        WebkitLineClamp: lines,
        overflow: 'hidden',
      }}
    >
      {text}
    </span>
  )
}

export function MediaSurface({
  id,
  label,
  hasThumb = false,
  /** 2×2 타일처럼 그리드가 높이를 정하는 자리에서는 비율을 풀어 준다(설계안 §7-1(2)). */
  ratio = true,
  radius = 'rounded-2xl',
  labelClass = 'text-[22px]',
  /**
   * 사진 위에 제목을 얹을지. **제목을 따로 적는 자리(카드형의 `<h4>`)에서는 끈다** —
   * 켜 두면 사진 위와 아래에 같은 제목이 두 번 보인다.
   *
   * 기본이 `true` 인 이유: 사용자가 본 증상이 *"제목은 보이지 않고"* 였다. 제목이 없는
   * 자리(타일·홈 레일)가 더 많고, 빠뜨렸을 때 **안 보이는 쪽보다 두 번 보이는 쪽이 덜 나쁘다**.
   */
  showLabel = true,
  version = null,
  className = '',
  children,
}: {
  id: string
  label: string
  /** 썸네일이 있으면 `recipeThumbUrl(id)` 로 그린다. 경로는 서버가 안 준다(권한 경계). */
  hasThumb?: boolean
  /**
   * 캐시 무효화 값(`RecipeDetailDto.updatedAt`). **사진을 갈아 끼울 수 있는 자리(상세)에서는
   * 반드시 넘긴다** — 주소가 그대로인데 `serveStoredFile` 이 `max-age=3600` 을 걸어,
   * 안 넘기면 바꾼 사진이 **한 시간 동안 옛것으로** 보인다(task-014).
   *
   * 목록·타일·홈 레일은 `RecipeSummaryDto` 에 `updatedAt` 이 없어 넘길 값이 없다 —
   * 거기서는 최대 한 시간 옛 썸네일이 보일 수 있다(Leader 확인 항목).
   */
  version?: string | null
  showLabel?: boolean
  ratio?: boolean
  radius?: string
  labelClass?: string
  className?: string
  children?: React.ReactNode
}) {
  // 주소는 **계약의 헬퍼로만** 만든다. 서버 경로(`users/…`)를 그대로 `src` 에 넣던 시절이
  // 있었는데, 그건 `DATA_ROOT` 를 정적 서빙해야 동작하고 그러면 남의 쿠키까지 열린다.
  const src = hasThumb ? recipeThumbUrl(id, version) : null
  return (
    <div
      className={`relative grid min-w-0 place-items-center overflow-hidden ${radius} ${
        ratio ? 'aspect-[var(--media-ar)]' : 'h-full'
      } ${className}`}
      style={src ? undefined : { backgroundImage: gradientOf(id) }}
    >
      {src ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- 사용자 파일 서버 경로라 next/image 최적화 대상이 아니다 */}
          <img src={src} alt="" className="h-full w-full object-cover" />
          {/* 스크림은 **아래에서 위로** 옅어진다 — 요리 사진은 가운데·위쪽이 주인공이라
              위를 덮으면 무슨 요리인지 안 보인다. `pb-7`(28px)은 좌·우하단 배지
              (칼로리·별점·재생, `bottom-1.5` + 22px)가 들어앉을 자리를 비워 둔 것이다.
              클릭은 통과시켜야 한다 — 이 면 전체가 상세로 가는 링크 안에 있다. */}
          {showLabel ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 grid justify-items-center bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1 pb-7 pt-5">
              <LabelText text={label} labelClass={labelClass} lines={2} onPhoto />
            </div>
          ) : null}
        </>
      ) : (
        // 사진이 없으면 **제목이 유일한 단서**다 — `showLabel` 과 무관하게 항상 그린다.
        // 빈 색면은 "이미지 로딩 실패"로 읽힌다(§7-1(2)).
        <LabelText text={label} labelClass={labelClass} lines={3} onPhoto={false} />
      )}
      {children}
    </div>
  )
}

/** 썸네일 위 얹는 것은 **칼로리(좌하)·별점(우하)·즐겨찾기 ★(우상)** 셋뿐이다(§7-1(2)). */
export function KcalTag({ calories }: { calories: number | null }) {
  if (calories == null) return null
  return (
    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/45 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
      {fmtNum(calories)}
      {/* 단위를 붙인다(사용자 요청 2026-09-21). `CalorieText` 머리말이 이미
          *"수치 옆에는 항상 단위(kcal)"* 라고 못 박아 둔 규칙인데 **이 배지만 빠져 있었다** —
          숫자만 있으면 `357` 이 칼로리인지 다른 무엇인지 알 수 없다.
          단위는 **한 단계 흐리게** 둔다: 카드에서 눈이 먼저 가야 하는 것은 숫자다
          (`DaySummaryCard`·`TargetCard` 도 같은 방식이다 — 다만 저쪽은 밝은 바탕이라
          `text-ink3` 를 쓰고, 여기는 검은 반투명 위라 흰색 계열이어야 읽힌다). */}
      <span className="font-normal text-white/75"> kcal</span>
    </span>
  )
}

export function RatingTag({ rating, size = 10 }: { rating: number | null; size?: number }) {
  if (!rating) return null
  return (
    <span className="absolute bottom-1.5 right-1.5 flex items-center rounded-md bg-black/45 px-1.5 py-0.5">
      <Stars value={rating} size={size} dark showValue={false} />
    </span>
  )
}

export function FavoriteTag({ favorite }: { favorite: boolean }) {
  if (!favorite) return null
  return (
    <span
      className="absolute right-1.5 top-1.5 text-[13px] text-white drop-shadow"
      aria-label="즐겨찾기"
      title="즐겨찾기"
    >
      ★
    </span>
  )
}

/**
 * 영상이 있는 레시피(Phase 3 URL 등록)에만 붙는다.
 * 타일에서는 우하단이 별점 자리라 좌상단으로 비킨다 — 데모는 둘이 겹쳐 있었다.
 */
export function PlayTag({
  show,
  size = 26,
  corner = 'br',
}: {
  show: boolean
  size?: number
  corner?: 'br' | 'tl'
}) {
  if (!show) return null
  return (
    <span
      aria-hidden="true"
      className={`absolute grid place-items-center rounded-full bg-black/45 ${
        corner === 'br' ? 'bottom-1.5 right-1.5' : 'left-1.5 top-1.5'
      }`}
      style={{ width: size, height: size }}
    >
      <span
        className="ml-[3px] border-y-transparent border-l-white"
        style={{
          borderLeftWidth: size * 0.34,
          borderTopWidth: size * 0.23,
          borderBottomWidth: size * 0.23,
          borderStyle: 'solid',
          borderRightWidth: 0,
        }}
      />
    </span>
  )
}
