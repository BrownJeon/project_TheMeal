/**
 * 요리 이름 한국어 검사 회귀 테스트 (Phase 5).
 *
 * 실행:
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/ai/prompts/__tests__/koreanName.test.ts
 *
 * ── 왜 고정하나 ─────────────────────────────────────────────────────────────
 * 프롬프트가 *"모든 텍스트는 한국어로 쓴다"* 고 못박아도 모델이 어긴다. 식단 계획표를 실제로
 * 받아 보니 아침이 `燕麦粥` 로 왔다(2026-09-13). 스키마상 완벽하게 유효한 문자열이라 ajv 는
 * 통과시키므로, 이 검사가 없으면 **사용자가 읽을 수 없는 이름이 그대로 저장**된다.
 *
 * 동시에 **가짜 위반을 만들지 않는 것**도 이 테스트의 목적이다. 재시도는 1회뿐이라
 * `BLT 샌드위치` 같은 정상 이름에 그 한 번을 써 버리면 진짜 위반을 고칠 기회가 사라진다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkKoreanNames, hasHangul } from '../koreanName'

test('한글이 있으면 통과 — 외래어·병기·영문 약어가 섞여도 정상 이름이다', () => {
  for (const name of ['김치찌개', '그릭 요거트', '치킨 파스타', 'BLT 샌드위치', '쌀국수(Pho)', '계란말이']) {
    assert.equal(hasHangul(name), true, name)
    assert.deepEqual(checkKoreanNames([{ where: '/x', name }]), [], name)
  }
})

test('한글이 하나도 없으면 거절 — 실제로 받은 중국어 이름이 기준 사례다', () => {
  for (const name of ['燕麦粥', 'Oatmeal', 'Chicken Salad', '味噌汁']) {
    assert.equal(hasHangul(name), false, name)
    const v = checkKoreanNames([{ where: '/days/0/cells/0/name', name }])
    assert.equal(v.length, 1, name)
    // 위치를 알려 주지 않으면 모델이 엉뚱한 곳을 고친다.
    assert.match(v[0], /^\/days\/0\/cells\/0\/name:/)
    assert.ok(v[0].includes(name))
  }
})

test('빈 값·문자열 아닌 값은 이 검사의 몫이 아니다 — 스키마가 이미 막는다', () => {
  assert.deepEqual(checkKoreanNames([{ where: '/x', name: '' }]), [])
  assert.deepEqual(checkKoreanNames([{ where: '/x', name: '   ' }]), [])
  assert.deepEqual(checkKoreanNames([{ where: '/x', name: null }]), [])
  assert.deepEqual(checkKoreanNames([{ where: '/x', name: 42 }]), [])
})

test('여러 건이면 위반도 여러 건 — 한 번에 다 알려 줘야 재시도가 한 번으로 끝난다', () => {
  const v = checkKoreanNames([
    { where: '/dishes/0/name', name: '김치찌개' },
    { where: '/dishes/1/name', name: 'Oatmeal' },
    { where: '/dishes/2/name', name: '燕麦粥' },
  ])
  assert.equal(v.length, 2)
  assert.match(v[0], /^\/dishes\/1\/name:/)
  assert.match(v[1], /^\/dishes\/2\/name:/)
})
