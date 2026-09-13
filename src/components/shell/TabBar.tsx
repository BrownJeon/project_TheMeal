'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

/**
 * 하단 탭 5개 — 승인된 데모(docs/demo/themeal-demo.html)의 탭바를 그대로 옮겼다.
 * 아이콘은 이모지가 아니라 **단색 stroke SVG** 로 통일한다(데모 v12 피드백).
 */
const TABS = [
  {
    href: '/home',
    label: '홈',
    path: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  },
  {
    href: '/recipes',
    label: '레시피',
    path: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z',
  },
  {
    href: '/fridge',
    label: '냉장고',
    path: 'M5 2h14v20H5zM5 10h14M9 6v2M9 14v3',
  },
  {
    href: '/calendar',
    label: '달력',
    path: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  },
  {
    href: '/analysis',
    label: '분석',
    path: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  },
] as const

export default function TabBar() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="주 메뉴"
      className="flex flex-none border-t border-line bg-surface pt-1.5"
      // 제스처 바가 있는 기기에서 탭이 가려지지 않게 safe-area 를 패딩으로 흡수한다.
      style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
    >
      {TABS.map((t) => {
        const active = pathname === t.href || pathname.startsWith(t.href + '/')
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            // 터치 타겟 44px 이상(모바일 UI 원칙)
            className={`flex min-h-[56px] flex-1 flex-col items-center gap-[3px] rounded-xl pt-1 text-[11px] ${
              active ? 'font-semibold text-accent' : 'text-ink3'
            }`}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={t.path} />
            </svg>
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
