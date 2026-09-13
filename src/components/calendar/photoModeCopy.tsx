/**
 * 사진 탭의 **두 모드 문구** (task-013).
 *
 * ── 🔴 두 모드는 배지가 달라야 한다 ────────────────────────────────────────
 * 음식 사진은 모델이 **양을 추정**하므로 `AI 추정값` 이 맞다. 주문내역은 **인쇄된 글자를
 * 읽은 것**이라 같은 배지를 붙이면 거짓말이 된다 — 반대로 그 영양 수치는 웹검색 추정이라
 * 항목마다 **출처**가 따로 붙는다. **두 출처를 섞어 말하지 않는 것**이 이 파일의 존재
 * 이유다: 문구를 화면 안에 흩뿌리면 한쪽만 고쳐져 조용히 갈라진다.
 *
 * 서식이 들어간 문장(굵게)이 있어 `.tsx` 다 — 문구를 여기 두고 `PhotoPane` 은 고르기만
 * 한다. 모드 분기를 화면 JSX 로 끌고 들어가면 같은 단락이 두 벌씩 생긴다.
 */
import type { SegOption } from '@/components/common/Segmented'
import type { MealPhotoMode } from '@/types/api'
import { PHOTO_TIMEOUT_MESSAGE } from './photoActions'

export const MODE_OPTIONS: readonly SegOption<MealPhotoMode>[] = [
  { value: 'food', label: '음식 사진' },
  { value: 'order', label: '주문내역' },
]

export interface PhotoModeCopy {
  /**
   * 입구 두 개. **주문내역은 앨범이 먼저다** — 스크린샷은 카메라로 찍는 것이 아니다.
   * (`capture` 를 붙인 입력은 갤러리 선택지가 사라지므로 입구를 둘로 나눠 둔 것이다.)
   */
  primaryLabel: string
  primaryPick: 'camera' | 'album'
  secondaryLabel: string
  secondaryPick: 'camera' | 'album'
  /** 미리보기 위 덮개 버튼 — 스크린샷을 "다시 찍는다"고 말하면 카메라를 켤 것 같다. */
  retakeLabel: string
  idleHint: React.ReactNode
  generatingLabel: string
  generatingHint: string
  timeoutMessage: string
  readyTitle: string
  badgeText: string
  badgeTone: 'warn' | 'accent'
  readyHint: React.ReactNode
  /** 항목이 하나도 없을 때 — **빈 결과는 오류가 아니다**(판단 ④). */
  emptyHint: React.ReactNode
  footerNote: React.ReactNode
}

export const MODE_COPY: Record<MealPhotoMode, PhotoModeCopy> = {
  food: {
    primaryLabel: '사진 촬영',
    primaryPick: 'camera',
    secondaryLabel: '앨범에서 선택',
    secondaryPick: 'album',
    retakeLabel: '다시 찍기',
    idleHint: '사진을 올리면 AI 가 음식과 양을 추정합니다. 추정값은 저장 전에 모두 고칠 수 있어요.',
    generatingLabel: '사진에서 음식을 읽는 중…',
    // **실측값이다**(2026-09-13, Claude CLI 재인증 후 640×480 이미지): 34.8초.
    generatingHint: '보통 30~40초 걸립니다. 추정값은 저장 전에 모두 고칠 수 있어요.',
    timeoutMessage: PHOTO_TIMEOUT_MESSAGE,
    readyTitle: 'AI 추정 결과',
    // 데모에는 `신뢰도 보통` 배지가 있지만 계약(`PhotoEstimateDto`)에 `confidence` 가 없다 —
    // 없는 값을 지어내지 않고 "추정값"이라는 사실만 말한다.
    badgeText: 'AI 추정값',
    badgeTone: 'warn',
    readyHint: (
      <>
        이름·양·영양소를 직접 고칠 수 있어요. 이름을 고치고 <b className="font-semibold">돋보기</b>를
        누르면 웹에서 영양정보를 다시 찾아옵니다.{' '}
        <b className="font-semibold">양을 바꾸면 칼로리·영양소가 함께 바뀝니다.</b>
      </>
    ),
    emptyHint: (
      <>
        사진에서 음식을 찾지 못했어요 — 아래 <b className="font-semibold">+ 항목 추가</b>로 직접 적을
        수 있습니다.
      </>
    ),
    footerNote: (
      <>
        영양 수치는 <b className="font-semibold">AI 추정값</b>입니다 — 저장 전에 고치면 그 값이
        기록됩니다. 사진 한 장이 기록 한 건이 되고, 이름은 <b className="font-semibold">첫 항목 외 N</b>{' '}
        으로 붙습니다.
      </>
    ),
  },
  order: {
    primaryLabel: '주문내역 스크린샷',
    primaryPick: 'album',
    secondaryLabel: '사진 촬영',
    secondaryPick: 'camera',
    retakeLabel: '다시 고르기',
    idleHint: (
      <>
        배민·쿠팡이츠 <b className="font-semibold">주문내역 화면</b>을 캡처해 올리면 메뉴 이름과 수량을
        읽어 옵니다. 주문내역에는 영양정보가 적혀 있지 않아{' '}
        <b className="font-semibold">메뉴마다 웹에서 따로 찾습니다.</b>
      </>
    ),
    generatingLabel: '주문내역에서 메뉴를 읽는 중…',
    generatingHint: '보통 30~40초 걸립니다. 읽은 메뉴는 저장 전에 모두 고칠 수 있어요.',
    timeoutMessage: '시간이 너무 걸려 멈췄어요. 스크린샷을 다시 올리거나 직접 입력으로 기록해 주세요.',
    readyTitle: '주문내역에서 읽은 메뉴',
    // **추정이 아니다** — 화면에 인쇄된 글자를 읽은 값이다. 영양 쪽 출처는 항목마다 따로 붙는다.
    badgeText: '화면에서 읽음',
    badgeTone: 'accent',
    readyHint: (
      <>
        잘못 읽힌 이름은 고친 뒤 <b className="font-semibold">돋보기</b>를 누르면 그 이름으로 다시
        찾습니다. <b className="font-semibold">양을 바꾸면 칼로리·영양소가 함께 바뀝니다.</b>
      </>
    ),
    emptyHint: (
      <>
        주문내역에서 메뉴를 찾지 못했어요 — 아래 <b className="font-semibold">+ 항목 추가</b>로 직접
        적을 수 있습니다. 스크린샷은 그대로 기록에 남습니다.
      </>
    ),
    footerNote: (
      <>
        메뉴 이름과 수량은 <b className="font-semibold">스크린샷에 적힌 그대로</b> 읽은 값이고, 영양
        수치는 <b className="font-semibold">웹에서 찾은 값</b>이라 항목마다 출처가 붙습니다 — 저장
        전에 고치면 그 값이 기록됩니다. 스크린샷 한 장이 기록 한 건이 됩니다.
      </>
    ),
  },
}
