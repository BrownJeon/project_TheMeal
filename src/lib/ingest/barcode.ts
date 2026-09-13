/**
 * 바코드 → 제품 영양정보(설계안 §7-1(1) "바코드 등록").
 *
 * 조회 순서는 설계안 그대로 넷이다:
 *   ① `ProductBarcode` 캐시 → ② Open Food Facts → ③ Claude 웹검색 → ④ 못 찾음(직접 입력)
 *
 * ── 이 파일의 판단 ───────────────────────────────────────────────────────────
 * 1. **`found=false` 는 정상 경로다**(계약 주석). 국내 밀키트는 공개 DB 커버리지가 낮아
 *    ③·④ 가 주 경로일 수 있다. 값을 지어내는 대신 직접 입력으로 넘긴다.
 * 2. **못 찾은 코드도 캐시한다.** 같은 조회를 반복하면 웹검색 비용이 매번 든다.
 *    다만 **영원히는 아니다** — 제품이 나중에 DB 에 등재될 수 있어 30일이 지나면 다시 찾는다.
 * 3. **`ProductBarcode` 는 전역 캐시다.** 같은 제품은 누구에게나 같다. 그래서 사용자가 손으로
 *    고친 값은 여기 넣지 않는다(그건 그 사람의 `Recipe` 에만 남는다).
 * 4. **`source` 는 항상 채운다.** 어디서 온 값인지 모르면 사용자가 고칠지 판단할 수 없다(§8-1).
 * 5. **③ 웹검색만 백그라운드다**(피드백 1-7). ①② 는 실측 2.4초라 대부분 그 자리에서 끝나는데
 *    ③ 은 **실측 40초대**(41.4s·40.0s)다. 전부를 잡으로 돌리면 빠른 경우까지 폴링 왕복이 붙고,
 *    동기로 두면 40초 동안 화면이 멈춘다 — 그래서 **느린 마지막 단계만** 넘긴다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { BARCODE_STAGE_LABEL } from '@/types/api'
import type { BarcodeLookupDto, BarcodeProductDto, BarcodeStage } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { callClaude } from '@/lib/ai/claudeCli'
import { runJsonWithRetry, withJsonOnly } from '@/lib/ai/schemaValidate'
import {
  BARCODE_PRODUCT_SCHEMA,
  barcodeExtraCheck,
  buildBarcodePrompt,
} from '@/lib/ai/prompts/productFromBarcode'

export const SOURCE_OPEN_FOOD_FACTS = 'openfoodfacts'
export const SOURCE_WEB_SEARCH = 'websearch'
/** 못 찾음 캐시 행의 출처. `source` 가 필수 컬럼이라 빈 문자열을 넣지 않는다. */
export const SOURCE_NOT_FOUND = 'notfound'
/**
 * **"지금 웹검색이 돌고 있다"는 표식**(피드백 1-7). 진행 상태를 담을 새 테이블을 만들지
 * 않고 캐시 행 하나에 실었다 — `IngestJob` 은 **사용자당 진행 중 1건** 제약이 있어 릴을
 * 분석하는 동안 바코드를 못 찍게 되고, 새 스키마는 유령 잡을 청소할 곳을 하나 더 만든다.
 *
 * ⚠️ **`notFound` 와 다른 상태다.** '찾는 중'과 '찾아봤는데 없음'을 한 칸에 섞으면
 * 30일 TTL 이 걸린 후자가 전자를 덮어써 "영원히 없는 제품"이 된다.
 */
export const SOURCE_PENDING = 'pending'

/** 못 찾음 캐시의 유효기간. 지나면 다시 찾는다(제품이 나중에 등재될 수 있다). */
export const NOT_FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000

export const OFF_TIMEOUT_MS = 8_000
export const WEBSEARCH_TIMEOUT_MS = 90_000

/**
 * pending 표식의 유효기간 — **서버가 죽으면 표식만 남기 때문에** 있는 값이다(인제스트
 * 러너가 기동 시 잔여 잡을 FAILED 로 정리하는 것과 같은 이유). 기동 훅 대신 **나이로**
 * 판정한다: 조회할 때마다 보게 되므로 별도 청소 경로가 필요 없다.
 *
 * 5분인 근거: 웹검색 최대 소요는 `WEBSEARCH_TIMEOUT_MS` × (본 호출 + 재시도 1회) = 180초다.
 * 그보다 짧게 잡으면 **아직 돌고 있는 조회를 죽은 것으로 보고** 같은 웹검색을 또 시작한다.
 */
export const PENDING_TTL_MS = 5 * 60 * 1000

/** 웹검색 실측 소요(41.4s·40.0s)에 여유를 둔 값. 진행률을 훑는 기준선일 뿐 타임아웃이 아니다. */
export const WEBSEARCH_EXPECTED_MS = 45_000

/**
 * 단계별 진행률 기준점. 조회 순서(`BARCODE_STAGE_LABEL`)를 0~100 에 배분한다.
 * 웹검색 구간만 시간으로 훑으므로(`pendingProgress`) 나머지는 경계값 그대로다.
 */
export const BARCODE_STAGE_PROGRESS: Readonly<Record<BarcodeStage, number>> = {
  cache: 5,
  openfoodfacts: 25,
  websearch: 60,
  done: 100,
}

/** 끝나기 전에는 절대 100 이 되지 않는다 — 다 됐는데 안 넘어가는 것처럼 보인다. */
export const PENDING_PROGRESS_MAX = 95

const NOT_FOUND_MESSAGE = '제품 정보를 찾지 못했습니다. 제품명과 영양정보를 직접 입력해 주세요.'
/**
 * 폴링 중에 '찾는 중'이 사라졌을 때(서버 재시작 등). **못 찾은 것과 구분해서 말한다** —
 * 다시 조회하면 될 일을 "없는 제품"이라고 하면 사용자는 다시 시도하지 않는다.
 */
const INTERRUPTED_MESSAGE =
  '제품 정보를 찾는 중에 조회가 끊겼습니다. 다시 조회하거나 직접 입력해 주세요.'

// ── 입력 검증 ────────────────────────────────────────────────────────────────

/**
 * EAN-8 / UPC-A(12) / EAN-13 / ITF-14. 숫자만 남기고 길이를 본다.
 *
 * **체크섬을 검사한다.** 스캐너 오독으로 한 자리가 틀린 코드를 그대로 조회하면 못 찾고,
 * 그 "못 찾음"이 **전역 캐시에 남아** 진짜 그 코드를 스캔한 사람까지 막는다.
 */
export function normalizeBarcode(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    throw new InvalidInputError('barcode 는 문자열이어야 합니다')
  }
  const digits = String(raw).replace(/[^0-9]/g, '')
  if (digits.length === 0) throw new InvalidInputError('바코드를 입력하세요')
  if (![8, 12, 13, 14].includes(digits.length)) {
    throw new InvalidInputError('바코드 자리 수가 올바르지 않습니다(8·12·13·14자리)')
  }
  if (!hasValidCheckDigit(digits)) {
    throw new InvalidInputError('바코드를 다시 스캔해 주세요 — 번호가 올바르지 않습니다')
  }
  return digits
}

/** GS1 체크 디지트: 오른쪽에서 두 번째 자리부터 3, 1, 3, 1… 가중치. */
export function hasValidCheckDigit(digits: string): boolean {
  const body = digits.slice(0, -1)
  const check = Number(digits.slice(-1))
  let sum = 0
  for (let i = body.length - 1, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) {
    sum += Number(body[i]) * weight
  }
  return (10 - (sum % 10)) % 10 === check
}

// ── 캐시 ─────────────────────────────────────────────────────────────────────

interface CacheRow {
  barcode: string
  name: string
  brand: string | null
  servingAmount: number | null
  servingUnit: string | null
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  source: string
  notFound: boolean
  updatedAt: Date
}

/**
 * 값이 하나도 없는 행의 본문 — '못 찾음'과 '찾는 중'이 함께 쓴다.
 * 이름이 빈 문자열인 이유는 NOT NULL 컬럼이기 때문이고, 두 상태는 `source` 로 갈린다.
 */
const EMPTY_FIELDS = {
  name: '',
  brand: null,
  servingAmount: null,
  servingUnit: null,
  calories: null,
  carbG: null,
  proteinG: null,
  fatG: null,
} as const

function toProductDto(row: CacheRow): BarcodeProductDto {
  return {
    barcode: row.barcode,
    name: row.name,
    brand: row.brand,
    servingAmount: row.servingAmount,
    servingUnit: row.servingUnit,
    calories: row.calories,
    carbG: row.carbG,
    proteinG: row.proteinG,
    fatG: row.fatG,
    source: row.source,
  }
}

// ── 외부 조회 ────────────────────────────────────────────────────────────────

interface ProductFields {
  name: string
  brand: string | null
  servingAmount: number | null
  servingUnit: string | null
  calories: number | null
  carbG: number | null
  proteinG: number | null
  fatG: number | null
  source: string
}

function str(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, max)
}

/** 0 이하·비수치는 "모름"(null)이다 — `0kcal 제품`을 만들지 않는다. */
function pos(value: unknown, max: number): number | null {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null
  return Math.round(Math.min(n, max) * 10) / 10
}

/** `"330 ml"` · `"1회 제공량 100g"` → `{ amount, unit }`. 못 읽으면 둘 다 null. */
export function parseServingSize(raw: unknown): { amount: number | null; unit: string | null } {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text.length === 0) return { amount: null, unit: null }
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|mg|ml|l|개|팩|조각)?/i)
  if (!m) return { amount: null, unit: null }
  const amount = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(amount) || amount <= 0) return { amount: null, unit: null }
  return { amount, unit: m[2] ? m[2].toLowerCase() : null }
}

/**
 * ② Open Food Facts. 실패·미등재는 `null`(예외가 아니다) — 다음 단계로 넘어간다.
 *
 * 1회 제공량 값(`*_serving`)을 우선하고, 없으면 100g 기준을 쓰되 **그 사실을 제공량에
 * 적는다**(servingAmount=100). 기준을 안 적으면 화면이 100g 값을 1회분으로 읽는다.
 */
export async function lookupOpenFoodFacts(barcode: string): Promise<ProductFields | null> {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`
  let payload: Record<string, unknown>
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(OFF_TIMEOUT_MS),
      headers: {
        // OFF 는 UA 로 앱을 식별한다(없으면 차단될 수 있다).
        'user-agent': 'TheMeal/1.0 (personal meal tracker)',
        accept: 'application/json',
      },
    })
    if (!res.ok) return null
    payload = (await res.json()) as Record<string, unknown>
  } catch (e) {
    console.warn('[ingest/barcode] Open Food Facts 조회 실패(다음 단계로):', (e as Error).message)
    return null
  }

  if (payload.status !== 1 || payload.product === null || typeof payload.product !== 'object') return null
  const product = payload.product as Record<string, unknown>
  const name = str(product.product_name_ko, 200) ?? str(product.product_name, 200) ?? str(product.generic_name, 200)
  if (name === null) return null

  const nutriments = (product.nutriments ?? {}) as Record<string, unknown>
  const serving = parseServingSize(product.serving_size)
  const perServing = pos(nutriments['energy-kcal_serving'], 100000)
  const usePerServing = perServing !== null && serving.amount !== null

  return {
    name,
    brand: str(product.brands, 120),
    servingAmount: usePerServing ? serving.amount : 100,
    servingUnit: usePerServing ? (serving.unit ?? 'g') : 'g',
    calories: usePerServing ? perServing : pos(nutriments['energy-kcal_100g'], 100000),
    carbG: usePerServing ? pos(nutriments.carbohydrates_serving, 5000) : pos(nutriments.carbohydrates_100g, 5000),
    proteinG: usePerServing ? pos(nutriments.proteins_serving, 5000) : pos(nutriments.proteins_100g, 5000),
    fatG: usePerServing ? pos(nutriments.fat_serving, 5000) : pos(nutriments.fat_100g, 5000),
    source: SOURCE_OPEN_FOOD_FACTS,
  }
}

/**
 * ③ Claude 웹검색(§8-1 과 같은 방식). 실패는 `null` — 못 찾음으로 떨어진다.
 *
 * `tools:['WebSearch']` 만 준다. `Read` 를 주지 않으므로 cwd(기본 OS 임시 디렉터리)에서
 * 읽을 파일도 없다 — 이 호출에는 파일 경로가 등장하지 않는다.
 */
export async function lookupWebSearch(barcode: string): Promise<ProductFields | null> {
  try {
    const { data } = await runJsonWithRetry<Record<string, unknown>>(
      (retry) => {
        const base = withJsonOnly(buildBarcodePrompt(barcode), BARCODE_PRODUCT_SCHEMA)
        return callClaude(retry ? `${base}\n\n---\n${retry.hint}` : base, {
          tools: ['WebSearch'],
          jsonSchema: BARCODE_PRODUCT_SCHEMA,
          timeoutMs: WEBSEARCH_TIMEOUT_MS,
          priority: 'interactive',
        })
      },
      { schema: BARCODE_PRODUCT_SCHEMA, extraCheck: barcodeExtraCheck },
    )

    if (data.found !== true) return null
    const name = str(data.name, 200)
    const source = str(data.source, 80)
    if (name === null || source === null) return null

    return {
      name,
      brand: str(data.brand, 120),
      servingAmount: pos(data.servingAmount, 100000),
      servingUnit: str(data.servingUnit, 20),
      calories: pos(data.calories, 100000),
      carbG: pos(data.carbG, 5000),
      proteinG: pos(data.proteinG, 5000),
      fatG: pos(data.fatG, 5000),
      // 어느 사이트에서 왔는지까지 남긴다 — 화면은 이 문자열을 그대로 보여준다.
      source: `${SOURCE_WEB_SEARCH}:${source}`,
    }
  } catch (e) {
    console.warn('[ingest/barcode] 웹검색 조회 실패(못 찾음 처리):', (e as Error).message)
    return null
  }
}

// ── 캐시 행의 상태 판정 (피드백 1-7) ─────────────────────────────────────────
//
// 행 하나가 네 가지를 뜻한다. 이 넷을 섞지 않는 것이 이 기능의 전부다.
//   · source='pending'  → **찾는 중**(웹검색이 돌고 있다). name='' · notFound=false
//   · notFound=true     → **찾아봤는데 없더라**(30일)
//   · 그 밖             → 찾은 제품
//   · 없음 / 오래된 pending / 만료된 못찾음 → 'none' — 다시 조회한다

export type BarcodeCacheState = 'product' | 'notfound' | 'pending' | 'none'

/** DB 없이 돌려야 하는 판정이라 **순수 함수**로 뺐다(행·현재시각만 본다). */
export function classifyBarcodeRow(
  row: { source: string; notFound: boolean; updatedAt: Date } | null,
  now: number,
): BarcodeCacheState {
  if (row === null) return 'none'
  const age = now - row.updatedAt.getTime()
  // 유령 pending: 프로세스가 죽으면 인메모리 작업은 사라지는데 행은 남는다. 나이로
  // 걸러내지 않으면 화면이 영원히 폴링하고 그 바코드는 다시 조회조차 되지 않는다.
  if (row.source === SOURCE_PENDING) return age < PENDING_TTL_MS ? 'pending' : 'none'
  if (row.notFound) return age < NOT_FOUND_TTL_MS ? 'notfound' : 'none'
  return 'product'
}

/**
 * 웹검색 구간의 진행률 — **경과 시간으로 훑는다**.
 *
 * 단계가 하나뿐이라 고정값을 두면 40여 초 내내 같은 숫자에 멈춰 있고, 그러면 사용자는
 * **멈춘 것과 도는 것을 구분하지 못한다**(계약 `progress` 주석이 요구하는 바로 그 구분).
 * 예상보다 오래 걸려도 `PENDING_PROGRESS_MAX` 에서 더 가지 않는다.
 */
export function pendingProgress(elapsedMs: number): number {
  const base = BARCODE_STAGE_PROGRESS.websearch
  const ratio = Math.min(1, Math.max(0, elapsedMs) / WEBSEARCH_EXPECTED_MS)
  return Math.round(base + (PENDING_PROGRESS_MAX - base) * ratio)
}

// ── 응답 만들기 ──────────────────────────────────────────────────────────────
//
// **단계 문구는 서버가 정한다**(계약). 화면이 상태값으로 문장을 만들면 두 곳이 갈라진다.

/** 조회가 **끝난** 응답의 진행 필드. 답이 이미 나왔으므로 폴링할 것이 없다. */
const DONE = { pending: false, stage: BARCODE_STAGE_LABEL.done, progress: 100 } as const

function productDto(row: CacheRow, cached: boolean): BarcodeLookupDto {
  return { found: true, product: toProductDto(row), message: null, cached, ...DONE }
}

function notFoundDto(cached: boolean, message: string = NOT_FOUND_MESSAGE): BarcodeLookupDto {
  return { found: false, product: null, message, cached, ...DONE }
}

function pendingDto(startedAt: Date, now: number): BarcodeLookupDto {
  return {
    found: false,
    product: null,
    // 문구는 `stage` 가 들고 있다. `message` 를 채우면 화면이 "못 찾음" 안내로 오해한다.
    message: null,
    cached: false,
    pending: true,
    stage: BARCODE_STAGE_LABEL.websearch,
    progress: pendingProgress(now - startedAt.getTime()),
  }
}

// ── 공개 진입점 ──────────────────────────────────────────────────────────────

function findRow(barcode: string): Promise<CacheRow | null> {
  return prisma.productBarcode.findUnique({ where: { barcode } }) as Promise<CacheRow | null>
}

/** ① 캐시 — 답이 있거나(제품·못찾음) 이미 돌고 있으면 그 상태를, 아니면 `null`. */
async function readCached(barcode: string): Promise<BarcodeLookupDto | null> {
  const now = Date.now()
  const row = await findRow(barcode)
  if (row === null) return null
  switch (classifyBarcodeRow(row, now)) {
    case 'product':
      return productDto(row, true)
    case 'notfound':
      return notFoundDto(true)
    // **멱등의 핵심**: 같은 바코드를 두 번 찍어도 이미 도는 웹검색을 또 시작하지 않는다.
    case 'pending':
      return pendingDto(row.updatedAt, now)
    default:
      return null
  }
}

/**
 * 바코드 하나를 조회한다. **예외는 입력 검증(400)뿐**이고, 나머지는 전부
 * `found:false` 또는 `pending:true` 로 수렴한다 — 조회 실패는 오류가 아니라 결과다.
 *
 * **웹검색까지 기다리지 않는다.** ①② 에서 나오면 그 자리에서 답하고, 안 나오면 ③ 을
 * 백그라운드로 시작한 뒤 `pending:true` 로 즉시 돌려준다(화면은 `GET` 으로 폴링한다).
 */
export async function lookupBarcode(rawBarcode: unknown): Promise<BarcodeLookupDto> {
  const barcode = normalizeBarcode(rawBarcode)

  const cached = await readCached(barcode)
  if (cached !== null) return cached

  // ② 공개 DB — 실측 2.4초. **대부분 여기서 끝난다**(그래서 전부를 잡으로 돌리지 않는다).
  const off = await lookupOpenFoodFacts(barcode)
  if (off !== null) return productDto(await cacheProduct(barcode, off), false)

  // ③ 웹검색 — 실측 40초대. 여기부터만 백그라운드다.
  return startWebSearch(barcode)
}

/**
 * 폴링(`GET`)용 — **부작용이 없다**. 2초마다 오는 요청이 조회를 다시 시작하면 40초짜리
 * 웹검색이 끝없이 겹친다. 다시 시도는 사용자가 `POST` 를 부를 때만 일어난다.
 */
export async function readBarcodeLookup(rawBarcode: unknown): Promise<BarcodeLookupDto> {
  const barcode = normalizeBarcode(rawBarcode)
  const cached = await readCached(barcode)
  if (cached !== null) return cached
  // 폴링 중에 여기 오면 **찾던 것이 사라진 것**이다(서버 재시작·유령 pending 만료).
  // 영원히 기다리게 두지 않고 끊겼다고 알려 직접 입력으로 보낸다.
  return notFoundDto(false, INTERRUPTED_MESSAGE)
}

/**
 * ③ 을 백그라운드로 넘긴다. **표식을 먼저 잡고**(claim) 잡은 쪽만 실제 호출을 시작한다 —
 * 두 요청이 같은 순간에 들어와도 웹검색은 한 번만 돈다.
 */
async function startWebSearch(barcode: string): Promise<BarcodeLookupDto> {
  // 최대 두 번: 표식을 못 잡았는데 캐시도 비어 있는 경우(방금 만료된 행)만 한 번 더 본다.
  // 무한 재시도로 두면 만료 경계에서 요청이 DB 를 계속 두드린다.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const claimedAt = await claimPending(barcode)
    if (claimedAt !== null) {
      // 의도적 fire-and-forget — 응답은 기다리지 않는다. 실패해도 표식을 걷어내므로
      // (`runWebSearch`) 유령 pending 이 남지 않는다.
      void runWebSearch(barcode)
      return pendingDto(claimedAt, Date.now())
    }
    // 못 잡았다 = 그 사이 누군가 끝냈거나 먼저 시작했다. 그 결과를 그대로 답한다.
    const cached = await readCached(barcode)
    if (cached !== null) return cached
  }
  return notFoundDto(false, INTERRUPTED_MESSAGE)
}

/**
 * '찾는 중' 표식을 **원자적으로** 잡는다. 잡았으면 잡은 시각, 이미 누가 잡고 있으면 `null`.
 *
 * 읽고-쓰기를 두 문장으로 나누지 않는다 — 그 사이에 다른 요청이 끼어들면 같은 바코드로
 * 웹검색이 두 번 돈다(40초 × 2). `create` 는 PK 충돌로, `updateMany` 는 WHERE 조건으로
 * 각각 DB 가 한 문장 안에서 판정한다.
 */
async function claimPending(barcode: string): Promise<Date | null> {
  const now = new Date()
  const data = { ...EMPTY_FIELDS, source: SOURCE_PENDING, notFound: false }

  try {
    await prisma.productBarcode.create({ data: { barcode, ...data } })
    return now
  } catch (e) {
    // PK 충돌만 "이미 행이 있다"는 뜻이다. 연결 오류까지 삼키면 조회가 조용히 멈춘다.
    if (!isUniqueViolation(e)) throw e
  }

  // 행이 이미 있다 — **버려도 되는 행일 때만** 가져온다. 찾은 제품이나 아직 유효한
  // '못 찾음'·'찾는 중'을 덮으면 멀쩡한 캐시를 지우게 된다.
  const { count } = await prisma.productBarcode.updateMany({
    where: {
      barcode,
      OR: [
        { source: SOURCE_PENDING, updatedAt: { lt: new Date(now.getTime() - PENDING_TTL_MS) } },
        { notFound: true, updatedAt: { lt: new Date(now.getTime() - NOT_FOUND_TTL_MS) } },
      ],
    },
    data,
  })
  return count === 1 ? now : null
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P2002'
}

/** 백그라운드 본체. 결과는 전부 캐시 행에 남는다 — 화면은 그 행을 폴링한다. */
async function runWebSearch(barcode: string): Promise<void> {
  try {
    const found = await lookupWebSearch(barcode)
    if (found === null) await cacheNotFound(barcode)
    else await cacheProduct(barcode, found)
  } catch (e) {
    // 웹검색 자체의 실패는 `lookupWebSearch` 가 null 로 삼키므로, 여기 오는 것은 DB 쓰기
    // 실패다. **표식을 남기면 5분 동안 그 바코드를 아무도 다시 조회하지 못한다.**
    console.error('[ingest/barcode] 백그라운드 웹검색 실패', e)
    await releasePending(barcode)
  }
}

/** 표식 회수. `source` 조건을 건다 — 그 사이 누가 채워 넣은 제품 행을 지우면 안 된다. */
async function releasePending(barcode: string): Promise<void> {
  await prisma.productBarcode
    .deleteMany({ where: { barcode, source: SOURCE_PENDING } })
    .catch((e) => console.error('[ingest/barcode] pending 표식 정리 실패', e))
}

async function cacheProduct(barcode: string, fields: ProductFields): Promise<CacheRow> {
  const data = { ...fields, notFound: false }
  const row = await prisma.productBarcode.upsert({
    where: { barcode },
    create: { barcode, ...data },
    update: data,
  })
  return row as CacheRow
}

async function cacheNotFound(barcode: string): Promise<void> {
  const data = { ...EMPTY_FIELDS, source: SOURCE_NOT_FOUND, notFound: true }
  await prisma.productBarcode
    .upsert({ where: { barcode }, create: { barcode, ...data }, update: data })
    .catch((e) => console.error('[ingest/barcode] 못 찾음 캐시 저장 실패', e))
}
