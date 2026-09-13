/**
 * 장보기 **구매 단위 유추** — 레시피 사용량과 구매량은 같은 수가 아니다(피드백 2-3).
 *
 * 레시피는 `간장 1큰술` 이라고 적지만 마트에서 사는 것은 `간장 1병` 이다. 레시피 사용량을
 * 그대로 장보기 수량으로 옮기면 **장을 보러 가서 쓸 수 없는 숫자**가 된다(1큰술짜리 간장은
 * 팔지 않는다).
 *
 * 그래서 재료를 두 갈래로 나눈다.
 *   - **양념류**(`SEASONING`): 소금·간장·고춧가루처럼 한 번 사서 오래 쓰는 것. 구매 단위는
 *     레시피와 무관하게 포장 단위(병·통·봉)다.
 *   - **소분 구매재료**(`PORTIONED`): 고기·계란·채소처럼 그때그때 필요한 만큼 사는 것.
 *     **레시피 사용량이 곧 구매량**이다.
 *
 * ── 왜 AI 가 아니라 이름 규칙표인가 ──────────────────────────────────────────
 * 분류를 LLM 에 물으면 장보기 목록 생성이 재료 수만큼 느려진다(§7-3 목록 생성은 동기 경로다).
 * 양념은 종류가 유한하고 거의 안 변하므로 **이름 규칙표 한 장**이면 충분하고, 틀렸을 때
 * 어디를 고쳐야 하는지도 분명하다. 대체 재료 제안처럼 열린 질문만 AI 로 보낸다.
 *
 * ── 모르면 비워 둔다 ─────────────────────────────────────────────────────────
 * 규칙표에 없고 레시피 단위도 조리 전용(`큰술`·`컵`…)이면 **`null` 을 돌려준다.** `0` 이나
 * `1` 로 채우지 않는다 — 이 코드베이스가 단위·수량을 모를 때 일관되게 지키는 규칙이고
 * (`DeductSuggestionDto.quantity`·`InventoryItem.unitPrice`), 지어낸 `1` 은 사용자가
 * "확인된 값"으로 읽어 그대로 사 온다.
 *
 * 순수 함수만 둔다(Prisma·node 모듈 import 금지) — 화면도 배지를 그리려면 이 모듈을 쓴다.
 */
import { normalizeIngredientName } from '@/lib/recipes/normalize'

export type PurchaseKind = 'SEASONING' | 'PORTIONED'

export const PURCHASE_KIND_LABEL: Readonly<Record<PurchaseKind, string>> = {
  SEASONING: '양념',
  PORTIONED: '소분',
}

/**
 * 포장 단위. `taxonomy.UNITS`(냉장고 등록 폼과 공유하는 목록)에 없는 낱말이라 여기 따로 둔다 —
 * 이 단위들은 **장보기에서만** 생기고, 재고에 들어간 뒤에는 환산 대상이 아니다
 * (`1병` 이 몇 ml 인지는 제품마다 다르므로 `convert.ts` 가 환산을 거부하는 것이 맞다).
 */
export const PURCHASE_UNITS = ['병', '통', '봉'] as const

/**
 * **조리 전용 단위** — 이 단위로는 아무것도 살 수 없다. 규칙표에 없는 재료라도 단위가
 * 여기 있으면 구매량을 유추하지 않고 비워 둔다.
 *
 * `조각`·`줄`은 뺐다 — `김 2줄`·`두부 1조각`처럼 실제 판매 단위로도 쓰인다.
 */
export const COOKING_ONLY_UNITS: readonly string[] = ['큰술', '작은술', '컵', '줌', '인분']

interface SeasoningRule {
  /** 정규화된 이름에 이 문자열이 들어 있으면 양념으로 본다(`normalizeIngredientName` 기준). */
  readonly keyword: string
  readonly quantity: number
  readonly unit: string
}

/**
 * 양념 규칙표 — **이 표가 단 하나의 출처다.**
 *
 * `keyword` 는 이미 정규화된 형태여야 한다(공백·구분기호 없음, 소문자). 부분 일치라서
 * `간장` 하나로 `진간장`·`국간장`·`양조간장`이 모두 걸린다.
 *
 * ⚠️ **짧은 낱말은 넣지 않는다.** `깨` 를 넣으면 `깨소금`·`들깨` 말고도 엉뚱한 이름에 걸린다.
 * 반대로 `마늘` 은 생마늘(소분 구매)이므로 넣지 않고 `다진마늘` 만 넣는다.
 */
const SEASONING_RULES: readonly SeasoningRule[] = [
  // 액체 조미료 — 병
  { keyword: '간장', quantity: 1, unit: '병' },
  { keyword: '식초', quantity: 1, unit: '병' },
  { keyword: '발사믹', quantity: 1, unit: '병' },
  { keyword: '맛술', quantity: 1, unit: '병' },
  { keyword: '미림', quantity: 1, unit: '병' },
  { keyword: '청주', quantity: 1, unit: '병' },
  { keyword: '참기름', quantity: 1, unit: '병' },
  { keyword: '들기름', quantity: 1, unit: '병' },
  { keyword: '식용유', quantity: 1, unit: '병' },
  { keyword: '올리브유', quantity: 1, unit: '병' },
  { keyword: '카놀라유', quantity: 1, unit: '병' },
  { keyword: '포도씨유', quantity: 1, unit: '병' },
  { keyword: '액젓', quantity: 1, unit: '병' },
  { keyword: '참치액', quantity: 1, unit: '병' },
  { keyword: '굴소스', quantity: 1, unit: '병' },
  { keyword: '피쉬소스', quantity: 1, unit: '병' },
  { keyword: '데리야키', quantity: 1, unit: '병' },
  { keyword: '매실청', quantity: 1, unit: '병' },

  // 장류·페이스트 — 통
  { keyword: '고추장', quantity: 1, unit: '통' },
  { keyword: '된장', quantity: 1, unit: '통' },
  { keyword: '쌈장', quantity: 1, unit: '통' },
  { keyword: '춘장', quantity: 1, unit: '통' },
  { keyword: '마요네즈', quantity: 1, unit: '통' },
  { keyword: '케첩', quantity: 1, unit: '통' },
  { keyword: '케찹', quantity: 1, unit: '통' },
  { keyword: '머스터드', quantity: 1, unit: '통' },
  { keyword: '물엿', quantity: 1, unit: '통' },
  { keyword: '올리고당', quantity: 1, unit: '통' },
  { keyword: '꿀', quantity: 1, unit: '통' },
  { keyword: '다진마늘', quantity: 1, unit: '통' },
  { keyword: '다진생강', quantity: 1, unit: '통' },
  { keyword: '연겨자', quantity: 1, unit: '통' },
  { keyword: '와사비', quantity: 1, unit: '통' },
  { keyword: '새우젓', quantity: 1, unit: '통' },

  // 가루·건조 조미료 — 봉
  { keyword: '소금', quantity: 1, unit: '봉' },
  { keyword: '설탕', quantity: 1, unit: '봉' },
  { keyword: '후추', quantity: 1, unit: '봉' },
  { keyword: '후춧가루', quantity: 1, unit: '봉' },
  { keyword: '고춧가루', quantity: 1, unit: '봉' },
  { keyword: '고추가루', quantity: 1, unit: '봉' },
  { keyword: '참깨', quantity: 1, unit: '봉' },
  { keyword: '통깨', quantity: 1, unit: '봉' },
  { keyword: '깨소금', quantity: 1, unit: '봉' },
  { keyword: '다시다', quantity: 1, unit: '봉' },
  { keyword: '미원', quantity: 1, unit: '봉' },
  { keyword: '카레가루', quantity: 1, unit: '봉' },
  { keyword: '밀가루', quantity: 1, unit: '봉' },
  { keyword: '부침가루', quantity: 1, unit: '봉' },
  { keyword: '튀김가루', quantity: 1, unit: '봉' },
  { keyword: '빵가루', quantity: 1, unit: '봉' },
  { keyword: '전분', quantity: 1, unit: '봉' },
  { keyword: '녹말', quantity: 1, unit: '봉' },
  { keyword: '베이킹파우더', quantity: 1, unit: '봉' },
  { keyword: '베이킹소다', quantity: 1, unit: '봉' },
] as const

/**
 * **긴 낱말부터** 본다. `후추`(봉)와 `후춧가루`(봉)처럼 값이 같으면 상관없지만, 앞으로
 * `고추`(소분)와 `고추장`(통)처럼 갈리는 쌍이 추가되면 짧은 쪽이 먼저 걸려 조용히 틀린다.
 */
const RULES_BY_SPECIFICITY: readonly SeasoningRule[] = [...SEASONING_RULES].sort(
  (a, b) => b.keyword.length - a.keyword.length,
)

export function findSeasoningRule(name: unknown): SeasoningRule | null {
  const key = normalizeIngredientName(name)
  if (key === '') return null
  return RULES_BY_SPECIFICITY.find((rule) => key.includes(rule.keyword)) ?? null
}

/** 화면 배지용. 양념이 아니면 전부 소분 구매로 본다(표에 없는 것을 지어내지 않는다). */
export function classifyPurchase(name: unknown): PurchaseKind {
  return findSeasoningRule(name) === null ? 'PORTIONED' : 'SEASONING'
}

export interface PurchaseAmount {
  /** 유추하지 못하면 `null`. **`0` 이 아니다** — 사용자가 직접 넣어야 한다는 뜻이다. */
  quantity: number | null
  unit: string | null
}

/**
 * 레시피 재료 한 줄 → 장보기에 미리 채울 구매량.
 *
 *   ① 양념이면 규칙표의 포장 단위(`간장 1큰술` → `간장 1병`)
 *   ② 양념이 아닌데 레시피 단위가 조리 전용이면 **비운다**(`대파 1줌` → 사용자가 채움)
 *   ③ 그 밖에는 레시피 사용량 그대로(`돼지고기 300g` → `300g`)
 */
export function purchaseAmountFor(
  name: unknown,
  recipeAmount: number | null,
  recipeUnit: string | null,
): PurchaseAmount {
  const rule = findSeasoningRule(name)
  if (rule !== null) return { quantity: rule.quantity, unit: rule.unit }

  const unit = recipeUnit === null ? null : recipeUnit.trim()
  if (unit !== null && unit !== '' && COOKING_ONLY_UNITS.includes(unit)) {
    return { quantity: null, unit: null }
  }
  return { quantity: recipeAmount, unit: unit === '' ? null : unit }
}
