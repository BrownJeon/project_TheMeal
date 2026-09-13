import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'TheMeal',
  description: 'SNS 레시피 수집·냉장고·추천·기록·분석을 하나로 묶은 개인 식단관리',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'TheMeal', statusBarStyle: 'default' },
}

// `viewportFit: 'cover'` + globals.css 의 safe-area 처리로 노치·제스처 바 영역을 다룬다.
// `maximumScale`을 막지 않는다 — 확대를 금지하면 접근성이 깨진다.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f4' },
    { media: '(prefers-color-scheme: dark)', color: '#141816' },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
