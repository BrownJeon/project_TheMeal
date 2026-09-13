/**
 * URL 인제스트 입력 검증 회귀 테스트 — 설계안 §7-1(1).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 빈 값·문장은 **보내기 전에** 걸러 1~3분짜리 잡 자리를 낭비하지 않는다
 *  ② 스킴 없는 붙여넣기(`www.youtube.com/…`)와 설명이 붙은 공유 문자열을 살려 준다
 *  ③ `javascript:`·`file:` 은 다른 안내를 준다 — 같은 것을 다시 붙여넣게 두지 않는다
 *  ④ **점 없는 호스트는 거른다** — `http://localhost/…` 를 그대로 서버에 넘기면
 *     서버가 자기 내부망을 긁는 요청이 된다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateIngestUrl } from '../ingestUrl'

test('빈 값은 보내기 전에 막는다', () => {
  assert.deepEqual(validateIngestUrl(''), { ok: false, message: '링크를 붙여넣어 주세요' })
  assert.equal(validateIngestUrl('   ').ok, false)
})

test('정상 링크는 그대로 통과한다', () => {
  assert.deepEqual(validateIngestUrl('https://www.instagram.com/reel/DP3x/'), {
    ok: true,
    url: 'https://www.instagram.com/reel/DP3x/',
  })
})

test('스킴이 빠진 붙여넣기는 https 로 보정한다 — 주소창 복사에서 흔하다', () => {
  const r = validateIngestUrl('www.youtube.com/shorts/abc')
  assert.equal(r.ok, true)
  assert.equal(r.ok && r.url, 'https://www.youtube.com/shorts/abc')
})

test('설명이 앞에 붙은 공유 문자열에서 링크만 골라낸다', () => {
  const r = validateIngestUrl('돼지고기 김치찌개 레시피 https://youtu.be/abc123 재밌음')
  assert.equal(r.ok && r.url, 'https://youtu.be/abc123')
})

test('http(s) 가 아닌 스킴은 다른 안내를 준다', () => {
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x']) {
    assert.deepEqual(
      validateIngestUrl(bad),
      { ok: false, message: 'http(s) 링크만 분석할 수 있습니다' },
      bad,
    )
  }
})

test('점 없는 호스트(내부망·localhost)는 거른다', () => {
  assert.equal(validateIngestUrl('http://localhost:3009/admin').ok, false)
  assert.equal(validateIngestUrl('http://intranet/secret').ok, false)
})

test('링크가 아닌 문장은 형식 안내를 준다', () => {
  const r = validateIngestUrl('김치찌개 만드는 법')
  assert.equal(r.ok, false)
  assert.equal(r.ok === false && r.message.includes('공유하기'), true)
})
