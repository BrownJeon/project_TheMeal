/**
 * 폼 입력칸의 **문자열 ↔ 숫자** 변환.
 *
 * 등록 시트·분류 블록·바코드 카드·상세 인라인 수정이 같은 규칙을 써야 한다.
 * 각자 `parseInt` 를 적으면 어떤 칸은 `0` 을 허용하고 어떤 칸은 안 하는 식으로 갈라진다.
 *
 * **숫자 입력칸의 상태는 항상 문자열로 들고 있는다.** 숫자로 바꿔 되돌려 넣으면
 * 입력 중간 상태(`''`·`'0'`·`'05'`)가 사라져 커서가 튀고 지우기가 안 된다.
 */

/** 빈 값·음수·NaN 은 전부 `null`. 0 은 유효한 값이다(칼로리 0kcal 음료). */
export function toNum(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export function fromNum(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : String(n)
}

/**
 * 추천 조건에 걸리려면 **0보다 커야** 하는 값(조리 시간·칼로리)용.
 * `toNum` 이 0 을 통과시키므로 "0분 요리"가 저장되는 것을 여기서 막는다.
 */
export function toPositive(v: string): number | null {
  const n = toNum(v)
  return n !== null && n > 0 ? n : null
}
