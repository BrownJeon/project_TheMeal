/**
 * 영양정보 웹검색 — `POST /api/nutrition/lookup`(설계안 §8-1).
 *
 * 음식 이름만으로 **일반적인 1회 제공량 기준** 영양정보를 찾는 공용 경로. 사진 추정 결과
 * 수정(§7-5)과 직접 입력 두 곳이 **같은 엔드포인트**를 쓴다 — 두 화면이 각자 찾으면 같은
 * 이름에 다른 값이 나온다.
 *
 * ── 이 모듈의 판단 ───────────────────────────────────────────────────────────
 * 1. **못 찾으면 404 로 끝낸다.** 빈 값·추측값으로 기존 값을 덮어쓰지 않는다(§8-1). 화면은
 *    이 404 를 "검색 실패"가 아니라 **"찾지 못했습니다"** 로 보여주고 입력값을 그대로 둔다.
 * 2. **못 찾은 이름도 짧게 기억한다**(`NutritionLookupMiss`, 2026-09-13 정정).
 *    원래는 캐시하지 않았다 — *"철자가 조금만 달라도 다른 키라 이득이 작다"* 는 이유였는데,
 *    배달 주문내역(task-013) 실측이 그 전제를 깼다: `모둠튀김` 이 **83.9초를 태우고 404**,
 *    같은 이름을 다시 부르니 **90.6초를 태우고 502(타임아웃)** 였다. 같은 질문에 답이 두 번
 *    다르게 나오고, 매번 90초가 날아간다. 스크린샷에서 읽은 이름은 **철자가 늘 같고**
 *    사람은 같은 메뉴를 다시 시킨다 — 배달에서는 못 찾음이야말로 반복된다.
 *    수치 컬럼이 NOT NULL 인 `NutritionCache` 를 비틀지 않고 **별도 표**를 쓴다.
 * 3. **전역 캐시다**(사용자 컬럼이 없다). 같은 음식은 누구에게나 같다. 그래서 사용자가 손으로
 *    고친 값은 여기 들어가지 않는다 — 그건 그 사람의 기록에만 남는다(`ProductBarcode` 와 같은 판단).
 * 4. **동기 호출이다.** 바코드 웹검색은 실측 40초대라 백그라운드로 뺐지만, 이쪽은 **사용자가
 *    돋보기를 누르고 그 자리에서 기다리는** 조작이라 잡·폴링을 붙이면 흐름이 끊긴다.
 *    대신 화면이 검색 중 상태와 취소를 반드시 보여 줘야 한다(§8-1).
 *
 * ⚠️ 서버 전용 모듈. Claude CLI(`WebSearch`) 경유라 **CLI 인증이 만료되면 동작하지 않는다**
 *    — 그때 나가는 문구는 `lib/analysis/http.ts` 의 `CLAUDE_AUTH_EXPIRED_MESSAGE` 다.
 */
import type { NutritionLookupDto } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { callClaude } from '@/lib/ai/claudeCli'
import { runJsonWithRetry } from '@/lib/ai/schemaValidate'
import {
  NUTRITION_LOOKUP_SCHEMA,
  buildNutritionLookupPrompt,
  nutritionLookupExtraCheck,
} from '@/lib/ai/prompts/photoCalorie'
import { cleanDisplayName, normalizeIngredientName, INGREDIENT_NAME_MAX } from '@/lib/recipes/normalize'
import { AnalysisError } from '@/lib/analysis/http'

/**
 * 90초. 바코드 웹검색 실측이 40초대(41.4s·40.0s)였고 그 값에 여유를 둔 것이다
 * (`lib/ingest/barcode.ts` 의 `WEBSEARCH_TIMEOUT_MS` 와 같은 근거·같은 수).
 *
 * ⚠️ **화면은 이보다 짧게 끊지 마라.** Phase 5 에서 화면 60초 / 서버 180초 불일치로
 * 서버 안내가 사용자에게 도달하지 못한 적이 있다. 재시도(1회)까지 겹치면 최악 180초다.
 */
export const NUTRITION_LOOKUP_TIMEOUT_MS = 90_000

/**
 * 못 찾음을 기억해 두는 기간. **영구가 아닌 이유**: 웹은 변한다 — 오늘 없던 페이지가
 * 다음 달에 생긴다. 7일이면 "한 번의 주문 흐름"과 "며칠 뒤 같은 메뉴 재주문"은 덮으면서,
 * 영영 못 찾는 이름으로 굳지는 않는다. 사용자는 그 전에도 **이름을 고쳐** 다시 찾을 수 있다
 * (키가 달라지므로 캐시를 우회한다).
 */
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000

const NOT_FOUND_MESSAGE =
  '영양정보를 찾지 못했습니다. 값을 직접 입력해 주세요 — 기존 값은 그대로 두었습니다.'

/** 사용자가 친 이름 → `{display, key}`. 빈 키는 어떤 것과도 매칭되지 않으므로 미리 막는다. */
export function parseLookupName(raw: unknown): { display: string; key: string } {
  if (typeof raw !== 'string') throw new InvalidInputError('name 은 문자열이어야 합니다')
  const display = cleanDisplayName(raw)
  if (display === '') throw new InvalidInputError('검색할 음식 이름을 입력하세요')
  if (display.length > INGREDIENT_NAME_MAX) {
    // 프롬프트 스키마의 `name` 상한과 같은 값이다. 더 길게 받으면 모델이 그대로 돌려줄 때
    // ajv 가 막아 재시도만 한 번 태우고 실패한다.
    throw new InvalidInputError(`음식 이름은 ${INGREDIENT_NAME_MAX}자 이하여야 합니다`)
  }
  const key = normalizeIngredientName(display)
  if (key === '') throw new InvalidInputError('검색할 음식 이름을 입력하세요')
  return { display, key }
}

interface CacheRow {
  name: string
  amount: number
  unit: string
  calories: number
  carbG: number
  proteinG: number
  fatG: number
  source: string
}

function toDto(row: CacheRow, cached: boolean): NutritionLookupDto {
  return {
    name: row.name,
    amount: row.amount,
    unit: row.unit,
    calories: row.calories,
    carbG: row.carbG,
    proteinG: row.proteinG,
    fatG: row.fatG,
    source: row.source,
    cached,
  }
}

function num(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null
  return Math.round(n * 10) / 10
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.replace(/\s+/g, ' ').trim()
  return trimmed === '' ? null : trimmed.slice(0, max)
}

/**
 * 웹검색 한 번. **못 찾음은 `null`**(예외가 아니다) — 조회 실패가 아니라 결과다.
 * CLI 실행 자체가 실패하면(인증 만료·설치 누락) 예외가 그대로 올라가 라우트가 구분한다.
 */
async function searchNutrition(display: string): Promise<CacheRow | null> {
  const { data } = await runJsonWithRetry<Record<string, unknown>>(
    (retry) => {
      const base = buildNutritionLookupPrompt(display)
      return callClaude(retry ? `${base}\n\n---\n${retry.hint}` : base, {
        // `Read` 를 주지 않는다 — 이 호출에는 파일 경로가 등장하지 않는다.
        tools: ['WebSearch'],
        jsonSchema: NUTRITION_LOOKUP_SCHEMA,
        timeoutMs: NUTRITION_LOOKUP_TIMEOUT_MS,
        priority: 'interactive',
      })
    },
    { schema: NUTRITION_LOOKUP_SCHEMA, extraCheck: nutritionLookupExtraCheck },
  )

  if (data.found !== true) return null

  const name = text(data.name, INGREDIENT_NAME_MAX)
  const source = text(data.source, 80)
  const amount = num(data.amount)
  const unit = text(data.unit, 10)
  // 이름·출처·기준량 중 하나라도 없으면 **찾은 것이 아니다.** 특히 amount 가 없으면
  // 1단위당 값을 만들 수 없어 화면에서 양을 바꾸는 순간 값이 무의미해진다.
  if (name === null || source === null || unit === null || amount === null || amount <= 0) return null

  return {
    name,
    amount,
    unit,
    calories: num(data.calories) ?? 0,
    carbG: num(data.carbG) ?? 0,
    proteinG: num(data.proteinG) ?? 0,
    fatG: num(data.fatG) ?? 0,
    source,
  }
}

/** 캐시에 남긴다. **실패해도 조회 결과는 그대로 준다** — 캐시는 편의지 답이 아니다. */
async function cache(key: string, row: CacheRow): Promise<void> {
  await prisma.nutritionCache
    .upsert({ where: { normalizedName: key }, create: { normalizedName: key, ...row }, update: row })
    .catch((e) => console.error('[analysis/lookup] 영양 캐시 저장 실패', e))
}

/**
 * **최근에 못 찾은 이름인가.** TTL 이 지난 행은 없는 것으로 친다(지우지는 않는다 —
 * 다음 검색이 실패하면 `upsert` 가 `createdAt` 을 새로 찍어 자연히 갱신된다).
 */
async function recentlyMissed(key: string): Promise<boolean> {
  const row = await prisma.nutritionLookupMiss
    .findUnique({ where: { normalizedName: key }, select: { createdAt: true } })
    .catch(() => null)
  if (row === null) return false
  return Date.now() - row.createdAt.getTime() < MISS_TTL_MS
}

/** 못 찾음을 남긴다. **캐시와 같은 규칙** — 실패해도 조회 결과(404)는 그대로 나간다. */
async function rememberMiss(key: string): Promise<void> {
  const now = new Date()
  await prisma.nutritionLookupMiss
    .upsert({
      where: { normalizedName: key },
      create: { normalizedName: key },
      update: { createdAt: now },
    })
    .catch((e) => console.error('[analysis/lookup] 못 찾음 기록 실패', e))
}

/**
 * 이름 하나를 조회한다. 캐시 → **최근 못 찾음** → 웹검색 순이고, 못 찾으면 **404**로 끝난다.
 */
export async function lookupNutrition(rawName: unknown): Promise<NutritionLookupDto> {
  const { display, key } = parseLookupName(rawName)

  const hit = await prisma.nutritionCache.findUnique({
    where: { normalizedName: key },
    select: { name: true, amount: true, unit: true, calories: true, carbG: true, proteinG: true, fatG: true, source: true },
  })
  if (hit !== null) return toDto(hit, true)

  // 최근에 찾아봤고 없었다면 **다시 90초를 태우지 않는다.** 답이 같을 뿐 아니라, 90초 상한에
  // 걸리면 404 가 아니라 502 로 나가 사용자에게 다른 이야기를 하게 된다(실측).
  if (await recentlyMissed(key)) {
    throw new AnalysisError(404, NOT_FOUND_MESSAGE, `영양정보 못 찾음(기억됨): ${key}`)
  }

  // ⚠️ 여기서 던져지는 예외(타임아웃·CLI 인증 만료)는 **기억하지 않는다** — 못 찾은 것이
  //    아니라 물어보지 못한 것이다. `searchNutrition` 이 `null` 을 돌려준 경우만 기억한다.
  const found = await searchNutrition(display)
  if (found === null) {
    await rememberMiss(key)
    throw new AnalysisError(404, NOT_FOUND_MESSAGE, `영양정보 못 찾음: ${key}`)
  }

  await cache(key, found)
  return toDto(found, false)
}
