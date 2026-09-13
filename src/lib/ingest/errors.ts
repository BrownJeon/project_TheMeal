/**
 * 인제스트 계층의 오류 — **사용자 문구와 서버 로그 원문을 분리**한다(설계안 §8 "실패 처리").
 *
 * 왜 분리하나: yt-dlp·ffmpeg·whisper 의 stderr 는 사용자가 읽을 수 없을 뿐 아니라
 * 내부 경로(`/home/brownjeon/...`)와 도구 버전을 그대로 흘린다. bjj 에서 실제로
 * 사용자가 "파이썬 버전 만료"(단순 경고)를 원인으로 오진하고 진짜 원인(사진만 있는
 * 게시물)을 놓친 일이 있었다 — 그래서 화면에는 `userMessage` 만, 로그에는 `message` 만 간다.
 *
 * `kind` 는 **기계가 읽는 분류**다. 한국어 문구로 분기하면 문구를 다듬는 순간 분기가
 * 조용히 죽는다(bjj task-034 와 같은 판단).
 */
import { LlmError, toUserMessage } from '@/lib/ai/llmClient'

export type IngestErrorKind =
  | 'invalid-url'
  | 'unsupported'
  | 'auth-required'
  | 'not-found'
  | 'no-video'
  | 'too-large'
  | 'too-long'
  | 'no-space'
  | 'timeout'
  | 'cancelled'
  | 'tool-missing'
  | 'analysis'
  | 'unknown'

export class IngestError extends Error {
  /** 화면에 그대로 띄워도 되는 한국어 한 줄. */
  readonly userMessage: string
  readonly kind: IngestErrorKind

  constructor(message: string, userMessage: string, kind: IngestErrorKind = 'unknown', options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'IngestError'
    this.userMessage = userMessage
    this.kind = kind
  }
}

/** 사용자가 취소한 잡. 실패이긴 하지만 "고장"이 아니므로 문구를 따로 둔다. */
export class IngestCancelledError extends IngestError {
  constructor() {
    super('사용자가 인제스트 잡을 취소했습니다', '취소했습니다.', 'cancelled')
    this.name = 'IngestCancelledError'
  }
}

/**
 * 어떤 오류든 화면용 한국어 한 줄로 바꾼다.
 *
 * **모르는 오류는 일반 문구로 뭉갠다** — 원문을 그대로 돌려주면 내부 경로·스택이 새고,
 * 사용자는 어차피 읽지 못한다. 원문은 호출부가 `console.error` 로 따로 남긴다.
 */
export function toIngestUserMessage(
  err: unknown,
  fallback = '레시피를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.',
): string {
  if (err instanceof IngestError) return err.userMessage
  if (err instanceof LlmError) return toUserMessage(err, fallback)
  return fallback
}
