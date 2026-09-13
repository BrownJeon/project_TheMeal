'use client'

/**
 * 카드 DOM → 이미지 파일 (가이드 §6-1·§6-2).
 *
 * **미리보기와 저장본은 같은 노드다.** 화면용 축소본과 저장용 오프스크린본을 따로 그리면
 * 둘이 반드시 어긋나고(줄바꿈 하나만 달라도 "저장하니 달라졌다"가 된다), 사용자는 그걸
 * 버그로 본다. 그래서 화면에 이미 붙어 있는 1080×1350 노드를 그대로 넘기고, **복제본에만**
 * `transform:none` 을 덮어써서 원래 크기로 래스터한다.
 */
import { fileNameOf } from './shareCardView'
import { CARD_H, CARD_W } from './shareCardView'
import { recipeThumbUrl } from '@/types/api'

/** 썸네일이 있으면 JPEG, 없으면 PNG (Leader 판단 ④). */
export const JPEG_QUALITY = 0.92

export interface ShareImage {
  blob: Blob
  file: File
  type: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

/**
 * 썸네일을 **내가 먼저 받아** data URL 로 넘긴다.
 *
 * `html-to-image` 에게 네트워크를 맡기지 않는 이유(가이드 §6-2 ①): 썸네일은 쿠키 인증
 * 라우트(`/api/files/recipes/:id/thumb`) 뒤에 있고 라이브러리 내부 fetch 가 자격증명을
 * 싣는다는 보장이 없다. 직접 받아 심으면 CORS·쿠키·캐시 문제가 전부 사라지고 **미리보기와
 * 저장본이 같은 바이트**를 쓴다.
 *
 * 실패는 **오류가 아니다** — 색면(`gradientOf(id)`)이 정상 표현이다. `null` 을 돌려준다.
 */
export async function loadThumbDataUrl(
  recipeId: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const res = await fetch(recipeThumbUrl(recipeId), {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return null
    const blob = await res.blob()
    if (blob.size === 0) return null
    return await blobToDataUrl(blob)
  } catch (e) {
    // 취소는 호출부가 구분해야 한다(다른 레시피로 옮겨간 경우 결과를 버려야 하므로).
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    return null
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('썸네일을 읽지 못했습니다'))
    reader.readAsDataURL(blob)
  })
}

/**
 * 노드 안의 모든 이미지가 **디코드될 때까지** 기다린다.
 *
 * ⚠️ 디코드 전에 캡처하면 **배경이 빈 채로 저장된다**(가이드 §6-2 ②). `complete === true`
 * 만 보면 부족하다 — 디코딩은 그 뒤에도 진행 중일 수 있다.
 */
export async function awaitImages(node: HTMLElement): Promise<void> {
  const images = Array.from(node.querySelectorAll('img'))
  await Promise.all(
    images.map(async (img) => {
      try {
        await img.decode()
      } catch {
        // 깨진 이미지는 그냥 빈 자리로 그린다 — 여기서 던지면 카드 전체를 못 만든다.
      }
    }),
  )
}

/**
 * 카드 노드를 래스터해 파일을 만든다.
 *
 * `pixelRatio: 1` 이 **반드시** 들어간다: 기본값은 `devicePixelRatio` 라 S25+(2.625)에서
 * 2835×3544 · 8MB 짜리가 나오고, 서버가 `SHARE_IMAGE_MAX_BYTES` 에서 거절한다.
 */
export async function renderShareImage(
  node: HTMLElement,
  opts: { hasThumb: boolean; title: string },
): Promise<ShareImage> {
  await awaitImages(node)

  // 동적 import — 이 라이브러리는 공유 화면에 들어와야 필요하다. 첫 화면 번들에 216KB 를
  // 얹을 이유가 없고, 모듈 최상위가 브라우저 전역을 만지지 않는다는 보장도 여기서 끝난다.
  const { toCanvas } = await import('html-to-image')

  const raw = await toCanvas(node, {
    width: CARD_W,
    height: CARD_H,
    pixelRatio: 1,
    // 이 앱엔 웹폰트가 없다(Leader 판단 ①). 켜 두면 스타일시트를 긁으러 가서 느려지고
    // 실패 지점만 늘어난다.
    skipFonts: true,
    backgroundColor: '#1a1a1a',
    cacheBust: false,
    style: {
      // 복제본만 원래 크기로 되돌린다 — 화면의 노드는 `scale()` 이 걸린 채 그대로 있다.
      transform: 'none',
      transformOrigin: '0 0',
      margin: '0',
      top: '0px',
      left: '0px',
      // `position: absolute` 는 **그대로 둔다.** static 으로 바꾸면 카드가 컨테이닝 블록이
      // 아니게 되어 안쪽 절대배치(사진·스크림·글 블록)가 전부 밖으로 빠져나간다.
    },
  })

  const canvas = ensureExactSize(raw)
  const type: 'image/png' | 'image/jpeg' = opts.hasThumb ? 'image/jpeg' : 'image/png'
  const blob = await canvasToBlob(canvas, type)
  const file = new File([blob], fileNameOf(opts.title, opts.hasThumb ? 'jpg' : 'png'), { type })

  return { blob, file, type, width: canvas.width, height: canvas.height }
}

/**
 * 결과가 1080×1350 이 아니면 그 크기의 캔버스에 다시 그려 맞춘다(가이드 §6-2 ④).
 *
 * 라이브러리가 `skipAutoScale` 없이 **거대한 캔버스를 자동으로 줄이는** 경로가 있고,
 * 일부 WebView 는 캔버스 상한이 낮다. 규격이 어긋난 채 나가면 인스타그램이 다시 잘라
 * **글자가 잘린 카드**가 올라간다.
 */
function ensureExactSize(canvas: HTMLCanvasElement): HTMLCanvasElement {
  if (canvas.width === CARD_W && canvas.height === CARD_H) return canvas
  const fixed = document.createElement('canvas')
  fixed.width = CARD_W
  fixed.height = CARD_H
  const ctx = fixed.getContext('2d')
  if (ctx === null) return canvas
  ctx.drawImage(canvas, 0, 0, CARD_W, CARD_H)
  return fixed
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob !== null && blob.size > 0) {
          resolve(blob)
          return
        }
        // `toBlob` 이 null 을 주는 브라우저가 있다 — data URL 경로로 한 번 더 시도한다.
        try {
          const dataUrl = canvas.toDataURL(type, JPEG_QUALITY)
          resolve(dataUrlToBlob(dataUrl))
        } catch {
          reject(new Error('이미지를 만들지 못했습니다'))
        }
      },
      type,
      JPEG_QUALITY,
    )
  })
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',')
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/png'
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}
