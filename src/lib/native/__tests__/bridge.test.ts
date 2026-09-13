/**
 * 앱 딥링크 파싱 회귀 테스트 (Phase 7).
 *
 * 실행:
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/native/__tests__/bridge.test.ts
 *
 * ── 왜 고정하나 ─────────────────────────────────────────────────────────────
 * 앱 로그인이 **이 한 줄 때문에 통째로 깨져 있었다**(2026-09-13 실기기): 서버는
 * `themeal://auth/callback?code=` 로 302 했고 APK 도 그 주소를 받게 돼 있었는데, 그것을 듣고
 * 코드를 꺼내는 코드가 없어 `/api/auth/app-exchange` 가 **한 번도 호출되지 않았다.**
 *
 * 그 파싱이 조금이라도 어긋나면 증상은 똑같다 — "구글 인증은 되는데 로그인 화면으로 돌아옴".
 * 실기기 없이 잡을 수 있는 유일한 자리가 여기다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { authCodeFromDeepLink, authErrorFromDeepLink } from '../bridge'

const CODE = 'a'.repeat(64)

test('정상 딥링크에서 코드를 꺼낸다', () => {
  // 서버 `buildAppCallbackDeepLink` 가 만드는 바로 그 모양.
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${CODE}`), CODE)
  // `next` 같은 값이 더 붙어도 상관없다.
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${CODE}&next=%2Fhome`), CODE)
  // 대문자 hex 도 받는다(서버는 소문자로 만들지만 형식만 맞으면 된다).
  const upper = 'A'.repeat(64)
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${upper}`), upper)
})

test('커스텀 스킴은 `auth` 가 host 로 파싱된다 — 이 전제가 깨지면 로그인이 통째로 죽는다', () => {
  const u = new URL(`themeal://auth/callback?code=${CODE}`)
  assert.equal(u.host, 'auth')
  assert.equal(u.pathname, '/callback')
  // pathname 만 보고 'auth/callback' 을 찾으면 **절대 못 찾는다** — 그래서 host 도 본다.
  assert.equal(u.pathname.includes('auth/callback'), false)
})

test('코드가 아닌 딥링크는 무시한다 — 앞으로 생길 공유·알림이 로그인을 건드리면 안 된다', () => {
  assert.equal(authCodeFromDeepLink('themeal://share?recipeId=abc'), null)
  assert.equal(authCodeFromDeepLink('themeal://auth/callback'), null, '코드가 없다')
  assert.equal(authCodeFromDeepLink('themeal://auth/callback?code='), null)
  assert.equal(authCodeFromDeepLink('그냥문자열'), null)
  assert.equal(authCodeFromDeepLink(''), null)
})

test('형식이 틀린 코드는 거른다 — 서버까지 다녀와 오류 배너를 띄우지 않는다', () => {
  assert.equal(authCodeFromDeepLink('themeal://auth/callback?code=short'), null)
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${'a'.repeat(63)}`), null)
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${'a'.repeat(65)}`), null)
  assert.equal(authCodeFromDeepLink(`themeal://auth/callback?code=${'z'.repeat(64)}`), null, 'hex 가 아니다')
})

test('오류 딥링크(사용자가 구글에서 취소)', () => {
  assert.equal(authErrorFromDeepLink('themeal://auth/callback?error=cancelled'), 'cancelled')
  assert.equal(authErrorFromDeepLink(`themeal://auth/callback?code=${CODE}`), null)
  assert.equal(authErrorFromDeepLink('깨진주소'), null)
})
