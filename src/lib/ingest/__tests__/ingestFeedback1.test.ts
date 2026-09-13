/**
 * 2026-09-12 실사용 피드백 1차(인제스트·AI) 회귀 테스트 — **DB·네트워크 없이 전부 돈다**.
 *
 * 실행:
 *   cd ~/.node-local/themeal && TSX_TSCONFIG_PATH=<tsconfig> \
 *     node --import tsx --test <NFS>/src/lib/ingest/__tests__/ingestFeedback1.test.ts
 *
 * `ingest.test.ts` 와 파일을 나눈 이유: 그쪽은 Phase 3 계약을 고정하는 문서이고, 이 파일은
 * **실사용에서 실제로 어긋났던 지점**을 못 박는다. 섞으면 "무엇이 왜 거기 있는지"가 흐려진다.
 *
 * 고정하는 것 — 전부 **깨져도 조용한** 종류다:
 *  1. 썸네일 우선순위(플랫폼 대표이미지 → AI 가 고른 프레임 → 30% 지점)
 *  2. 외부 이미지의 형식 판정은 **헤더가 아니라 매직 바이트**가 한다
 *  3. 본문 컨테이너 추출은 **결과를 나쁘게 만들 수 없다**(짧으면 문서 전체로 폴백)
 *  4. iframe 폴백은 **같은 호스트만** 따라간다
 *  5. 단위 enum 은 여전히 닫혀 있다(피드백 1-3 이 완화한 것은 '얼마나'이지 '어떤 낱말로'가 아니다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { chooseThumbFrame, FALLBACK_THUMB_RATIO } from '../frames'
import { mayBeImageContentType, sniffImageType } from '../remoteThumb'
import {
  MIN_ARTICLE_CHARS,
  extractArticleText,
  extractOgImage,
  findMainFrameUrl,
  htmlToText,
  pickMainContainer,
  stripInert,
} from '../webpage'
import { normalizeDraft } from '../analyze'
import { FRAME_INDEX_MAX, RECIPE_DRAFT_SCHEMA } from '@/lib/ai/prompts/recipeFromMedia'
import { validateOutput } from '@/lib/ai/schemaValidate'
import { UNITS } from '@/lib/recipes/taxonomy'

// ── 1. 썸네일 프레임 선택 (피드백 1-1) ──────────────────────────────────

const FRAMES = ['/t/frame-01.jpg', '/t/frame-02.jpg', '/t/frame-03.jpg', '/t/frame-04.jpg', '/t/frame-05.jpg']

test('썸네일: AI 가 고른 번호(1부터)를 그대로 쓴다', () => {
  assert.equal(chooseThumbFrame(FRAMES, 1), FRAMES[0])
  assert.equal(chooseThumbFrame(FRAMES, 5), FRAMES[4])
})

test('썸네일: 번호가 없거나 범위를 벗어나면 30% 지점으로 조용히 떨어진다(재시도 없음)', () => {
  const fallback = FRAMES[Math.floor(FRAMES.length * FALLBACK_THUMB_RATIO)]
  assert.equal(chooseThumbFrame(FRAMES, null), fallback)
  assert.equal(chooseThumbFrame(FRAMES, 0), fallback) // 0 은 1부터 세는 번호가 아니다
  assert.equal(chooseThumbFrame(FRAMES, 99), fallback)
  assert.equal(chooseThumbFrame(FRAMES, -3), fallback)
  assert.equal(chooseThumbFrame(FRAMES, 2.5), fallback) // 정수가 아니면 못 믿는다
})

test('썸네일: 프레임이 하나도 없으면 null 이다(빈 배열에 첨자를 찍지 않는다)', () => {
  assert.equal(chooseThumbFrame([], 1), null)
  assert.equal(chooseThumbFrame([], null), null)
})

// ── 2. 외부 이미지 판정 (피드백 1-1 · SSRF/형식) ────────────────────────

test('대표이미지: 형식은 Content-Type 이 아니라 매직 바이트가 정한다', () => {
  assert.equal(sniffImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg')
  assert.equal(sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png')
  assert.equal(sniffImageType(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), 'gif')
  assert.equal(
    sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])),
    'webp',
  )

  // `image/jpeg` 라고 말하면서 HTML 오류 페이지를 주는 CDN 이 있다 — 여기서 걸린다.
  assert.equal(sniffImageType(Uint8Array.from(Buffer.from('<!DOCTYPE html>'))), null)
  assert.equal(sniffImageType(Uint8Array.from([])), null)
  // RIFF 지만 WEBP 가 아닌 것(wav 등)은 이미지가 아니다.
  assert.equal(sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45])), null)
})

test('대표이미지: 헤더가 없거나 octet-stream 이면 바이트를 보고 판단한다', () => {
  assert.equal(mayBeImageContentType('image/jpeg'), true)
  assert.equal(mayBeImageContentType('image/webp; charset=binary'), true)
  assert.equal(mayBeImageContentType(null), true) // 안 알려주면 시도해 본다
  assert.equal(mayBeImageContentType('application/octet-stream'), true)
  // 분명히 이미지가 아닌 것은 바이트를 받기도 전에 끊는다.
  assert.equal(mayBeImageContentType('text/html; charset=utf-8'), false)
  assert.equal(mayBeImageContentType('application/json'), false)
})

// ── 3. 본문 컨테이너 추출 (피드백 1-9) ──────────────────────────────────

const LONG_BODY = '돼지고기 300g 과 김치 200g 을 볶는다. '.repeat(12)

test('본문: 중첩된 div 안의 본문을 끝까지 가져오고 바깥 광고·댓글은 버린다', () => {
  const html = `<body>
    <div class="ad-top">광고문구</div>
    <div class="entry-content"><div class="row"><p>${LONG_BODY}</p></div><div>마지막줄</div></div>
    <div class="comments">댓글영역</div>
  </body>`
  const text = extractArticleText(html)
  // 첫 `</div>` 에서 끊겼다면 '마지막줄' 이 사라진다 — 블로그 본문은 거의 항상 여러 겹이다.
  assert.ok(text.includes('마지막줄'), '중첩 div 를 끝까지 못 따라갔다')
  assert.ok(!text.includes('광고문구'))
  assert.ok(!text.includes('댓글영역'))
})

test('본문: 컨테이너 후보가 너무 짧으면 버리고 문서 전체로 떨어진다(결과를 나쁘게 만들 수 없다)', () => {
  const html = `<body><article>짧음</article><div><p>${LONG_BODY}</p></div></body>`
  const text = extractArticleText(html)
  assert.ok(text.length >= MIN_ARTICLE_CHARS)
  assert.ok(text.includes('돼지고기'))
})

test('본문: script 안의 가짜 태그가 컨테이너 셈을 망치지 않는다', () => {
  const html = `<body>
    <script>document.write('<div class="entry-content">가짜본문</div>')</script>
    <div class="entry-content"><p>${LONG_BODY}</p></div>
  </body>`
  const text = extractArticleText(html)
  assert.ok(!text.includes('가짜본문'))
  assert.ok(text.includes('돼지고기'))
  assert.ok(!stripInert(html).includes('document.write'))
})

test('본문: form 안에 있는 레시피는 지우지 않는다(지우면 본문째 사라진다)', () => {
  const html = `<body><nav>메뉴</nav><form id="search"><p>재료: 두부 1모, 간장 2큰술</p><p>1. 볶는다</p></form></body>`
  const text = htmlToText(html)
  assert.match(text, /두부 1모/)
  assert.match(text, /간장 2큰술/)
  assert.ok(!text.includes('메뉴'))
})

test('본문: UI 낱말은 줄 전체가 정확히 일치할 때만 지운다', () => {
  const text = htmlToText('<div><p>공유하기</p><p>공유하기 좋은 반찬</p><p>간장 2큰술</p><p>댓글</p></div>')
  const lines = text.split('\n')
  assert.ok(!lines.includes('공유하기'))
  assert.ok(!lines.includes('댓글'))
  // 부분 일치로 지우면 본문이 날아간다 — 여기가 그 경계다.
  assert.ok(lines.includes('공유하기 좋은 반찬'))
  assert.ok(lines.includes('간장 2큰술'))
})

test('본문: 스크립트가 흘린 JSON 줄은 버린다', () => {
  const text = htmlToText(`<div><p>${LONG_BODY}</p><p>[{"title":"x","logNo":123}]</p></div>`)
  assert.ok(!text.includes('logNo'))
  assert.ok(text.includes('돼지고기'))
})

test('본문: 컨테이너가 없으면 받은 문서를 그대로 돌려준다(엉뚱하게 좁히지 않는다)', () => {
  const html = `<body><p>${LONG_BODY}</p></body>`
  assert.ok(pickMainContainer(html).includes('돼지고기'))
})

// ── 4. iframe 본문 폴백 (피드백 1-9 · 네이버 블로그) ────────────────────

test('iframe: 같은 호스트의 본문 프레임만 따라간다', () => {
  const base = new URL('https://blog.naver.com/someone/12345')
  // 네이버 실측 구조 — 바깥 문서는 2.8KB 프레임셋뿐이다.
  const naver = `<body><iframe id="mainFrame" name="mainFrame"
      src="/PostView.naver?blogId=someone&logNo=12345" scrolling="auto"></iframe></body>`
  assert.equal(
    String(findMainFrameUrl(naver, base)),
    'https://blog.naver.com/PostView.naver?blogId=someone&logNo=12345',
  )
})

test('iframe: 다른 도메인(광고)은 따라가지 않는다 — SSRF 표면을 늘리지 않는다', () => {
  const base = new URL('https://blog.example.com/post/1')
  assert.equal(findMainFrameUrl('<iframe src="https://ads.evil.test/banner"></iframe>', base), null)
  assert.equal(findMainFrameUrl('<iframe src="https://192.168.219.154/"></iframe>', base), null)
  assert.equal(findMainFrameUrl('<iframe src="javascript:alert(1)"></iframe>', base), null)
  assert.equal(findMainFrameUrl('<iframe></iframe>', base), null)
  // 자기 자신을 다시 부르면 무한이다.
  assert.equal(findMainFrameUrl('<iframe src="/post/1"></iframe>', base), null)
})

test('iframe: 이름이 본문이라고 말하는 프레임을 먼저 고른다', () => {
  const base = new URL('https://blog.naver.com/someone/12345')
  const html = `<iframe src="/ad/top"></iframe><iframe id="mainFrame" src="/PostView.naver?a=1"></iframe>`
  assert.equal(String(findMainFrameUrl(html, base)), 'https://blog.naver.com/PostView.naver?a=1')
})

test('og:image: 상대 경로도 최종 주소 기준으로 절대화한다', () => {
  const base = new URL('https://blog.example.com/post/1')
  assert.equal(
    extractOgImage('<meta property="og:image" content="/img/a.jpg">', base),
    'https://blog.example.com/img/a.jpg',
  )
  assert.equal(extractOgImage('<meta name="twitter:image" content="https://cdn.test/b.png">', base), 'https://cdn.test/b.png')
  assert.equal(extractOgImage('<meta property="og:title" content="x">', base), null)
  // 스킴이 http(s) 가 아니면 쓰지 않는다.
  assert.equal(extractOgImage('<meta property="og:image" content="data:image/png;base64,AAAA">', base), null)
})

// ── 5. 스키마·정규화 (피드백 1-1 · 1-3) ─────────────────────────────────

const DRAFT_BASE = {
  title: '김치볶음밥',
  summary: null,
  cuisine: '한식',
  method: null,
  cookTimeMin: 10,
  difficulty: 'EASY',
  servings: 1,
  ingredients: [{ name: '김치', amount: 100, unit: 'g', note: null }],
  steps: [{ order: 1, text: '볶는다', durationMin: null, atSec: null }],
  nutritionPerServing: null,
  nutritionConfidence: null,
  tags: [],
  finishedDishFrame: 9,
}

test('스키마: finishedDishFrame 은 필수이고 1~이미지 수 사이여야 한다', () => {
  assert.deepEqual(validateOutput(DRAFT_BASE, RECIPE_DRAFT_SCHEMA), { ok: true })
  assert.deepEqual(validateOutput({ ...DRAFT_BASE, finishedDishFrame: null }, RECIPE_DRAFT_SCHEMA), { ok: true })

  // 키를 빼먹는 것은 "모름"이 아니다 — 모르면 null 이다(이 스키마의 규칙).
  const { finishedDishFrame: _omit, ...without } = DRAFT_BASE
  assert.equal(validateOutput(without, RECIPE_DRAFT_SCHEMA).ok, false)

  assert.equal(validateOutput({ ...DRAFT_BASE, finishedDishFrame: 0 }, RECIPE_DRAFT_SCHEMA).ok, false)
  assert.equal(validateOutput({ ...DRAFT_BASE, finishedDishFrame: FRAME_INDEX_MAX + 1 }, RECIPE_DRAFT_SCHEMA).ok, false)
  assert.equal(validateOutput({ ...DRAFT_BASE, finishedDishFrame: 1.5 }, RECIPE_DRAFT_SCHEMA).ok, false)
})

test('정규화: finishedDishFrame 의 0·음수는 "모름"이다(1부터 세는 번호다)', () => {
  assert.equal(normalizeDraft({ ...DRAFT_BASE, finishedDishFrame: 4 }).finishedDishFrame, 4)
  assert.equal(normalizeDraft({ ...DRAFT_BASE, finishedDishFrame: 0 }).finishedDishFrame, null)
  assert.equal(normalizeDraft({ ...DRAFT_BASE, finishedDishFrame: -1 }).finishedDishFrame, null)
  assert.equal(normalizeDraft({ ...DRAFT_BASE, finishedDishFrame: '3' }).finishedDishFrame, null)
  assert.equal(normalizeDraft({}).finishedDishFrame, null)
})

test('단위: 1-3 이 완화한 것은 "얼마나"이지 "어떤 낱말로"가 아니다 — enum 은 그대로 닫혀 있다', () => {
  // 프롬프트가 "어림값이라도 채워라"로 바뀌었어도, 목록 밖 단위가 저장되면 그 레시피만
  // 조용히 냉장고 대조에서 빠진다([[ingest-toolchain-budgets]] 규칙 1).
  const outside = { ...DRAFT_BASE, ingredients: [{ name: '간장', amount: 2, unit: '스푼', note: null }] }
  assert.equal(validateOutput(outside, RECIPE_DRAFT_SCHEMA).ok, false)
  for (const unit of UNITS) {
    const ok = { ...DRAFT_BASE, ingredients: [{ name: '간장', amount: 2, unit, note: '영상 기준 어림값' }] }
    assert.equal(validateOutput(ok, RECIPE_DRAFT_SCHEMA).ok, true, `${unit} 가 막혔다`)
  }
})
