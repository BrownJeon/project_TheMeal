/**
 * S5 공유 카드의 순수 계산 회귀 테스트 (가이드 §11-1).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① **글자 수로 분기한다** — 재서(`ResizeObserver`) 줄이면 미리보기와 저장본이 한 프레임
 *     어긋나고, 그 순간을 사용자는 "저장하니 달라졌다"로 본다
 *  ② 재료는 `…` 가 아니라 **`외 N개`** 로 끝난다 — `…` 는 사고처럼 읽히고 `외 6개` 는 정보다
 *  ③ 파일명은 **40자**를 넘지 않는다. 200자 제목이 그대로 파일명이 되면 안드로이드 다운로드가
 *     실패한다(가이드 §6-6)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cardAriaLabel,
  defaultCaption,
  fileNameOf,
  ingredientLine,
  ingredientText,
  metaCells,
  TITLE_UNITS_3LINE,
  titleLayout,
  widthUnits,
} from '../shareCardView'
import { SHARE_CAPTION_MAX } from '@/types/api'

const ING = (name: string, amount: number | null = null, unit: string | null = null) => ({
  name,
  amount,
  unit,
})

// ── widthUnits ──────────────────────────────────────────────────────────

test('widthUnits — 한글 1, 그 외 0.5 (가이드 §2-4 의 실측 감각과 같은 값)', () => {
  assert.equal(widthUnits('돼지고기 300g'), 6.5)
  assert.equal(widthUnits(''), 0)
  assert.equal(widthUnits('가'), 1)
  assert.equal(widthUnits('ab'), 1)
  // 영문 제목이 한글 기준으로 잘리면 안 된다 — 20글자짜리 영문은 10 units 다
  assert.equal(widthUnits('Creamy Garlic Pasta'), 9.5)
  // 한자·가나도 1em
  assert.equal(widthUnits('麻婆豆腐'), 4)
  assert.equal(widthUnits('カレー'), 3)
})

// ── titleLayout ─────────────────────────────────────────────────────────

test('titleLayout — 22자까지는 84px 2줄', () => {
  assert.deepEqual(titleLayout('돼지고기 김치찌개'), {
    fontSize: 84,
    lines: 2,
    clamped: false,
    text: '돼지고기 김치찌개',
  })
  assert.deepEqual(titleLayout('가'.repeat(22)), {
    fontSize: 84,
    lines: 2,
    clamped: false,
    text: '가'.repeat(22),
  })
})

test('titleLayout — 23자부터 68px 3줄, 42자를 넘으면 말줄임', () => {
  assert.deepEqual(titleLayout('가'.repeat(23)), {
    fontSize: 68,
    lines: 3,
    clamped: false,
    text: '가'.repeat(23),
  })
  assert.deepEqual(titleLayout('가'.repeat(42)), {
    fontSize: 68,
    lines: 3,
    clamped: false,
    text: '가'.repeat(42),
  })
  // 43자부터는 **실제로 잘리고 `…` 가 붙는다**(예전에는 CSS 말줄임에만 기댔다).
  const over = titleLayout('가'.repeat(43))
  assert.equal(over.fontSize, 68)
  assert.equal(over.lines, 3)
  assert.equal(over.clamped, true)
  assert.ok(over.text.endsWith('…'))
  // 띄어쓰기 없는 200자 제목(2026-09-12 에 실제로 프레임을 뚫은 그 입력)
  assert.equal(titleLayout('가'.repeat(200)).clamped, true)
})

test('titleLayout — 영문 제목은 같은 글자 수라도 큰 글씨가 유지된다', () => {
  // 44글자지만 22 units 라 2줄에 들어간다
  assert.equal(titleLayout('a'.repeat(44)).fontSize, 84)
  assert.equal(titleLayout('a'.repeat(46)).fontSize, 68)
})

// ── ingredientText / ingredientLine ─────────────────────────────────────

test('ingredientText — 수량이 없으면 이름만', () => {
  assert.equal(ingredientText(ING('돼지고기', 300, 'g')), '돼지고기 300g')
  assert.equal(ingredientText(ING('소금')), '소금')
  assert.equal(ingredientText(ING('대파', 1, '대')), '대파 1대')
  // 1.0 은 1 로, 0.25 는 그대로
  assert.equal(ingredientText(ING('두부', 1.0, '모')), '두부 1모')
  assert.equal(ingredientText(ING('설탕', 0.25, '컵')), '설탕 0.25컵')
  // 단위만 있고 수량이 없는 경우도 깨지지 않는다
  assert.equal(ingredientText(ING('간장', null, '약간')), '간장 약간')
})

test('ingredientLine — 재료가 적으면 전부 들어가고 `외 N개` 가 붙지 않는다', () => {
  const line = ingredientLine([
    ING('돼지고기', 300, 'g'),
    ING('신김치', 0.25, '포기'),
    ING('두부', 0.5, '모'),
  ])
  assert.equal(line, '돼지고기 300g · 신김치 0.25포기 · 두부 0.5모')
  assert.ok(!line.includes('외'))
})

test('ingredientLine — 재료가 없으면 빈 문자열(빈 줄을 남기지 않는다)', () => {
  assert.equal(ingredientLine([]), '')
})

test('ingredientLine — 20개면 예산 안에서 자르고 `외 N개` 로 끝난다', () => {
  const many = Array.from({ length: 20 }, (_, i) => ING(`재료${i + 1}`, i + 1, 'g'))
  const line = ingredientLine(many)

  assert.match(line, / 외 \d+개$/)
  // `…` 로 끝나면 "글자가 잘렸다"로 읽힌다 — 정보가 아니다
  assert.ok(!line.includes('…'))

  const body = line.slice(0, line.lastIndexOf(' 외 '))
  assert.ok(widthUnits(body) <= 74, `재료 본문이 예산을 넘었다: ${widthUnits(body)}`)

  // 남은 개수가 실제 개수와 맞아야 한다
  const shown = body.split(' · ').length
  assert.equal(line.slice(line.lastIndexOf(' 외 ')), ` 외 ${20 - shown}개`)
})

test('ingredientLine — 첫 재료 하나가 예산을 넘겨도 그 하나는 넣는다', () => {
  const huge = ING('가'.repeat(120), 1, 'g')
  const line = ingredientLine([huge, ING('소금')])
  // `외 1개` 만 남는 카드는 재료 정보가 0 이다 — 첫 재료는 살린다(CSS 3줄 클램프가 받는다)
  assert.ok(line.startsWith('가'.repeat(120)))
  assert.equal(line.slice(line.lastIndexOf(' 외 ')), ' 외 1개')
})

test('ingredientLine — 예산을 넘기기 직전까지 담는다(경계 한 칸)', () => {
  const items = [ING('가'.repeat(30)), ING('나'.repeat(30)), ING('다'.repeat(30))]
  // 30 + 1.5 + 30 = 61.5 ≤ 74, 여기에 30 을 더하면 93 > 74
  assert.equal(ingredientLine(items), `${'가'.repeat(30)} · ${'나'.repeat(30)} 외 1개`)
})

// ── metaCells ───────────────────────────────────────────────────────────

test('metaCells — 값이 없는 칸은 통째로 뺀다(카드에 `—` 를 찍지 않는다)', () => {
  assert.deepEqual(metaCells({ calories: 640, cookTimeMin: 25, servings: 2 }), [
    { key: 'kcal', value: '640', unit: 'kcal' },
    { key: 'time', value: '25', unit: '분' },
    { key: 'servings', value: '2', unit: '인분' },
  ])
  assert.deepEqual(metaCells({ calories: null, cookTimeMin: null, servings: 1 }), [
    { key: 'servings', value: '1', unit: '인분' },
  ])
  // 1,280 처럼 천 단위 구분도 상세화면과 같은 표기를 쓴다
  assert.equal(metaCells({ calories: 1280, cookTimeMin: null, servings: 1 })[0].value, '1,280')
})

// ── defaultCaption ──────────────────────────────────────────────────────

test('defaultCaption — 네 끼니 모두 조사 `은` 으로 이어진다', () => {
  assert.equal(defaultCaption('김치찌개', 8), '오늘 아침은 김치찌개 🍲 #집밥 #themeal')
  assert.equal(defaultCaption('김치찌개', 12), '오늘 점심은 김치찌개 🍲 #집밥 #themeal')
  assert.equal(defaultCaption('김치찌개', 19), '오늘 저녁은 김치찌개 🍲 #집밥 #themeal')
  assert.equal(defaultCaption('김치찌개', 23), '오늘 간식은 김치찌개 🍲 #집밥 #themeal')
})

test('defaultCaption — 200자 제목이어도 상한 안에 들어가고 해시태그가 살아남는다', () => {
  // 상한을 넘으면 서버 `parseCaption` 이 400 이다 — 공유는 됐는데 기록만 조용히 실패한다
  const caption = defaultCaption('가'.repeat(200), 19)
  assert.ok([...caption].length <= SHARE_CAPTION_MAX, `캡션이 상한을 넘었다: ${caption.length}`)
  assert.ok(caption.endsWith('🍲 #집밥 #themeal'), '뒤를 자르면 해시태그가 사라진다')
  assert.ok(caption.includes('…'), '제목이 줄었다는 표시가 있어야 한다')
  // 짧은 제목은 손대지 않는다
  assert.equal(defaultCaption('김치찌개', 19), '오늘 저녁은 김치찌개 🍲 #집밥 #themeal')
})

// ── fileNameOf ──────────────────────────────────────────────────────────

test('fileNameOf — 공백·경로문자를 걷어내고 40자로 자른다', () => {
  assert.equal(
    fileNameOf('돼지고기 김치찌개', 'jpg', '2026-09-13'),
    'themeal-돼지고기김치찌개-20260913.jpg',
  )
  assert.equal(
    fileNameOf('a/b\\c:d*e?f"g<h>i|j', 'png', '2026-01-02'),
    'themeal-abcdefghij-20260102.png',
  )
})

test('fileNameOf — 200자 제목도 슬러그는 40자 이하', () => {
  const name = fileNameOf('가'.repeat(200), 'jpg', '2026-09-13')
  const slug = name.slice('themeal-'.length, name.lastIndexOf('-'))
  assert.equal([...slug].length, 40)
})

test('fileNameOf — 제목이 전부 걷어내지는 문자면 `recipe` 로 떨어진다', () => {
  assert.equal(fileNameOf('   ///   ', 'png', '2026-09-13'), 'themeal-recipe-20260913.png')
})

test('fileNameOf — 이모지가 반쪽만 남지 않는다', () => {
  const name = fileNameOf('🍲'.repeat(60), 'jpg', '2026-09-13')
  const slug = name.slice('themeal-'.length, name.lastIndexOf('-'))
  assert.equal([...slug].length, 40)
  // UTF-16 으로 잘랐다면 여기서 U+FFFD 나 홀로 남은 서러게이트가 나온다
  assert.equal(slug, '🍲'.repeat(40))
})

// ── cardAriaLabel ───────────────────────────────────────────────────────

test('cardAriaLabel — 칼로리가 없으면 kcal 를 말하지 않는다', () => {
  assert.equal(cardAriaLabel('김치찌개', 640), '공유 카드 미리보기 — 김치찌개, 640kcal')
  assert.equal(cardAriaLabel('김치찌개', null), '공유 카드 미리보기 — 김치찌개')
})

test('제목이 예산을 넘으면 **실제로 잘리고 `…` 가 붙는다**(REV 없이 실측으로 잡은 건)', () => {
  // 짧은 제목은 그대로.
  const short = titleLayout('김치찌개')
  assert.equal(short.clamped, false)
  assert.equal(short.text, '김치찌개')

  // 3줄 예산 안쪽도 그대로 — 자르지 않는다.
  const mid = titleLayout('가'.repeat(TITLE_UNITS_3LINE))
  assert.equal(mid.clamped, false)
  assert.equal(mid.text, '가'.repeat(TITLE_UNITS_3LINE))

  // 넘으면 잘라 내고 `…` 를 붙인다 — CSS 자동 말줄임은 `foreignObject` 에서 살아남지 않는다.
  const long = titleLayout('가'.repeat(200))
  assert.equal(long.clamped, true)
  assert.ok(long.text.endsWith('…'), '말줄임 문자가 실제로 들어가야 한다')
  assert.ok(long.text.length < 200)
  // 잘린 결과가 **예산을 넘지 않아야** `…` 가 화면에 보인다(넘치면 그것까지 잘린다).
  assert.ok(widthUnits(long.text) <= TITLE_UNITS_3LINE)
})

test('잘린 끝의 공백은 `…` 앞에서 지운다', () => {
  const t = titleLayout('가 '.repeat(80)).text
  assert.ok(t.endsWith('…'))
  assert.ok(!t.endsWith(' …'), '공백 뒤에 말줄임이 붙으면 지저분하다')
})
