'use client'

/**
 * 공유 실행 — **앱 / 웹 / 다운로드 세 갈래와 그 폴백**(Leader 판단 ② · 가이드 §6-4~§6-6).
 *
 * ── 이 화면의 네이티브 분기는 여기 한 곳뿐이다 ──────────────────────────────
 * `@capacitor/*` 를 **직접 import 하지 않는다.** 이 앱은 `server.url` 로 운영 웹을 그대로
 * 로드하므로 **같은 번들이 폰과 PC 브라우저에 함께 나간다** — 네이티브 모듈을 import 하면
 * 웹 사용자도 그 코드를 받고, 플러그인이 빠진 APK 에서는 모듈 최상위에서 터진다.
 * 그래서 `lib/native/bridge.ts` 가 **런타임 전역만** 보고, 공유는 그 파일의 `getNativeShare()` 만 쓴다.
 *
 * 화면 담당이 열어 둔 *"`Share`·`Filesystem` 래퍼를 `bridge.ts` 에 올릴지"* 는 **올리는 쪽으로
 * 확정했다**(Leader, 2026-09-13). 그때는 그 파일이 담당 범위 밖이라 여기서 `unknown` 캐스트로
 * 폭만 넓혀 읽었는데, 그러면 **플러그인 타입을 아는 곳이 두 곳으로 갈라진다** — 스스로를
 * "네이티브를 만지는 유일한 경로"라 선언한 파일이 실제로는 유일하지 않게 되고, 다음 사람이
 * (카메라가 곧 그렇다) 이 캐스트를 본보기로 복사한다. 이제 `getNativeShare()` 한 줄이다.
 */
import { getNativeShare } from '@/lib/native/bridge'

export type ShareMode = 'native' | 'web' | 'download'

export type ShareOutcome =
  | { kind: 'shared' }
  /** 사용자가 공유 시트에서 뒤로 나왔다. **실패가 아니다** — 오류 문구를 띄우지 않는다. */
  | { kind: 'cancelled' }
  | { kind: 'downloaded'; fallback: boolean }
  /** 제스처가 소진돼 거절됐다(`NotAllowedError`). 다시 누르면 된다. */
  | { kind: 'retry' }

// ── 갈래 판정 ───────────────────────────────────────────────────────────

/**
 * **"없다"와 "못 한다"는 다른 사건이다**(가이드 §6-4).
 *
 * - `navigator.share` 자체가 없다 → 데스크톱 Firefox·구형 WebView
 * - 있는데 `canShare({files})` 가 false → 데스크톱 Chrome(파일 공유 미지원), 일부 안드로이드가
 *   `image/png` 는 되고 `video/mp4` 는 안 되는 경우
 *
 * 그래서 **실제 `File` 객체로** 묻고, 공유 형식(이미지↔영상)이 바뀔 때마다 다시 묻는다.
 * 마운트 시점의 한 번으로 갈음하면 영상 갈래에서 틀린 버튼을 보여 준다.
 *
 * 사용자에게 필요한 것은 "왜 안 되는지"가 아니라 "그럼 어떻게 올리는지"라, 두 경우의 안내
 * 문구는 같아도 된다.
 */
export function detectShareMode(file: File): ShareMode {
  if (getNativeShare() !== null) return 'native'
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'download'
  try {
    if (navigator.canShare?.({ files: [file] }) !== true) return 'download'
  } catch {
    return 'download'
  }
  return 'web'
}

// ── 실행 ────────────────────────────────────────────────────────────────

/**
 * 파일 하나를 밖으로 내보낸다. **폴백이 끝까지 있다** — 어떤 갈래가 실패해도 마지막에는
 * 다운로드로 떨어지고, 화면이 막다른 길이 되지 않는다.
 */
export async function shareFile(
  file: File,
  opts: { title: string; text: string },
): Promise<ShareOutcome> {
  const mode = detectShareMode(file)

  if (mode === 'native') {
    const outcome = await shareNative(file, opts)
    if (outcome !== null) return outcome
    // 플러그인이 있다고 했는데 실패했다 — 웹/다운로드로 이어서 구제한다.
  }

  const webShareAvailable =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  if (mode === 'web' || (mode === 'native' && webShareAvailable)) {
    try {
      await navigator.share({ files: [file], text: opts.text, title: opts.title })
      return { kind: 'shared' }
    } catch (e) {
      const name = errName(e)
      // **`AbortError` 에 토스트를 띄우지 않는다.** 사용자가 시트에서 뒤로 나온 것뿐인데
      // 오류 문구가 뜨면 "내가 뭘 잘못했나"가 되고, 다음부터 공유 버튼을 안 누른다.
      // 안드로이드 Chrome 이 진짜 실패도 AbortError 로 돌려주는 사례가 알려져 있지만,
      // 버튼이 살아 있으므로 **조용히 넘기는 쪽**이 맞다.
      if (name === 'AbortError') return { kind: 'cancelled' }
      if (name === 'NotAllowedError') return { kind: 'retry' }
      downloadFile(file)
      return { kind: 'downloaded', fallback: true }
    }
  }

  downloadFile(file)
  return { kind: 'downloaded', fallback: false }
}

/**
 * 앱 공유 — **파일을 먼저 캐시에 쓰고 그 URI 를 넘긴다.**
 *
 * `@capacitor/share` 는 `File` 객체가 아니라 **경로**를 받는다(네이티브 인텐트에 실으려면
 * 실제 파일이어야 한다). 그래서 base64 로 캐시에 쓰고 돌아온 `uri` 를 넘긴다.
 *
 * @returns 처리했으면 결과, **이 경로로 처리할 수 없으면 `null`**(호출부가 웹/다운로드로 간다).
 */
async function shareNative(
  file: File,
  opts: { title: string; text: string },
): Promise<ShareOutcome | null> {
  const plugins = getNativeShare()
  if (plugins === null) return null

  try {
    const data = await blobToBase64(file)
    const written = await plugins.fs.writeFile?.({
      path: file.name,
      data,
      directory: 'CACHE',
      recursive: true,
    })
    const uri = written?.uri
    if (typeof uri !== 'string' || uri === '') return null

    await plugins.share.share?.({
      files: [uri],
      text: opts.text,
      title: opts.title,
      dialogTitle: '공유',
    })
    return { kind: 'shared' }
  } catch (e) {
    // 안드로이드 Share 플러그인은 취소를 **문자열 메시지**로 던진다(`Share canceled`).
    // 이름이 아니라 메시지를 봐야 구분된다.
    if (isNativeCancel(e)) return { kind: 'cancelled' }
    return null
  }
}

function isNativeCancel(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return /cancel/i.test(msg)
}

function errName(e: unknown): string {
  return e instanceof Error ? e.name : ''
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      // `data:image/jpeg;base64,....` 에서 본문만 — 플러그인은 순수 base64 를 기대한다.
      const comma = result.indexOf(',')
      resolve(comma < 0 ? result : result.slice(comma + 1))
    }
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다'))
    reader.readAsDataURL(blob)
  })
}

// ── 다운로드 폴백 ───────────────────────────────────────────────────────

/** 메모리에 이미 있는 파일(카드 이미지)을 저장한다. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file)
  try {
    triggerDownload(url, file.name)
  } finally {
    // click 직후에 해제하면 브라우저가 아직 읽기 전일 수 있다. 한 박자 뒤에 푼다.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/**
 * **주소에서 바로** 받는다 — 영상용(가이드 §6-3).
 *
 * `MAX_VIDEO_MB=300` 이고 실측 한 건이 30MB 다. Blob 으로 메모리에 올리면 모바일 WebView 가
 * 조용히 죽는다. 브라우저가 스트리밍으로 받게 둔다.
 */
export function downloadFromUrl(url: string, fileName: string): void {
  triggerDownload(url, fileName)
}

function triggerDownload(url: string, fileName: string): void {
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()

  // `download` 속성을 아예 모르는 브라우저(구형 iOS Safari)에서는 클릭이 아무 일도 하지
  // 않는다. 타이머로 "아무 일도 없었는지" 추측하면 안드로이드에서 **탭이 하나 더 열리는**
  // 오작동이 되므로, 추측 대신 **기능 감지**로 판단한다.
  if (!('download' in HTMLAnchorElement.prototype)) {
    window.open(url, '_blank', 'noopener')
  }
}

/**
 * 캡션 복사. **캡션은 파일에 딸려 가지 못한다** — 다운로드로 떨어졌을 때 사용자가 SNS 에
 * 붙여 넣을 수 있게 클립보드에 올린다. 막혀 있으면 조용히 실패로 둔다(오류가 아니다).
 */
export async function copyCaption(text: string): Promise<boolean> {
  if (text === '') return false
  try {
    await navigator.clipboard?.writeText(text)
    return true
  } catch {
    return false
  }
}
