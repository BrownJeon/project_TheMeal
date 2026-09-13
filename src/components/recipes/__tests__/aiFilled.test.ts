/**
 * `AI가 채운 값` 배지 판단 회귀 테스트 — 설계안 §7-1(4).
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 화면은 **서버가 준 목록만** 본다 — 목록에서 빠지면 배지도 사라진다
 *  ② 목록이 아예 안 와도(배포 중 옛 응답) 화면이 죽지 않는다
 *  ③ 모르는 필드 이름이 와도 **조용히 빼지 않는다** — 배지 개수와 안 맞게 된다
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CLASSIFY_FIELDS,
  NUTRITION_FIELDS,
  aiFilledLabels,
  aiFilledOf,
  anyAiFilled,
  classifyAiSet,
  isAiFilled,
} from '../aiFilled'

test('목록에 든 필드만 AI 값이다', () => {
  const filled = ['cuisine', 'calories']
  assert.equal(isAiFilled(filled, 'cuisine'), true)
  assert.equal(isAiFilled(filled, 'difficulty'), false)
})

test('사용자가 고쳐 목록에서 빠지면 배지도 사라진다 — 화면이 지우지 않는다', () => {
  assert.equal(anyAiFilled(['cuisine'], CLASSIFY_FIELDS), true)
  assert.equal(anyAiFilled([], CLASSIFY_FIELDS), false)
})

test('영양 배지는 칼로리·탄단지 중 하나라도 남아 있으면 붙는다', () => {
  assert.equal(anyAiFilled(['fatG'], NUTRITION_FIELDS), true)
  assert.equal(anyAiFilled(['steps'], NUTRITION_FIELDS), false)
})

test('분류 집합에는 분류 네 필드만 들어간다', () => {
  const set = classifyAiSet(['cuisine', 'steps', 'cookTimeMin'])
  assert.deepEqual([...set].sort(), ['cookTimeMin', 'cuisine'])
})

test('목록이 없거나 배열이 아니어도 죽지 않는다', () => {
  assert.deepEqual([...aiFilledOf(undefined)], [])
  assert.deepEqual([...aiFilledOf(null)], [])
  assert.equal(anyAiFilled(undefined, CLASSIFY_FIELDS), false)
  assert.deepEqual(aiFilledLabels(null), [])
})

test('모르는 필드 이름은 그 이름 그대로 보여 준다', () => {
  assert.deepEqual(aiFilledLabels(['cuisine', 'calories', 'someNewField']), [
    '나라',
    '칼로리',
    'someNewField',
  ])
})
