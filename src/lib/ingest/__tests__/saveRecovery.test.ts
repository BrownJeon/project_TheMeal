/**
 * task-021 — 저장 구간 재발방지의 **판단 규칙**을 고정한다. **DB 없이 전부 돈다**(순수 함수).
 *
 * 실행: `npm test` (직렬). 단독으로는
 *   cd ~/.node-local/themeal && node --import tsx --test --test-concurrency=1 \
 *     src/lib/ingest/__tests__/saveRecovery.test.ts
 *
 * ── 왜 이 테스트가 필요했나 (2026-11-11 운영 사고) ──────────────────────────
 * ⑥ 저장의 `prisma.$transaction` 이 P2028(기본 상한 5s)로 던졌는데 **커밋은 반영돼 있었다.**
 * catch 가 그 사실을 확인하지 않고 영상·썸네일을 지워 **경로는 남고 파일만 없는 레시피**가
 * 됐고, 뒤이어 실패 기록까지 P1017 로 실패해 잡이 활성으로 고정되면서 새 분석이 이틀 넘게
 * 막혔다.
 *
 * 고정하는 것 — 전부 **깨져도 조용한** 종류라 테스트로 붙잡아 둔다:
 *  1. 저장이 던졌을 때의 세 갈래(커밋됨 / 롤백됨 / **확인 불가**)와, 확인 불가의 기본 동작이
 *     "지우지 않는다"로 남아 있는지.
 *  2. 트랜잭션 상한이 명시돼 있고 Prisma 기본값(5s)보다 충분히 큰지.
 *  3. 나이 기반 정리가 **돌고 있는 잡을 제외**하는지(이게 빠지면 11-11 보다 나쁜 사고다).
 *  4. 실패 기록 재시도가 **종착 상태를 되살릴 수 없는지**(가드가 활성 상태만 본다).
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  INGEST_ACTIVE,
  STALE_ACTIVE_JOB_MS,
  isStaleActiveJob,
  isTerminal,
  sourceStatesFor,
  staleActiveJobCutoff,
  staleActiveJobWhere,
} from '../status'
import {
  TERMINAL_RECORD_BACKOFF_MS,
  recordTerminal,
  resolveZeroRowAfterError,
  revertStoredMedia,
  type TerminalRow,
} from '../runner'
import {
  RECIPE_TX_OPTIONS,
  RecipeSaveUnverifiedError,
  classifySaveOutcome,
  resolveFailedSave,
  verifyRecipeCommitted,
} from '@/lib/recipes/service'

// ── 1. 보상 삭제 전 결과 재확인 (수정 2) ────────────────────────────────

test('저장 결과 분류: INSERT 가 끝나지도 않았으면 롤백으로 본다', () => {
  // `tx.recipe.create()` 가 resolve 되기 전에 깨진 경우 — 커밋될 행이 없다.
  assert.equal(classifySaveOutcome(null, null), 'rolled-back')
  assert.equal(classifySaveOutcome(null, false), 'rolled-back')
  assert.equal(classifySaveOutcome(null, true), 'rolled-back')
})

test('저장 결과 분류: 행이 남아 있으면 그 레시피로 잇는다(중복을 새로 만들지 않는다)', () => {
  assert.equal(classifySaveOutcome('rec_1', true), 'committed')
})

test('저장 결과 분류: 확실히 롤백됐을 때만 지운다', () => {
  assert.equal(classifySaveOutcome('rec_1', false), 'rolled-back')
})

test('저장 결과 분류: **확인 불가는 지우지 않는다** — 11-11 재현 방지선', () => {
  // `exists === null` 은 "없다"가 아니라 "DB 가 답을 주지 않았다"는 뜻이다. 이 줄이
  // `rolled-back` 으로 바뀌면 사고가 그대로 재현된다.
  assert.equal(classifySaveOutcome('rec_1', null), 'unverified')
  assert.notEqual(classifySaveOutcome('rec_1', null), 'rolled-back')
})

test('세 갈래 중 파일을 지워도 되는 것은 rolled-back 하나뿐이다', () => {
  const deletable = (['rolled-back', 'committed', 'unverified'] as const).filter(
    (o) => o === 'rolled-back',
  )
  assert.deepEqual(deletable, ['rolled-back'])
})

test('RecipeSaveUnverifiedError: id 와 원인을 보존하고 분기할 수 있다', () => {
  const cause = new Error('P2028')
  const err = new RecipeSaveUnverifiedError('rec_abc', cause)

  assert.ok(err instanceof RecipeSaveUnverifiedError)
  assert.ok(err instanceof Error)
  assert.equal(err.recipeId, 'rec_abc')
  assert.equal(err.cause, cause)
  // 운영자가 손으로 조회할 수 있어야 한다 — 메시지에 id 가 들어간다.
  assert.match(err.message, /rec_abc/)
  // 평범한 오류가 이 분기에 잘못 걸리지 않는다(= 지워야 할 때는 지운다).
  assert.equal(new Error('boom') instanceof RecipeSaveUnverifiedError, false)
})

// ── 2. 트랜잭션 상한 명시 (수정 1) ──────────────────────────────────────

test('레시피 저장 트랜잭션 상한이 명시돼 있고 Prisma 기본값보다 크다', () => {
  const PRISMA_DEFAULT_TIMEOUT_MS = 5_000 // 11-11 에 터진 그 값
  const PRISMA_DEFAULT_MAX_WAIT_MS = 2_000

  assert.ok(RECIPE_TX_OPTIONS.timeout > PRISMA_DEFAULT_TIMEOUT_MS)
  assert.ok(RECIPE_TX_OPTIONS.maxWait > PRISMA_DEFAULT_MAX_WAIT_MS)
  // 실제로 관측된 정지(5403ms)를 넉넉히 덮는다.
  assert.ok(RECIPE_TX_OPTIONS.timeout >= 5_403 * 2)
  // 연결을 물고 있는 시간이다 — nginx `proxy_read_timeout` 기본 60s 안에 든다.
  assert.ok(RECIPE_TX_OPTIONS.timeout <= 30_000)
  // 연결을 얻는 시간이 트랜잭션 자체보다 길면 의미가 없다.
  assert.ok(RECIPE_TX_OPTIONS.maxWait < RECIPE_TX_OPTIONS.timeout)
})

// ── 3. 활성 잡 나이 기반 정리 (수정 4) ──────────────────────────────────

test('나이 상한은 한 파이프라인 하드 상한(≈24분)의 2배 이상이다', () => {
  // ① 15s + ② 180s + ③ 375s + ④ 360s + ⑤ 480s + ⑥ ≈25s ≈ 1435s.
  // `INGEST_CONCURRENCY=1` 이라 앞에 한 건이 서 있을 수 있고 `createdAt` 은 큐에 넣는
  // 시각이므로 2배까지 정상이다 — 짧게 잡으면 **돌고 있는 잡을 죽인다.**
  const ONE_PIPELINE_CEILING_MS = 1_435_000
  assert.ok(STALE_ACTIVE_JOB_MS >= ONE_PIPELINE_CEILING_MS * 2)
  // 그렇다고 무한정 길면 사용자가 그만큼 막힌다(멱등 규약).
  assert.ok(STALE_ACTIVE_JOB_MS <= 2 * 60 * 60_000)
})

test('나이 판정: 경계에서 상한을 넘긴 잡만 매달린 것으로 본다', () => {
  const now = new Date('2026-11-13T12:00:00.000Z')
  const limitMs = 60 * 60_000

  assert.equal(staleActiveJobCutoff(now, limitMs).toISOString(), '2026-11-13T11:00:00.000Z')
  // 딱 상한 = 매달린 것(경계 포함). 1ms 모자라면 아니다.
  assert.equal(isStaleActiveJob(new Date('2026-11-13T11:00:00.000Z'), now, limitMs), true)
  assert.equal(isStaleActiveJob(new Date('2026-11-13T11:00:00.001Z'), now, limitMs), false)
  assert.equal(isStaleActiveJob(new Date('2026-11-13T11:59:59.000Z'), now, limitMs), false)
  // 11-11 의 유령 잡(이틀)은 당연히 걸린다.
  assert.equal(isStaleActiveJob(new Date('2026-11-11T12:00:00.000Z'), now, limitMs), true)
})

test('나이 정리 where: **돌고 있는 잡을 반드시 제외한다**', () => {
  const now = new Date('2026-11-13T12:00:00.000Z')
  const where = staleActiveJobWhere(now, ['live_1', 'live_2'], 60 * 60_000)

  // 이 제외가 빠지면 자기 프로세스의 진행 중 잡을 자기가 죽인다.
  assert.deepEqual(where.id.notIn, ['live_1', 'live_2'])
  assert.deepEqual(where.status.in, [...INGEST_ACTIVE])
  assert.equal(where.createdAt.lte.toISOString(), '2026-11-13T11:00:00.000Z')
})

test('나이 정리 where: 종착 상태(DONE·FAILED)는 대상이 아니다', () => {
  const where = staleActiveJobWhere(new Date(), [], 60 * 60_000)
  for (const status of where.status.in) {
    assert.equal(isTerminal(status), false, `${status} 는 활성 상태여야 한다`)
  }
  assert.equal(where.status.in.includes('DONE'), false)
  assert.equal(where.status.in.includes('FAILED'), false)
})

test('나이 정리 where: live 목록을 그대로 공유하지 않는다(호출부 Map 이 바뀌어도 안전)', () => {
  const liveIds = ['a']
  const where = staleActiveJobWhere(new Date(), liveIds)
  liveIds.push('b')
  assert.deepEqual(where.id.notIn, ['a'])
})

// ── 4. 실패 기록 재시도 (수정 3) ────────────────────────────────────────

test('실패 기록 가드: 재시도가 **종착 상태를 되살릴 수 없다**', () => {
  // `finishFailed` 의 where 는 `status in sourceStatesFor('FAILED')` 와 같은 집합(활성)만
  // 본다. 늦게 도착한 재시도가 이미 취소·완료된 잡을 다시 건드리는 일은 없어야 한다.
  const sources = sourceStatesFor('FAILED')
  assert.equal(sources.includes('DONE'), false)
  assert.equal(sources.includes('FAILED'), false)
  assert.deepEqual([...sources].sort(), [...INGEST_ACTIVE].sort())
})

test('실패 기록 가드: 취소된 잡(FAILED)에서 다시 FAILED 로 갈 수 없다', () => {
  // 취소는 `cancelIngestJob` 이 FAILED + `취소했습니다.` 로 먼저 기록한다. 그 뒤 파이프라인의
  // `finishFailed` 재시도가 문구를 덮어쓰면 사용자는 취소한 적 없는 오류를 보게 된다.
  assert.equal(sourceStatesFor('FAILED').includes('FAILED'), false)
})

// ── 5. 배선 고정 (REV-021A M3) ──────────────────────────────────────────
//
// 앞의 테스트는 **순수 함수의 판단**만 고정한다. 그것만으로는 누가 `unverified` 분기를
// `throw e` 로 되돌리거나 `revertStoredMedia` 의 `instanceof` 를 지워도 전부 통과한다
// = 11-11 이 조용히 돌아온다. 그래서 **분기 자체**를 여기서 붙잡는다.

test('revertStoredMedia: unverified 면 **한 건도 지우지 않는다**', async () => {
  const removed: (readonly (string | null)[])[] = []
  const remove = async (paths: readonly (string | null)[]) => {
    removed.push(paths)
  }

  await revertStoredMedia(
    'job_1',
    ['users/u1/videos/job_1.mp4', 'users/u1/thumbs/job_1.jpg'],
    new RecipeSaveUnverifiedError('rec_1', new Error('P2028')),
    remove,
  )

  assert.equal(removed.length, 0, '확인하지 못한 저장에서 파일을 지우면 11-11 이 재현된다')
})

test('revertStoredMedia: 평범한 오류면 **지운다**(되돌리기 자체는 살아 있어야 한다)', async () => {
  const removed: (readonly (string | null)[])[] = []
  const remove = async (paths: readonly (string | null)[]) => {
    removed.push(paths)
  }

  await revertStoredMedia('job_1', ['v.mp4', 't.jpg'], new Error('검증 실패'), remove)

  assert.equal(removed.length, 1)
  assert.deepEqual(removed[0], ['v.mp4', 't.jpg'])
})

test('revertStoredMedia: null 경로(블로그 경로의 썸네일 없음)도 그대로 넘긴다', async () => {
  const removed: (readonly (string | null)[])[] = []
  await revertStoredMedia('job_1', [null], new Error('x'), async (p) => {
    removed.push(p)
  })
  assert.deepEqual(removed[0], [null])
})

test('종착 기록: 첫 시도에 1행이면 recorded (재시도 없음)', async () => {
  let calls = 0
  const r = await recordTerminal('job_1', 'DONE', async () => {
    calls += 1
    return { count: 1 }
  })
  assert.equal(r, 'recorded')
  assert.equal(calls, 1)
})

test('종착 기록: **0행은 정상 종료다 — 재시도하지 않는다**', async () => {
  // 0행은 "그 잡이 이미 취소·완료됐다"는 뜻이다. 거기서 재시도하면 같은 질의를 네 번 더
  // 던지고 결과는 같다. 그리고 호출부는 이 값으로 **레시피를 되돌릴지**를 가른다.
  let calls = 0
  const r = await recordTerminal('job_1', 'DONE', async () => {
    calls += 1
    return { count: 0 }
  })
  assert.equal(r, 'already-ended')
  assert.equal(calls, 1)
})

test('종착 기록: DB 오류는 재시도하고, 도중에 성공하면 recorded', async () => {
  let calls = 0
  const r = await recordTerminal(
    'job_1',
    'FAILED',
    async () => {
      calls += 1
      if (calls < 3) throw new Error('P1017: Server has closed the connection')
      return { count: 1 }
    },
    { backoffMs: [0, 0, 0] }, // 테스트는 실제 백오프(2.3s)를 기다리지 않는다
  )
  assert.equal(r, 'recorded')
  assert.equal(calls, 3)
})

test('종착 기록: 끝내 실패하면 **unrecorded** — already-ended 와 섞이지 않는다', async () => {
  // 이 둘이 같은 값이면 DB 오류에서 호출부가 **방금 저장한 레시피를 지운다**(M2).
  let calls = 0
  const r = await recordTerminal(
    'job_1',
    'DONE',
    async () => {
      calls += 1
      throw new Error('P1017')
    },
    { backoffMs: [0, 0, 0] },
  )
  assert.equal(r, 'unrecorded')
  assert.notEqual(r, 'already-ended')
  assert.equal(calls, 4, '백오프 3개 = 최대 4회 시도')
})

test('종착 기록: 기본 백오프는 DONE·FAILED 공용이고 합계 2.3s 다', async () => {
  assert.deepEqual([...TERMINAL_RECORD_BACKOFF_MS], [200, 600, 1_500])
  assert.equal(TERMINAL_RECORD_BACKOFF_MS.reduce((a, b) => a + b, 0), 2_300)
})

// ── 6. "없다"는 한 번 더 확인한다 (REV-021A M1) ─────────────────────────
//
// 조회를 주입해 **두 번째 조회가 실제로 일어나는지**까지 고정한다. 결정만 테스트하면
// 재확인 코드를 지워도 통과한다.

function countingProbe(answers: readonly (boolean | null)[]) {
  const seen: (readonly number[] | undefined)[] = []
  const probe = async (_id: string, backoffMs?: readonly number[]) => {
    seen.push(backoffMs)
    return answers[seen.length - 1] ?? null
  }
  return { probe, seen }
}

test('재확인: 첫 조회가 "없다"면 **한 번 더 묻는다**', async () => {
  const { probe, seen } = countingProbe([false, false])
  const r = await verifyRecipeCommitted('u1', 'rec_1', probe, 0)
  assert.equal(r, false, '두 번 모두 없으면 롤백이 맞다')
  assert.equal(seen.length, 2, '재확인이 사라지면 M1 은 아무것도 막지 않는다')
  assert.deepEqual(seen[1], [], '재확인은 재시도 없이 한 번이다')
})

test('재확인: 두 번째에 레시피가 보이면 **커밋으로 본다**(파일을 지키는 방향)', async () => {
  const { probe, seen } = countingProbe([false, true])
  assert.equal(await verifyRecipeCommitted('u1', 'rec_1', probe, 0), true)
  assert.equal(seen.length, 2)
})

test('재확인: 두 번째가 확인 불가면 **모른다**(= 지우지 않는다)', async () => {
  const { probe } = countingProbe([false, null])
  const r = await verifyRecipeCommitted('u1', 'rec_1', probe, 0)
  assert.equal(r, null)
  assert.notEqual(r, false)
})

test('재확인: 흔한 경로(있다·모른다)에는 추가 조회도 지연도 붙지 않는다', async () => {
  const found = countingProbe([true])
  assert.equal(await verifyRecipeCommitted('u1', 'rec_1', found.probe, 0), true)
  assert.equal(found.seen.length, 1)

  const unknown = countingProbe([null])
  assert.equal(await verifyRecipeCommitted('u1', 'rec_1', unknown.probe, 0), null)
  assert.equal(unknown.seen.length, 1)
})

test('재확인: id 가 없으면 조회하지 않고 바로 "없다"', async () => {
  const { probe, seen } = countingProbe([true])
  assert.equal(await verifyRecipeCommitted('u1', null, probe, 0), false)
  assert.equal(seen.length, 0)
})

test('재확인 결과가 분류와 맞물린다 — 두 번 모두 없을 때만 지운다', async () => {
  const cases: [readonly (boolean | null)[], 'rolled-back' | 'committed' | 'unverified'][] = [
    [[false, false], 'rolled-back'],
    [[false, true], 'committed'],
    [[false, null], 'unverified'],
    [[true], 'committed'],
    [[null], 'unverified'],
  ]
  for (const [answers, expected] of cases) {
    const { probe } = countingProbe(answers)
    const exists = await verifyRecipeCommitted('u1', 'rec_1', probe, 0)
    assert.equal(classifySaveOutcome('rec_1', exists), expected, JSON.stringify(answers))
  }
})

// ── 7. 예외 뒤의 0 행 (REV-021A H1 — 1차 재순환이 만든 회귀) ─────────────
//
// 첫 UPDATE 가 서버에서는 적용됐는데 응답이 유실돼 예외가 나면(11-11 과 같은 유형),
// 재시도는 이미 DONE 인 행을 보고 0 행을 받는다. 그걸 `already-ended`(= 취소) 로 읽으면
// `settleDone` 이 **방금 완료된 레시피와 영상을 지운다.** 이 절이 그 회귀를 붙잡는다.

const P1017 = () => new Error('P1017: Server has closed the connection')

/** 첫 호출은 서버에 적용된 뒤 예외(응답 유실), 이후는 0 행 — 11-11 의 모양. */
function lostResponseWrite() {
  let calls = 0
  return {
    write: async () => {
      calls += 1
      if (calls === 1) throw P1017()
      return { count: 0 }
    },
    calls: () => calls,
  }
}

test('H1: 응답 유실 뒤 0행 + 행이 DONE(같은 레시피) → **recorded** (레시피를 지우지 않는다)', async () => {
  const w = lostResponseWrite()
  const r = await recordTerminal('job_1', 'DONE', w.write, {
    backoffMs: [0, 0, 0],
    readBack: async () => ({ status: 'DONE', recipeId: 'rec_1' }),
    expectRecipeId: 'rec_1',
  })
  assert.equal(r, 'recorded')
  assert.notEqual(r, 'already-ended', '이 값이면 settleDone 이 방금 완료된 레시피를 지운다')
  assert.equal(w.calls(), 2)
})

test('H1: 응답 유실 뒤 0행 + 행이 FAILED → already-ended (그 사이 취소가 이겼다)', async () => {
  const w = lostResponseWrite()
  const r = await recordTerminal('job_1', 'DONE', w.write, {
    backoffMs: [0, 0, 0],
    readBack: async () => ({ status: 'FAILED', recipeId: null }),
    expectRecipeId: 'rec_1',
  })
  assert.equal(r, 'already-ended')
})

test('H1: 응답 유실 뒤 0행 + 재확인 읽기 실패 → **unrecorded** (아무것도 지우지 않는다)', async () => {
  const w = lostResponseWrite()
  const r = await recordTerminal('job_1', 'DONE', w.write, {
    backoffMs: [0, 0, 0],
    readBack: async () => {
      throw P1017()
    },
    expectRecipeId: 'rec_1',
  })
  assert.equal(r, 'unrecorded')
})

test('H1: 재확인 읽기 함수가 없으면 예외 뒤 0행은 unrecorded 로 떨어진다(안전한 기본값)', async () => {
  const w = lostResponseWrite()
  assert.equal(await recordTerminal('job_1', 'DONE', w.write, { backoffMs: [0, 0, 0] }), 'unrecorded')
})

test('H1: **첫 시도에서 예외 없이 0행**은 여전히 already-ended (진짜 취소 — 구분을 잃지 않는다)', async () => {
  let reads = 0
  const r = await recordTerminal('job_1', 'DONE', async () => ({ count: 0 }), {
    backoffMs: [0, 0, 0],
    readBack: async () => {
      reads += 1
      return { status: 'DONE', recipeId: 'rec_1' }
    },
    expectRecipeId: 'rec_1',
  })
  assert.equal(r, 'already-ended')
  assert.equal(reads, 0, '예외가 없었으면 다시 읽을 이유가 없다')
})

test('H1: FAILED 기록도 같은 규칙 — 응답 유실 뒤 행이 FAILED 면 already-ended, 문구는 읽기만 한다', async () => {
  const w = lostResponseWrite()
  const r = await recordTerminal('job_1', 'FAILED', w.write, {
    backoffMs: [0, 0, 0],
    readBack: async () => ({ status: 'FAILED', recipeId: null }),
    expectRecipeId: null,
  })
  assert.equal(r, 'already-ended')
  assert.equal(w.calls(), 2, '재확인은 읽기다 — 쓰기를 더 던지지 않는다')
})

test('H1 해석표: 예외 뒤 0행에서 지울 수 있는 것은 FAILED 행 하나뿐이다', () => {
  const cases: [TerminalRow | null | 'read-failed', 'DONE' | 'FAILED', string | null, string][] = [
    ['read-failed', 'DONE', 'rec_1', 'unrecorded'],
    [null, 'DONE', 'rec_1', 'unrecorded'],
    [{ status: 'ANALYZING', recipeId: null }, 'DONE', 'rec_1', 'unrecorded'],
    [{ status: 'DONE', recipeId: 'rec_1' }, 'DONE', 'rec_1', 'recorded'],
    [{ status: 'DONE', recipeId: 'rec_other' }, 'DONE', 'rec_1', 'unrecorded'],
    [{ status: 'DONE', recipeId: null }, 'DONE', 'rec_1', 'unrecorded'],
    [{ status: 'FAILED', recipeId: null }, 'DONE', 'rec_1', 'already-ended'],
    [{ status: 'FAILED', recipeId: null }, 'FAILED', null, 'already-ended'],
    [{ status: 'DONE', recipeId: 'rec_1' }, 'FAILED', null, 'already-ended'],
  ]
  for (const [row, label, expect, want] of cases) {
    assert.equal(resolveZeroRowAfterError(row, label, expect), want, JSON.stringify({ row, label }))
  }
})

// ── 8. 서비스 쪽 catch 배선 (REV-021A M-new) ─────────────────────────────
//
// `createRecipeFromDraft` 의 catch 본문을 `resolveFailedSave` 로 꺼냈다. 1차에는
// `unverified → RecipeSaveUnverifiedError` 를 `throw e` 로 바꿔도 28건이 전부 통과했다.

test('M-new: 확인 불가면 **RecipeSaveUnverifiedError** 로 던진다(원래 오류가 아니라)', async () => {
  const original = new Error('P2028')
  await assert.rejects(
    resolveFailedSave(original, 'rec_1', async () => null),
    (err: unknown) => {
      assert.ok(err instanceof RecipeSaveUnverifiedError, '평범한 오류로 던지면 러너가 파일을 지운다')
      assert.equal((err as RecipeSaveUnverifiedError).recipeId, 'rec_1')
      assert.equal((err as RecipeSaveUnverifiedError).cause, original)
      return true
    },
  )
})

test('M-new: 확실히 롤백됐으면 **원래 오류 그대로** 던진다(되돌리기는 살아 있어야 한다)', async () => {
  const original = new Error('validation')
  await assert.rejects(resolveFailedSave(original, 'rec_1', async () => false), (err: unknown) => {
    assert.equal(err, original)
    assert.equal(err instanceof RecipeSaveUnverifiedError, false)
    return true
  })
})

test('M-new: 커밋됐으면 던지지 않는다(그 레시피로 잇는다)', async () => {
  await resolveFailedSave(new Error('P2028'), 'rec_1', async () => true)
})

test('M-new: INSERT 전에 깨졌으면(id 없음) 원래 오류 — 확인 함수에 null 을 넘긴다', async () => {
  const original = new Error('connect')
  const seen: (string | null)[] = []
  await assert.rejects(
    resolveFailedSave(original, null, async (id) => {
      seen.push(id)
      return false
    }),
    (err: unknown) => err === original,
  )
  assert.deepEqual(seen, [null])
})
