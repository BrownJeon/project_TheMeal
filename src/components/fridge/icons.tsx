/**
 * 냉장고·이력 화면 아이콘 — **탭바·앱바와 같은 단색 stroke 규격**이다.
 *
 * 이모지를 쓰지 않는 이유(데모 v12 피드백): 기기마다 모양·색이 달라 화면 톤과 튄다.
 * 여기 SVG path 는 승인된 데모(`docs/demo/themeal-demo.html`)의 것을 그대로 옮겼다 —
 * 이력 아이콘은 "화면과 튀지 않는 아이콘"으로 사용자 승인을 받은 그 모양이다.
 */
import type { InventoryEventType } from '@/types/api'

/** 냉장고 앱바 → 사용·폐기 이력(S6c) 진입. 시계+되감기 화살표. */
export function HistoryIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
      <path d="M3.2 4.6v3.9h3.9" />
      <path d="M12 7.6V12l3.1 1.9" />
    </svg>
  )
}

/** 정렬. 위아래 화살표 한 쌍. */
export function SortIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 4v16M4 17l3 3 3-3" />
      <path d="M17 20V4M14 7l3-3 3 3" />
    </svg>
  )
}

/** 장보기 목록. 체크가 있는 메모지. */
export function ShoppingIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 0 1 1-1z" />
      <path d="M8.5 9.5l1.5 1.5 3-3" />
      <path d="M8.5 15h7" />
    </svg>
  )
}

const EVENT_PATHS: Record<InventoryEventType, React.ReactNode> = {
  // 재고에서 **나간다** → 아래 화살표
  CONSUME: (
    <>
      <path d="M12 5.5v11" />
      <path d="M7.5 12L12 16.5 16.5 12" />
    </>
  ),
  // 재고로 **들어온다** → 위 화살표
  ADD: (
    <>
      <path d="M12 18.5v-11" />
      <path d="M7.5 12L12 7.5 16.5 12" />
    </>
  ),
  DISCARD: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.75 7V5.2h4.5V7" />
      <path d="M6.8 7l.9 11.8h8.6L17.2 7" />
    </>
  ),
  // 데모에 없던 유형(수량 보정) — 화살표를 쓰면 사용/추가로 오인된다. 좌우 조정 표시.
  ADJUST: (
    <>
      <path d="M5 9h14M16 6l3 3-3 3" />
      <path d="M19 15H5M8 12l-3 3 3 3" />
    </>
  ),
}

const EVENT_TONE: Record<InventoryEventType, string> = {
  CONSUME: 'bg-good-soft text-good',
  ADD: 'bg-accent-soft text-accent',
  DISCARD: 'bg-bad-soft text-bad',
  ADJUST: 'bg-surface2 text-ink2',
}

/** 이력 한 줄 앞의 유형 아이콘(데모 `.ev-ico`). 30×30 라운드 색면. */
export function EventIcon({ type }: { type: InventoryEventType }) {
  return (
    <span
      className={`grid h-[30px] w-[30px] flex-none place-items-center rounded-[9px] ${EVENT_TONE[type]}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {EVENT_PATHS[type]}
      </svg>
    </span>
  )
}
