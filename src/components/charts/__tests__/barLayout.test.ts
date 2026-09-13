/**
 * 일별 칼로리 막대 좌표계 회귀 테스트 — 가이드 §3-3 · §3-5 의 표를 **그대로** 옮겼다.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test <이 파일 경로>
 *
 * 고정하는 것:
 *  ① 하루 폭 `clamp(20,46,floor((cw-38)/n))` — 7일에서 상한 46 이 실제로 일한다
 *  ② 전체 폭 `max(cw, 38+per*n)` — 14일·360 은 **4px 넘친다**(힌트는 안 뜬다)
 *  ③ 라벨은 **마지막 날 항상** + 끝에서 두 칸 안쪽 정기 라벨 폐기 → 최악 간격 40px
 *  ④ 눈금·권장선 상단값은 권장의 1.35배를 바닥으로 깐다(권장선이 잘리지 않게)
 *  ⑤ 막대 x·폭은 열 안에서 18% 들여 64% — 열 전체가 터치 타겟
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BASE_Y,
  H,
  L,
  MAX_PER,
  MIN_PER,
  PLOT_H,
  R,
  T,
  axisMax,
  barGeometry,
  chartWidth,
  columnGeometry,
  contentWidth,
  dayWidth,
  gridLabel,
  gridLines,
  isOverflowing,
  labelEvery,
  labelIndexes,
  minLabelGap,
  showsLabel,
  yOf,
} from '../barLayout'

/**
 * 스크롤 컨테이너 실측 폭.
 *
 * 가이드 §3-2 는 `cw = 뷰포트 − 32(content px-4) − 12(차트 카드 px-1.5)` 로 368/346/316
 * 을 적었는데 **차트 카드의 테두리 1px×2 를 빼먹었다.** 헤드리스 크롬으로 실제 렌더해
 * 재니 366 / 344 / 314 다(2026-09-13). 폭을 2px 틀리면 14일·360 의 넘침이 2px 이 아니라
 * 4px 이 되고, `이번 주` 의 하루 폭도 한 칸씩 달라진다 — **실측값을 쓴다.**
 */
const CW = { w412: 366, w390: 344, w360: 314 } as const

test('좌표계 상수 — 플롯 150 · 기준선 164', () => {
  assert.equal(L, 30)
  assert.equal(R, 8)
  assert.equal(T, 14)
  assert.equal(H, 190)
  assert.equal(PLOT_H, 150)
  assert.equal(BASE_Y, 164)
})

test('§3-3 표 — 하루 폭(412/390/360, 실측 cw)', () => {
  // 이번 주(7일): 412 는 floor(328/7)=46 — 상한 46 이 실제로 일하는 유일한 구간이다.
  assert.equal(dayWidth(CW.w412, 7), 46)
  assert.equal(dayWidth(CW.w390, 7), 43)
  assert.equal(dayWidth(CW.w360, 7), 39)
  // 최근 14일(기본): 360 은 floor(276/14)=19 가 하한 20 으로 올라간다 → 4px 넘침의 원인
  assert.equal(dayWidth(CW.w412, 14), 23)
  assert.equal(dayWidth(CW.w390, 14), 21)
  assert.equal(dayWidth(CW.w360, 14), MIN_PER)
  // 30일 이상은 세 폭 모두 하한
  for (const n of [30, 31, 90, 180]) {
    for (const cw of [CW.w412, CW.w390, CW.w360]) assert.equal(dayWidth(cw, n), MIN_PER)
  }
  assert.equal(MAX_PER, 46)
})

test('§3-3 표 — 막대가 차지하는 폭(38 + per·n)', () => {
  assert.equal(contentWidth(dayWidth(CW.w412, 7), 7), 360)
  assert.equal(contentWidth(dayWidth(CW.w390, 7), 7), 339)
  assert.equal(contentWidth(dayWidth(CW.w360, 7), 7), 311)

  assert.equal(contentWidth(dayWidth(CW.w412, 14), 14), 360)
  assert.equal(contentWidth(dayWidth(CW.w390, 14), 14), 332)
  assert.equal(contentWidth(dayWidth(CW.w360, 14), 14), 318)

  assert.equal(contentWidth(MIN_PER, 30), 638)
  assert.equal(contentWidth(MIN_PER, 31), 658)
  assert.equal(contentWidth(MIN_PER, 90), 1838)
  assert.equal(contentWidth(MIN_PER, 180), 3638)
})

test('§3-3 — SVG 폭은 컨테이너보다 좁아지지 않는다(눈금선이 중간에서 끊기지 않게)', () => {
  // 7일·412: 내용 360 < 컨테이너 366 → 366 으로 채운다 (헤드리스 실측 366 ✓)
  assert.equal(chartWidth(CW.w412, dayWidth(CW.w412, 7), 7), 366)
  // 14일·360: 내용 318 > 314 → 318 (실측 scrollWidth 318 / clientWidth 314 ✓)
  assert.equal(chartWidth(CW.w360, dayWidth(CW.w360, 14), 14), 318)
  // 30일: 세 폭 모두 638 (실측 ✓) · 180일 3,638 (실측 ✓)
  assert.equal(chartWidth(CW.w412, MIN_PER, 30), 638)
  assert.equal(chartWidth(CW.w412, MIN_PER, 180), 3638)
})

test('가로 스크롤 힌트는 12px 넘게 넘칠 때만 — 2px 로 "옆으로 미세요"가 뜨면 안 된다', () => {
  assert.equal(isOverflowing(318, CW.w360), false) // 14일·360 = 4px(실측)
  assert.equal(isOverflowing(366, CW.w412), false) // 7일·412 = 0px
  assert.equal(isOverflowing(638, CW.w412), true) // 30일
  assert.equal(isOverflowing(3638, CW.w360), true) // 180일(상한)
  assert.equal(isOverflowing(CW.w360 + 12, CW.w360), false) // 경계는 포함하지 않는다
  assert.equal(isOverflowing(CW.w360 + 13, CW.w360), true)
})

test('§3-5 표 — 라벨 간격과 찍히는 칸', () => {
  assert.equal(labelEvery(7), 1)
  assert.equal(labelEvery(14), 3)
  assert.equal(labelEvery(30), 4)
  assert.equal(labelEvery(31), 4)
  assert.equal(labelEvery(90), 10)
  assert.equal(labelEvery(180), 20)

  // 14일: 0,3,6,9 + 마지막 13. **12 는 마지막에서 한 칸이라 버린다**
  assert.deepEqual(labelIndexes(14), [0, 3, 6, 9, 13])
  // 30일: 28 은 마지막에서 한 칸이라 버리고 29 를 찍는다
  assert.deepEqual(labelIndexes(30), [0, 4, 8, 12, 16, 20, 24, 29])
  // 31일: 28 은 `n-1-i=2` 라 **살아남는다** → 최악의 간격(2칸)
  assert.deepEqual(labelIndexes(31), [0, 4, 8, 12, 16, 20, 24, 28, 30])
  assert.deepEqual(labelIndexes(90), [0, 10, 20, 30, 40, 50, 60, 70, 80, 89])
  // 7일: every=1 이어도 끝에서 두 번째(5)는 규칙상 버려진다 — 데모와 같은 동작
  assert.deepEqual(labelIndexes(7), [0, 1, 2, 3, 4, 6])
})

test('§3-5 검산 — 가장 좁은 폭(360)에서도 라벨(≈24px)이 겹치지 않는다', () => {
  assert.equal(minLabelGap(31, MIN_PER), 40) // 최악의 경우: 28↔30 두 칸
  assert.equal(minLabelGap(14, dayWidth(CW.w412, 14)), 69) // 3칸 × 23px
  assert.equal(minLabelGap(30, MIN_PER), 80)
  assert.equal(minLabelGap(90, MIN_PER), 180)
  // `9/13` 라벨 폭 ≈ 24px(11px 고정). **폰트를 키우면 이 여유가 사라진다.**
  const LABEL_W = 24
  for (const n of [7, 14, 30, 31, 90, 180]) {
    const per = dayWidth(CW.w360, n)
    assert.ok(minLabelGap(n, per) >= LABEL_W, `${n}일·360px 간격 ${minLabelGap(n, per)}px`)
  }
})

test('마지막 날 라벨은 어떤 기간에서도 반드시 찍힌다', () => {
  for (const n of [1, 2, 7, 13, 14, 20, 21, 30, 31, 90, 180]) {
    assert.equal(showsLabel(n - 1, n), true, `${n}일의 마지막 칸`)
  }
})

test('§3-8 — 눈금 상단값은 권장의 1.35배를 바닥으로 깔고, target 이 없으면 데이터만 본다', () => {
  assert.equal(axisMax(1900, [1200, 800]), 2565)
  assert.equal(axisMax(1900, [3000]), 3000) // 데이터가 더 크면 데이터가 이긴다
  assert.equal(axisMax(null, [1200, 800]), 1200) // 권장 미설정 — 숫자를 지어내지 않는다
  assert.equal(axisMax(null, []), 1) // 0 나눗셈 방지
  assert.equal(axisMax(null, [0, 0, 0]), 1)
})

test('§3-8 — 눈금선은 상단값보다 작은 것만, 라벨은 0/1k/2k/3k', () => {
  assert.deepEqual(gridLines(2565), [0, 1000, 2000])
  assert.deepEqual(gridLines(3200), [0, 1000, 2000, 3000])
  assert.deepEqual(gridLines(1), [0])
  assert.equal(gridLabel(0), '0')
  assert.equal(gridLabel(1000), '1k')
  assert.equal(gridLabel(3000), '3k')
})

test('y 좌표 — 0 은 기준선, 상단값은 T', () => {
  assert.equal(yOf(0, 2565), BASE_Y)
  assert.equal(yOf(2565, 2565), T)
  assert.equal(yOf(1282.5, 2565), T + PLOT_H / 2)
})

test('막대는 열 안에 들어가고, 터치 타겟은 열 전체다', () => {
  const per = 20
  const bar = barGeometry(3, per)
  const col = columnGeometry(3, per)
  assert.equal(col.x, L + 60)
  assert.equal(col.width, per)
  assert.equal(bar.width, 12.8)
  assert.ok(bar.x >= col.x && bar.x + bar.width <= col.x + col.width, '막대가 열을 넘지 않는다')
  // 열 면적(20×150 = 3,000)이 44×44(1,936)의 1.5배 이상 — 폭 44px 을 못 만드는 대신의 보상
  assert.ok(per * PLOT_H >= 44 * 44 * 1.5)
  assert.equal(barGeometry(0, 46).width, 29.44)
})

test('하루 폭은 n=0 에서도 무너지지 않는다(빈 기간 방어)', () => {
  assert.equal(dayWidth(CW.w412, 0), MAX_PER)
  assert.equal(contentWidth(MAX_PER, 0), L + R)
  assert.equal(chartWidth(CW.w412, MAX_PER, 0), CW.w412)
})
