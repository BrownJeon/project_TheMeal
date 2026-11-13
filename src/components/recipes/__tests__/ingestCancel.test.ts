/**
 * task-021 B단계 — 취소 호출의 **계약**을 고정한다. `fetch` 를 갈아끼워 돌리므로 DB·브라우저가
 * 필요 없다.
 *
 * 실행: `npm test` (직렬). 단독으로는
 *   cd ~/.node-local/themeal && node --import tsx --test --test-concurrency=1 \
 *     src/components/recipes/__tests__/ingestCancel.test.ts
 *
 * ── 왜 이 테스트인가 (QA-L1) ───────────────────────────────────────────────
 * 서버 `DELETE /api/recipes/ingest/:id` 의 `message` 는 **고정 문구**다. 그래서 **이미
 * `DONE` 인 잡에 취소를 걸어도** `200 + "분석을 취소했습니다"` + 그 잡(DONE 그대로)이 온다.
 * 화면이 그 응답을 상태로 쓰면 **끝난 분석을 취소했다고 사용자에게 거짓말한다.**
 * 그래서 `cancelIngest` 는 **아무것도 돌려주지 않는다** — 반환값이 없으면 누구도 그 거짓
 * 응답을 쓸 수 없다. 이 테스트가 그 구조를 붙잡는다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { cancelIngest } from '../ingestActions'
import { CANCELLED_RETRY_BTN_ID, showsCancelledHere } from '../IngestProgress'
import { ApiError } from '@/components/common/api'

type Call = { url: string; method: string | undefined }

function stubFetch(
  reply: () => { status?: number; body: unknown },
): { calls: Call[]; restore: () => void } {
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input: unknown, init?: { method?: string }) => {
    calls.push({ url: String(input), method: init?.method })
    const { status = 200, body } = reply()
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as unknown as Response
  }) as typeof globalThis.fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}

const CANCELLED_ENVELOPE = (status: string) => ({
  success: true,
  message: '분석을 취소했습니다',
  data: {
    job: {
      id: 'job_1',
      url: 'https://www.instagram.com/reel/x/',
      status,
      progress: status === 'DONE' ? 100 : 96,
      stage: status === 'DONE' ? '완료' : '취소됨',
      error: null,
      recipeId: status === 'DONE' ? 'rec_1' : null,
      meta: null,
      createdAt: '2026-11-13T00:00:00.000Z',
      finishedAt: '2026-11-13T00:01:00.000Z',
    },
  },
})

test('취소: DELETE 로 그 잡 경로를 부른다', async () => {
  const f = stubFetch(() => ({ body: CANCELLED_ENVELOPE('FAILED') }))
  try {
    await cancelIngest('job_1')
    assert.equal(f.calls.length, 1)
    assert.equal(f.calls[0]?.method, 'DELETE')
    assert.equal(f.calls[0]?.url, '/api/recipes/ingest/job_1')
  } finally {
    f.restore()
  }
})

test('취소: id 를 URL 에 그대로 붙이지 않는다(인코딩)', async () => {
  const f = stubFetch(() => ({ body: CANCELLED_ENVELOPE('FAILED') }))
  try {
    await cancelIngest('a/b?c=1')
    assert.equal(f.calls[0]?.url, '/api/recipes/ingest/a%2Fb%3Fc%3D1')
  } finally {
    f.restore()
  }
})

test('QA-L1: **끝난 잡에 취소를 걸어도** 돌려주는 값이 없다 — 거짓 응답을 쓸 수 없다', async () => {
  // 서버는 `DONE` 인 잡에도 200 + "분석을 취소했습니다" 를 준다. 이 값이 화면에 흘러가면
  // 끝난 분석을 취소했다고 말하게 된다.
  const f = stubFetch(() => ({ body: CANCELLED_ENVELOPE('DONE') }))
  try {
    const result = await cancelIngest('job_1')
    assert.equal(result, undefined, '취소 응답이 화면으로 새면 QA-L1 이 재현된다')
  } finally {
    f.restore()
  }
})

test('취소: 실패는 그대로 던진다 — 호출부가 평상으로 되돌리고 다시 누를 수 있게', async () => {
  const f = stubFetch(() => ({ status: 500, body: { success: false, message: '서버 오류', data: null } }))
  try {
    await assert.rejects(cancelIngest('job_1'), (e: unknown) => {
      assert.ok(e instanceof ApiError)
      assert.equal((e as ApiError).status, 500)
      return true
    })
  } finally {
    f.restore()
  }
})

test('취소: 남의 잡(404)도 예외다 — 화면이 성공으로 오해하지 않는다', async () => {
  const f = stubFetch(() => ({
    status: 404,
    body: { success: false, message: '분석 작업을 찾을 수 없습니다', data: null },
  }))
  try {
    await assert.rejects(cancelIngest('someone_elses'), (e: unknown) => {
      assert.equal((e as ApiError).status, 404)
      return true
    })
  } finally {
    f.restore()
  }
})

test('취소: 같은 잡을 두 번 불러도 각각 한 번씩 나간다(멱등은 서버가 보장)', async () => {
  const f = stubFetch(() => ({ body: CANCELLED_ENVELOPE('FAILED') }))
  try {
    await cancelIngest('job_1')
    await cancelIngest('job_1')
    assert.equal(f.calls.length, 2)
    assert.deepEqual(
      f.calls.map((c) => c.method),
      ['DELETE', 'DELETE'],
    )
  } finally {
    f.restore()
  }
})

// ── 중립 톤 조건 (REV-021B L1) ──────────────────────────────────────────
//
// "취소 요청이 성공했다"만으로 판정하면, 그 직후 잡이 **다른 사유로 FAILED** 가 된 경합에서도
// 「분석을 취소했습니다」를 띄우며 **진짜 오류 문구를 가린다.** 이 task 전체가 "결과를 단정해
// 거짓을 보여 준 사고"를 고치는 작업이라 화면에 같은 모양을 새로 남길 수 없다.

const MARK = { jobId: 'job_1', doneHere: true }
const job = (status: string, stage: string | null) =>
  ({ id: 'job_1', status, stage }) as Parameters<typeof showsCancelledHere>[0]

test('L1: 내가 취소해서 FAILED/취소됨 이면 중립 톤이다', () => {
  assert.equal(showsCancelledHere(job('FAILED', '취소됨'), MARK), true)
})

test('L1: **취소 성공 직후 다른 사유로 FAILED** 면 중립 톤이 아니다 — 진짜 오류를 가리지 않는다', () => {
  // 경합: DELETE 는 성공했는데 그 사이 파이프라인이 제 오류로 끝났다. 서버 stage 는
  // `AI 분석 실패` 이고 `error` 에 진짜 사유가 들어 있다 — 그걸 「취소했습니다」로 덮으면
  // 사용자는 무엇이 잘못됐는지 영영 모른다.
  assert.equal(showsCancelledHere(job('FAILED', 'AI 분석 실패'), MARK), false)
  assert.equal(showsCancelledHere(job('FAILED', '저장 실패'), MARK), false)
  // 기동 정리·나이 정리가 먼저 끝낸 경우도 취소가 아니다.
  assert.equal(showsCancelledHere(job('FAILED', '중단됨'), MARK), false)
  assert.equal(showsCancelledHere(job('FAILED', '완료 기록 실패'), MARK), false)
  assert.equal(showsCancelledHere(job('FAILED', null), MARK), false)
})

test('L1: 종착이 아니거나 DONE 이면 중립 톤이 아니다', () => {
  assert.equal(showsCancelledHere(job('ANALYZING', 'AI 분석 중'), MARK), false)
  // 취소를 눌렀지만 그 사이 분석이 성공해 버린 경우 — `DONE` 은 취소가 아니다.
  assert.equal(showsCancelledHere(job('DONE', '완료'), MARK), false)
})

test('L1: 다른 잡의 취소 기록·기록 없음은 쓰지 않는다', () => {
  assert.equal(showsCancelledHere(job('FAILED', '취소됨'), { jobId: 'other', doneHere: true }), false)
  assert.equal(showsCancelledHere(job('FAILED', '취소됨'), { jobId: 'job_1', doneHere: false }), false)
  assert.equal(showsCancelledHere(job('FAILED', '취소됨'), null), false)
  assert.equal(showsCancelledHere(null, MARK), false)
})

test('L1: 서버가 쓰는 취소 stage 문자열과 맞물려 있다(결합 지점을 테스트로 드러낸다)', () => {
  // `src/lib/ingest/runner.ts` 의 `cancelIngestJob`(583) · `handleFailure`(825) 두 곳이
  // 이 값을 쓴다. 서버가 바꾸면 **이 테스트가 먼저 깨지는 것이 의도**다.
  assert.equal(showsCancelledHere(job('FAILED', '취소됨'), MARK), true)
  assert.equal(showsCancelledHere(job('FAILED', '취소 됨'), MARK), false)
})

test('L2: 포커스를 옮길 버튼 id 가 고정돼 있다', () => {
  // 종착으로 바뀌며 취소 버튼이 사라지면 포커스를 이 id 로 옮긴다(구현 가이드 §7).
  // 실제 포커스 이동은 DOM 으로 확인했다 — 여기서는 id 가 바뀌어도 모르는 일만 막는다.
  assert.equal(CANCELLED_RETRY_BTN_ID, 'ingest-cancelled-retry')
})
