/**
 * 가입 게이트·딥링크 스킴·OAuth state·시도 제한 회귀 테스트.
 *
 * 실행:
 *   cd ~/.node-local/themeal && NODE_ENV=test JWT_SECRET=test-secret \
 *     node --import tsx --test src/lib/auth/__tests__/auth-gate.test.ts
 *
 * Prisma를 import하는 모듈(`app-code.ts`·`users.ts`)은 여기서 **import조차 하지 않는다** —
 * DB 없이 검증 가능한 순수 판정만 고정한다(순수 정책이 무거운 런타임 의존을 끌고 다니지
 * 않게 `resolveRoleForEmail`을 `signup-gate.ts`에 둔 이유이기도 하다).
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { checkSignupInvite, isInviteRequired, resolveRoleForEmail } from '@/lib/auth/signup-gate'
import {
  DEFAULT_APP_DEEP_LINK_SCHEME,
  buildAppCallbackDeepLink,
  getAppDeepLinkScheme,
} from '@/lib/auth/oauth/config'
import { createOAuthState, verifyOAuthState } from '@/lib/auth/oauth/state'
import {
  COMPLETE_HOURLY_LIMIT,
  checkAndRecordCompleteAttempt,
  clientIpKey,
  resetCompleteRateLimit,
} from '@/lib/auth/completeRateLimit'

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const saved: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  try {
    fn()
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

test('초대코드가 설정되면 정확히 일치할 때만 통과한다', () => {
  withEnv({ SIGNUP_INVITE_CODE: 'TM-ABCDEF' }, () => {
    assert.equal(isInviteRequired(), true)
    assert.deepEqual(checkSignupInvite('TM-ABCDEF'), { ok: true, gate: 'invite_required' })
    // 앞뒤 공백은 사용자 입력 실수라 허용한다.
    assert.deepEqual(checkSignupInvite('  TM-ABCDEF  '), { ok: true, gate: 'invite_required' })
    for (const wrong of ['tm-abcdef', 'TM-ABCDE', 'TM-ABCDEFG', '', '   ', null, undefined, 123, {}]) {
      assert.equal(checkSignupInvite(wrong).ok, false, `통과하면 안 되는 값: ${String(wrong)}`)
    }
  })
})

test('초대코드 미설정이면 개방 상태로 통과하되 gate가 open으로 표시된다', () => {
  withEnv({ SIGNUP_INVITE_CODE: undefined }, () => {
    assert.equal(isInviteRequired(), false)
    assert.deepEqual(checkSignupInvite(undefined), { ok: true, gate: 'open' })
  })
})

test('OWNER_EMAIL과 일치하는 계정만 OWNER가 된다', () => {
  withEnv({ OWNER_EMAIL: 'Owner@Example.com' }, () => {
    assert.equal(resolveRoleForEmail('owner@example.com'), 'OWNER')
    assert.equal(resolveRoleForEmail('  OWNER@EXAMPLE.COM '), 'OWNER')
    assert.equal(resolveRoleForEmail('someone@example.com'), 'MEMBER')
  })
  withEnv({ OWNER_EMAIL: '   ' }, () => {
    assert.equal(resolveRoleForEmail('owner@example.com'), 'MEMBER')
  })
  withEnv({ OWNER_EMAIL: undefined }, () => {
    assert.equal(resolveRoleForEmail('owner@example.com'), 'MEMBER')
  })
})

test('딥링크 스킴은 RFC 3986 문법을 강제하고 어긋나면 기본값으로 수렴한다', () => {
  withEnv({ APP_DEEP_LINK_SCHEME: 'mealapp' }, () => {
    assert.equal(getAppDeepLinkScheme(), 'mealapp')
  })
  // `.env`에 구분자까지 적는 흔한 실수는 정리해서 받아준다.
  withEnv({ APP_DEEP_LINK_SCHEME: 'themeal://' }, () => {
    assert.equal(getAppDeepLinkScheme(), 'themeal')
  })
  for (const bad of ['1meal', 'the meal', 'https://evil.com', 'the/meal', '']) {
    withEnv({ APP_DEEP_LINK_SCHEME: bad }, () => {
      assert.equal(getAppDeepLinkScheme(), DEFAULT_APP_DEEP_LINK_SCHEME)
    })
  }
})

test('딥링크는 code 또는 error만 싣는다', () => {
  withEnv({ APP_DEEP_LINK_SCHEME: undefined }, () => {
    assert.equal(buildAppCallbackDeepLink({ code: 'abc' }), 'themeal://auth/callback?code=abc')
    assert.equal(buildAppCallbackDeepLink({ error: 'cancelled' }), 'themeal://auth/callback?error=cancelled')
  })
})

test('OAuth state는 쿠키 nonce가 일치할 때만 통과하고 platform을 왕복한다', () => {
  withEnv({ JWT_SECRET: 'unit-test-secret' }, () => {
    const { state, nonce } = createOAuthState('/recipes', 'app')

    const ok = verifyOAuthState(state, nonce)
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.equal(ok.nextPath, '/recipes')
      assert.equal(ok.platform, 'app')
    }

    // 공격자가 자기 브라우저에서 받은 state를 피해자에게 열게 하는 로그인 CSRF —
    // 쿠키 nonce가 없거나 다르면 거부된다.
    assert.deepEqual(verifyOAuthState(state, null), { ok: false, reason: 'missing' })
    assert.deepEqual(verifyOAuthState(state, 'deadbeef'), { ok: false, reason: 'nonce_mismatch' })
    assert.deepEqual(verifyOAuthState(null, nonce), { ok: false, reason: 'missing' })
    assert.deepEqual(verifyOAuthState('not-a-jwt', nonce), { ok: false, reason: 'bad_signature' })
  })
})

test('초대코드 시도는 IP 기준 시간당 상한을 넘지 못한다', () => {
  resetCompleteRateLimit()
  const key = '203.0.113.9'
  for (let i = 0; i < COMPLETE_HOURLY_LIMIT; i += 1) {
    assert.equal(checkAndRecordCompleteAttempt(key).allowed, true, `${i + 1}번째 시도는 허용돼야 한다`)
  }
  assert.equal(checkAndRecordCompleteAttempt(key).allowed, false)
  // 다른 IP는 영향받지 않는다.
  assert.equal(checkAndRecordCompleteAttempt('203.0.113.10').allowed, true)
  resetCompleteRateLimit()
})

test('XFF는 리버스 프록시가 마지막에 붙인 항목을 쓴다(클라이언트 위조분 무시)', () => {
  const spoofed = new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 203.0.113.9' })
  assert.equal(clientIpKey(spoofed), '203.0.113.9')
  assert.equal(clientIpKey(new Headers({ 'x-real-ip': '203.0.113.5', 'x-forwarded-for': '1.1.1.1' })), '203.0.113.5')
  assert.equal(clientIpKey(new Headers()), 'unknown')
})
