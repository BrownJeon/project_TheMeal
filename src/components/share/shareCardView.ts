/**
 * S5 공유 카드의 **순수 계산** — DOM 도 네트워크도 모르는 함수만 둔다(가이드 §10·§11-1).
 *
 * 여기 있는 값들이 "카드가 어떻게 생겼는가"의 단일 출처다. `ShareCard.tsx` 는 이 결과를
 * 그리기만 하고, 반대로 이 파일은 화면을 모른다 — 그래야 **줄 수를 재지 않고** 글자 수로
 * 분기하는 규칙을 테스트로 고정할 수 있다(가이드 §2-4).
 *
 * ⚠️ **측정하지 않는다.** `ResizeObserver`·`scrollHeight` 로 재서 줄이는 방식은 미리보기와
 * 저장본이 다른 순간을 만들고(레이아웃이 끝나기 전 한 프레임), 테스트가 안 된다.
 */
import { slotByHour } from '@/components/calendar/mealFlow'
import { fmtNum, todayIso } from '@/components/common/format'
import { SHARE_CAPTION_MAX, SLOT_LABEL } from '@/types/api'

// ── 좌표계 — 카드 안의 모든 치수는 1080-space 절대 px 다(가이드 §2-1) ───────────
//
// 폭을 기기별로 재서 레이아웃하면 **같은 레시피가 기기마다 다른 줄바꿈으로 저장된다.**
// 공유 카드는 UI 가 아니라 결과물이라, 누가 어디서 만들든 픽셀이 같아야 한다.

export const CARD_W = 1080
export const CARD_H = 1350
export const CARD_PAD = 62
/** 글이 쓸 수 있는 가로 = 1080 − 62×2. 아래 글자 수 예산이 전부 이 값에서 나온다. */
export const CARD_CONTENT_W = CARD_W - CARD_PAD * 2

/**
 * 한 글자의 가로 폭(em 기준 근사) — 한글·한자·가나는 1em, 그 외는 0.5em.
 *
 * 영문 제목이 한글 기준으로 잘리는 것을 막는다(`Creamy Garlic Pasta` 를 19자로 세면 두
 * 줄이 필요한 줄 알지만 실제로는 한 줄이다).
 *
 * 이모지(비 BMP)는 가이드 규칙 그대로 **0.5** 로 센다. 실제로는 1em 에 가깝지만, 예산이
 * 어긋나도 CSS `-webkit-line-clamp` 가 마지막 방어선이라 카드가 깨지지는 않는다.
 */
export function widthUnits(s: string): number {
  let units = 0
  for (const ch of s) {
    units += isWide(ch.codePointAt(0) ?? 0) ? 1 : 0.5
  }
  return units
}

function isWide(cp: number): boolean {
  return (
    (cp >= 0xac00 && cp <= 0xd7a3) || // 한글 음절
    (cp >= 0x1100 && cp <= 0x11ff) || // 한글 자모
    (cp >= 0x3130 && cp <= 0x318f) || // 호환 자모
    (cp >= 0x3040 && cp <= 0x30ff) || // 가나
    (cp >= 0x3400 && cp <= 0x4dbf) || // 한자 확장 A
    (cp >= 0x4e00 && cp <= 0x9fff) || // 한자
    (cp >= 0xf900 && cp <= 0xfaff) || // 한자 호환
    (cp >= 0xff01 && cp <= 0xff60) //   전각
  )
}

// ── 제목 — 재지 않고 두 단계로 정한다(가이드 §2-4) ──────────────────────────
//
//   ≤ 22 units → 84px · 2줄        (956 ÷ 84 = 11.4자/줄)
//   ≤ 42 units → 68px · 3줄        (956 ÷ 68 = 14.1자/줄)
//   > 42 units → 68px · 3줄 + 말줄임

export const TITLE_FONT_LARGE = 84
export const TITLE_FONT_SMALL = 68
export const TITLE_UNITS_2LINE = 22
export const TITLE_UNITS_3LINE = 42

export interface TitleLayout {
  fontSize: number
  lines: number
  /** 예산을 넘겨 잘라 낸 경우. */
  clamped: boolean
  /**
   * **실제로 그릴 문자열.** 예산을 넘으면 잘라 내고 `…` 를 붙인다.
   *
   * CSS `-webkit-line-clamp` 의 자동 말줄임에 기대지 않는 이유(2026-09-13 실측):
   * 200자 제목 카드에서 **3줄로 잘리기는 하는데 잘렸다는 표시가 없었다.** `html-to-image` 는
   * SVG `foreignObject` 로 그리는데 그 안에서 브라우저가 넣어 주는 `…` 가 살아남지 않는다.
   * 카드는 **사용자가 SNS 에 올리는 이미지**라 "뒤에 뭔가 더 있다"가 보여야 한다 —
   * 그래서 진짜 문자를 넣는다.
   */
  text: string
}

/** 예산(units)에 맞게 자르고 `…` 를 붙인다. `…` 자리(0.5 units)를 미리 빼 둔다. */
function clampToUnits(title: string, budget: number): string {
  const room = budget - widthUnits('…')
  let used = 0
  let out = ''
  for (const ch of title) {
    const w = widthUnits(ch)
    if (used + w > room) break
    used += w
    out += ch
  }
  // 잘린 끝의 공백은 `…` 앞에서 지저분해 보인다.
  return `${out.trimEnd()}…`
}

export function titleLayout(title: string): TitleLayout {
  const units = widthUnits(title)
  if (units <= TITLE_UNITS_2LINE) {
    return { fontSize: TITLE_FONT_LARGE, lines: 2, clamped: false, text: title }
  }
  if (units <= TITLE_UNITS_3LINE) {
    return { fontSize: TITLE_FONT_SMALL, lines: 3, clamped: false, text: title }
  }
  return {
    fontSize: TITLE_FONT_SMALL,
    lines: 3,
    clamped: true,
    text: clampToUnits(title, TITLE_UNITS_3LINE),
  }
}

// ── 재료 한 문단 — 3줄을 글자 예산으로 자른다(가이드 §2-7) ──────────────────
//
// 설계안 §7-1(6) 의 "재료 3줄"은 **재료 3개**가 아니라 재료 문단을 3줄로 제한한다는 뜻이다.
//   한 줄 = 956 ÷ 36 = 26.5 units → 3줄 = 79.7 units
//   `외 N개` 자리로 5 units 를 미리 빼서 **예산 74 units**

export const ING_FONT = 36
export const ING_BUDGET = 74
const ING_SEP = ' · '
/**
 * 구분자 폭. 가이드 §2-7 은 2 units 라 적었지만 `widthUnits(' · ')` 로 재면 1.5 다
 * (`·` 는 U+00B7 이라 반각이다). **규칙을 두 벌 두지 않으려고 실제 계산값을 쓴다** —
 * 차이는 재료가 한둘 더 들어가는 정도이고 CSS 3줄 클램프가 그대로 남아 있다.
 */
const ING_SEP_UNITS = widthUnits(ING_SEP)

export interface IngredientLike {
  name: string
  amount: number | null
  unit: string | null
}

/** `돼지고기 300g`. 수량이 없으면 이름만 — `돼지고기 null` 같은 줄이 나가면 안 된다. */
export function ingredientText(g: IngredientLike): string {
  const amount = g.amount == null ? '' : fmtAmount(g.amount)
  const tail = `${amount}${g.unit ?? ''}`
  return tail === '' ? g.name : `${g.name} ${tail}`
}

/**
 * 재료 문단.
 *
 * - `order` 순(서버가 준 순서)을 그대로 쓴다. 골라내거나 정렬을 바꾸면 상세화면의 재료
 *   목록과 공유본이 다른 요리처럼 보인다. `optional` 도 포함한다.
 * - 남은 것이 있으면 `외 N개` 를 붙인다. **`…` 만 남기지 않는다** — `…` 는 "글자가 잘렸다"로
 *   읽히고 `외 6개` 는 "재료가 6개 더 있다"는 정보다.
 * - **첫 재료는 예산을 넘겨도 넣는다.** `외 12개` 한 줄만 남는 카드는 재료 정보가 0 이다.
 */
export function ingredientLine(items: readonly IngredientLike[], budget = ING_BUDGET): string {
  if (items.length === 0) return ''

  const parts: string[] = []
  let used = 0
  for (const g of items) {
    const text = ingredientText(g)
    const cost = (parts.length === 0 ? 0 : ING_SEP_UNITS) + widthUnits(text)
    if (parts.length > 0 && used + cost > budget) break
    parts.push(text)
    used += cost
  }

  const rest = items.length - parts.length
  const line = parts.join(ING_SEP)
  return rest > 0 ? `${line} 외 ${rest}개` : line
}

// ── 메타 3칸 ────────────────────────────────────────────────────────────
//
// **값이 없는 칸은 통째로 뺀다.** 상세화면의 영양 4칸은 `—` 를 쓰지만 카드는 SNS 로 나가는
// 이미지다 — `640 kcal · — 분 · 2인분` 은 "데이터가 빠진 앱"으로 읽힌다(가이드 §4 말미).

export interface MetaCell {
  key: 'kcal' | 'time' | 'servings'
  value: string
  unit: string
}

export function metaCells(r: {
  calories: number | null
  cookTimeMin: number | null
  servings: number
}): MetaCell[] {
  const cells: MetaCell[] = []
  if (r.calories != null) cells.push({ key: 'kcal', value: fmtNum(r.calories), unit: 'kcal' })
  if (r.cookTimeMin != null) cells.push({ key: 'time', value: fmtNum(r.cookTimeMin), unit: '분' })
  if (r.servings > 0) cells.push({ key: 'servings', value: fmtAmount(r.servings), unit: '인분' })
  return cells
}

// ── 캡션 ────────────────────────────────────────────────────────────────

/**
 * `오늘 저녁은 김치찌개 🍲 #집밥 #themeal` (데모 593행을 일반화).
 *
 * 끼니는 **KST 기준**(`slotByHour` → `hourKst`)이다. 기기 시간대로 재면 저장된 기록과
 * 어긋난다는 Phase 1 의 판단을 그대로 따른다. 네 끼니 라벨이 모두 받침으로 끝나 조사는
 * 언제나 `은` 이다.
 *
 * ⚠️ **제목 쪽을 줄인다.** 제목은 200자까지 들어오는데(`TITLE_MAX`) 캡션 상한도 200이라
 * (`SHARE_CAPTION_MAX`) 긴 제목이면 기본값만으로 상한을 넘는다. 뒤를 자르면 해시태그가
 * 사라지고, 그대로 두면 **공유는 됐는데 기록 저장만 400** 으로 조용히 실패한다.
 * 길이는 서버와 같은 **코드포인트** 단위로 센다(`parseCaption`).
 */
export function defaultCaption(title: string, hour?: number): string {
  const slot = hour === undefined ? slotByHour() : slotByHour(hour)
  const build = (t: string) => `오늘 ${SLOT_LABEL[slot]}은 ${t} 🍲 #집밥 #themeal`
  const room = SHARE_CAPTION_MAX - [...build('')].length
  const chars = [...title]
  if (chars.length <= room) return build(title)
  return build(`${chars.slice(0, Math.max(0, room - 1)).join('')}…`)
}

// ── 파일명 ──────────────────────────────────────────────────────────────

export const FILE_SLUG_MAX = 40

/**
 * `themeal-돼지고기김치찌개-20260913.jpg`.
 *
 * 200자 제목이 그대로 파일명이 되면 **안드로이드 다운로드가 실패한다**. 공백과 경로·예약
 * 문자를 걷어내고 40자로 자른다. 자르기는 코드포인트 단위다 — UTF-16 으로 자르면 이모지가
 * 반쪽만 남아 깨진 글자가 파일명에 박힌다.
 */
export function fileNameOf(
  title: string,
  ext: 'png' | 'jpg' | 'mp4',
  iso: string = todayIso(),
): string {
  const cleaned = title
    // 제어문자(U+0000~U+001F, U+007F)가 파일명에 들어가면 안드로이드 저장이 실패한다
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '')
  const slug = [...cleaned].slice(0, FILE_SLUG_MAX).join('')
  return `themeal-${slug === '' ? 'recipe' : slug}-${iso.replaceAll('-', '')}.${ext}`
}

/** 미리보기 래퍼의 `aria-label` — 1080px 짜리 장식 DOM 을 읽히지 않게 한 줄로 요약한다. */
export function cardAriaLabel(title: string, calories: number | null): string {
  const kcal = calories == null ? '' : `, ${fmtNum(calories)}kcal`
  return `공유 카드 미리보기 — ${title}${kcal}`
}

/** `0.25` 는 그대로, `1.0` 은 `1` 로(상세화면의 재료 수량 표기와 같은 규칙). */
function fmtAmount(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}
