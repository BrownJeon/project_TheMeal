/**
 * 장보기 **대체 재료 AI 제안**(피드백 2-4) — 설계안 §7-3 "항목별 … 대체 재료명".
 *
 * ── 왜 목록 생성 때가 아니라 조회 시점인가 ──────────────────────────────────
 * `POST /api/shopping`(목록 생성)은 **동기 경로**다. 거기서 LLM 을 부르면 `장보기 목록
 * 만들기` 버튼이 수십 초 멎는다 — 사용자가 가장 자주 누르는 버튼이고, 제안이 없어도 장보기는
 * 성립한다. 그래서 목록은 즉시 만들고, 제안은 **장보기 화면이 뜬 뒤 따로 받아 온다.**
 * 실패해도 화면은 멀쩡히 돌아간다(제안만 비어 있다).
 *
 * ── 저장하지 않는다 ─────────────────────────────────────────────────────────
 * 제안은 `ShoppingItem.substituteName` 에 **미리 써 넣지 않는다.** 그 컬럼은 "실제로 대신
 * 산 것"이고 완료 반영이 그 이름으로 재고를 만든다(`shopping.applyChecked`) — 제안을 거기
 * 넣으면 **원래 재료를 샀는데 제안품이 냉장고에 들어간다.** 제안은 화면이 보여 주는 후보일
 * 뿐이고, 사용자가 고른 순간에만 `PATCH …/items/:id { substitute }` 로 저장된다.
 *
 * ── 캐시 ────────────────────────────────────────────────────────────────────
 * 같은 재료('두부')의 대체품은 누구에게나 같은 답이므로 **정규화된 재료명**으로 프로세스
 * 안에 캐시한다. 두 번째 장보기부터는 LLM 호출이 아예 없다. 사용자 데이터는 키에도 값에도
 * 들어가지 않는다(둘 다 재료 이름뿐이다).
 *
 * ⚠️ 서버 전용 모듈.
 */
import { prisma } from '@/lib/db'
import { runJsonAnalysis } from '@/lib/ai/schemaValidate'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import type {
  SubstituteSuggestionDto,
  SubstituteSuggestionsDto,
} from '@/types/api'
import {
  SUBSTITUTE_BATCH_MAX,
  SUBSTITUTE_SCHEMA,
  buildSubstituteMessages,
  substituteExtraCheck,
  type SubstituteSuggestionRaw,
} from '@/lib/ai/prompts/substituteIngredients'

interface Cached {
  substitute: string | null
  note: string | null
}

/** 개인용 앱이라 재료 종류가 수백을 넘지 않는다. 넘으면 가장 오래된 것부터 버린다(삽입 순서). */
const CACHE_MAX = 1000
const cache = new Map<string, Cached>()

/**
 * 실패 직후 재호출 억제. 화면이 뜰 때마다 부르는 경로라, AI 서버가 죽어 있으면 사용자가
 * 화면을 오갈 때마다 수십 초짜리 실패를 새로 만든다.
 */
const FAILURE_BACKOFF_MS = 60_000
let lastFailureAt = 0

function cacheGet(key: string): Cached | undefined {
  return cache.get(key)
}

function cachePut(key: string, value: Cached): void {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next()
    if (!oldest.done) cache.delete(oldest.value)
  }
  cache.set(key, value)
}

/** 테스트·운영 점검용. 프로덕션 코드에서는 부르지 않는다. */
export function resetSubstituteCache(): void {
  cache.clear()
  lastFailureAt = 0
}

function cleanName(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, max)
}

/**
 * 제안이 필요한 항목만 고른다.
 *
 * 이미 체크했거나(샀다) 사용자가 대체품을 적어 둔 항목은 묻지 않는다 — 답이 이미 있는
 * 질문에 예산을 쓰지 않고, 사용자가 적은 값을 AI 제안이 덮는 것처럼 보이지도 않는다.
 */
function needsSuggestion(item: { purchased: boolean; substituteName: string | null }): boolean {
  return !item.purchased && (item.substituteName === null || item.substituteName.trim() === '')
}

/**
 * `POST /api/shopping/:id/substitutes`.
 *
 * 남의 목록은 `null` → 라우트가 404 로 바꾼다(소유자 조건은 **쿼리 안에** 있다).
 * AI 호출이 실패하면 **던지지 않고 빈 목록**을 돌려준다 — 제안은 부가 기능이고, 장보기
 * 화면이 빨간 오류로 덮이는 것이 사용자에게 더 나쁘다(원문은 서버 로그에 남는다).
 */
export async function suggestSubstitutes(
  userId: string,
  listId: string,
): Promise<SubstituteSuggestionsDto | null> {
  const list = await prisma.shoppingList.findFirst({
    where: { id: listId, userId },
    select: {
      id: true,
      recipe: { select: { title: true } },
      items: {
        select: { id: true, name: true, purchased: true, substituteName: true, order: true },
        orderBy: { order: 'asc' },
      },
    },
  })
  if (list === null) return null

  const targets = list.items.filter(needsSuggestion).slice(0, SUBSTITUTE_BATCH_MAX)
  if (targets.length === 0) return { listId: list.id, items: [], called: false }

  const out: SubstituteSuggestionDto[] = []
  const ask: string[] = []
  for (const item of targets) {
    const hit = cacheGet(normalizeIngredientName(item.name))
    if (hit === undefined) {
      ask.push(item.name)
      continue
    }
    out.push({ itemId: item.id, name: item.name, substitute: hit.substitute, note: hit.note })
  }

  if (ask.length === 0) return { listId: list.id, items: out, called: false }
  if (Date.now() - lastFailureAt < FAILURE_BACKOFF_MS) {
    // 방금 실패했다 — 캐시에 있는 것만 돌려주고 조용히 물러난다.
    return { listId: list.id, items: out, called: false }
  }

  try {
    const { data } = await runJsonAnalysis<{ items?: unknown }>({
      messages: buildSubstituteMessages({ recipeTitle: list.recipe?.title ?? null, names: ask }),
      schema: SUBSTITUTE_SCHEMA,
      extraCheck: substituteExtraCheck,
    })

    // 모델이 돌려준 이름으로 짝을 맞춘다 — **정규화해서** 맞춘다(모델이 공백·괄호를
    // 다듬어 돌려주는 이탈이 잦은데, 그 한 글자 때문에 제안이 통째로 버려지면 아깝다).
    const byName = new Map<string, Cached>()
    for (const raw of (Array.isArray(data.items) ? data.items : []) as SubstituteSuggestionRaw[]) {
      const name = cleanName(raw?.name, 60)
      if (name === null) continue
      byName.set(normalizeIngredientName(name), {
        substitute: cleanName(raw?.substitute, 60),
        note: cleanName(raw?.note, 40),
      })
    }

    for (const item of targets) {
      if (out.some((o) => o.itemId === item.id)) continue
      const key = normalizeIngredientName(item.name)
      // 모델이 빠뜨린 재료는 **`substitute: null` 로 캐시한다** — 다시 물어도 같은 답일
      // 가능성이 높고, 화면에는 "제안 없음"으로 똑같이 보인다.
      const value = byName.get(key) ?? { substitute: null, note: null }
      // 원래 이름과 같은 제안은 버린다(ajv 뒤에 한 번 더 — 짝 맞추기 과정에서 생길 수 있다).
      if (value.substitute !== null && normalizeIngredientName(value.substitute) === key) {
        value.substitute = null
        value.note = null
      }
      cachePut(key, value)
      out.push({ itemId: item.id, name: item.name, substitute: value.substitute, note: value.note })
    }
    return { listId: list.id, items: out, called: true }
  } catch (e) {
    lastFailureAt = Date.now()
    console.error('[inventory/substitutes] 대체 재료 제안 실패(빈 목록으로 대체)', e)
    return { listId: list.id, items: out, called: false }
  }
}
