/**
 * 영양성분표 사진 읽기 — `POST /api/nutrition/label`(task-015, 설계안 §8-1).
 *
 * ── **URL 방식은 만들지 않는다** ─────────────────────────────────────────────
 * Leader 가 실측으로 막힌 것을 확인했다: 쿠팡·SSG 는 `robots.txt` 조차 403, 컬리는 허용
 * 하는데도 받아 온 HTML 에 `칼로리`·`탄수화물` 이 **0건**(클라이언트 렌더링). **받는 것과
 * 데이터를 얻는 것은 다른 문제다** — 배달앱 때(task-013)와 같은 결론이다.
 *
 * ── 왜 사진이 오히려 맞나 ────────────────────────────────────────────────────
 * 영양성분표는 **인쇄된 글자**다. 사진에서 양을 추정하는 것(`analysis/photo.estimatePhoto`)
 * 과 달리 **정답이 라벨에 적혀 있다** — 주문내역 읽기(task-013)와 같은 성격이고, 그건 실물
 * 배민 스크린샷에서 잘 동작했다. 모델에게 **읽기만** 시키고 지어내기를 시키지 않는다.
 *
 * ── 업로드 경로는 새로 짜지 않는다 ───────────────────────────────────────────
 * 저장·소유자 검사·형식 판정(앞머리 바이트 스니핑)은 `analysis/photo.savePhoto` 가 이미
 * 한다. 그래서 Read 권한 경계도 사진 칼로리와 똑같이 **그 사용자의 photos 디렉터리 하나**다
 * ([[claude-cli-read-scope]]).
 *
 * **다만 읽고 나면 그 자리에서 파일을 지운다.** 라벨 사진을 참조하는 기록이 없어서
 * (`MealLog.photoPath` 같은 자리가 없다) 남겨 둘 이유가 없고, 남기면 `sweepOrphanPhotos` 의
 * 24시간을 기다려 지워지는 **참조 없는 12MB 파일**이 된다. 응답에도 경로를 싣지 않는다 —
 * 아무도 못 쓰는 경로를 계약에 넣으면 화면이 그걸 저장하려 든다.
 *
 * ⚠️ 서버 전용 모듈. Claude CLI 비전 경유라 **CLI 인증이 만료되면 동작하지 않는다.**
 */
import type { IngredientNutritionDto, NutritionBasisKind, NutritionLabelReadDto } from '@/types/api'
import { analyzeImages } from '@/lib/ai/visionClient'
import { PHOTO_VISION_TIMEOUT_MS, savePhoto } from '@/lib/analysis/photo'
import { removeStoredFiles } from '@/lib/storage/removeStored'
import { NUTRITION_SOURCE_MAX, UNIT_MAX } from '@/lib/recipes/dto'
import {
  NUTRITION_LABEL_SCHEMA,
  buildNutritionLabelPrompt,
  nutritionLabelExtraCheck,
  type LabelBasisKind,
} from '@/lib/ai/prompts/nutritionLabel'
import { basisPhrase, isUsableBasisAmount, perUnitWithinLimits, toPerUnit } from '@/lib/inventory/nutrition'

/**
 * 못 읽은 결과 — **오류가 아니라 결과다.** 호출부는 이것을 200 으로 돌려준다.
 *
 * `toLabelReading` 이 **이 객체 자체를** 돌려주므로 얼린다. 안 얼리면 호출부 한 곳이
 * `dto.nutrition = ...` 로 손대는 순간 그 뒤의 **모든 빈 결과가 그 값을 갖게 된다** —
 * 요청 사이에 값이 새는 종류의 버그라 재현도 추적도 어렵다.
 */
export const EMPTY_LABEL_READING: NutritionLabelReadDto = Object.freeze({
  found: false,
  basis: null,
  nutrition: null,
})

/** 출처 접두어. 화면이 `제품 라벨 · 1회 제공량` 을 그대로 보여 준다(판단 ③). */
export const LABEL_SOURCE_PREFIX = '제품 라벨'

/**
 * 모델이 적어 준 단위를 **단위만 남긴다.**
 *
 * 프롬프트가 `g`·`ml` 만 적으라고 못박지만, 실제로는 `100g당`·`g당`·`(g)` 같은 표기가
 * 섞여 온다. 그대로 저장하면 `convert.canonicalUnit` 이 `g당` 을 모르는 단위로 보고
 * **레시피 재료가 이 값을 영영 못 물려받는다**(환산 불가로 조용히 빠진다). 여기서
 * 접어 두는 것이 유일하게 싼 방어다.
 */
export function normalizeBasisUnit(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let unit = raw.normalize('NFC').trim()
  // 숫자로 시작하는 표기(`100g`·`30 g`)에서 숫자를 떼고, 괄호를 벗기고, 조사를 뗀다.
  unit = unit.replace(/^[\d.,\s]+/, '').replace(/^\(|\)$/g, '')
  // ⚠️ `분` 을 떼면 안 된다 — `인분` 이 실제 단위다(`recipes/taxonomy.UNITS`). 조사처럼
  //    보이는 한 글자를 무르게 떼면 멀쩡한 단위가 반 토막 난다.
  unit = unit.replace(/(당|기준)$/u, '').trim()
  if (unit.length === 0 || unit.length > UNIT_MAX) return ''
  // 공백이 남아 있으면 단위가 아니라 문장이다(`회 제공량`). **단위 목록을 닫지는 않되**
  // (낯선 단위 하나 때문에 읽기 전체가 실패하면 안 된다) 문장은 거른다 — 그런 값이
  // 저장되면 환산이 영영 성립하지 않아 레시피가 못 물려받는다.
  if (/\s/u.test(unit)) return ''
  return unit
}

/** `TOTAL`/`SERVING`/`PER_100` 만 통과시킨다. `UNKNOWN`·낯선 값은 `null`(= 못 읽음). */
export function toBasisKind(raw: unknown): NutritionBasisKind | null {
  const value = raw as LabelBasisKind
  if (value === 'TOTAL' || value === 'SERVING' || value === 'PER_100') return value
  return null
}

/**
 * `제품 라벨 · 1회 제공량 30g` · `제품 라벨 · 100g당`.
 *
 * **기준량을 문자열에도 싣는다.** 중복 같지만 그렇지 않다 — 이 출처는 레시피 재료로
 * 물려받을 때 `냉장고 · 제품 라벨 · 1회 제공량 30g` 으로 따라가는데, 그쪽에는
 * `basisAmount` 칸이 없다(`RecipeIngredient` 는 `nutritionSource` 한 줄뿐이다).
 * 문자열에 없으면 재료 화면에서 **무슨 기준이었는지 영영 알 수 없다.**
 *
 * 80자 상한은 `RecipeIngredient.nutritionSource` 와 같은 값이다.
 */
export function labelSource(kind: NutritionBasisKind, basisAmount: number, basisUnit: string): string {
  return `${LABEL_SOURCE_PREFIX} · ${basisPhrase(kind, basisAmount, basisUnit)}`.slice(
    0,
    NUTRITION_SOURCE_MAX,
  )
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/**
 * 모델 응답 → `NutritionLabelReadDto`.
 *
 * **계약을 두 번 믿지 않는다**(`analysis/photo.toOrderItems` 와 같은 규약). ajv 와
 * `nutritionLabelExtraCheck` 가 이미 모양을 보장하지만, 여기서 **같은 조건을 다시 본다** —
 * 스키마가 바뀌거나 provider 가 교체돼도 이 함수를 지난 값은 언제나
 * "기준량이 있는 값" 아니면 "빈 결과" 둘 중 하나다.
 *
 * 🔴 **판단 ① 의 마지막 관문이다.** `found` 가 true 라도 기준 종류·기준량·기준단위 중
 * 하나라도 없으면 **숫자를 통째로 버린다.** 숫자만 채운 부분 성공은 만들지 않는다.
 */
export function toLabelReading(raw: unknown): NutritionLabelReadDto {
  const d = raw as Record<string, unknown> | null
  if (d === null || typeof d !== 'object') return EMPTY_LABEL_READING
  if (d.found !== true) return EMPTY_LABEL_READING

  const basis = toBasisKind(d.basis)
  if (basis === null) return EMPTY_LABEL_READING

  const basisAmount = d.basisAmount
  if (!isUsableBasisAmount(basisAmount)) return EMPTY_LABEL_READING

  const basisUnit = normalizeBasisUnit(d.basisUnit)
  if (basisUnit === '') return EMPTY_LABEL_READING

  const perUnit = toPerUnit(
    {
      calories: readNumber(d.calories),
      carbG: readNumber(d.carbG),
      proteinG: readNumber(d.proteinG),
      fatG: readNumber(d.fatG),
    },
    basisAmount,
  )
  // `toPerUnit` 은 기준량이 0 이면 null 을 준다(위에서 이미 걸렀다). 상한 초과는 자릿수
  // 오독(`3500kcal` 을 `35000` 으로)이라 **버린다** — 그 값이 저장되면 그날 분석 전체가
  // 무의미해지고, 사용자는 그것이 라벨에서 읽힌 값인 줄 안다.
  if (perUnit === null || !perUnitWithinLimits(perUnit)) return EMPTY_LABEL_READING

  const nutrition: IngredientNutritionDto = {
    perUnit,
    basisAmount,
    basisUnit,
    source: labelSource(basis, basisAmount, basisUnit),
  }
  return { found: true, basis, nutrition }
}

/**
 * 라벨 사진 한 장 → 기준량 + 1단위당 영양.
 *
 * **못 읽어도 던지지 않는다**(`readOrderScreenshot` 과 같은 규약 · 완료 기준 4). 라벨이
 * 아닌 사진이면 빈 결과가 정상이고, 화면은 그대로 직접 입력으로 잇는다.
 *
 * **파일은 성공·실패 모두 지운다** — 응답에 경로가 실리지 않으므로 아무도 참조할 수 없다.
 */
export async function readNutritionLabel(userId: string, file: File): Promise<NutritionLabelReadDto> {
  const photoPath = await savePhoto(userId, file)

  try {
    const { data } = await analyzeImages<unknown>({
      paths: [photoPath],
      prompt: buildNutritionLabelPrompt(),
      schema: NUTRITION_LABEL_SCHEMA,
      extraCheck: nutritionLabelExtraCheck,
      timeoutMs: PHOTO_VISION_TIMEOUT_MS,
      // 사용자가 등록 시트에서 기다리고 있다 — 백그라운드 잡 뒤로 밀지 않는다.
      priority: 'interactive',
    })
    return toLabelReading(data)
  } finally {
    // 읽었든 못 읽었든 참조가 없다. `await` 한다 — 응답 뒤로 미루면 요청이 끝난 프로세스
    // 상태에서 파일이 남는 경로가 생긴다(사진 칼로리와 달리 여기엔 살려 둘 이유가 없다).
    await removeStoredFiles([photoPath])
  }
}
