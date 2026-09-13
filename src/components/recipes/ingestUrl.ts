/**
 * URL 인제스트 — **보내기 전에 화면이 거르는 규칙**(설계안 §7-1(1)).
 *
 * 서버도 같은 검사를 하지만, 빈 값·오타를 굳이 왕복시켜 1~3분짜리 잡 자리를 잡아 둘
 * 이유가 없다. 여기서 막는 것은 **명백히 링크가 아닌 것**뿐이고, 플랫폼 판별처럼
 * "서버가 아는 것"은 하지 않는다 — `IngestMetaDto.platform` 이 단일 출처다.
 */

export type IngestUrlCheck = { ok: true; url: string } | { ok: false; message: string }

/** `scheme:` 로 시작하는가. `instagram.com/...` 처럼 스킴 없는 붙여넣기와 구분한다. */
const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

function parseHttpUrl(token: string): URL | null {
  // 스킴이 없으면 https 로 가정한다 — 공유 시트가 아니라 주소창에서 복사하면
  // `www.instagram.com/reel/…` 처럼 스킴이 빠진 채로 들어온다.
  const candidate = HAS_SCHEME.test(token) ? token : `https://${token}`
  let u: URL
  try {
    u = new URL(candidate)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  // 점 없는 호스트(`localhost`·`intranet`)는 SNS 링크가 아니다. 내부망 주소를 그대로
  // 서버에 넘기면 서버가 자기 네트워크를 긁는 요청이 된다(SSRF 성 경로).
  if (!u.hostname.includes('.')) return null
  return u
}

/**
 * 붙여넣은 텍스트에서 첫 http(s) 링크를 골라 정규화한다.
 *
 * 인스타그램 공유는 `제목 https://…` 처럼 **설명이 앞에 붙은 문자열**을 주는 경우가 있어
 * 통째로 보내면 서버에서 실패한다. 토큰을 훑어 첫 링크를 쓴다.
 */
export function validateIngestUrl(raw: string): IngestUrlCheck {
  const text = (raw ?? '').trim()
  if (!text) return { ok: false, message: '링크를 붙여넣어 주세요' }

  const tokens = text.split(/\s+/)
  for (const token of tokens) {
    const u = parseHttpUrl(token)
    if (u) return { ok: true, url: u.toString() }
  }

  // `javascript:`·`file:` 처럼 스킴은 있는데 http 가 아닌 경우는 안내가 달라야 한다 —
  // "형식이 아니다"라고 하면 사용자가 같은 것을 다시 붙여넣는다.
  if (tokens.some((t) => HAS_SCHEME.test(t))) {
    return { ok: false, message: 'http(s) 링크만 분석할 수 있습니다' }
  }
  return {
    ok: false,
    message: '링크 형식이 아닙니다. 공유하기로 복사한 주소를 붙여넣어 주세요',
  }
}
