/**
 * 수정 중 **영양·칼로리 실시간 반영** (2026-09-12 실사용 피드백 1-6).
 *
 * ## 기준을 먼저 못 박는다 — 입력칸은 언제나 **1인분**이다
 *
 * `Recipe.calories/carbG/proteinG/fatG` 는 저장도 표시도 **1인분 기준**이다(상세의 섹션
 * 제목이 `영양 (1인분)` 인 이유). 그래서 분량을 2인분 → 4인분으로 바꿔도 **1인분 값은
 * 바뀌지 않는다.** 사용자가 기대하는 "칼로리가 따라온다"는 **총량**이다.
 *
 * 그 둘을 섞으면 최악이다 — 분량을 바꿀 때 입력칸 숫자를 화면이 곱해 버리면, 저장되는
 * 1인분 값이 조용히 2배가 되고 되돌릴 방법이 없다. 그래서 이 모듈은 **입력칸을 건드리지
 * 않고 총량만 파생**시킨다. 화면은 둘을 나란히 보여 주고 어느 쪽이 무엇인지 적는다.
 *
 * ## 재료를 바꿨을 때 칼로리를 다시 계산하지 않는 이유 — **절반은 해제됐다**(task-014)
 *
 * 예전에는 **재료별 열량 자료가 아예 없었다.** `Recipe` 에도 `InventoryItem` 에도 100g당
 * 열량 같은 칸이 없어서 "계란 1개를 뺐으니 -70kcal" 을 계산할 근거가 없었고, 지어내면 그 값이
 * 그대로 저장돼 분석·리포트까지 오염됐다. 그래서 **바뀌었다는 사실만** 알렸다.
 *
 * task-014 가 그 근거를 만들었다 — `RecipeIngredient.perUnit`(1단위당 영양)과
 * `lib/recipes/nutrition.summarizeIngredientNutrition` 이다. 그래서 지금은 두 갈래다:
 *
 * | 재료 영양 | 화면이 하는 일 |
 * |---|---|
 * | 하나라도 있다 | **합계 카드**(`IngredientSumCard`)가 총량/1인분과 `몇 개 중 몇 개`를 말한다 |
 * | 하나도 없다 | **여기 있는 지문 비교**로 "바뀌었다"만 알린다 — 근거가 여전히 없다 |
 *
 * 아래쪽이 URL 인제스트로 들어온 레시피와 예전 직접입력이다. 그쪽은 **지금 동작 그대로**다.
 * `ingredientsSignature` 는 이름·수량·단위만 본다 — 영양을 채우는 것은 "재료가 바뀐" 것이
 * 아니므로 지문에 넣지 않는다.
 */

export interface MacroValues {
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
}

/** 분량이 비었거나 0 이하이면 **1인분**으로 본다 — 저장 경로(`servings ?? 1`)와 같은 규칙. */
export function servingsOf(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
}

/**
 * 1인분 값 × 분량 = 총량. `null`(모르는 값)은 **0 으로 채우지 않고 `null` 그대로** 둔다 —
 * 0 으로 바꾸면 "단백질 0g 인 요리"가 되어 거짓이 된다.
 *
 * 반올림은 여기서 하지 않는다(표시할 때 `fmtNum` 이 한다). 중간값을 반올림해 두면
 * 0.5인분처럼 소수 분량에서 총량과 1인분 값이 서로 안 맞는다.
 */
export function macroTotals(per: MacroValues, servings: number | null | undefined): MacroValues {
  const n = servingsOf(servings)
  const mul = (v: number | null) => (v === null ? null : v * n)
  return {
    calories: mul(per.calories),
    carbG: mul(per.carbG),
    proteinG: mul(per.proteinG),
    fatG: mul(per.fatG),
  }
}

/** 네 칸이 전부 비면 보여 줄 총량이 없다 — 안내줄을 아예 그리지 않기 위한 판단. */
export function hasAnyMacro(m: MacroValues): boolean {
  return m.calories !== null || m.carbG !== null || m.proteinG !== null || m.fatG !== null
}

/** 지문 구분자 — 재료 이름·단위에 절대 들어올 수 없는 제어문자를 쓴다. */
const FIELD_SEP = '\u0001'
const ROW_SEP = '\u0002'

/**
 * 재료 줄들의 **비교용 지문**. 이름이 빈 줄은 저장 때 버려지므로 지문에서도 뺀다 —
 * 빈 줄을 추가하기만 해도 "재료가 바뀌었습니다"가 뜨면 경고가 늑대소년이 된다.
 *
 * 수량은 문자열 그대로 비교하지 않고 숫자로 정규화한다(`1` 과 `1.0` 은 같은 재료다).
 */
export function ingredientsSignature(
  rows: readonly { name: string; amount: string; unit: string }[],
): string {
  return rows
    .map((r) => ({ name: r.name.trim(), amount: r.amount.trim(), unit: r.unit.trim() }))
    .filter((r) => r.name !== '')
    .map((r) => {
      const n = Number(r.amount)
      const amount = r.amount === '' || !Number.isFinite(n) ? '' : String(n)
      // 칸 사이에 보이지 않는 구분자를 끼운다 — 그냥 이어 붙이면 `소금·1·g` 와
      // `소금1··g` 가 같은 지문이 되어 바뀐 것을 못 알아챈다.
      return [r.name, amount, r.unit].join(FIELD_SEP)
    })
    .join(ROW_SEP)
}
