/**
 * 탄단지 목표 대비 막대의 **표시 규칙** 회귀 테스트 — task-017(시안 A).
 *
 * 고정하는 계약:
 * 1. 승인된 목업(https://claude.ai/artifact/97GPB4gwTk8ZM3rS6t1RxK)의 예시 수치가 그대로
 *    나온다 — 1,630kcal 목표에 탄236·단34·지63 을 넣으면 `적정`/`▼ 21g 부족`/`▲ 15g 초과`.
 * 2. 채움은 **1 로 캡**한다. 초과분이 막대 밖으로 새면 130% 와 300% 가 같아 보이는 게
 *    아니라 레이아웃이 깨진다(`CalorieRing` 과 같은 관례).
 * 3. 델타 숫자는 **화면에 찍히는 반올림 값**과 일치한다 — `236 / 245g` 옆에 `▼ 9.4g` 금지.
 * 4. 목표를 모르면 판정도 델타도 만들지 않는다(`hasTarget=false`).
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { macroTargetRows, hasAnyTarget, MACRO_ROWS } from '@/components/nutrition/macroTargetView'
import { macroGramTargets } from '@/lib/nutrition/target'

const TARGET = macroGramTargets(1630) // 탄 245 · 단 55 · 지 48
const EATEN = { carbG: 236, proteinG: 34, fatG: 63 }

const byKey = (rows: ReturnType<typeof macroTargetRows>) =>
  Object.fromEntries(rows.map((r) => [r.key, r])) as Record<
    'carb' | 'protein' | 'fat',
    (typeof rows)[number]
  >

test('목업 예시 수치 — 탄=적정 / 단=▼21g 부족 / 지=▲15g 초과', () => {
  const rows = byKey(macroTargetRows(TARGET, EATEN))

  assert.deepEqual([TARGET.carbTargetG, TARGET.proteinTargetG, TARGET.fatTargetG], [245, 55, 48])

  assert.equal(rows.carb.verdict, 'OK')
  assert.equal(rows.carb.delta, '● 적정')
  assert.equal(rows.carb.over, false)

  assert.equal(rows.protein.verdict, 'LOW')
  assert.equal(rows.protein.delta, '▼ 21g 부족')
  assert.equal(rows.protein.over, false)

  assert.equal(rows.fat.verdict, 'HIGH')
  assert.equal(rows.fat.delta, '▲ 15g 초과')
  assert.equal(rows.fat.over, true)
})

test('압축형 기호 — 부족·초과에만 붙고 적정에는 안 붙는다', () => {
  // 색만으로는 초과를 알 수 없다(초과색 --warn 과 탄수화물색 --carb 이 눈으로 같은 호박색).
  // 압축형은 델타 문구가 들어갈 폭이 없으므로 **기호 한 글자**가 유일한 시각 신호다.
  const rows = byKey(macroTargetRows(TARGET, EATEN))
  assert.equal(rows.carb.symbol, '') // 적정 — 세 줄 다 기호가 달리면 볼 줄이 묻힌다
  assert.equal(rows.protein.symbol, '▼')
  assert.equal(rows.fat.symbol, '▲')

  // 목표를 모르면 판정 자체가 없으므로 기호도 없다
  for (const row of macroTargetRows(macroGramTargets(0), EATEN)) assert.equal(row.symbol, '')
  // 목표만 모드(프로필)에도 없다 — 비교할 실제가 없다
  for (const row of macroTargetRows(TARGET)) assert.equal(row.symbol, '')
})

test('기호는 전체형 델타 문구와 같은 글자를 쓴다 — 두 화면이 갈라지지 않는다', () => {
  for (const row of macroTargetRows(TARGET, EATEN)) {
    if (row.symbol === '') continue
    assert.ok(row.delta.startsWith(row.symbol), `${row.key}: "${row.delta}" 가 ${row.symbol} 로 시작해야 한다`)
  }
})

test('채움 비율은 1 로 캡한다 — 초과해도 막대 밖으로 새지 않는다', () => {
  const rows = byKey(macroTargetRows(TARGET, EATEN))
  assert.equal(Math.round(rows.carb.fill * 100), 96) // 236/245
  assert.equal(Math.round(rows.protein.fill * 100), 62) // 34/55
  assert.equal(rows.fat.fill, 1) // 63/48 = 131% → 캡
  for (const row of macroTargetRows(TARGET, { carbG: 9999, proteinG: 9999, fatG: 9999 })) {
    assert.equal(row.fill, 1)
  }
})

test('델타 숫자는 화면에 찍히는 반올림 값과 어긋나지 않는다', () => {
  // 목표 55g 에 34.4g — 화면에는 `34 / 55g` 가 찍히므로 델타도 21g 이어야 한다(20.6g 금지)
  const rows = byKey(macroTargetRows(TARGET, { carbG: 236, proteinG: 34.4, fatG: 63.49 }))
  assert.equal(rows.protein.actualG, 34)
  assert.equal(rows.protein.delta, '▼ 21g 부족')
  assert.equal(rows.fat.actualG, 63)
  assert.equal(rows.fat.delta, '▲ 15g 초과')
})

test('목표만 모드(프로필) — 실제가 없으면 채우지도 판정하지도 않는다', () => {
  const rows = macroTargetRows(TARGET)
  for (const row of rows) {
    assert.equal(row.actualG, null)
    assert.equal(row.fill, 0)
    assert.equal(row.delta, '')
    assert.equal(row.over, false)
  }
  assert.equal(rows[0].ariaLabel, '탄수화물 목표 245그램')
  // null 을 넘겨도 같다 — 호출부가 `actual ?? null` 로 넘기는 경우가 있다
  assert.deepEqual(macroTargetRows(TARGET, null), rows)
})

test('권장 칼로리를 모르면 판정을 지어내지 않는다', () => {
  const none = macroGramTargets(0)
  assert.equal(hasAnyTarget(none), false)
  assert.equal(hasAnyTarget(TARGET), true)

  for (const row of macroTargetRows(none, EATEN)) {
    assert.equal(row.hasTarget, false)
    assert.equal(row.verdict, 'OK')
    assert.equal(row.delta, '')
    assert.equal(row.fill, 0)
    assert.ok(row.ariaLabel.includes('아직 알 수 없음'))
  }
})

test('행 순서·라벨은 탄→단→지 고정이다', () => {
  assert.deepEqual(
    MACRO_ROWS.map((r) => [r.key, r.label, r.short]),
    [
      ['carb', '탄수화물', '탄'],
      ['protein', '단백질', '단'],
      ['fat', '지방', '지'],
    ],
  )
  assert.deepEqual(
    macroTargetRows(TARGET, EATEN).map((r) => r.key),
    ['carb', 'protein', 'fat'],
  )
})

test('aria-label 은 색·기호 없이도 부족·초과를 말한다', () => {
  const rows = byKey(macroTargetRows(TARGET, EATEN))
  assert.equal(rows.carb.ariaLabel, '탄수화물 236그램, 목표 245그램, 적정')
  assert.equal(rows.protein.ariaLabel, '단백질 34그램, 목표 55그램, 21그램 부족')
  assert.equal(rows.fat.ariaLabel, '지방 63그램, 목표 48그램, 15그램 초과')
})
