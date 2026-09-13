/**
 * 일별 칼로리 막대 좌표계 — **순수 함수만** 둔다(가이드 §3, 데모 1214~1245행).
 *
 * 화면에서 빼 놓은 이유: 하루 폭·전체 폭·라벨 간격은 **눈으로 검증할 수 없는 종류**다.
 * 14일이 360px 에서 몇 px 넘치는지, 31일 라벨이 겹치는지는 실기기에서 보고도 놓친다.
 * 가이드 §3-3·§3-5 의 표를 그대로 테스트로 옮겨 고정한다(`__tests__/barLayout.test.ts`).
 *
 * 상수를 바꾸면 **그 표를 다시 재야 한다** — 특히 `L` 은 y축 라벨(`0`/`1k`/`2k`/`3k`)
 * 최대 폭에 맞춰 잡은 값이라 라벨 서식을 바꾸면(예: `1.5k`) 다시 재야 한다.
 */

/** 왼쪽 y축 라벨 여백. 11px 기준 `3k` 폭 13px + 여유 → 라벨 오른쪽 끝 x=24. */
export const L = 30
/** 오른쪽 여백 */
export const R = 8
/** 위 여백 — 최고 막대 위 값 라벨 자리 */
export const T = 14
/** 아래 x축 라벨 자리 */
export const B = 26
/** SVG 높이(고정) */
export const H = 190
/** 플롯 높이 = 150 */
export const PLOT_H = H - T - B
/** 기준선 y(0) = 164 */
export const BASE_Y = T + PLOT_H

/** 설계안 §7-6 이 정한 하루 폭. 이 범위를 벗어나면 "막대"로 읽히지 않는다. */
export const MIN_PER = 20
export const MAX_PER = 46

/** 막대는 열 안에서 좌우로 18% 씩 들여 쓴다(폭 64%). */
export const BAR_INSET = 0.18
export const BAR_RATIO = 0.64

/**
 * 가로 스크롤 힌트를 띄우는 여유분.
 *
 * 14일·360px 은 **4px 넘친다**(실측 cw 314, SVG 318). 그 4px 때문에 `← 옆으로 밀어서…`
 * 가 뜨면 사용자는 **없는 데이터를 찾아 민다**. 12px 미만의 넘침은 없는 것으로 본다.
 */
export const HINT_SLACK = 12

/** 눈금은 1,000 단위 넷뿐이다. 라벨 폭이 `L` 을 정했으므로 여기를 늘리면 §3-1 을 다시 재라. */
export const GRID_VALUES: readonly number[] = [0, 1000, 2000, 3000]

function dayCount(n: number): number {
  return Math.max(1, Math.trunc(n))
}

/**
 * 하루 폭 = `clamp(20, 46, floor((cw - L - R) / n))`.
 *
 * `cw` 는 **실측한 스크롤 컨테이너 폭**이다(계산으로 넣지 마라 — 카드 패딩·스크롤바
 * 유무가 폭을 바꾼다). 46 상한이 실제로 일하는 구간은 `이번 주`(7일)뿐이고, 상한이
 * 없으면 주간 막대가 47px 로 뚱뚱해진다.
 */
export function dayWidth(containerWidth: number, n: number): number {
  const raw = Math.floor((containerWidth - L - R) / dayCount(n))
  return Math.min(MAX_PER, Math.max(MIN_PER, raw))
}

/** 막대가 실제로 차지하는 폭(여백 포함). 컨테이너보다 좁을 수 있다. */
export function contentWidth(per: number, n: number): number {
  return L + R + per * Math.max(0, Math.trunc(n))
}

/** SVG 폭 — 내용이 좁으면 컨테이너를 채운다(눈금선이 중간에서 끊기지 않게). */
export function chartWidth(containerWidth: number, per: number, n: number): number {
  return Math.max(containerWidth, contentWidth(per, n))
}

/** 가로 스크롤 힌트를 띄울 만큼 넘쳤는가. */
export function isOverflowing(width: number, containerWidth: number): boolean {
  return width > containerWidth + HINT_SLACK
}

/** x축 라벨 간격(데모 1240행). */
export function labelEvery(n: number): number {
  if (n <= 10) return 1
  if (n <= 20) return 3
  return Math.ceil(n / 9)
}

/**
 * 이 칸에 날짜 라벨을 찍는가.
 *
 * **마지막 날은 무조건** 찍고, 마지막에서 **두 칸 안쪽**인 정기 라벨은 버린다.
 * 안 버리면 `9/9` 와 `9/10` 이 한 칸(20px) 간격으로 붙어 `9/99/10` 으로 읽힌다.
 * (그래서 `이번 주`(7일)에서도 끝에서 두 번째 칸에는 라벨이 없다 — 데모와 같다.)
 */
export function showsLabel(i: number, n: number, every: number = labelEvery(n)): boolean {
  if (i === n - 1) return true
  return i % every === 0 && n - 1 - i >= 2
}

/** 라벨이 찍히는 칸 번호 — 테스트와 겹침 검산용. */
export function labelIndexes(n: number): number[] {
  const every = labelEvery(n)
  const out: number[] = []
  for (let i = 0; i < n; i += 1) if (showsLabel(i, n, every)) out.push(i)
  return out
}

/** 라벨 사이 최소 간격(px). 24px(`9/13` @11px)보다 좁으면 겹친다. */
export function minLabelGap(n: number, per: number): number {
  const idx = labelIndexes(n)
  if (idx.length < 2) return Number.POSITIVE_INFINITY
  let gap = Number.POSITIVE_INFINITY
  for (let k = 1; k < idx.length; k += 1) gap = Math.min(gap, (idx[k] - idx[k - 1]) * per)
  return gap
}

/**
 * y축 상단값 — 권장선이 **항상 보이도록** 권장의 1.35배를 바닥으로 깐다.
 *
 * `target === null`(프로필 미완성)이면 그 항은 빠진다 — **숫자를 지어내지 않는다.**
 * 마지막 `1` 은 0 나눗셈 방지용이다.
 */
export function axisMax(target: number | null, calories: readonly number[]): number {
  const byTarget = target !== null && target > 0 ? target * 1.35 : 0
  return Math.max(byTarget, ...calories, 1)
}

export function gridLines(max: number): number[] {
  return GRID_VALUES.filter((v) => v < max)
}

export function gridLabel(value: number): string {
  return value === 0 ? '0' : `${value / 1000}k`
}

export function yOf(value: number, max: number): number {
  return T + PLOT_H * (1 - value / max)
}

/** 막대 사각형. */
export function barGeometry(i: number, per: number): { x: number; width: number } {
  return { x: L + i * per + per * BAR_INSET, width: per * BAR_RATIO }
}

/**
 * 터치 타겟 — **열 전체**(폭 `per` × 높이 150)다.
 *
 * 하루 폭이 20px 까지 줄 수 있어 44px 폭을 만들 방법이 없다(설계안이 20~46px 로 고정).
 * 대신 높이를 다 써서 면적을 44×44 의 1.5배 이상 확보한다 — **알려진 예외**(가이드 §16).
 */
export function columnGeometry(i: number, per: number): { x: number; width: number } {
  return { x: L + i * per, width: per }
}
