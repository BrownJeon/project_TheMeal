'use client'

/**
 * 바코드 스캐너 — 웹 `BarcodeDetector` API (설계안 §7-1(1)).
 *
 * **라이브러리를 얹지 않는다.** 미지원 브라우저(iOS Safari·데스크톱 Firefox)에서는
 * 안내 후 **직접 입력**으로 넘긴다 — 폴백이 수동 입력으로 충분하고, 스캐너 하나 때문에
 * 번들에 디코더를 넣을 이유가 없다.
 *
 * `Capacitor.isNativePlatform()` 분기도 하지 않는다. CLAUDE.md 가 분기를 허용한 곳은
 * **카메라 촬영·공유·로그인** 셋인데 여기는 촬영이 아니라 실시간 스캔이고, 앱 WebView 도
 * 같은 Chromium 이라 웹 API 가 그대로 동작한다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { BARCODE_FORMATS } from './barcode'

// ── `BarcodeDetector` 는 아직 lib.dom 에 없다. 쓰는 만큼만 최소로 선언한다 ──────────
interface DetectedBarcode {
  rawValue: string
  format: string
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>
}
type BarcodeDetectorCtor = new (options?: { formats?: readonly string[] }) => BarcodeDetectorLike

function detectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  return typeof ctor === 'function' ? ctor : null
}

/** 카메라 스캔이 가능한 환경인가. `false` 면 화면은 직접 입력만 보여준다. */
export function isScanSupported(): boolean {
  return detectorCtor() !== null && typeof navigator !== 'undefined' && !!navigator.mediaDevices
}

const SCAN_INTERVAL_MS = 350

export default function BarcodeScanner({
  active,
  onDetected,
  onError,
}: {
  active: boolean
  onDetected: (code: string) => void
  onError: (message: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)

  // 콜백이 매 렌더 새로 만들어져도 카메라를 껐다 켜지 않도록 ref 로 고정한다.
  // **ref 쓰기는 렌더가 아니라 효과에서** 한다 — 렌더 중에 쓰면 동시 렌더에서 버려질 렌더의
  // 값이 남을 수 있다(`react-hooks/refs`). 검출 루프는 커밋 한참 뒤에 읽으므로 안전하다.
  const onDetectedRef = useRef(onDetected)
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onDetectedRef.current = onDetected
    onErrorRef.current = onError
  }, [onDetected, onError])

  const stop = useCallback((video: HTMLVideoElement | null) => {
    const stream = video?.srcObject as MediaStream | null
    stream?.getTracks().forEach((t) => t.stop())
    if (video) video.srcObject = null
  }, [])

  useEffect(() => {
    if (!active) return
    const ctor = detectorCtor()
    if (!ctor) {
      onErrorRef.current('이 브라우저는 카메라 스캔을 지원하지 않습니다. 숫자를 직접 입력해 주세요.')
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const video = videoRef.current
    const detector = new ctor({ formats: BARCODE_FORMATS })

    const loop = async () => {
      if (cancelled || !video || video.readyState < 2) {
        if (!cancelled) timer = setTimeout(() => void loop(), SCAN_INTERVAL_MS)
        return
      }
      try {
        const hits = await detector.detect(video)
        if (cancelled) return
        const hit = hits.find((h) => /^\d{8,14}$/.test(h.rawValue))
        if (hit) {
          onDetectedRef.current(hit.rawValue)
          return // 잡았으면 멈춘다 — 부모가 `active` 를 내려 카메라를 끈다
        }
      } catch {
        // 한 프레임 실패는 흔하다(화면 전환·포커스). 다음 프레임에 다시 본다.
      }
      timer = setTimeout(() => void loop(), SCAN_INTERVAL_MS)
    }

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelled || !video) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        video.srcObject = stream
        await video.play()
        if (cancelled) return
        setReady(true)
        void loop()
      } catch (e) {
        if (cancelled) return
        const name = e instanceof Error ? e.name : ''
        onErrorRef.current(
          name === 'NotAllowedError'
            ? '카메라 권한이 필요합니다. 브라우저 설정에서 허용하거나 숫자를 직접 입력해 주세요.'
            : // https 가 아니면 getUserMedia 자체가 없다 — 개발 중 LAN 접속에서 실제로 걸린다
              '카메라를 열지 못했습니다(https 연결이 필요합니다). 숫자를 직접 입력해 주세요.',
        )
      }
    })()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      setReady(false)
      stop(video)
    }
  }, [active, stop])

  if (!active) return null

  return (
    <div className="relative mt-3 aspect-[4/3] w-full min-w-0 overflow-hidden rounded-[14px] bg-ink">
      <video
        ref={videoRef}
        playsInline
        muted
        className="h-full w-full object-cover"
        aria-label="바코드 카메라"
      />
      {/* 조준선 — 어디에 대야 하는지 없으면 화면 전체를 훑게 된다 */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[12%] right-[12%] top-1/2 h-[22%] -translate-y-1/2 rounded-lg border-2 border-white/80"
      />
      {!ready ? (
        <span className="absolute inset-0 grid place-items-center text-[13px] text-white/90">
          카메라 켜는 중…
        </span>
      ) : null}
    </div>
  )
}
