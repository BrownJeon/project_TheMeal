/**
 * 알림 메일 — 순수 함수 회귀 테스트 (task-008).
 *
 * 실행:
 *   cd ~/.node-local/themeal && NODE_ENV=test \
 *     node --import tsx --test src/lib/mail/__tests__/mail.test.ts
 *
 * Prisma 를 import 하는 모듈(`store.ts`·`notify.ts`)은 여기서 **import 조차 하지 않는다** —
 * `src/lib/db.ts` 가 모듈 로드 시점에 `new PrismaClient()` 를 하므로, 끌어오는 순간
 * DB 설정 없이는 테스트가 못 돈다(`auth-gate.test.ts` 와 같은 규약). 그래서 정책은
 * `identity.ts`(Prisma 없음), DB 접근은 `store.ts` 로 나눠 두었다.
 *
 * 🔒 이 파일이 지키는 핵심: **본문 조립 결과에 수신자가 없다.**
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  escapeHtml,
  getSmtpConfig,
  isSafeHeaderAddress,
  resolveMailFrom,
  sanitizeHeaderText,
} from '@workspace/mail'

import {
  normalizeAdminEmailInput,
  normalizeFromInput,
  resolveMailIdentity,
} from '@/lib/mail/identity'
import { decideRate, emailKey } from '@/lib/mail/rateLimit'
import { buildSignupRequestMail } from '@/lib/mail/signup-request-mail'

const ENV = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '587',
  SMTP_USER: 'owner@gmail.com',
  SMTP_PASS: 'app-password-placeholder',
}

// ── @workspace/mail 헤더 안전화 ───────────────────────────────────────────

test('sanitizeHeaderText: CRLF 로 헤더를 새로 만들 수 없다', () => {
  assert.equal(sanitizeHeaderText('제목\r\nBcc: attacker@evil.com', 100), '제목Bcc: attacker@evil.com')
  // U+2028(줄 구분자)도 제거 대상이다 — 이스케이프로 적는다(원문자를 소스에 두면
  // 일부 도구가 줄바꿈으로 취급해 파일이 깨진다).
  assert.equal(sanitizeHeaderText('a\u2028b', 100), 'ab')
  assert.equal(sanitizeHeaderText('a   b', 100), 'a b')
  assert.equal(sanitizeHeaderText('   ', 100), '')
  assert.equal(sanitizeHeaderText(null, 100), '')
  assert.equal(sanitizeHeaderText('abcdef', 3), 'abc')
})

test('isSafeHeaderAddress: 주소 목록 구분자·제어문자를 전부 거부한다', () => {
  assert.equal(isSafeHeaderAddress('me@gmail.com'), true)
  assert.equal(isSafeHeaderAddress('me@gmail.com\r\nBcc: x@y.com'), false)
  assert.equal(isSafeHeaderAddress('a@b.com, c@d.com'), false)
  assert.equal(isSafeHeaderAddress('<a@b.com>'), false)
  assert.equal(isSafeHeaderAddress('a b@c.com'), false)
  assert.equal(isSafeHeaderAddress('nodomain'), false)
  assert.equal(isSafeHeaderAddress(''), false)
})

test('escapeHtml: 본문에 넣은 사용자 값이 태그가 되지 않는다', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
})

// ── SMTP 설정 파싱 ────────────────────────────────────────────────────────

test('getSmtpConfig: 네 값 중 하나라도 비면 null (= 메일 꺼짐)', () => {
  assert.notEqual(getSmtpConfig(ENV), null)
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']) {
    assert.equal(getSmtpConfig({ ...ENV, [key]: '' }), null, `${key} 가 비면 null`)
    assert.equal(getSmtpConfig({ ...ENV, [key]: undefined }), null, `${key} 가 없으면 null`)
  }
})

test('getSmtpConfig: 포트 465 만 암시적 TLS, 범위 밖은 null', () => {
  assert.equal(getSmtpConfig({ ...ENV, SMTP_PORT: '465' })?.secure, true)
  assert.equal(getSmtpConfig({ ...ENV, SMTP_PORT: '587' })?.secure, false)
  assert.equal(getSmtpConfig({ ...ENV, SMTP_PORT: '0' }), null)
  assert.equal(getSmtpConfig({ ...ENV, SMTP_PORT: '70000' }), null)
  assert.equal(getSmtpConfig({ ...ENV, SMTP_PORT: '587.5' }), null)
})

test('getSmtpConfig: env 가 오염된 SMTP_USER 는 fail-closed', () => {
  assert.equal(getSmtpConfig({ ...ENV, SMTP_USER: 'a@b.com\nBcc: x@y.com' }), null)
})

test('resolveMailFrom: 표시 이름의 제어문자를 제거하고, 깨진 값은 폴백한다', () => {
  assert.equal(resolveMailFrom('TheMeal <me@gmail.com>', 'me@gmail.com', 'X'), 'TheMeal <me@gmail.com>')
  assert.equal(resolveMailFrom('"Th\r\neMeal" <me@gmail.com>', 'me@gmail.com', 'X'), 'TheMeal <me@gmail.com>')
  assert.equal(resolveMailFrom('me@gmail.com', 'me@gmail.com', 'X'), 'me@gmail.com')
  assert.equal(resolveMailFrom('깨진값', 'me@gmail.com', 'TheMeal'), 'TheMeal <me@gmail.com>')
  assert.equal(resolveMailFrom(null, 'me@gmail.com', 'TheMeal'), 'TheMeal <me@gmail.com>')
})

// ── 설정 입력 정규화 ──────────────────────────────────────────────────────

test('normalizeFromInput: 허용 형태만 통과하고 정규화된 문자열을 돌려준다', () => {
  assert.equal(normalizeFromInput('me@gmail.com'), 'me@gmail.com')
  assert.equal(normalizeFromInput('  TheMeal <me@gmail.com>  '), 'TheMeal <me@gmail.com>')
  assert.equal(normalizeFromInput('"TheMeal" <me@gmail.com>'), 'TheMeal <me@gmail.com>')
  assert.equal(normalizeFromInput('<me@gmail.com>'), 'me@gmail.com')
  assert.equal(normalizeFromInput('TheMeal <me@gmail.com>\r\nBcc: x@y.com'), null)
  assert.equal(normalizeFromInput('a@b.com, c@d.com'), null)
  assert.equal(normalizeFromInput(''), null)
  assert.equal(normalizeFromInput(42), null)
})

test('normalizeAdminEmailInput: 표시 이름을 허용하지 않는다(수신자는 주소 하나)', () => {
  assert.equal(normalizeAdminEmailInput(' admin@gmail.com '), 'admin@gmail.com')
  assert.equal(normalizeAdminEmailInput('관리자 <admin@gmail.com>'), null)
  assert.equal(normalizeAdminEmailInput('admin@gmail.com\nBcc: x@y.com'), null)
})

// ── 설정 → .env 폴백 ──────────────────────────────────────────────────────

test('resolveMailIdentity: 설정값이 .env 를 이기고, 출처를 정확히 알린다', () => {
  const r = resolveMailIdentity({
    savedFrom: 'TheMeal <me@gmail.com>',
    savedAdminEmail: 'admin@gmail.com',
    envFrom: 'Env <env@gmail.com>',
    envOwnerEmail: 'envowner@gmail.com',
    smtpUser: 'me@gmail.com',
  })
  assert.equal(r.effectiveFrom, 'TheMeal <me@gmail.com>')
  assert.equal(r.effectiveAdminEmail, 'admin@gmail.com')
  assert.equal(r.fromSource, 'setting')
  assert.equal(r.adminSource, 'setting')
  assert.equal(r.enabled, true)
})

test('resolveMailIdentity: 설정이 없으면 .env 로 떨어진다', () => {
  const r = resolveMailIdentity({
    savedFrom: null,
    savedAdminEmail: null,
    envFrom: 'Env <env@gmail.com>',
    envOwnerEmail: 'envowner@gmail.com',
    smtpUser: 'me@gmail.com',
  })
  assert.equal(r.effectiveFrom, 'Env <env@gmail.com>')
  assert.equal(r.effectiveAdminEmail, 'envowner@gmail.com')
  assert.equal(r.fromSource, 'env')
  assert.equal(r.adminSource, 'env')
})

test('resolveMailIdentity: 둘 다 없으면 수신자가 없다(= 관리자 메일이 안 나간다)', () => {
  const r = resolveMailIdentity({
    savedFrom: null,
    savedAdminEmail: null,
    envFrom: null,
    envOwnerEmail: null,
    smtpUser: 'me@gmail.com',
  })
  assert.equal(r.effectiveAdminEmail, null)
  assert.equal(r.adminSource, 'none')
  // From 은 SMTP 계정으로 떨어지지만 출처는 'none' 이다 — 화면이 설정값이라 말하면 안 된다.
  assert.equal(r.effectiveFrom, 'TheMeal <me@gmail.com>')
  assert.equal(r.fromSource, 'none')
})

test('resolveMailIdentity: SMTP 미설정이면 enabled=false', () => {
  const r = resolveMailIdentity({
    savedFrom: null,
    savedAdminEmail: 'admin@gmail.com',
    envFrom: null,
    envOwnerEmail: null,
    smtpUser: null,
  })
  assert.equal(r.enabled, false)
  assert.equal(r.effectiveFrom, null)
})

test('resolveMailIdentity: 저장값이 깨져 있으면 무시하고 .env 로 간다', () => {
  const r = resolveMailIdentity({
    savedFrom: 'me@gmail.com\r\nBcc: x@y.com',
    savedAdminEmail: 'not-an-email',
    envFrom: 'Env <env@gmail.com>',
    envOwnerEmail: 'envowner@gmail.com',
    smtpUser: 'me@gmail.com',
  })
  assert.equal(r.effectiveFrom, 'Env <env@gmail.com>')
  assert.equal(r.effectiveAdminEmail, 'envowner@gmail.com')
  assert.equal(r.fromSource, 'env')
  assert.equal(r.adminSource, 'env')
})

// ── 🔒 가입요청 본문 — 수신자를 만들지 않는다 ──────────────────────────────

const BASE = {
  email: 'someone@gmail.com',
  name: '홍길동',
  requestedAt: new Date('2026-09-12T03:04:05Z'),
}

test('buildSignupRequestMail: 반환 객체에 to/cc/bcc 가 없다', () => {
  const body = buildSignupRequestMail({ ...BASE, inviteCode: 'SECRET-CODE' })
  for (const key of ['to', 'cc', 'bcc', 'replyTo', 'envelope']) {
    assert.equal(Object.prototype.hasOwnProperty.call(body, key), false, `${key} 가 있으면 안 된다`)
  }
  assert.deepEqual(Object.keys(body).sort(), ['html', 'subject', 'text'])
})

test('buildSignupRequestMail: 초대코드가 본문에 들어간다(관리자가 .env 를 열지 않아도 되게)', () => {
  const body = buildSignupRequestMail({ ...BASE, inviteCode: 'SECRET-CODE' })
  assert.ok(body.text.includes('SECRET-CODE'))
  assert.ok(body.html?.includes('SECRET-CODE'))
  // 요청자에게 자동으로 가지 않는다는 경고가 반드시 있어야 한다.
  assert.ok(body.text.includes('자동으로 요청자에게 가지 않습니다'))
})

test('buildSignupRequestMail: 초대코드가 없으면 빈 상자 대신 개방 경고를 싣는다', () => {
  const body = buildSignupRequestMail({ ...BASE, inviteCode: null })
  assert.ok(body.text.includes('SIGNUP_INVITE_CODE'))
  assert.ok(body.text.includes('누구나 가입할 수 있는 상태'))
  assert.ok(body.html?.includes('누구나 가입할 수 있는 상태'))
})

test('buildSignupRequestMail: 제목에 개행이 섞여도 헤더가 갈라지지 않는다', () => {
  const body = buildSignupRequestMail({
    ...BASE,
    name: '홍길동\r\nBcc: attacker@evil.com',
    inviteCode: 'CODE',
  })
  assert.equal(body.subject.includes('\r'), false)
  assert.equal(body.subject.includes('\n'), false)
  assert.equal(body.subject, '[TheMeal] 가입 요청 — 홍길동Bcc: attacker@evil.com')
})

test('buildSignupRequestMail: 이름이 없으면 이메일로 제목을 만든다', () => {
  const body = buildSignupRequestMail({ ...BASE, name: null, inviteCode: 'CODE' })
  assert.equal(body.subject, '[TheMeal] 가입 요청 — someone@gmail.com')
  assert.ok(body.text.includes('(없음)'))
})

test('buildSignupRequestMail: HTML 에 들어가는 요청자 값은 이스케이프된다', () => {
  const body = buildSignupRequestMail({
    ...BASE,
    name: '<img src=x onerror=alert(1)>',
    inviteCode: 'CODE',
  })
  assert.equal(body.html?.includes('<img src=x'), false)
  assert.ok(body.html?.includes('&lt;img src=x'))
})

// ── 빈도 제한 ─────────────────────────────────────────────────────────────

test('decideRate: 한도 미만이면 허용, 도달하면 남은 시간을 알려준다', () => {
  const now = 1_000_000
  const hour = 60 * 60 * 1000
  assert.deepEqual(decideRate([], now, 1, hour), { allowed: true, retryAfterMs: 0 })

  const denied = decideRate([now - 10 * 60 * 1000], now, 1, hour)
  assert.equal(denied.allowed, false)
  assert.equal(denied.retryAfterMs, 50 * 60 * 1000)

  // 윈도우 밖 기록은 호출부가 이미 걸러 준다 — 한도 5 에 4건이면 아직 허용.
  assert.equal(decideRate([now, now, now, now], now, 5, hour).allowed, true)
  assert.equal(decideRate([now, now, now, now, now], now, 5, hour).allowed, false)
})

test('emailKey: 대소문자·공백 차이로 제한이 새지 않는다', () => {
  assert.equal(emailKey('  Someone@Gmail.COM '), 'someone@gmail.com')
})
