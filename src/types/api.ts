/**
 * Phase 1 API 계약 — **화면과 서버가 공유하는 단일 출처**.
 *
 * 왜 계약을 따로 두나: 데이터(API)와 화면을 병렬로 만들면 응답 모양이 조용히 갈라진다.
 * 이 파일을 고칠 때는 양쪽을 함께 고친다.
 *
 * 응답 봉투는 전 API 공통 `{ success, data, message }`(설계안 §10, TheRoute 규약).
 */

/**
 * 나라(cuisine) 낱말은 `lib/recipes/taxonomy.ts` 가 **유일한 출처**다.
 *
 * 여기서 다시 정의하지 않고 가져오는 이유: 목록을 두 벌 적으면 등록 화면과 추천 필터가
 * 조용히 갈라지고, 그 순간 등록한 레시피는 어떤 조건으로도 안 걸린다(taxonomy.ts 헤더).
 * `taxonomy.ts` 도 이 파일에서 `Difficulty` 를 가져가므로 참조가 서로를 향하지만,
 * **양쪽 다 `import type` 이라 컴파일 후 완전히 사라진다**(런타임 순환 없음).
 */
import type { Cuisine } from '@/lib/recipes/taxonomy'
export type { Cuisine }

export type ApiEnvelope<T> =
  | { success: true; data: T; message: string | null }
  | { success: false; data: null; message: string }

/** 끼니 구분 — Prisma `MealSlot` 과 같은 값. */
export type MealSlot = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
export const MEAL_SLOTS: MealSlot[] = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']
export const SLOT_LABEL: Record<MealSlot, string> = {
  BREAKFAST: '아침',
  LUNCH: '점심',
  DINNER: '저녁',
  SNACK: '간식',
}

export type MealSource = 'MANUAL' | 'PHOTO' | 'RECIPE' | 'PLAN'

/** 탄단지 + 칼로리. 화면은 이 모양만 안다. */
export interface Macros {
  calories: number
  carbG: number
  proteinG: number
  fatG: number
}

// ── 프로필 ─────────────────────────────────────────────────────────────
export type Sex = 'MALE' | 'FEMALE'
export type Goal = 'LOSE' | 'KEEP' | 'GAIN'

export interface ProfileDto {
  heightCm: number | null
  sex: Sex | null
  birthDate: string | null // YYYY-MM-DD
  /** 1~5 (거의 없음·가벼움·보통·많음·매우 많음) */
  activityLevel: number
  goal: Goal
  /** 수동 고정값. 있으면 계산값 대신 이것을 쓴다. */
  calorieOverride: number | null
  /** 가장 최근 BodyLog 의 체중 — 없으면 null */
  latestWeightKg: number | null
  /**
   * 프로필 사진이 있는가. **경로는 내려보내지 않는다** — `DATA_ROOT` 상대 경로라 브라우저가
   * 열 수 없고, 열린다면 남의 `users/<id>/cookies/` 까지 열린다는 뜻이다.
   * 화면은 `profileAvatarUrl()` 로 주소를 만든다.
   *
   * `<img onError>` 로 판정하지 않는 이유: 사진이 없을 때마다 **404 요청이 한 번씩 나가고**
   * 콘솔에 오류가 쌓인다. 없는 것과 못 불러온 것도 구분되지 않는다.
   */
  hasAvatar: boolean
}

/**
 * 권장 칼로리와 **계산 근거**. 화면이 "기초대사 × 활동계수 ± 목표"를 그대로 보여주므로
 * 서버가 최종값만 주면 안 된다 — 근거를 못 만들어 화면이 계산을 다시 해야 하고,
 * 그러면 두 곳의 공식이 갈라진다(§7-7).
 */
export interface TargetDto {
  /** 기준 날짜(YYYY-MM-DD). 그 날짜 이전의 최신 체중을 쓴다 → 날짜별 권장 칼로리 */
  date: string
  target: number
  bmr: number
  activityFactor: number
  goalAdjust: number
  /** 체중이 없어 계산이 불가능한 상태인지 — 화면은 안내를 띄운다 */
  incomplete: boolean
  /** calorieOverride 로 고정된 값인지 */
  overridden: boolean
  /**
   * 권장 칼로리에서 유도한 **탄단지 목표 그램**(§7-7, task-017).
   *
   * 화면이 직접 환산하지 않게 서버가 함께 준다 — `target` 만 주면 홈·프로필·달력 세 곳이
   * 각자 `kcal → g` 를 구현하게 되고, 그 순간 같은 날 목표가 화면마다 달라진다.
   * 비율은 `KDRI_MACRO_RANGE` 의 중앙값(탄 60% · 단 13.5%)이고 지방이 나머지를 받는다
   * (`macroPercents()` 와 같은 규칙). `incomplete` 면 셋 다 0 이다.
   */
  carbTargetG: number
  proteinTargetG: number
  fatTargetG: number
}

export interface BodyLogDto {
  id: string
  date: string
  weightKg: number
  bodyFatPct: number | null
}

// ── 식사 기록 ──────────────────────────────────────────────────────────
export interface MealLogDto extends Macros {
  id: string
  date: string
  slot: MealSlot
  name: string
  source: MealSource
  recipeId: string | null
  mealPlanId: string | null
  photoPath: string | null
  /**
   * 사진 추정·직접 입력의 **항목별 내역**. 없으면 null(레시피·계획에서 온 기록).
   * 양을 고칠 때 `perUnit` 에 다시 곱하는 것이 이 값의 존재 이유다(§7-5).
   */
  items: MealItemInput[] | null
  rating: number | null
  memo: string | null
  loggedAt: string
}

export interface MealPlanDto {
  id: string
  date: string
  slot: MealSlot
  recipeId: string | null
  customName: string | null
  calories: number | null
  /** 먹음 토글 — 체크하면 같은 슬롯의 MealLog 가 만들어진다(§7-5) */
  eaten: boolean
  order: number
}

/**
 * 하루치 묶음 — **홈과 달력이 이 응답 하나를 공유한다.**
 * 두 화면이 각자 합계를 내면 같은 날이 화면마다 다르게 보인다(데모에서 실제로 발생:
 * 홈 910kcal / 달력 1,240kcal). 합계는 **서버가 한 번만** 계산한다.
 */
export interface DaySummaryDto {
  date: string
  target: TargetDto
  /** 먹은 기록만 합산한 값 */
  eaten: Macros
  /** 아직 안 먹은 계획의 칼로리 합 — 화면에 `예정` 으로 구분해 보여준다 */
  plannedCalories: number
  /** target - eaten.calories (음수면 초과) */
  remaining: number
  logs: MealLogDto[]
  plans: MealPlanDto[]
}

/** 월 그리드 한 칸 — 점 색을 정하는 최소 정보만 담는다. */
export interface DayDotDto {
  date: string
  calories: number
  target: number
  hasPlan: boolean
  /** 'low' | 'ok' | 'over' | 'plan' — 서버가 판정해 화면 두 곳이 기준을 나눠 갖지 않게 한다 */
  status: 'low' | 'ok' | 'over' | 'plan' | 'none'
}

// ── 입력 ───────────────────────────────────────────────────────────────
/**
 * 끼니 하나를 이루는 **항목**(사진 추정 결과·직접 입력의 여러 음식).
 *
 * `perUnit` 이 **1단위당** 값이라는 것이 핵심이다 — 사용자가 `200g` 을 `300g` 으로 고치면
 * 화면이 이 값에 다시 곱한다. 총량만 들고 있으면 양을 바꿀 때 되돌릴 근거가 사라진다
 * (§7-5·§8-1 이 같은 규칙을 쓴다).
 */
export interface MealItemInput {
  name: string
  amount: number
  unit: string
  perUnit: Macros
}

export interface MealLogInput extends Partial<Macros> {
  date: string
  slot: MealSlot
  name: string
  source?: MealSource
  recipeId?: string | null
  mealPlanId?: string | null
  /**
   * `POST /api/meals/photo` 가 돌려준 경로. **서버가 소유자를 다시 검사한다**
   * (`analysis/photo.assertOwnedPhotoPath`) — 클라이언트가 보낸 경로를 그대로 믿지 않는다.
   */
  photoPath?: string | null
  /** 항목별 내역. 사진 추정 결과를 사용자가 고친 **최종 상태**를 그대로 보낸다. */
  items?: MealItemInput[]
  rating?: number | null
  memo?: string | null
}

export interface ProfileInput {
  heightCm?: number | null
  sex?: Sex | null
  birthDate?: string | null
  activityLevel?: number
  goal?: Goal
  calorieOverride?: number | null
  /** 프로필 저장과 함께 오늘 BodyLog 를 남긴다(§7-7 — 저장은 명시적이고, 체중이 함께 기록된다) */
  weightKg?: number | null
  bodyFatPct?: number | null
}

// ── 변경(mutation) 응답 ────────────────────────────────────────────────
/**
 * 변경 API 는 **바뀐 엔티티와 함께 그날의 요약(`day`)을 돌려준다.**
 *
 * 엔티티만 돌려주면 화면이 합계를 얻으려 `GET /api/meals?date=` 를 다시 부르게 되고,
 * 모바일에서 왕복이 한 번 더 드는 데다 그 사이 값이 바뀌면 화면이 잠깐 어긋난다.
 * 서버는 어차피 검증을 위해 그날을 이미 계산하므로 함께 실어 보낸다.
 *
 * Phase 1 구현 중 이 타입이 없어 화면이 bare DTO 를 가정했다가 세 곳이 어긋났다 —
 * **새 변경 API 를 만들 때는 반드시 여기에 응답 모양을 먼저 적는다.**
 */
export interface MealMutationDto {
  /** 삭제처럼 대상이 사라지는 경우 null */
  log: MealLogDto | null
  day: DaySummaryDto
}

export interface PlanMutationDto {
  plan: MealPlanDto
  day: DaySummaryDto
}

export interface DayMutationDto {
  day: DaySummaryDto
}

export interface ProfileMutationDto {
  profile: ProfileDto
  target: TargetDto
}

export interface BodyLogMutationDto {
  bodyLog: BodyLogDto
  target: TargetDto
}

export interface MealPlanInput {
  date: string
  slot: MealSlot
  recipeId?: string | null
  customName?: string | null
  calories?: number | null
  order?: number
}

/** `PATCH /api/meals/:id` 는 날짜를 바꾸지 못한다(400) — 날짜 이동은 삭제 후 재생성이다. */
export type MealLogPatch = Omit<Partial<MealLogInput>, 'date'> & { eaten?: boolean }

// ── 레시피 (Phase 2) ───────────────────────────────────────────────────
export type RecipeSource = 'URL' | 'MANUAL' | 'AI' | 'BARCODE'
export type Difficulty = 'EASY' | 'NORMAL' | 'HARD'

/**
 * 재료 한 줄. `owned` 는 **저장하지 않는다** — 조회 시점에 재고를 대조한 파생값이다.
 * 저장 플래그로 두면 장보기·폐기로 재고가 바뀌었을 때 되돌리는 경로가 빠진다.
 */
export interface RecipeIngredientDto {
  id: string
  order: number
  name: string
  amount: number | null
  unit: string | null
  note: string | null
  optional: boolean
  /** 파생: 지금 재고에 있는가 */
  owned: boolean
  /** 파생: 매칭된 재고 이름(디버깅·툴팁용) */
  matchedName: string | null

  /**
   * **`unit` 하나당** 영양(task-014). 아직 안 찾았으면 `null` — 그게 정상 상태다
   * (URL 인제스트로 들어온 레시피와 예전 직접입력은 전부 여기가 비어 있다).
   *
   * ⚠️ **총량이 아니다.** `양파 200g · 40kcal` 이면 여기 들어 있는 값은 `40` 이 아니라
   * `{ calories: 0.2, ... }`(1g당) 다. 그 재료가 레시피에 넣는 양은 **`perUnit × amount`**
   * 이고, 사용자가 `200g` 을 `300g` 으로 고치면 화면은 이 값에 300 을 다시 곱한다.
   * 총량만 들고 있으면 양을 바꿀 때 무엇을 곱해야 하는지 알 수 없다
   * (`MealItemInput.perUnit` 이 같은 이유로 같은 선택을 했다 — §7-5·§8-1).
   *
   * 네 칸은 **함께 차거나 함께 빈다.** 서버가 그렇게 강제한다 — 칼로리만 있는 행이
   * "찾음"으로 세어지면서 탄단지에 조용히 0 을 보태면 합계가 거짓이 된다.
   */
  perUnit: Macros | null
  /**
   * `perUnit` 을 **어디서 가져왔는가**. §8-1 이 출처 표시를 계약으로 요구한다 — 사이트마다
   * 편차가 커서 판단은 사용자가 해야 하기 때문이다.
   *
   * `perUnit` 이 있는데 이 값이 `null` 이면 **사용자가 손으로 적은 값**이다(화면은 그때
   * `직접 입력` 으로 표시한다). `perUnit` 이 `null` 이면 여기도 항상 `null` 이다.
   */
  nutritionSource: string | null
}

/**
 * 재료 영양 합계 — **총량과 1인분을 나란히, 그리고 몇 개 중 몇 개인지.**
 *
 * ## 왜 서버가 주나
 * 이 산술의 구현은 `lib/recipes/nutrition.ts` **하나뿐**이고 서버와 화면이 같은 함수를
 * 부른다. 화면이 따로 더하면 "화면이 보여준 합계"와 "서버가 저장한 1인분"이 갈라지고,
 * 그 어긋남은 저장된 뒤에는 되돌릴 수 없다(Phase 6 에서 클라이언트 합계를 그대로 저장한
 * 것이 reviewer HIGH 로 잡힌 뒤 `macrosFromItems` 가 생긴 것과 같은 교훈).
 *
 * ## 총량인가 1인분인가 — 헷갈릴 수 없게 적는다
 * - `total`      = 재료를 전부 더한 값 = **레시피 한 판 전체**
 * - `perServing` = `total ÷ servings` = **1인분** = `Recipe.calories/carbG/proteinG/fatG` 가
 *   저장하고 상세가 `영양 (1인분)` 으로 보여 주는 바로 그 값
 *
 * 둘을 섞으면 분량을 바꿀 때 저장값이 조용히 배수로 틀어진다.
 */
export interface RecipeNutritionSummaryDto {
  /** 재료 수 전체. */
  ingredientCount: number
  /** 합계에 실제로 들어간 재료 수 — `perUnit` 이 있고 `amount > 0` 인 줄. */
  countedCount: number
  /** 영양을 아직 못 찾은 재료 수. */
  missingNutrition: number
  /** 영양은 찾았는데 **수량이 비어** 곱할 수 없는 재료 수(`소금 약간` 같은 줄). */
  missingAmount: number
  /**
   * 하나라도 빠졌는가. **true 면 화면은 합계 옆에 `6/10개 기준` 처럼 분모를 반드시 적는다** —
   * 부분합을 총합인 척 보여 주면 실제보다 낮은 값이 목록·추천·분석·리포트까지 흘러간다(판단 ③).
   */
  partial: boolean
  /** **총량**(레시피 한 판 전체). */
  total: Macros
  /** **1인분**(`total ÷ servings`). 영양칸에 들어가는 값. */
  perServing: Macros
  /** 나눈 분량 — 화면이 "총량 ÷ 3인분" 문구를 만들 때 다시 읽지 않아도 되게 함께 준다. */
  servings: number
}

export interface RecipeStepDto {
  order: number
  text: string
  durationMin?: number | null
  /** 영상 구간(초). URL 등록에서만 채워진다(Phase 3) */
  atSec?: number | null
}

export interface RecipeSummaryDto {
  id: string
  title: string
  sourceType: RecipeSource
  platform: string | null
  /**
   * 썸네일이 있는가. **경로는 내려보내지 않는다** — `DATA_ROOT` 상대 경로라 브라우저가 열
   * 수 없고, 열린다면 그건 `users/<남의id>/cookies/` 까지 열린다는 뜻이다.
   * 화면은 `recipeThumbUrl(id)` 로 주소를 만든다.
   */
  hasThumb: boolean
  /**
   * 썸네일 캐시를 깨는 값 — `recipeThumbUrl(id, thumbVersion)` 의 `?v=` 로 들어간다.
   *
   * **없으면 사진을 바꿔도 목록이 옛 사진을 계속 보여 준다.** 주소가 `.../thumb` 로 똑같아서
   * 브라우저가 캐시를 그대로 쓰기 때문이다 — 사용자에게는 "바꿨는데 안 바뀐다"로 보이고,
   * 상세로 들어가면 새 사진이라 더 헷갈린다(상세는 이 값을 이미 쓰고 있었다).
   *
   * `Recipe.updatedAt` 에서 만든다. 사진만의 갱신 시각이 아니라 레시피 전체의 것이라 제목만
   * 고쳐도 값이 바뀌지만, **덜 깨지는 것보다 더 깨지는 편이 낫다** — 틀린 그림을 보여 주는
   * 쪽이 나쁘다.
   */
  thumbVersion: string
  servings: number
  cookTimeMin: number | null
  difficulty: Difficulty
  cuisine: string | null
  calories: number | null
  nutritionEstimated: boolean
  favorite: boolean
  rating: number | null
  /** 영상이 있는지. **경로는 노출하지 않는다** — 목록에 재생 배지만 띄우면 되고,
   *  파일 경로를 목록 응답에 싣는 것은 불필요한 노출이다. */
  hasVideo: boolean
  /** 파생: 재료 몇 개 중 몇 개를 갖고 있는가 */
  ownedCount: number
  ingredientCount: number
  createdAt: string
}

export interface RecipeDetailDto extends RecipeSummaryDto {
  sourceUrl: string | null
  method: string | null
  tags: string[]
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  summary: string | null
  steps: RecipeStepDto[]
  ingredients: RecipeIngredientDto[]
  ratedAt: string | null
  /**
   * **아직 AI 가 채운 그대로인 필드 이름들**(Phase 3, §7-1(4)). 화면은 이 목록에 든 필드에만
   * `AI가 채운 값` 배지를 붙인다. 사용자가 그 필드를 고치면 서버가 목록에서 뺀다 —
   * 배지가 영원히 남으면 "고쳐도 안 없어지는 경고"가 되어 아무도 안 읽게 된다.
   * 직접 입력 레시피는 항상 빈 배열이다.
   */
  aiFilled: string[]

  /**
   * 지금 저장된 재료로 **서버가 계산한** 합계(task-014). 재료 영양이 하나도 없으면
   * `countedCount === 0` 이고 `total`·`perServing` 은 네 칸 모두 0 이다 —
   * **그때 화면은 합계 카드를 그리지 않는다**(0kcal 짜리 레시피로 읽힌다).
   *
   * 위의 `calories/carbG/proteinG/fatG`(= 저장된 1인분 값)와 **다를 수 있고, 그게 정상이다.**
   * 저장값은 사용자가 손으로 넣었거나 AI 가 찍은 값이고, 이쪽은 재료에서 파생한 값이다.
   * 둘이 다르면 화면은 `영양칸에 넣기` 를 제안할 수 있다 — **자동으로 덮어쓰지 않는다**(판단 ③).
   */
  nutritionSummary: RecipeNutritionSummaryDto
  /**
   * 마지막 수정 시각. **썸네일·영상 캐시 무효화에 쓴다**(task-014).
   *
   * `recipeThumbUrl(id)` 는 파일이 바뀌어도 **주소가 그대로**인데 `serveStoredFile` 이
   * `max-age=3600` 을 건다 — 사진을 갈아 끼우고도 한 시간 동안 옛 사진이 보인다.
   * 그래서 미디어를 바꾼 뒤에는 `recipeThumbUrl(id, recipe.updatedAt)` 으로 부른다.
   */
  updatedAt: string
}

export interface RecipeIngredientInput {
  name: string
  amount?: number | null
  unit?: string | null
  note?: string | null
  optional?: boolean

  /**
   * **`unit` 하나당** 영양(task-014). 생략하거나 `null` 이면 "영양 없음"으로 저장된다.
   *
   * ⚠️ **총량을 보내지 마라.** 돋보기 검색(`POST /api/nutrition/lookup`)은 `amount`·`unit`
   * 기준량과 함께 수치를 돌려주므로, 화면은 **그 수치를 기준량으로 나눈 값**을 여기 담는다
   * (`lib/analysis/photo.ts` 의 `toPerUnit` 과 같은 환산). 바코드는 `BarcodeProductDto` 의
   * `servingAmount` 로 같은 나눗셈을 한다(판단 ⑧).
   *
   * 네 칸은 **함께 보내야 한다** — 하나라도 빠지면 400 이다. 칼로리만 채워 보내면 그 재료가
   * 합계에서 "찾음"으로 세어지면서 탄단지에 0 을 보태 합계를 조용히 낮춘다.
   */
  perUnit?: Macros | null
  /**
   * `perUnit` 의 출처(§8-1, 최대 80자). `perUnit` 없이 보내면 무시된다.
   * 생략하면 `null` = **직접 입력**이다.
   */
  nutritionSource?: string | null
}

/**
 * 직접 입력 등록. **`sourceType` 은 받지 않는다** — POST 는 항상 `MANUAL` 로 고정한다.
 * 클라이언트가 정하게 두면 직접 쓴 레시피에 'Instagram' 배지가 붙는 일이 생긴다.
 * URL·바코드 등록(Phase 3)은 별도 경로에서 `URL`/`AI` 를 서버가 정한다.
 */
export interface RecipeInput {
  title: string
  servings?: number
  cookTimeMin?: number | null
  difficulty?: Difficulty
  cuisine?: string | null
  method?: string | null
  tags?: string[]
  calories?: number | null
  carbG?: number | null
  proteinG?: number | null
  fatG?: number | null
  nutritionEstimated?: boolean
  summary?: string | null
  steps?: RecipeStepDto[]
  ingredients?: RecipeIngredientInput[]

  /**
   * **`영양칸에 넣기` 를 눌렀다**는 신호(task-014). 기본은 `false`.
   *
   * ## 왜 플래그인가 — 결정은 사용자가, 산술은 서버가
   * 재료 합계를 저장할지는 **사용자가 정한다**(판단 ③ — 부분합이 조용히 저장되면 실제보다
   * 낮은 값이 목록·추천·분석·리포트까지 흘러간다). 그래서 서버는 묻지 않은 채로 영양칸을
   * 건드리지 않는다.
   *
   * 그런데 **합계를 믿을 수는 없다.** 화면이 계산한 `calories` 를 그대로 저장하면 화면의
   * 산술 버그가 곧 DB 가 된다(Phase 6 에서 클라이언트 합계를 그대로 저장한 것이 reviewer
   * HIGH 로 잡혔다). 그래서 화면은 **"넣어 달라"고만** 말하고, 서버는 **이 요청의 재료에서
   * 직접 다시 계산한다.**
   *
   * ## 켜면 무슨 일이 일어나나
   * - `calories/carbG/proteinG/fatG` 는 **서버 계산값으로 덮인다.** 같은 요청에 그 네 칸을
   *   함께 보냈더라도 무시된다 — 두 값이 다를 때 어느 쪽이 맞는지 서버는 알 수 없고,
   *   "넣어 달라"고 한 쪽이 사용자의 의도다.
   * - 저장되는 값은 **1인분**(`nutritionSummary.perServing`)이다. 총량이 아니다.
   *   `PATCH` 에서 `ingredients` 를 생략하면 **저장된 재료**로, `servings` 를 생략하면
   *   **저장된 분량**으로 계산한다.
   * - `nutritionEstimated` 는 **항상 `true`** 가 된다(판단 ⑥) — 웹검색 결과도 추정값이다.
   *   출처가 붙는다고 정확해지지 않는다. 같은 요청의 `nutritionEstimated: false` 는 무시된다.
   * - **영양이 있는 재료가 하나도 없으면 아무것도 하지 않는다.** 사용자가 손으로 넣은 값이
   *   0 으로 덮이면 안 된다(400 도 아니다 — 같은 요청의 다른 수정까지 통째로 버려진다).
   * - 재료 합계의 1인분 값이 상한(20,000kcal · 5,000g)을 넘으면 **400** 이다. 조용히 잘라
   *   저장하면 사용자는 자기가 넣은 값과 다른 숫자가 저장된 것을 알 수 없다.
   *
   * ⚠️ **함께 보낸 영양 네 칸도 범위 검증은 그대로 탄다.** 어차피 덮일 값이라고 범위 밖
   * 입력을 통과시키면 화면의 버그가 어느 요청에서는 조용히 넘어가고 어느 요청에서는
   * 막힌다. 화면은 이 플래그를 켤 때 **영양 네 칸을 아예 안 보내는 것이 가장 안전하다.**
   */
  applyIngredientNutrition?: boolean
}

/** 별점은 0~5 의 **0.5 배수**. `null` 은 평가 없음(지우기). */
export interface RecipeRatingInput {
  rating: number | null
}

// ── 레시피 AI 편집 (task-019 · `POST /api/recipes/:id/ai-edit`) ────────
//
// **쓰기 경로가 아니다.** 이 엔드포인트는 "무엇을 바꿀까"만 돌려주고, 저장은 사용자가
// 확인한 뒤 기존 `PATCH /api/recipes/:id`(`applyIngredientNutrition: true`) 한 번으로
// 한다. 레시피에는 별점·즐겨찾기·장보기·달력 계획이 매달려 있어, 지시 한 문장의 오해로
// 재료가 통째로 바뀌면 되돌릴 곳이 없다(설계안 §7-5 의 "확인 후 차감" 과 같은 판단).
//
// 🔴 **영양 수치는 이 계약에 없다.** 연산에 칼로리·탄단지 칸이 없고, LLM 도 그 값을 내지
//    않는다 — 영양은 바뀐 재료에 `summarizeIngredientNutrition` 을 다시 돌려 얻는다.
//    적용 산술은 `lib/recipes/aiEdit.applyOperations` **하나뿐**이고 서버와 화면이 같은
//    함수를 부른다(`nutrition.ts` 와 같은 규약).

export type RecipeEditKind =
  | 'ingredient.add'
  | 'ingredient.remove'
  | 'ingredient.update'
  | 'step.add'
  | 'step.remove'
  | 'step.update'
  | 'scalar.update'

/** `scalar.update` 가 바꿀 수 있는 필드. **영양 네 칸은 없다**(위 경고). */
export type RecipeEditScalarField =
  | 'servings'
  | 'cookTimeMin'
  | 'difficulty'
  | 'cuisine'
  | 'summary'
  | 'title'

/** 제안 목록의 묶음 — `재료` · `조리 순서` · `레시피 정보`. */
export type RecipeEditGroup = 'ingredient' | 'step' | 'scalar'

/**
 * 변경 연산 한 건 — **납작한 한 모양**이다. 쓰지 않는 칸은 `null`.
 *
 * 종류별로 다른 객체(판별 합집합)로 두면 ajv 가 `oneOf` 로 갈라지고, 모델이 갈래를 틀릴 때
 * 나오는 위반 문구를 사람도 모델도 못 읽는다(`recipeFromMedia` 가 같은 이유로 같은 선택).
 *
 * **일련번호(`id`)가 없는 것은 의도다.** 같은 연산인지 판정하는 키는 `kind + target` 지문
 * (`aiEdit.operationFingerprint`)이다 — 서버가 매기는 번호는 호출마다 달라져, 보정 뒤에
 * 같은 연산이 매번 `새로 생김` 으로 보인다.
 */
export interface RecipeEditOperationDto {
  kind: RecipeEditKind
  /** 20자 이내 한국어 — **왜 이 변경인지 읽어야 거부할 수 있다.** */
  reason: string

  /** `ingredient.remove|update` 의 대상 = `RecipeIngredient.id`. 지어낸 id 는 서버가
   *  `unresolved` 로 옮긴다(조용히 무시하지 않는다). */
  targetId: string | null
  /** `step.remove|update` 의 대상 = **화면에 보이는 단계 번호**(1부터). */
  targetOrder: number | null
  /** `step.add` 가 들어갈 자리 = 그 번호 **뒤**. `null`·`0` 은 각각 맨 끝·맨 앞. */
  afterOrder: number | null

  /** `ingredient.add|update` 의 값. `update` 는 **보낸 칸만** 바뀐다(`null` = 손대지 않음). */
  name: string | null
  amount: number | null
  unit: string | null
  note: string | null
  optional: boolean | null

  /** `step.add|update` 의 문장. */
  text: string | null

  /** `scalar.update`. */
  field: RecipeEditScalarField | null
  value: string | number | null

  /**
   * **서버가 채운다 — AI 가 적는 칸이 아니다.**
   *
   * 새로 생기는(또는 이름이 바뀌어 새 이름이 되는) 재료의 1단위당 영양을 **냉장고 재고에서
   * 물려받은 값**이다(A안 — 제안은 즉시, 못 찾으면 `영양 미정` 배지 + 돋보기).
   * 미리 실어 보내는 이유: 저장(`applyIngredientNutrition`)도 같은 상속을 하므로, 미리보기에
   * 이 값이 없으면 **미리보기 합계와 저장된 합계가 갈라진다.**
   */
  perUnit: Macros | null
  nutritionSource: string | null
  /** 서버가 지금 재고와 대조해 센 파생값 — 새 재료 줄의 `보유`/`부족` 배지. */
  owned: boolean
}

/** 못 알아들은 지시, 또는 **대상을 못 찾아 버려진 연산**. 조용히 무시하지 않는다. */
export interface RecipeEditUnresolvedDto {
  quote: string
  why: string
}

/**
 * **서버가 계산한** 적용 결과 요약(연산을 전부 켠 상태 = 처음 화면).
 *
 * 화면은 체크를 바꿀 때만 `applyOperations` 로 다시 계산한다 — 두 계산이 다른 코드면
 * 갈라진다. 그래서 서버는 "처음 보여 줄 값"을 주고 그 뒤는 같은 순수 함수가 맡는다.
 */
export interface RecipeEditPreviewDto {
  nutrition: RecipeNutritionSummaryDto
  servings: number
  ingredientCount: number
  stepCount: number
  /** 새로 생기는 재료 중 **영양이 아직 없는** 줄 수(`영양 미정` 배지가 붙을 줄). */
  missingNutritionCount: number
}

export interface RecipeAiEditDto {
  operations: RecipeEditOperationDto[]
  unresolved: RecipeEditUnresolvedDto[]
  preview: RecipeEditPreviewDto
}

export interface RecipeAiEditInput {
  instruction: string
  /** 보정 문장. 있으면 `previousOperations` 와 함께 보낸다. */
  correction?: string | null
  /**
   * 직전 제안. **서버가 다시 검증한다** — 클라이언트가 보낸 `targetId`·`targetOrder` 의
   * 존재를 재확인한다(지어낸 id 처리와 같은 규칙).
   */
  previousOperations?: RecipeEditOperationDto[]
}

export interface RecipeListQuery {
  /**
   * 제목 · 재료 표시이름 · **재료 정규화이름**(`다진 마늘` 저장 → `다진마늘` 검색이 걸린다) · 태그.
   *
   * ⚠️ **태그는 완전일치만 된다.** MariaDB+Prisma 에서 JSON 배열 부분검색(`string_contains`)이
   * 값이 있어도 빈 결과를 주는 것을 실측했다 — `array_contains`(JSON_CONTAINS)만 동작한다.
   * 부분일치가 필요해지면 태그를 별도 테이블로 빼야 한다.
   *
   * ⚠️ **LIKE 메타문자(`%`·`_`)는 서버가 escape 한다.** Prisma `contains` 는 escape 하지
   * 않아서 검색어 `%` 하나로 전건이 걸리는 것을 실측했다(인젝션은 아니지만 결과가 무의미).
   */
  q?: string
  cuisine?: string
  difficulty?: Difficulty
  maxCookTimeMin?: number
  maxCalories?: number
  /** 데모의 `별점 4.5↑` 필터 칩 */
  minRating?: number
  /** 데모의 `영상` 필터 칩 */
  hasVideo?: boolean
  favorite?: boolean
  /**
   * 'recent' | 'rating' | 'time' — 타일 뷰·즐겨찾기는 별점 내림차순이 기본(§10).
   * ⚠️ `time` 에서는 조리시간이 `null` 인 레시피가 **앞**에 온다 — MySQL 이 ASC 에서 NULL 을
   * 먼저 내보내고 Prisma 의 `nulls:'last'` 는 MySQL 에서 지원되지 않는다.
   */
  sort?: 'recent' | 'rating' | 'time'
  limit?: number
  cursor?: string
}

export interface RecipeListDto {
  items: RecipeSummaryDto[]
  nextCursor: string | null
  total: number
}

/**
 * 수정 입력. `PATCH /api/recipes/:id` 는 **부분 갱신**이라 보낸 키만 바뀐다.
 * 별점·즐겨찾기는 전용 경로(`PUT /api/recipes/:id/rating`·`/favorite`, 설계안 §10)를 쓰되
 * PATCH 로도 같은 검증을 탄다 — 두 경로가 같은 함수를 공유한다.
 */
export type RecipePatch = Partial<RecipeInput> & {
  favorite?: boolean
  rating?: number | null
}

/** GET · POST · PATCH · PUT /rating · PUT /favorite 의 공통 응답 */
export interface RecipeMutationDto {
  recipe: RecipeDetailDto
}

/** DELETE 응답 — 지워진 id 만 돌려준다 */
export interface RecipeDeleteDto {
  id: string
}

// ── URL 인제스트 (Phase 3) ─────────────────────────────────────────────
//
// **왜 잡(job)인가**: 다운로드+프레임+전사+분석이 1~3분 걸린다. 요청-응답 한 번으로 묶으면
// 프록시 타임아웃·화면 이탈에 그대로 날아간다. 그래서 시작은 즉시 돌려주고 폴링한다.

/** Prisma `IngestStatus` 와 같은 값. */
export type IngestStatus = 'QUEUED' | 'DOWNLOADING' | 'EXTRACTING' | 'ANALYZING' | 'DONE' | 'FAILED'

/** 진행 중으로 볼 상태 — 화면이 폴링을 계속할지 판단하는 기준을 **한 곳**에 둔다. */
export const INGEST_ACTIVE: IngestStatus[] = ['QUEUED', 'DOWNLOADING', 'EXTRACTING', 'ANALYZING']
export function isIngestActive(s: IngestStatus): boolean {
  return (INGEST_ACTIVE as string[]).includes(s)
}

/** 단계별 한국어 문구는 서버가 정한다 — 화면이 상태값으로 문구를 만들면 두 곳이 갈라진다. */
export const INGEST_STATUS_LABEL: Record<IngestStatus, string> = {
  QUEUED: '대기 중',
  DOWNLOADING: '영상 받는 중',
  EXTRACTING: '장면 뽑는 중',
  ANALYZING: 'AI 분석 중',
  DONE: '완료',
  FAILED: '실패',
}

/** yt-dlp 메타(①단계)에서 온 값. 분석 전에도 화면에 보여 줄 수 있는 것들. */
export interface IngestMetaDto {
  platform: string | null
  title: string | null
  uploader: string | null
  durationSec: number | null
  /** 원격 썸네일 URL. **내려받기 전이라 외부 URL이다** — `<img>` 로만 쓰고 저장하지 않는다. */
  thumbUrl: string | null
}

export interface IngestJobDto {
  id: string
  url: string
  status: IngestStatus
  /** 0~100. 단계 안에서도 올라간다(다운로드 %). */
  progress: number
  /** 지금 무엇을 하는지 — 한국어 한 줄. `INGEST_STATUS_LABEL` 보다 구체적일 수 있다. */
  stage: string | null
  /**
   * 실패 사유 — **사용자용 한국어**다(로그인 필요/차단/시간 초과). 서버 원문은 로그에만 남긴다.
   * `status !== 'FAILED'` 면 항상 null.
   */
  error: string | null
  /** 성공했을 때만 채워진다. 화면은 이 값으로 상세로 이동한다. */
  recipeId: string | null
  meta: IngestMetaDto | null
  createdAt: string
  finishedAt: string | null
}

/** `POST /api/recipes/ingest` */
export interface IngestStartInput {
  url: string
}

/** `POST /api/recipes/ingest` · `GET /api/recipes/ingest/:id` 공통 응답 */
export interface IngestJobMutationDto {
  job: IngestJobDto
}

/** `GET /api/recipes/ingest` — 진행 중인 잡(사용자당 동시 1건이지만 배열로 둔다). */
export interface IngestListDto {
  items: IngestJobDto[]
}

// ── Instagram 쿠키 (Phase 3) ───────────────────────────────────────────
//
// 비공개 릴은 쿠키 없이는 yt-dlp 가 못 받는다. 쿠키 파일은 `DATA_ROOT/users/<id>/cookies/`
// 에만 두고 **응답에 내용을 절대 싣지 않는다** — 유효한지와 언제 확인했는지만 돌려준다.

export interface InstagramCookieDto {
  present: boolean
  /** 마지막 검사에서 `sessionid` 가 살아 있었는가. `present=false` 면 false. */
  valid: boolean
  checkedAt: string | null
  /** 사용자용 안내 — 만료됐거나 형식이 틀렸을 때 무엇을 해야 하는지. */
  message: string | null
}

export interface InstagramCookieMutationDto {
  cookie: InstagramCookieDto
}

/**
 * `POST /api/settings/instagram-cookie` 본문.
 *
 * **multipart 가 아니라 JSON 이다.** 쿠키 파일은 수 KB 짜리 텍스트(Netscape cookie 형식)라
 * 멀티파트로 받을 이유가 없고, 나머지 API 가 전부 `ApiEnvelope` JSON 이라 한 곳만 다르면
 * 오류 처리·인증 미들웨어가 갈라진다. 화면은 `FileReader` 로 읽어 문자열로 보낸다.
 */
export interface InstagramCookieInput {
  /** 쿠키 파일 내용 전문. 서버는 `sessionid` 존재·만료만 보고 **응답에 되돌려 주지 않는다**. */
  content: string
}

// ── 바코드 (Phase 3) ───────────────────────────────────────────────────
//
// **국내 밀키트는 공개 DB 커버리지가 낮다**(§7-1(1)). 그래서 `found=false` 가 정상 경로이며,
// 그때는 값을 지어내지 말고 직접 입력으로 넘긴다. 찾았더라도 `source` 를 반드시 표시한다.

export interface BarcodeProductDto {
  barcode: string
  name: string
  brand: string | null
  /** 1회 제공량. 모르면 null — 0 을 쓰지 않는다("0g 제공"이 되어 버린다). */
  servingAmount: number | null
  servingUnit: string | null
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  /** `openfoodfacts` · `websearch` 등. **화면에 그대로 표시한다.** */
  source: string
}

/** `POST /api/barcode/lookup` */
export interface BarcodeLookupInput {
  /** 스캔한 코드(숫자만). EAN-13·EAN-8·UPC-A. */
  barcode: string
}

export interface BarcodeLookupDto {
  found: boolean
  product: BarcodeProductDto | null
  /** 못 찾았을 때 사용자에게 보여 줄 한 줄(그리고 직접 입력으로 넘기는 이유). */
  message: string | null
  /** 캐시에서 즉시 답한 것인지 — 화면은 표시하지 않지만 QA·운영이 확인한다. */
  cached: boolean

  // ── 백그라운드 조회 (피드백 1-7) ─────────────────────────────────────
  //
  // **왜 필요한가**: 웹검색 단계가 **40여 초**다(실측 41.4s·40.0s). 동기로 두면 그동안
  // 화면이 통째로 멈춘다. 그런데 공개 DB 는 2.4초라 **대부분은 빠르게 끝난다** — 그래서
  // 전부를 잡으로 돌리지 않고 **느린 마지막 단계만** 백그라운드로 넘기고 폴링한다.
  //
  // `IngestJob` 을 재사용하지 않는 이유: 그 테이블은 **사용자당 진행 중 1건** 제약이 있어,
  // 릴을 분석하는 동안 바코드를 못 찍게 된다. 상태는 `ProductBarcode` 캐시 행이 들고 있으면
  // 충분하다 — 스키마를 늘리지 않고 유령 잡도 생기지 않는다.

  /** 아직 찾는 중인가. `true` 면 화면은 폴링을 계속한다(`GET /api/barcode/lookup?barcode=`). */
  pending: boolean
  /** 지금 무슨 단계인지 — 한국어 한 줄. 문구는 **서버가 정한다**(화면이 만들면 갈라진다). */
  stage: string | null
  /** 0~100. 단계 수가 적어 대략값이지만, 멈춘 것과 도는 것을 구분해 준다. */
  progress: number
}

/** 바코드 조회 단계 — 조회 순서 그대로다(§7-1(1)). */
export const BARCODE_STAGE_LABEL = {
  cache: '저장된 정보 확인',
  openfoodfacts: '공개 제품 DB 조회',
  websearch: '웹에서 제품 찾는 중',
  done: '완료',
} as const
export type BarcodeStage = keyof typeof BARCODE_STAGE_LABEL

/**
 * `POST /api/barcode/register` — 바코드 결과를 레시피로 저장한다.
 *
 * **왜 `POST /api/recipes` 를 안 쓰나**: 그 경로는 `sourceType` 을 항상 `MANUAL` 로 고정한다
 * (클라이언트가 정하게 두면 직접 쓴 레시피에 'Instagram' 배지가 붙는다). 바코드는 출처가
 * 분명하므로 **서버가 `BARCODE` 로 정하는 전용 경로**를 둔다 — 출처를 `summary` 본문에
 * 문자열로 섞어 넣는 임시방편은 검색·필터에서 걸러낼 수 없어 쓰지 않는다.
 *
 * 사용자가 조회 결과를 고친 뒤 저장하므로 `recipe` 는 **고쳐진 값**이고, `barcode` 는
 * 어느 코드에서 왔는지를 남기기 위해 함께 받는다(제품 캐시는 서버가 이미 갖고 있다).
 */
export interface BarcodeRegisterInput {
  barcode: string
  recipe: RecipeInput
  /** 조회 결과를 그대로 쓴 필드 이름들 → `Recipe.aiFilled` 로 들어가 배지가 된다. */
  aiFilled?: string[]
}

// ── 저장 파일 서빙 (Phase 3) ───────────────────────────────────────────
//
// `videoPath`·`thumbPath` 는 `DATA_ROOT` 안의 서버 경로다. 브라우저가 직접 열 수 없고,
// **열려서도 안 된다** — 그 경로를 그대로 정적 서빙하면 남의 `users/<id>/` 도 열린다.
// 그래서 소유자 검사를 거치는 라우트를 하나 둔다.
//
//   GET /api/files/recipes/<recipeId>/video   → Range 지원 mp4 스트림
//   GET /api/files/recipes/<recipeId>/thumb   → jpg
//
// 둘 다 **레시피 소유자만** 통과한다(남의 recipeId 는 404 — 403 은 존재를 알려 준다).
// 화면은 경로를 조립하지 말고 아래 헬퍼를 쓴다.

/**
 * `v` 는 **캐시 무효화용**이다(task-014). 사진·영상을 갈아 끼워도 주소가 그대로인데
 * `serveStoredFile` 이 `private, max-age=3600` 을 걸기 때문에, 그냥 두면 한 시간 동안
 * 옛 파일이 보인다(프로필 사진이 `updatedAt` 을 `?v=` 로 실어 해결한 것과 같은 문제).
 *
 * 넘길 값은 `RecipeDetailDto.updatedAt` 이다 — 시간이 바뀌면 주소가 바뀌고, 안 바뀌면
 * 캐시가 그대로 산다.
 */
export function recipeVideoUrl(recipeId: string, v?: string | null): string {
  const base = `/api/files/recipes/${encodeURIComponent(recipeId)}/video`
  return v ? `${base}?v=${encodeURIComponent(v)}` : base
}

export function recipeThumbUrl(recipeId: string, v?: string | null): string {
  const base = `/api/files/recipes/${encodeURIComponent(recipeId)}/thumb`
  return v ? `${base}?v=${encodeURIComponent(v)}` : base
}

// ── 레시피 사진·영상 업로드 (task-014) ─────────────────────────────────
//
// 직접 등록·수정에서 미디어를 올리는 경로다. **`POST /api/recipes` 는 JSON 전용으로 둔다** —
// 한 라우트에서 JSON 과 multipart 를 갈라 받으면 오류 처리·검증이 두 갈래로 나뉘고, 등록
// 실패 시 "레시피는 저장됐는데 사진만 안 올라간 상태"를 화면이 복구할 방법이 없다.
// 그래서 **레시피를 먼저 만들고(또는 이미 있고), 그 id 에 파일을 붙인다.**
//
//   POST   /api/recipes/:id/photo    multipart/form-data · file=<JPG|PNG|WebP>
//   DELETE /api/recipes/:id/photo
//   POST   /api/recipes/:id/video    multipart/form-data · file=<MP4|WebM>
//   DELETE /api/recipes/:id/video
//
// 넷 다 응답은 `{ recipe }`(`RecipeMutationDto`) 다 — 화면이 상세를 다시 조회하지 않아도
// 되고, `updatedAt` 이 함께 와서 곧바로 `recipeThumbUrl(id, updatedAt)` 을 만들 수 있다.
// 남의 레시피·없는 레시피는 **404**(403 은 그 id 가 존재한다는 것을 알려 준다).
//
// **교체는 덮어쓰기가 아니라 새 파일 + 옛 파일 삭제**다(파일명에 난수가 붙는다).
// 같은 이름으로 덮어쓰면 캐시가 옛 파일을 계속 들고 있고, 쓰기가 중간에 실패하면 원본이
// 이미 날아간 뒤다.

/**
 * 레시피 사진 상한 — 식사 사진(`PHOTO_MAX_BYTES`)과 **같은 12MB** 다.
 * 요즘 폰 기본 화질이 4~8MB 라 그보다 좁으면 원본을 그대로 못 올린다.
 */
export const RECIPE_PHOTO_MAX_BYTES = 12 * 1024 * 1024

/**
 * 영상 상한은 **서버의 `MAX_VIDEO_MB`** 가 정한다(URL 인제스트와 같은 값 — 같은 자리에
 * 같은 규약으로 쌓이는 파일이라 상한이 둘이면 어느 쪽이 맞는지 알 수 없다).
 * 화면은 이 숫자를 스스로 정하지 말고 **413 응답 문구를 그대로 보여 준다.**
 */
export const RECIPE_MEDIA_FIELD = 'file'

// ── 냉장고 재고 (Phase 4) ──────────────────────────────────────────────
//
// **이 절의 모든 숫자는 원장(`InventoryEvent`)에서 파생된다.** 재고 목록·이력 요약·폐기율·
// 레시피 재료비가 전부 같은 출처를 본다. 요약을 따로 굴리면 "폐기했는데 숫자가 안 바뀌는"
// 결함이 그대로 재현된다 → `agent-vault/30-Knowledge/decisions/derived-state-not-incremental.md`

export type StorageLocation = 'FRIDGE' | 'FREEZER' | 'PANTRY'
export const STORAGE_LOCATIONS: StorageLocation[] = ['FRIDGE', 'FREEZER', 'PANTRY']
export const STORAGE_LABEL: Record<StorageLocation, string> = {
  FRIDGE: '냉장',
  FREEZER: '냉동',
  PANTRY: '상온',
}

export type InventoryEventType = 'ADD' | 'CONSUME' | 'DISCARD' | 'ADJUST'
export const EVENT_LABEL: Record<InventoryEventType, string> = {
  ADD: '추가',
  CONSUME: '사용',
  DISCARD: '폐기',
  ADJUST: '조정',
}

/** 폐기 사유 6종(§7-3). **순서가 화면 프리셋 순서**다 — 화면이 따로 나열하지 않는다. */
export type DiscardReason = 'EXPIRED' | 'SPOILED' | 'SMELL_COLOR' | 'LEFTOVER' | 'TOO_OLD' | 'OTHER'
export const DISCARD_REASONS: DiscardReason[] = [
  'EXPIRED',
  'SPOILED',
  'SMELL_COLOR',
  'LEFTOVER',
  'TOO_OLD',
  'OTHER',
]
export const DISCARD_REASON_LABEL: Record<DiscardReason, string> = {
  EXPIRED: '유통기한 경과',
  SPOILED: '상함·곰팡이',
  SMELL_COLOR: '냄새·변색',
  LEFTOVER: '먹다 남김',
  TOO_OLD: '너무 오래됨',
  OTHER: '기타',
}
/** `OTHER` 는 메모가 필수다 — 사유가 '기타'뿐이면 이력을 봐도 아무것도 알 수 없다. */
export function discardNeedsNote(reason: DiscardReason): boolean {
  return reason === 'OTHER'
}

// ── 식재료 영양 (task-015) ─────────────────────────────────────────────
//
// **기준 없는 숫자는 의미가 없다**(Leader 판단 ①). 한국 영양성분표는 `총 내용량 500g` ·
// `1회 제공량 30g` · `100g당` 중 무엇 기준인지를 따로 적는다. 1회 제공량 기준을 100g 기준
// 으로 잘못 읽으면 값이 3배 넘게 틀어지고, 그 값은 레시피 합산·분석·리포트까지 그대로
// 흘러간 뒤에는 **어느 기준이었는지 알 방법이 없어 되돌릴 수 없다**(task-014 의 "총량 vs
// 1인분"과 같은 종류의 실수다).
//
// 그래서 영양은 **낱개 숫자 네 개가 아니라 한 덩어리**로 오간다 — 기준량·기준단위·출처가
// 값과 떨어질 수 없게 묶어 둔다. `perUnit` 만 있고 `basisAmount` 가 없는 상태는 **타입으로**
// 만들 수 없다.

/** 기준량의 종류 — 한국 영양성분표가 실제로 쓰는 세 가지. */
export type NutritionBasisKind = 'TOTAL' | 'SERVING' | 'PER_100'
export const NUTRITION_BASIS_KINDS: NutritionBasisKind[] = ['TOTAL', 'SERVING', 'PER_100']
/**
 * 기준 종류만 가리키는 문구. **실제 화면 문구는 `lib/inventory/nutrition.describeBasis` 가
 * 기준량과 단위를 합쳐 만든다**(`1회 제공량 30g 기준` · `100g당`) — 종류만으로는 `100g당`
 * 인지 `100ml당` 인지 알 수 없어서, 여기 값만 쓰면 문구가 반쪽이 된다.
 */
export const NUTRITION_BASIS_LABEL: Record<NutritionBasisKind, string> = {
  TOTAL: '총 내용량',
  SERVING: '1회 제공량',
  PER_100: '100g(ml)당',
}

/**
 * 식재료 한 줄의 영양 — **다섯 칸이 함께 차거나 함께 빈다.**
 *
 * ## 🔴 `perUnit` 은 **`basisUnit` 1개당**이다
 *
 * `InventoryItemDto.unit`(재고를 세는 단위) 1개당이 **아니다.** 라벨은 `100g당` 이라고
 * 적는데 재고는 `우유 1개` 로 셀 수 있고, `1개` 가 몇 ml 인지는 우리가 알 방법이 없다
 * (`lib/inventory/convert.ts` 가 계열을 넘지 않는 이유와 같다). 저장 시점에 `개` 로 억지
 * 환산하면 되돌릴 근거가 사라지므로, **읽은 기준 그대로** 들고 있다가 쓰는 쪽(레시피
 * 재료)에서 환산할 수 있을 때만 환산한다 — 못 하면 물려받지 않는다.
 *
 * 예) `1회 제공량 30g · 150kcal` 라벨
 *   → `basisAmount: 30`, `basisUnit: 'g'`, `perUnit.calories: 5`(1g당)
 *   → 화면은 `perUnit × basisAmount` 로 **라벨에 인쇄된 그 숫자**를 그대로 되돌려 보여준다.
 */
export interface IngredientNutritionDto {
  /** **`basisUnit` 1개당** 값(총량도, 재고 `unit` 1개당도 아니다). 소수 4자리까지 의미 있다. */
  perUnit: Macros
  /** 출처가 선언한 기준량의 수. `100g당`→100, `1회 제공량 30g`→30. **0 일 수 없다.** */
  basisAmount: number
  /** 기준량의 단위(`g`·`ml`·`개`…). `perUnit` 이 **이 단위 1개당** 값이라는 뜻이다. */
  basisUnit: string
  /**
   * **화면에 반드시 표시한다**(§8-1) — `제품 라벨 · 1회 제공량` · `식품안전나라` 등.
   * 출처마다 편차가 커서 고칠지 말지는 사용자가 판단해야 한다.
   * `null` 이면 **사용자가 손으로 적은 값**이고 화면은 `직접 입력` 으로 쓴다.
   */
  source: string | null
}

/** 저장 입력. 모양은 DTO 와 같다 — 받는 쪽과 주는 쪽이 갈라지지 않게 별칭으로 둔다. */
export type IngredientNutritionInput = IngredientNutritionDto

export interface InventoryItemDto {
  id: string
  name: string
  quantity: number
  unit: string
  location: StorageLocation
  /** YYYY-MM-DD, 기한 없음이면 null */
  expiresAt: string | null
  purchasedAt: string | null
  memo: string | null
  /** 원/단위. **모르면 null 이고 0 이 아니다** — 0 은 "공짜"로 계산돼 총액을 조용히 틀린다. */
  unitPrice: number | null
  /** 파생: `unitPrice × quantity`. 단가를 모르면 null. */
  totalPrice: number | null
  /** 파생: 오늘(KST) 기준 남은 일수. 기한 없음이면 null, 음수면 이미 지났다. */
  dday: number | null
  /**
   * 1단위당 영양 + 기준량 + 출처(task-015). **아직 안 채웠으면 `null` 이고 그게 정상**이다 —
   * Phase 4 이전에 등록한 재고는 전부 비어 있다.
   *
   * ⚠️ `nutrition.perUnit` 은 **`nutrition.basisUnit` 1개당**이다. 위의 `unit`(재고 단위)
   * 과 다를 수 있다 — `IngredientNutritionDto` 주석 참고.
   *
   * ⚠️ **선택 필드가 아니다**(task-015 통합에서 `?` 를 뗐다). 서버는 언제나 이 키를
   * 보내고 값만 `null` 일 수 있다. `?` 로 두면 화면이 **"영양이 없다"와 "그 필드를 안
   * 받아왔다"를 구분하지 못한다** — 목록 응답에서 칸이 빠진 날, 화면은 모든 재고가
   * 영양 없음인 것처럼 그리고도 아무 데도 오류가 남지 않는다.
   */
  nutrition: IngredientNutritionDto | null
  createdAt: string
}

/**
 * `GET /api/inventory` 응답.
 *
 * **자동 폐기(sweep)는 조회할 때 일어난다**(§7-3, 스케줄러 없는 지연 평가). 그래서 목록
 * 응답이 "이번 조회에서 몇 건이 자동 폐기됐는지"를 함께 알려준다 — 말없이 사라지면
 * 사용자는 재고가 왜 줄었는지 알 수 없다.
 */
export interface InventoryListDto {
  items: InventoryItemDto[]
  /** 이번 조회에서 자동 폐기된 건수. 0 이면 배너를 띄우지 않는다. */
  autoDiscarded: number
}

export type InventorySort = 'expiry' | 'name' | 'recent'

export interface InventoryListQuery {
  location?: StorageLocation | 'ALL'
  sort?: InventorySort
}

/**
 * 등록 입력. **이름만으로 저장된다**(§7-3 빠른 추가) — 나머지는 나중에 채운다.
 *
 * `totalPrice` 로 받아 **단가로 환산해 저장**한다. 사용자는 영수증의 총액을 알지 단가를
 * 모른다. 서버가 나누므로 화면이 계산을 중복 구현하지 않는다.
 */
export interface InventoryInput {
  name: string
  quantity?: number
  unit?: string
  location?: StorageLocation
  expiresAt?: string | null
  purchasedAt?: string | null
  memo?: string | null
  /** 구매 **총액**(원). 단가가 아니다. 모르면 생략. */
  totalPrice?: number | null
  /**
   * 영양(task-015). **다섯 칸을 함께 보낸다** — 일부만 보내면 400 이다.
   * `null` 을 보내면 **지운다**(수정에서 "출처를 잘못 붙였으니 비운다"가 가능해야 한다).
   * 생략하면 손대지 않는다.
   *
   * 값은 이름 검색(`POST /api/nutrition/lookup`) · 바코드(`BarcodeProductDto`) ·
   * 영양성분표 사진(`POST /api/nutrition/label`) 셋 중 하나에서 오거나 직접 입력이다.
   * 세 경로 모두 `lib/inventory/nutrition.ts` 의 순수 함수로 이 모양을 만든다 —
   * 나눗셈이 화면마다 따로 구현되면 같은 라벨이 화면마다 다른 값이 된다.
   */
  nutrition?: IngredientNutritionInput | null
}

export type InventoryPatch = Partial<InventoryInput>

/** 사용/폐기/추가 후 공통 응답 — 목록을 통째로 다시 준다(부분 갱신 금지). */
export interface InventoryMutationDto {
  items: InventoryItemDto[]
  autoDiscarded: number
  /** 방금 만든/바꾼 항목. 전량 소비로 사라졌으면 null. */
  item: InventoryItemDto | null
}

/** `POST /api/inventory/:id/consume` — 수량을 비우면 전량으로 본다. */
export interface ConsumeInput {
  quantity?: number | null
}

/** `POST /api/inventory/:id/discard` */
export interface DiscardInput {
  quantity?: number | null
  reason: DiscardReason
  /** `OTHER` 면 필수(`discardNeedsNote`). */
  note?: string | null
}

/**
 * `POST /api/inventory/events/:id/revert` — 폐기 되돌리기.
 *
 * **새 유통기한을 반드시 받는다.** 그대로 두면 `expiresAt` 이 여전히 과거라 다음 조회의
 * sweep 에서 **또 자동 폐기된다** — 되돌리기가 무한 반복되는 구조적 결함이 된다(§7-3).
 */
export interface RevertInput {
  /** YYYY-MM-DD, 또는 `null` = 기한 없음. **생략은 허용하지 않는다.** */
  expiresAt: string | null
}

// ── 사용/폐기 이력 (S6c) ───────────────────────────────────────────────

export interface InventoryEventDto {
  id: string
  type: InventoryEventType
  name: string
  quantity: number
  unit: string
  location: StorageLocation
  reason: DiscardReason | null
  reasonNote: string | null
  /** 시스템이 유통기한으로 버린 건 — 화면에서 `자동` 배지로 사용자가 버린 것과 구분한다. */
  auto: boolean
  /** 되돌린 폐기는 행이 남고 이 값이 찍힌다. 폐기율 집계에서 빠진다. */
  revertedAt: string | null
  at: string
}

export type HistoryPeriod = 'week' | 'month' | 'all'
export type HistoryFilter = 'all' | 'consume' | 'discard' | 'add'

export interface HistoryQuery {
  period?: HistoryPeriod
  filter?: HistoryFilter
}

/** 날짜별 그룹 — 화면이 다시 묶지 않도록 서버가 묶어 준다. */
export interface HistoryDayDto {
  /** YYYY-MM-DD (KST) */
  date: string
  events: InventoryEventDto[]
}

export interface HistoryDto {
  days: HistoryDayDto[]
  /** 기간 요약. **되돌린 폐기는 `discard` 에서 빠진다.** */
  summary: {
    consume: number
    discard: number
    /** 폐기율 = 폐기 / (사용 + 폐기). 분모가 0 이면 null — 0% 로 쓰면 "안 버렸다"로 읽힌다. */
    discardRate: number | null
  }
}

// ── 장보기 (Phase 4) ───────────────────────────────────────────────────
//
// **완료 반영은 증분이 아니라 전량 재계산이다**(§7-3). 체크를 풀고 다시 완료하면 재고·단가가
// 장보기 이전 값으로 **정확히** 돌아가야 한다. "바뀐 것만 갱신"으로 만들면 되돌리는 경로가
// 빠져 요약 숫자만 바뀌고 개별 재료 배지는 `보유` 에 남는다(데모 v5 에서 실제로 발생).

export type ShoppingItemSource = 'RECIPE' | 'MANUAL'
export const SHOPPING_SOURCE_LABEL: Record<ShoppingItemSource, string> = {
  RECIPE: '레시피',
  MANUAL: '직접 추가',
}

export interface ShoppingItemDto {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  /** 구매 **총액**(원). 화면 입력란에는 천단위 콤마를 넣지 않는다 — 숫자 키패드 수정을 방해한다. */
  totalPrice: number | null
  checked: boolean
  /** 어디서 왔는지. 레시피 재료가 아닌 항목이 섞여도 왜 있는지 바로 알 수 있어야 한다. */
  source: ShoppingItemSource
  /** 대체 재료명(예: '두부' 대신 '연두부'). 비어 있으면 원래 이름 그대로 산 것이다. */
  substitute: string | null
}

export interface ShoppingListDto {
  id: string
  title: string
  recipeId: string | null
  recipeTitle: string | null
  items: ShoppingItemDto[]
  /** 파생: 체크된 항목 총액 합. 표시에만 콤마를 쓴다. */
  checkedTotal: number
  completedAt: string | null
  createdAt: string
}

export interface ShoppingListMutationDto {
  list: ShoppingListDto
}

export interface ShoppingItemInput {
  name: string
  quantity?: number | null
  unit?: string | null
  totalPrice?: number | null
  substitute?: string | null
}

export type ShoppingItemPatch = Partial<ShoppingItemInput> & { checked?: boolean }

/**
 * `POST /api/shopping/:id/complete` — 체크된 항목을 재고에 반영한다.
 *
 * **두 번 눌러도 결과가 같아야 한다(멱등).** 그리고 체크를 모두 풀고 다시 완료하면 재고가
 * 장보기 이전 값으로 돌아가야 한다 — 그래서 서버는 "이전에 반영한 것"을 먼저 되돌린 뒤
 * 현재 체크 상태로 새로 반영한다.
 */
export interface ShoppingCompleteDto {
  list: ShoppingListDto
  /** 반영 후 재고 — 화면이 다시 조회하지 않아도 되도록 함께 준다. */
  items: InventoryItemDto[]
  /** 이번 반영으로 재고에 들어간(또는 합쳐진) 항목 수. 되돌리기만 한 경우 0. */
  applied: number
}

// ── 레시피 재료비 (Phase 4, §7-3) ──────────────────────────────────────

/**
 * 레시피 재료 총액. **아는 만큼만 말한다.**
 *
 * 재고가 없거나·가격 미입력이거나·단위 계열이 달라 환산이 안 되는 재료는 **뺀다.** 그리고
 * 몇 개를 왜 뺐는지 함께 준다 — 총액만 덩그러니 보여주면 사용자는 그게 전체 비용인 줄 안다.
 * 하나라도 빠졌으면 화면은 `5,100원~` 처럼 부분값으로 표시하고, **'1만원 이하' 추천 조건에서는
 * 이 레시피를 제외한다**(모르면서 싸다고 하지 않는다).
 */
export interface RecipeCostDto {
  /** 계산에 성공한 재료들의 합(원). 하나도 없으면 0 이 아니라 null. */
  total: number | null
  countedCount: number
  ingredientCount: number
  excluded: {
    /** 냉장고에 그 재료가 아예 없음 */
    noStock: number
    /** 재고는 있는데 단가를 모름 */
    noPrice: number
    /** 질량↔부피처럼 계열이 달라 환산 불가(`1큰술` 이 `1통` 의 몇 분의 일인지 알 수 없다) */
    unitMismatch: number
  }
  /** 화면에 그대로 쓰는 한 줄(예: `3/7개 기준 · 제외 재고 없음 2·단위 다름 2`). */
  note: string
}

// ── Phase 4 보강 (Leader, 구현 보고 반영) ──────────────────────────────

/**
 * 폐기율 표시 문구. **`discardRate` 는 0~1 비율이지 퍼센트가 아니다.**
 *
 * 데모(`discardRate()`)는 퍼센트 정수를 만들고 서버는 비율을 준다 — 화면이 그대로 찍으면
 * `32%` 가 `0.32%` 로 나간다. 눈으로는 "숫자가 나오니까 맞나 보다" 하고 넘어가기 쉬운
 * 종류의 어긋남이라, 문자열 만드는 일을 **계약 한 곳**에 둔다.
 *
 * 분모가 0 이면(`null`) `-` 다. `0%` 로 쓰면 "안 버렸다"로 읽힌다.
 */
export function formatDiscardRate(rate: number | null): string {
  if (rate === null) return '-'
  return `${Math.round(rate * 100)}%`
}

/** `GET /api/shopping` — 목록. 다른 목록 응답과 같은 `{ items }` 봉투다. */
export interface ShoppingListsDto {
  items: ShoppingListDto[]
}

/**
 * `GET /api/inventory/deduct?recipeId=&servings=` — 식사기록을 레시피로 저장한 뒤 띄우는
 * **재료 차감 제안**(§7-5).
 *
 * **단위가 다르면 수량을 추정하지 않는다** — `quantity=null`, `checked=false`, `note` 에
 * 이유를 적어 사용자가 직접 넣게 한다. 데모에서 `다진 마늘 1큰술` 이 `1통` 을 차감한
 * 결함이 실제로 있었다.
 */
export interface DeductSuggestionDto {
  itemId: string
  /** 재고 쪽 이름(차감 대상). 레시피 재료명과 다를 수 있다. */
  name: string
  unit: string
  stock: number
  /** 미리 채운 차감량. 단위가 달라 추정할 수 없으면 `null`(0 이 아니다). */
  quantity: number | null
  checked: boolean
  unitMismatch: boolean
  note: string | null
}

export interface DeductSuggestionListDto {
  recipeId: string
  recipeTitle: string
  servings: number
  items: DeductSuggestionDto[]
}

/** `POST /api/inventory/deduct` — 사용자가 확인한 항목만 실제로 차감한다. */
export interface DeductApplyInput {
  items: { itemId: string; quantity: number }[]
}

/**
 * 이력 조회 상한. 개인용 앱이라 페이징을 두지 않고 **최신 N건**만 준다 — 기간 칩으로
 * 좁히는 것이 실제 사용 방식이고, 무한 스크롤은 이 화면의 목적(되돌아보기)에 맞지 않는다.
 * 늘려야 할 만큼 데이터가 쌓이면 그때 커서 페이징을 붙인다.
 */
export const HISTORY_MAX = 500

/**
 * `POST /api/shopping` — 장보기 목록 만들기.
 *
 * `recipeId` 를 주면 그 레시피의 **부족 재료만** 자동으로 담긴다(보유분 제외). 판정은
 * 레시피 상세와 **같은 함수**(`recipes/match.ts`)를 쓴다 — 따로 두면 "상세에서는 부족인데
 * 장보기에는 안 담기는" 어긋남이 생긴다. 생략하면 빈 목록이다(직접 추가용).
 */
export interface ShoppingListInput {
  recipeId?: string | null
  title?: string
}

/** `GET|POST /api/shopping/:id` 계열 공통 봉투는 `ShoppingListMutationDto`(`{ list }`) 다. */

/**
 * `POST /api/inventory/events/:id/revert` 응답 — 다른 재고 변경과 같은
 * `InventoryMutationDto`(`{ items, autoDiscarded, item }`) 다.
 *
 * 되돌리기도 재고를 바꾸므로 **목록을 통째로** 돌려준다. 화면이 되돌린 한 건만 끼워 넣으면
 * 그 사이에 일어난 자동 폐기(sweep)를 놓친다.
 */

// ── 알림 메일 설정 (task-008) ──────────────────────────────────────────
//
// 발신·수신 주소를 **`.env` 가 아니라 화면에서** 바꿀 수 있어야 한다는 요구에서 나왔다
// (사용자: "추후에는 도메인의 메일을 가입해서 그걸 사용하는 것으로 변경"). 그래서 SMTP
// 접속값(호스트·계정·비밀번호)만 `.env` 에 남고, **주소 두 개는 `UserSetting` 에 저장**한다.
// 값이 없으면 `.env` 의 `SMTP_FROM`·`OWNER_EMAIL` 로 떨어진다.

/** 설정값의 출처. 화면이 "지금 무엇이 쓰이고 있는지"를 정확히 말하기 위해 필요하다. */
export type MailValueSource = 'setting' | 'env' | 'none'

export interface MailSettingsDto {
  /** SMTP 자격증명이 갖춰져 실제로 보낼 수 있는 상태인가. 화면 버튼 활성 판정과 동일 기준. */
  enabled: boolean

  /** 저장된 발신 표시 주소(`UserSetting['mail.from']`). 없으면 null. */
  from: string | null
  /** 저장된 수신 관리자 주소(`UserSetting['mail.adminEmail']`). 없으면 null. */
  adminEmail: string | null

  /** 실제로 From 헤더에 나가는 값(설정 없으면 `.env` 의 `SMTP_FROM`). */
  effectiveFrom: string | null
  /** 실제 수신자(설정 없으면 `.env` 의 `OWNER_EMAIL`). null 이면 관리자 메일이 안 나간다. */
  effectiveAdminEmail: string | null

  fromSource: MailValueSource
  adminSource: MailValueSource

  /**
   * SMTP 인증 계정 주소(`SMTP_USER`). **Gmail 제약 안내에 쓴다** —
   * 발신 주소가 이 값과 다르면 구글이 거절한다(별칭 등록분만 예외).
   * 미설정이면 null.
   */
  smtpUser: string | null
}

/**
 * `PUT /api/settings/mail` 본문. 보낸 키만 바꾼다.
 *
 * **빈 문자열·null 은 "설정 삭제"** 다 — 그러면 `.env`(`SMTP_FROM`·`OWNER_EMAIL`)로 떨어진다.
 * 화면은 이 동작을 문구로 알려야 한다("비우면 서버 기본값을 씁니다").
 */
export interface MailSettingsInput {
  from?: string | null
  adminEmail?: string | null
}

/** `POST /api/settings/mail/test` 응답. 🔒 요청 본문에는 수신자를 넣을 수 없다. */
export interface MailTestResultDto {
  ok: boolean
  /** 실패 사유(`@workspace/mail` 의 `MAIL_REASON`) 또는 SMTP 오류 요약. 성공이면 null. */
  reason: string | null
  /** 실제로 보낸 곳. 성공·실패 모두 채운다 — 어디로 갔는지 못 보면 확인이 안 된다. */
  sentTo: string | null
  /** 실제 From 헤더 값. Gmail 이 거절할 때 원인을 여기서 바로 본다. */
  sentFrom: string | null
  settings: MailSettingsDto
}

// ── 대체 재료 제안 (피드백 2-4) ────────────────────────────────────────

export interface SubstituteSuggestionDto {
  itemId: string
  /** 물어본 재료명(화면이 "무엇의 대체품인지" 다시 계산하지 않게 함께 준다). */
  name: string
  /** 제안. **마땅한 것이 없으면 `null`** — 억지로 채우지 않는 것이 정상 경로다. */
  substitute: string | null
  /** `식감이 비슷` 같은 아주 짧은 이유. 없으면 null. */
  note: string | null
}

export interface SubstituteSuggestionsDto {
  listId: string
  items: SubstituteSuggestionDto[]
  /** AI 를 실제로 불렀는지(false = 전부 캐시이거나 호출 실패). 로그·QA 용이다. */
  called: boolean
}

// ── 프로필 사진 (피드백 3-3) ───────────────────────────────────────────
//
// 레시피 영상·썸네일과 같은 규칙이다 — `DATA_ROOT` 를 정적 서빙하지 않고 **소유자 검사를
// 거치는 라우트**로만 내보낸다. 세션 사용자 자신의 사진이므로 경로에 id 가 필요 없다.

export function profileAvatarUrl(): string {
  return '/api/profile/avatar'
}

/** `POST|DELETE /api/profile/avatar` 응답 — 프로필을 통째로 다시 준다. */
export interface AvatarMutationDto {
  profile: ProfileDto
}

// ── 추천 (Phase 5, 설계안 §7-4) ────────────────────────────────────────
//
// **세 추천이 카드 하나를 공유한다.** '오늘 뭐먹지'·'냉장고 털기'가 같은 상세 시트·같은
// 등록 확인 시트·같은 `from-card` 로 흘러가므로, 카드마다 모양이 다르면 시트를 세 벌
// 만들게 된다(task-010 Leader 확정 계약).
//
// **카드는 레시피가 아니다** — 저장되지 않는다. 사용자가 '레시피로 등록'을 누른 순간에만
// `POST /api/recipes/from-card` 가 `Recipe` 를 만든다(§7-4-5 ④).

/** 카드 재료 한 줄. `owned` 는 LLM 의 말이 아니라 `lib/recipes/match.ts` 의 **결정적 판정**이다. */
export interface RecommendIngredientDto {
  name: string
  /** `200g` · `2큰술` 처럼 화면에 그대로 찍는 문자열. 모르면 null. */
  amount: string | null
  /** 파생: 지금 재고에 있는가(§7-4 (3)) */
  owned: boolean
}

export interface RecommendCardDto {
  /** 화면 키 전용. **저장하지 않는다**(카드는 레시피가 아니다). */
  id: string
  name: string
  cuisine: Cuisine
  difficulty: Difficulty
  cookTimeMin: number | null
  calories: number | null
  /** 한 줄 소개 — 덱 카드 본문 */
  summary: string
  ingredients: RecommendIngredientDto[]
  /** 조리순서 **요약**(3~6줄). 전체 레시피는 등록할 때 생성한다. */
  steps: string[]
  /** 재고 단가로 계산한 추정 재료비(못 내면 null — `0` 은 "공짜"로 읽힌다) */
  estimatedCost: number | null
  ownedCount: number
  missingCount: number
  /** 냉장고 털기 전용 — 임박(D-3 이내) 재료를 쓰면 그 이름들. 그 밖에는 항상 빈 배열 */
  expiringUsed: string[]
}

/** 카드 목록 공통 응답. `short` 가 true 면 화면이 "조건에 맞는 것이 N개뿐"이라고 말해야 한다. */
export interface RecommendCardsDto {
  cards: RecommendCardDto[]
  requested: number
  /** 요청 장수보다 적게 나왔나(§7-4-5 ②) */
  short: boolean
}

/** 칼로리만 방향이 반대인 조건이 있어(`1200kcal 이상`) 연산자를 값과 함께 보낸다(§7-4-5 ①). */
export interface CalorieCondition {
  op: 'lte' | 'gte'
  v: number
}

export interface RecommendTodayInput {
  cuisine: Cuisine | 'ALL'
  /** 분. null = 전체. 직접 입력도 이 칸으로 온다 */
  cookTimeMaxMin: number | null
  difficulty: Difficulty | 'ALL'
  calorie: CalorieCondition | null
  /** 정렬 조건이다(필터가 아니다) — 재고를 많이 쓰는 카드를 앞으로 보낸다 */
  preferInventory: boolean
  /**
   * 재료비 1만원 이하만. **재료비를 모르는 카드는 제외된다** — 모르면서 싸다고 하지
   * 않는다(§7-3 `inventory/cost.ts` 와 같은 규칙). 냉장고가 비어 있으면 전부 제외될 수 있고,
   * 그때는 `short:true` 와 함께 envelope `message` 로 이유가 온다.
   */
  budgetUnder10k: boolean
  /** 1~12 */
  count: number
  /** '다시 추천' — 이미 보여준 음식 이름. 서버가 프롬프트 제외 지시에 넣고 결과도 다시 거른다 */
  exclude: string[]
}

export interface RecommendFridgeInput {
  /** 쓸 재고 행 id. 빈 배열은 400 — "재고 전체 선택"은 화면이 id 를 다 실어 보낸다 */
  itemIds: string[]
}

export interface RecommendFridgeDto extends RecommendCardsDto {
  /**
   * 서버 2차 검증에서 **버린** 요리 수(§7-4-2 ③) — 화면은 "N개는 재고 밖 재료를 써서
   * 제외했습니다" 라고 말한다. 0 이 아니면 모델이 재료를 지어냈다는 뜻이다.
   */
  dropped: number
}

/** 계획표 초안 한 칸. **저장되지 않은 값**이다. */
export interface RecommendPlanCellDto {
  slot: MealSlot
  name: string
  calories: number | null
  /** 기존 레시피와 이름이 맞으면 연결한다(있으면 상세로 갈 수 있다). 없으면 null */
  recipeId: string | null
}

/**
 * 계획표 최대 일수 — **서버와 화면이 같은 숫자를 본다.**
 * 프롬프트 스키마(`ai/prompts/mealPlan.ts`)·서버 클램프·화면 안내가 전부 이 값에서 온다.
 * 따로 적어 두면 화면은 21일이라 안내하는데 서버가 14일로 자르는 일이 생긴다.
 */
export const MEAL_PLAN_MAX_DAYS = 14

export interface RecommendPlanInput {
  startDate: string
  /** startDate 포함 **최대 14일**로 서버가 클램프한다(클라이언트 값을 믿지 않는다) */
  endDate: string
  /** 복수 선택. 빈 배열은 400 */
  slots: MealSlot[]
}

export interface RecommendPlanDto {
  /** 초안이다 — **저장하지 않는다.** 사용자가 셀을 고친 뒤 저장을 눌러야 `MealPlan` 이 된다 */
  days: { date: string; cells: RecommendPlanCellDto[] }[]
  /** 프로필 연동 읽기 전용. 프로필이 비어 있으면 null */
  targetCalories: number | null
  /** 서버가 실제로 쓴 구간(클램프 결과) — 화면이 "14일로 줄였습니다"를 말할 수 있어야 한다 */
  startDate: string
  endDate: string
  /** 클라이언트가 보낸 endDate 가 잘렸는가 */
  clamped: boolean
}

/** `POST /api/recipes/from-card` — 카드 하나를 그대로 실어 보낸다. */
export interface RecipeFromCardInput {
  card: RecommendCardDto
}

// ── 식단 계획표 일괄 저장 (Phase 5) ────────────────────────────────────
//
// 셀마다 왕복하면 14일×4끼니 = 56 요청이고, 중간에 실패하면 **반만 저장된 계획표**가 남는다.
// 한 트랜잭션으로 그 구간·그 끼니를 통째로 바꾼다.

export interface MealPlanBulkCellInput {
  date: string
  slot: MealSlot
  recipeId?: string | null
  customName?: string | null
  calories?: number | null
}

export interface MealPlanBulkInput {
  startDate: string
  /** 서버가 **14일로 클램프**한다. 범위 밖 셀은 400 */
  endDate: string
  /** 이 끼니들만 갈아 끼운다. 선택하지 않은 끼니의 기존 계획은 건드리지 않는다 */
  slots: MealSlot[]
  cells: MealPlanBulkCellInput[]
}

export interface MealPlanBulkDto {
  /** 서버가 실제로 쓴 구간 */
  startDate: string
  endDate: string
  /** 새로 넣은 계획 수 */
  saved: number
  /** 지운 기존 계획 수 */
  removed: number
  /**
   * **이미 먹은 계획이라 건드리지 않은 칸 수.**
   * 먹음 체크가 켜진 계획에는 `MealLog` 가 매달려 있다 — 그걸 지우면 기록만 붕 뜨고
   * 새 계획이 `eaten:false` 로 들어와 그날 합계가 두 번 세어진다. 그 칸은 통째로 건너뛴다.
   */
  keptEaten: number
  /** 저장 뒤 그 구간·그 끼니의 계획 전부(화면이 다시 조회하지 않아도 되게) */
  plans: MealPlanDto[]
}

// ── 영상 찾기 (Phase 5) ────────────────────────────────────────────────
//
// 레시피 검색 결과가 없을 때 `yt-dlp ytsearch5` 로 후보를 뽑는다. 고르면 **기존 URL
// 인제스트**(`POST /api/recipes/ingest`)로 넘긴다 — 새 파이프라인을 만들지 않는다.

export interface VideoSearchInput {
  keyword: string
}

export interface VideoCandidateDto {
  url: string
  title: string
  uploader: string | null
  durationSec: number | null
  /** 외부(YouTube) 썸네일 주소. 우리 서버 파일이 아니다 — 화면이 그대로 `<img src>` 에 쓴다 */
  thumbUrl: string | null
}

export interface VideoSearchDto {
  results: VideoCandidateDto[]
}

// ── 분석 (Phase 6, 설계안 §7-6) ────────────────────────────────────────
//
// **한 번의 GET 으로 전부 받는다**(Leader 판단 ①). 타일·막대·도넛·식재료·지출을 따로
// 부르면 기간을 바꿀 때 **일부만 갱신된 화면**이 생긴다(Phase 4 에서 "요약 카운트만
// 바뀌고 배지는 그대로"로 겪은 그 병). 리포트만 별도인 이유는 그것이 **사용자가 눌러야
// 도는** 것이기 때문이다.
//
// **모든 숫자는 기간 슬라이스에서 파생한다 — 집계를 저장하지 않는다**(판단 ②,
// [[derived-state-not-incremental]]). 유일한 예외가 `NutrientReport` 이고 그건 LLM
// 호출 비용 때문이며, 그래서 `stale` 배지로 낡음을 드러낸다.

/** KDRI 권장 범위 대비 판정. **코드가 결정적으로 낸다 — LLM 에게 묻지 않는다**(판단 ③). */
export type MacroVerdict = 'LOW' | 'OK' | 'HIGH'

export const MACRO_VERDICT_LABEL: Record<MacroVerdict, string> = {
  LOW: '약간 낮음',
  OK: '적정',
  HIGH: '약간 높음',
}

/**
 * KDRI 에너지적정비율(§7-6-3 (2)). **화면과 서버가 같은 숫자를 봐야** 범례의 `권장 55–65%`
 * 와 판정 배지가 갈라지지 않는다 — 화면은 이 상수를 그대로 찍는다.
 */
export const KDRI_MACRO_RANGE: Readonly<Record<'carb' | 'protein' | 'fat', readonly [number, number]>> = {
  carb: [55, 65],
  protein: [7, 20],
  fat: [15, 30],
}

/** 분석 기간 기본값 — `최근 14일`(§7-6 기간 칩). 화면의 기본 칩과 같은 값이어야 한다. */
export const ANALYSIS_DEFAULT_DAYS = 14

/** 일별 막대 한 칸. 기록이 없는 날도 `calories: 0` 으로 **반드시** 들어온다. */
export interface AnalysisDailyDto {
  date: string
  calories: number
  /** 오늘인가 — 끼니가 남아 있어 최저로 잡히기 쉬우므로 화면이 `진행 중`을 덧붙인다. */
  today: boolean
  /**
   * 그날 **기록이 있었나.** `calories === 0` 과 구분해야 한다 — 0kcal 로 남긴 기록이 있는 날과
   * 아무것도 안 적은 날은 다르고, 둘을 합치면 달성일 분모가 하루씩 어긋난다.
   */
  recorded: boolean
}

/**
 * 권장 달성으로 보는 하한·상한 배수(데모 `renderAnalysis`).
 * **서버가 판정하고 화면은 문구만 만든다** — 숫자는 여기 한 곳에만 산다.
 */
/**
 * 분석이 한 번에 보는 최대 일수.
 *
 * `dates.MAX_RANGE_DAYS`(366)는 **모든 조회의 안전망**이고, 분석은 그보다 좁다 —
 * 180일이면 일별 막대 전체 폭이 3,638px 이고 그 위는 읽을 수 있는 그림이 아니다.
 * **서버와 화면이 같은 값을 본다**(Phase 5 의 `MEAL_PLAN_MAX_DAYS` 와 같은 이유:
 * 화면은 180 이라 안내하는데 서버가 366 을 받으면 둘이 조용히 갈라진다).
 */
export const ANALYSIS_MAX_DAYS = 180

export const ACHIEVE_LOW = 0.8
export const ACHIEVE_HIGH = 1.1

export interface AnalysisCalorieDto {
  /**
   * 일 평균·최고·최저는 **기록이 있는 날만** 놓고 낸다(데모 `rec=days.filter(x=>x.has)`).
   * 빈 날을 0 으로 함께 세면 최저가 영원히 0 이고 평균이 기간 길이에 끌려 내려간다.
   * 기록이 하루도 없으면 셋 다 `0` 이다 — 화면은 `logCount === 0` 으로 `—` 를 띄운다.
   */
  avg: number
  max: number
  min: number
  /** 권장 달성률(%) — **평균 기준**이다(`avg / target`). 프로필이 없으면 null */
  achievePct: number | null
  /** 기록이 있는 날 수 — 도넛 가운데(`13일`)와 달성일 분모가 이 값을 본다. */
  recordedDays: number
  /**
   * 권장에 **닿은 날 수**(`ACHIEVE_LOW`~`ACHIEVE_HIGH` 배). 권장값이 없으면 null.
   *
   * **판정을 서버가 하는 이유**: 탄단지 KDRI 판정과 같다(task-011 판단 ③). 배수 기준이 화면에
   * 박히면 같은 데이터에서 화면마다 다른 답이 나오고, 기준을 고칠 때 한 곳만 고쳐진다.
   */
  achieveDays: number | null
  /** 기간 **마지막 날** 기준 권장 칼로리(체중이 바뀌면 날마다 달라진다). 미완성 프로필이면 null. */
  target: number | null
  /** 하루도 빠짐없이 채운다 — 기록 없는 날은 0 이어야 막대가 안 비뚤어진다 */
  daily: AnalysisDailyDto[]
}

export interface AnalysisMacrosDto {
  carbG: number
  proteinG: number
  fatG: number
  /**
   * 열량 기여 비율(%). **합이 정확히 100 이다** — 지방이 나머지를 받는다(데모와 같은 식).
   * 탄단지가 전부 0이면 셋 다 0 이고, 그때 `verdict` 는 전부 `LOW` 가 된다(0% 는 실제로
   * 권장 범위 아래다). 화면은 `carbG+proteinG+fatG === 0` 이면 도넛 대신 `—` 를 보여준다.
   */
  carbPct: number
  proteinPct: number
  fatPct: number
  /** KDRI 권장 범위와 **결정적** 비교(LLM 아님) — 탄 55~65 · 단 7~20 · 지 15~30 */
  verdict: { carb: MacroVerdict; protein: MacroVerdict; fat: MacroVerdict }
}

export interface AnalysisDiscardReasonDto {
  reason: DiscardReason
  count: number
}

export interface AnalysisInventoryDto {
  added: number
  consumed: number
  discarded: number
  /**
   * 폐기율 = 폐기 / (소비+폐기). **0~1 비율이지 퍼센트가 아니다** — 화면은
   * `formatDiscardRate()` 를 쓴다. `revertedAt` 이 있는 건은 제외한다(§7-6-3 (3)).
   * 분모가 0 이면 null — `0` 으로 주면 "안 버렸다"로 읽힌다.
   */
  discardRate: number | null
  /** **지금** 재고 중 유통기한 D-3 이내 품목 수. 기간이 아니라 현재 상태다. */
  expiringSoon: number
  /** 많은 사유부터. 폐기가 없으면 빈 배열. */
  discardReasons: AnalysisDiscardReasonDto[]
}

/** 지출 목록 한 줄. 품목 상세는 `GET /api/shopping/:id` 로 따로 연다(S12b 시트). */
export interface AnalysisSpendingListDto {
  id: string
  /** 완료한 날(KST). 만든 날이 아니라 **산 날**이다. */
  date: string
  title: string | null
  /** 실제로 산(체크된) 품목 수 — 금액과 같은 기준이어야 "3개 품목 · 0원"이 안 생긴다. */
  itemCount: number
  /** 체크된 품목 금액 합(원). 금액을 안 적은 품목은 0 으로 세지 않고 빠진다. */
  total: number
}

export interface AnalysisSpendingDto {
  /** 합계·건수는 **기간 전체** 기준이다 — 쪽을 넘길 때마다 달라 보이면 안 된다(§7-6-2). */
  total: number
  count: number
  /** 기간의 완료된 장보기 **전부**(최신순). 5건씩 끊는 페이지 조작은 화면이 한다. */
  lists: AnalysisSpendingListDto[]
}

export interface AnalysisDto {
  from: string
  to: string
  calorie: AnalysisCalorieDto
  macros: AnalysisMacrosDto
  inventory: AnalysisInventoryDto
  spending: AnalysisSpendingDto
  /** 기간 내 기록 수 — 리포트 stale 판정의 기준값이다 */
  logCount: number
}

// ── 부족 영양소 리포트 (§7-6-1) ────────────────────────────────────────
//
// **자동으로 돌지 않는다.** 같은 기간을 다시 열면 저장본을 준다. 기록 수가 달라지면
// `stale:true` 로 알리고 **사용자가 `다시 분석` 을 눌러야** 새로 쓴다.

export interface NutrientReportInput {
  from: string
  to: string
  /** `다시 분석` 을 눌렀을 때만 true — 기본은 캐시를 그대로 준다 */
  force?: boolean
}

export interface NutrientReportDto {
  periodKey: string
  summary: string
  findings: string[]
  advice: string[]
  /** 근거(무엇을 보고 말했는가) — 화면은 **접어 둔다** */
  basis: string[]
  /** 이 리포트를 쓸 때의 기록 수 */
  logCount: number
  /** 지금 기록 수와 다른가 → `기록이 바뀜` 배지 */
  stale: boolean
  createdAt: string
}

/**
 * `GET /api/analysis/nutrient-report?from=&to=` — **저장본만** 읽는다(LLM 을 부르지 않는다).
 * 없으면 `report: null` 이고 화면은 `분석 전` 배지를 띄운다. 기간을 바꿀 때마다 이걸
 * 부르면 되고, 새로 쓰는 것은 `POST` 뿐이다.
 */
export interface NutrientReportReadDto {
  report: NutrientReportDto | null
  /** 지금 기간의 기록 수 — 리포트가 없을 때 "기록 N건을 읽고 씁니다" 문구에 쓴다. */
  logCount: number
}

// ── 영양정보 웹검색 (§8-1) ─────────────────────────────────────────────

export interface NutritionLookupInput {
  name: string
}

export interface NutritionLookupDto {
  name: string
  /** 이 값들의 기준량. 화면은 **1단위당 값**으로 환산해 보관하고 양이 바뀌면 다시 곱한다. */
  amount: number
  unit: string
  calories: number
  carbG: number
  proteinG: number
  fatG: number
  /** **반드시 화면에 표시한다** — 사이트마다 편차가 커 사용자가 판단해야 한다 */
  source: string
  /** 캐시에서 왔나 — 화면이 "저장된 값"과 "방금 검색"을 구분한다 */
  cached: boolean
}

// ── 영양성분표 사진 읽기 (task-015 · §8-1) ─────────────────────────────
//
// **URL 입력은 만들지 않는다** — Leader 가 실측으로 막힌 것을 확인했다(쿠팡·SSG 403,
// 컬리는 200 이지만 HTML 에 영양정보가 **0건**인 클라이언트 렌더링 페이지). 받는 것과
// 데이터를 얻는 것은 다른 문제고, 이건 배달앱 때(task-013)와 같은 결론이다.
//
// 대신 **인쇄된 글자를 읽는다.** `photoCalorie`(사진에서 양을 *추정*)와 성격이 다르다 —
// 정답이 라벨에 적혀 있으므로 모델에게 **읽기만** 시키고 지어내기를 시키지 않는다
// (`orderScreenshot` 과 같은 성격이고, 그건 실물 스크린샷에서 잘 동작했다).
//
//   POST /api/nutrition/label   multipart/form-data: file
//     → NutritionLabelReadDto
//
// 업로드·저장·소유자 검사·형식 판정은 **사진 칼로리와 같은 경로**(`savePhoto`)를 쓴다.
// 다만 읽고 나면 **그 자리에서 파일을 지운다** — 라벨 사진을 참조하는 기록이 없어서
// 남겨 둘 이유가 없다(`sweepOrphanPhotos` 의 24시간을 기다릴 것도 없다).

/**
 * 라벨 한 장에서 읽은 결과.
 *
 * ## 🔴 **기준량을 못 읽으면 숫자도 주지 않는다**(판단 ①)
 *
 * `found: false` 면 `basis`·`nutrition` 이 **둘 다 `null`** 이다. 숫자만 채운 부분 성공은
 * 없다 — 기준 없는 `120kcal` 는 의미가 없는 숫자이고, 그것이 저장되면 사용자는 그것이
 * **라벨에서 읽은 값인 줄 안다.** 그게 더 나쁘다.
 *
 * **빈 결과는 오류가 아니다**(`orderScreenshot` 과 같은 규약) — 라벨이 아닌 사진이거나
 * 글자가 흐리면 정상적으로 `found: false` 가 나오고, 화면은 직접 입력으로 잇는다.
 * 그래서 이 응답은 **200** 이다.
 */
export interface NutritionLabelReadDto {
  /** 기준량과 수치를 **둘 다** 읽었는가. false 면 아래 두 칸은 null 이다. */
  found: boolean
  /** 무엇 기준이었는가 — 화면이 `1회 제공량 30g 기준` 같은 문구를 만든다. */
  basis: NutritionBasisKind | null
  /**
   * 읽은 값. `source` 는 서버가 붙인다(`제품 라벨 · 1회 제공량`) — 화면이 지어내지 않는다.
   * 그대로 `InventoryInput.nutrition` 으로 보내면 저장된다.
   */
  nutrition: IngredientNutritionDto | null
}

// ── 사진 칼로리 (§7-5) ─────────────────────────────────────────────────
//
// **사진은 저장 전까지 `MealLog` 가 아니다**(판단 ④). 추정 결과를 바로 기록으로 만들면
// 사용자가 항목을 고치기도 전에 달력에 남는다.

export interface PhotoItemDto {
  name: string
  amount: number
  unit: string
  /** **1단위당** 값 — 사용자가 양을 바꾸면 화면이 곱한다(§8-1·§7-5 같은 규칙) */
  perUnit: Macros
}

export interface PhotoEstimateDto {
  /** 저장된 사진의 참조. 아직 MealLog 가 아니다 — 사용자가 저장을 눌러야 기록이 된다 */
  photoPath: string
  items: PhotoItemDto[]
  totals: Macros
}

// ── 배달 주문내역 스크린샷 (task-013) ──────────────────────────────────
//
// **같은 라우트(`POST /api/meals/photo`)의 다른 모드다.** 업로드·저장·소유자 검사·형식
// 판정이 이미 거기 있으므로 새 라우트를 만들지 않는다 — `mode=order` 한 필드로 갈린다.
//
//   mode 없음 · `food` → `PhotoEstimateDto` (기존 동작, **기본값은 바뀌지 않는다**)
//   mode `order`       → `OrderScreenshotReadDto`

export type MealPhotoMode = 'food' | 'order'

/**
 * 주문내역에서 **읽은** 한 줄. `PhotoItemDto` 와 **일부러 다르다**:
 *
 * | | `PhotoItemDto` | 여기 |
 * |---|---|---|
 * | 모델이 한 일 | 음식을 알아보고 **양을 추정** | 인쇄된 **글자를 읽음** |
 * | `perUnit`(영양) | 있다 — 모델이 추정한 값 | **없다** |
 * | `amount`/`unit` | 있다 | **없다** — 주문 수량(`quantity`)뿐이다 |
 *
 * 배달 주문내역에는 영양정보가 인쇄돼 있지 않다. 그래서 이 응답에는 **숫자가 하나도 없고**,
 * 영양은 화면이 항목마다 `POST /api/nutrition/lookup`(웹검색 · **출처가 붙는다**)으로 따로
 * 채운 뒤 `MealItemInput`(= `PhotoItemDto` 와 같은 모양)으로 완성해 저장한다.
 * 두 DTO 를 합치면 `perUnit` 이 **채워지지 않은 채** 저장 경로로 흘러가고, 화면은 그것이
 * "0kcal 로 추정된 값"인지 "아직 안 찾은 값"인지 구분할 수 없다.
 */
export interface OrderScreenshotItemDto {
  /** 화면에 인쇄된 메뉴 이름 그대로. 사용자가 고칠 수 있고, 고친 뒤에 영양을 찾는다. */
  name: string
  /** 주문 수량(정수 ≥ 1). 화면에 표기가 없으면 1 이다. */
  quantity: number
}

export interface OrderScreenshotReadDto {
  /** 저장된 스크린샷의 참조. 사진과 **같은 자리**에 둔다(판단 ③ — 영수증 역할) */
  photoPath: string
  /**
   * **빈 배열은 정상 결과다**(판단 ④). 못 읽었으면 지어내지 않고 비워서 돌려주고,
   * 화면은 "메뉴를 찾지 못했다"로 안내한 뒤 직접 입력으로 잇는다.
   */
  items: OrderScreenshotItemDto[]
}

// ⚠️ **Leader 확인 필요 — 사진을 기록으로 잇는 두 조각이 아직 없다**(task-011 서버 인계).
//
// ① `MealLogInput` 에 `photoPath` · `items` 가 없고 `POST /api/meals` 도 받지 않는다.
//    판단 ④ 의 "저장을 누를 때 `MealLog.photoPath` 로 연결한다"가 성립하려면
//    `src/app/api/meals/route.ts` 와 `src/lib/meals/day.ts` 가 두 필드를 받아야 한다
//    (경로 소유자 검사는 `lib/analysis/photo.ts` 의 `assertOwnedPhotoPath` 를 쓰면 된다).
//    두 파일 모두 이번 task 의 서버 담당 범위 밖이라 **계약에 필드를 넣지 않았다** —
//    받지도 않는 필드를 계약에 적으면 화면이 보내고 조용히 버려진다.
// ② 저장된 사진을 **다시 보여줄 경로**가 없다(`photoPath` 는 DATA_ROOT 상대 경로라
//    `<img src>` 에 그대로 못 쓴다). 추정 시트는 방금 찍은 파일을 `URL.createObjectURL`
//    로 보여주면 되지만, 지난 기록의 사진을 보려면 `GET /api/meals/:id/photo` 류가
//    필요하다(`serveStoredFile` + 소유자 검사, `api/profile/avatar` 와 같은 모양).

// ── SNS 공유 (Phase 7 · §7-1(6) · §10) ─────────────────────────────────
//
// 상세화면 → 공유 → **화면이** 1080×1350 카드를 `html-to-image` 로 만들고, 서버는 그
// 산출물을 보관하고 **기록만 남긴다**. 서버에서 이미지를 그리지 않는다(헤드리스 브라우저를
// 들일 이유가 없다 — 미리보기와 저장본이 같은 DOM 이어야 한다는 것이 designer 가이드 §3-1).
//
//   POST /api/recipes/:id/share-card      multipart/form-data
//     IMAGE : file(PNG|JPEG) [+ kind=IMAGE] [+ caption]
//     VIDEO : kind=VIDEO [+ caption]      ← **파일을 올리지 않는다**
//   GET  /api/files/share/:id             → 저장된 산출물(소유자만, Range 지원)
//
// **영상은 새 파이프라인을 만들지 않는다**(Leader 판단 ③). Phase 3 이 저장해 둔 원본 mp4 를
// 그대로 가리키므로 화면은 30MB 를 다시 업로드하지 않는다 — `kind=VIDEO` 한 줄이면 된다.
//
// `SharePost` 는 **기록이지 캐시가 아니다**(Leader 판단 ④). 같은 레시피를 두 번 공유하면
// 두 행이 남는다 — "언제 무엇을 내보냈는가"가 이 모델의 목적이므로 화면도 중복을 막지 않는다.

export type ShareKind = 'IMAGE' | 'VIDEO'

/**
 * 카드 이미지 상한 8MB.
 *
 * 실측 근거(designer §9 ④ · Leader 판단 ④): 1080×1350 카드는 사진 배경 PNG 가 2~4MB,
 * JPEG q0.92 가 ~300KB 다. 두 배 여유를 두되 무제한으로 열어 두지는 않는다 — 화면이
 * `pixelRatio: 1` 을 넘기지 않으면 S25+ 에서 2835×3544 짜리가 올라온다(가이드 §12-6).
 * 그건 **1080×1350 산출물이 아니므로** 여기서 걸리는 편이 낫다.
 */
export const SHARE_IMAGE_MAX_BYTES = 8 * 1024 * 1024

/**
 * 캡션 상한. 제목(`TITLE_MAX`)과 같은 값이고 **화면 `maxLength` 와 서버 검증이 같은 숫자를
 * 본다** — 두 숫자가 갈라지면 화면에서 다 쓴 캡션이 저장에서 400 으로 튕긴다.
 */
export const SHARE_CAPTION_MAX = 200

export interface SharePostDto {
  id: string
  recipeId: string
  kind: ShareKind
  /**
   * 저장된 산출물의 **서빙 주소**.
   *
   * `SharePost.assetPath`(= `DATA_ROOT` 안의 서버 경로)는 응답에 싣지 않는다. 경로가 나가면
   * 그 트리의 생김새가 드러나고, 바로 옆에 `users/<id>/cookies/`(그 계정의 인스타그램 로그인
   * 자격)가 있다 — `recipeVideoUrl`·`profileAvatarUrl` 과 같은 판단이다.
   */
  url: string
  caption: string | null
  createdAt: string
}

/** 화면은 경로를 조립하지 말고 이 헬퍼를 쓴다(소유자 검사 라우트 — 남의 것은 404). */
export function shareAssetUrl(shareId: string): string {
  return `/api/files/share/${encodeURIComponent(shareId)}`
}
