/**
 * 오픈 리다이렉트 방어 회귀 테스트.
 *
 * 실행(러너 미설치 상태에서도 동작 — Node 20 내장 `node:test` + devDependency `tsx`):
 *   cd ~/.node-local/themeal && NODE_ENV=test JWT_SECRET=test-secret \
 *     node --import tsx --test src/lib/auth/oauth/__tests__/next-path.test.ts
 *
 * 고정하는 계약: `sanitizeNextPath`의 반환값은 **단 1회 적용만으로** 안전하다 —
 * 항상 `/`로 시작하고 `//`로는 시작하지 않는 동일 출처 절대경로이거나 `DEFAULT_NEXT_PATH`다.
 * VoiceVault REV-015 H1에서 이 불변식이 깨져 있었고(`//evil.com`이 통과), 당시 사고를 막은
 * 것은 소비 지점의 중복 sanitize라는 우연이었다. 그 클래스를 1회차에 거부하는지 검증한다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_NEXT_PATH,
  GOOGLE_AUTH_PATH,
  buildGoogleAuthHref,
  parsePlatform,
  sanitizeNextPath,
} from '@/lib/auth/oauth/next-path'

const CRLF_INJECTION = '/home' + String.fromCharCode(13, 10) + 'Set-Cookie: a=b'

const HOSTILE_INPUTS = [
  'https://evil.com/steal',
  '//evil.com',
  '/..//evil.com',
  '/a/../..//evil.com',
  '/../\\evil.com',
  'javascript:alert(1)',
  'themeal://auth/callback?code=x',
  CRLF_INJECTION,
  '',
]

test('적대적 입력은 전부 기본 경로로 수렴한다', () => {
  for (const raw of HOSTILE_INPUTS) {
    assert.equal(sanitizeNextPath(raw), DEFAULT_NEXT_PATH, `허용되면 안 되는 입력: ${JSON.stringify(raw)}`)
  }
})

test('문자열이 아닌 입력도 기본 경로로 수렴한다', () => {
  for (const raw of [null, undefined, 42, {}, [], true]) {
    assert.equal(sanitizeNextPath(raw), DEFAULT_NEXT_PATH)
  }
})

test('정상적인 내부 경로는 쿼리·해시까지 보존한다', () => {
  assert.equal(sanitizeNextPath('/recipes'), '/recipes')
  assert.equal(sanitizeNextPath('/recipes?view=tile'), '/recipes?view=tile')
  assert.equal(sanitizeNextPath('/calendar#2026-09-11'), '/calendar#2026-09-11')
})

test('반환값은 어떤 base에 붙여도 출처를 벗어나지 않는다 (단일 적용 불변식)', () => {
  const base = 'https://meal.example.com'
  for (const raw of [...HOSTILE_INPUTS, '/recipes', '/fridge?tab=freezer']) {
    const safe = sanitizeNextPath(raw)
    assert.equal(new URL(safe, base).origin, new URL(base).origin)
    assert.ok(safe.startsWith('/') && !safe.startsWith('//'))
  }
})

test('platform은 명시적으로 app이라고 말한 요청에만 app이다', () => {
  assert.equal(parsePlatform('app'), 'app')
  for (const raw of ['web', 'APP', 'App', '', null, undefined, 1, {}]) {
    assert.equal(parsePlatform(raw), 'web')
  }
})

test('Google 링크는 안전한 딥링크만 전달하고 인증 경로는 되돌림 대상에서 제외한다', () => {
  assert.equal(buildGoogleAuthHref('/recipes'), `${GOOGLE_AUTH_PATH}?callbackUrl=%2Frecipes`)
  // 인증 흐름 자체로 돌아가면 로그인 루프가 된다.
  assert.equal(buildGoogleAuthHref('/login'), GOOGLE_AUTH_PATH)
  assert.equal(buildGoogleAuthHref('/invite'), GOOGLE_AUTH_PATH)
  assert.equal(buildGoogleAuthHref('/api/auth/google'), GOOGLE_AUTH_PATH)
  // 외부 URL은 애초에 링크에 실리지 않는다.
  assert.equal(buildGoogleAuthHref('https://evil.com'), GOOGLE_AUTH_PATH)
  assert.equal(buildGoogleAuthHref(null), GOOGLE_AUTH_PATH)
  // 앱 분기
  assert.equal(buildGoogleAuthHref(null, 'app'), `${GOOGLE_AUTH_PATH}?platform=app`)
  assert.equal(buildGoogleAuthHref('/home', 'app'), `${GOOGLE_AUTH_PATH}?platform=app`)
})
