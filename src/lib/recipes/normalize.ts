/**
 * 재료명 정규화 — **재고 매칭 키**를 만든다(설계안 §7-3, `RecipeIngredient.normalizedName`).
 *
 * 사람은 같은 재료를 여러 이름으로 적는다: `다진 마늘` / `다진마늘`, `연어 (생물)` / `연어`.
 * 표시용 이름(`name`)은 사용자가 쓴 그대로 두고, **대조는 이 정규화 키로만** 한다.
 *
 * 규칙은 데모(`docs/demo/themeal-demo.html` 의 `norm`)와 같다 — 괄호 안을 버리고 공백을
 * 없앤다. 여기에 유니코드 정규화(NFC)와 소문자화, 구분기호 제거를 더했다:
 * 한글은 입력기에 따라 조합형/완성형이 섞여 들어오는데 코드포인트가 달라 문자열
 * 비교가 조용히 빗나간다.
 *
 * **더 공격적으로 다듬지 않는다.** 정규화가 세질수록 서로 다른 재료가 같은 키로 접히고,
 * 그러면 없는 재료를 `보유` 로 표시하게 된다 — 장을 봤다고 착각하게 만드는 쪽이
 * `부족` 으로 남는 쪽보다 나쁘다.
 *
 * 순수 함수만 둔다(Prisma import 금지) — 화면도 입력 즉시 대조하려면 이 모듈을 쓴다.
 */

/** `(…)` `[…]` `｛…｝` 등 괄호와 그 안의 내용. 중첩되지 않은 한 겹만 처리한다. */
const BRACKETED = /[([{（［｛【][^)\]}）］｝】]*[)\]}）］｝】]?/g

/** 공백(전각 공백 포함). */
const WHITESPACE = /[\s　]+/g

/** 이름을 끊어 적는 데 쓰이는 구분기호 — 있으나 없으나 같은 재료다. */
const SEPARATORS = /[·・,、.\-_/\\|~]+/g

export const INGREDIENT_NAME_MAX = 60

/**
 * 표시용 이름 → 매칭 키. 빈 문자열이 나올 수 있다(예: 이름이 `(생략)` 뿐인 경우) —
 * **빈 키는 어떤 것과도 매칭되지 않는다**(`match.ts` 참고).
 */
export function normalizeIngredientName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw
    .normalize('NFC')
    .replace(BRACKETED, '')
    .replace(SEPARATORS, '')
    .replace(WHITESPACE, '')
    .toLowerCase()
}

/** 표시용 이름 다듬기 — 앞뒤 공백과 연속 공백만 정리하고 원문을 최대한 보존한다. */
export function cleanDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.normalize('NFC').replace(WHITESPACE, ' ').trim()
}
