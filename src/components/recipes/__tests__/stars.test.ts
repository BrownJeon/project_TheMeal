/**
 * 별 모양 **좌우 대칭** 회귀 테스트.
 *
 * 실행:
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --import tsx --test src/components/recipes/__tests__/stars.test.ts
 *
 * ── 왜 고정하나 (2026-09-13 실기기 보고) ────────────────────────────────────
 * *"0.5점인데 별이 반이 넘도록 칠해진다."*
 *
 * 반쪽 별은 **폭 50% 에서 자르는** 방식이라, 별이 자기 상자 안에서 좌우 대칭이 아니면
 * 절반이 절반이 아니게 된다. 예전에는 텍스트 `★` 를 썼는데 글꼴마다 잉크 위치가 달라
 * 이 전제가 깨졌고(이 앱엔 웹폰트가 없어 **기기 글꼴**이 그린다), 그래서 직접 그리는
 * 경로로 바꿨다.
 *
 * 이 테스트는 그 **전제 하나**를 지킨다 — 경로를 손보다가 대칭이 깨지면 증상은 똑같이
 * 돌아오고, 눈으로는 몇 px 차이를 알아채기 어렵다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { STAR_PATH } from '../Stars'

/** `M`/`L` 뒤의 첫 숫자(= x 좌표)만 뽑는다. */
function xs(d: string): number[] {
  return [...d.matchAll(/[ML]\s*([\d.]+)/g)].map((m) => Number(m[1]))
}

test('별 경로는 viewBox 중앙(x=12)에 대해 좌우 대칭이다', () => {
  const points = xs(STAR_PATH)
  assert.ok(points.length >= 10, '꼭짓점 10개를 찾지 못했다 — 경로 형식이 바뀌었나')

  // 각 점의 거울상(24 - x)이 다시 점 집합 안에 있어야 한다.
  const sorted = [...points].map((x) => Number(x.toFixed(2))).sort((a, b) => a - b)
  const mirrored = points.map((x) => Number((24 - x).toFixed(2))).sort((a, b) => a - b)
  assert.deepEqual(sorted, mirrored, 'x=12 대칭이 아니다 — 반쪽 별이 절반에서 안 잘린다')
})

test('별이 viewBox 안에 들어오고 중앙이 정확히 12 다', () => {
  const points = xs(STAR_PATH)
  const min = Math.min(...points)
  const max = Math.max(...points)
  assert.ok(min >= 0 && max <= 24, `viewBox(0~24)를 벗어난다: ${min}~${max}`)
  assert.equal(Number(((min + max) / 2).toFixed(2)), 12)
})
