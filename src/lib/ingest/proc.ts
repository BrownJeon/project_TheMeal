/**
 * 외부 CLI(yt-dlp · ffmpeg · ffprobe · whisper) 실행 래퍼 — **argv 배열 spawn 전용**.
 *
 * ── 왜 이 파일이 있나 ────────────────────────────────────────────────────────
 * 1. **셸을 절대 열지 않는다**(CLAUDE.md 금기). `spawn(cmd, args)` 는 `shell:false` 가
 *    기본이라 사용자 입력 URL 에 `; rm -rf` 가 들어 있어도 그건 그냥 하나의 인자다.
 *    문자열로 명령을 조립하는 경로 자체를 만들지 않기 위해 이 모듈만 spawn 을 부른다.
 * 2. **스톨 워치독**. yt-dlp 는 죽지 않고 멈춘 채 버티는 경우가 있다(bjj 실측). 전체
 *    타임아웃만 두면 최악의 경우 예산 전체를 한 건이 잡아먹는다. "N초간 출력이 없으면
 *    강제 종료"를 따로 둔다.
 * 3. **취소**. 잡 취소는 DB 플래그로 오지만 이미 돌고 있는 자식 프로세스를 실제로 죽여야
 *    한다. 폴링 훅을 옵션으로 받는다.
 * 4. **출력 상한**. whisper·ffmpeg 가 진행률을 쏟아내면 문자열이 무한정 자란다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

import { IngestCancelledError, IngestError } from '@/lib/ingest/errors'

/** stdout/stderr 각각의 보관 상한. 넘으면 앞쪽을 버리고 뒤쪽을 남긴다(에러는 끝에 나온다). */
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024

/** SIGTERM 뒤 이 시간 안에 안 죽으면 SIGKILL. 남은 ffmpeg 가 쌓이면 서버가 먼저 무너진다. */
const KILL_GRACE_MS = 3_000

/** 취소 플래그 폴링 주기. */
const CANCEL_POLL_MS = 1_000

export interface RunOptions {
  /** 전체 제한시간(ms). 필수 — "언젠가는 끝난다"를 보장하는 유일한 장치다. */
  timeoutMs: number
  /** 출력이 이 시간 동안 없으면 멈춘 것으로 본다(ms). 생략하면 스톨 감시 없음. */
  stallMs?: number
  cwd?: string
  /** 진행률 파싱용 — stdout 청크가 올 때마다 불린다. */
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
  /** true 를 돌려주면 즉시 중단한다(`IngestCancelledError`). */
  cancelCheck?: () => boolean
  maxOutputBytes?: number
}

export interface RunResult {
  stdout: string
  stderr: string
  code: number
  /**
   * 상한을 넘겨 **앞부분을 버렸는가**. 호출부가 출력을 파싱한다면 반드시 확인해야 한다 —
   * 잘린 JSON 은 "파싱 실패"로 나타나고, 그러면 원인이 용량이 아니라 **주소 문제로
   * 오진된다**(2026-09-12 실측: `yt-dlp -J` 가 652KB 라 256KB 상한에 잘렸고, 사용자에게는
   * "주소를 확인해 주세요"가 나갔다).
   */
  truncated: { stdout: boolean; stderr: boolean }
}

/** 0 이 아닌 종료 코드. `stderr` 원문을 들고 있어 호출부가 한국어로 번역한다. */
export class ProcExitError extends IngestError {
  readonly code: number | null
  readonly stderr: string
  readonly stdout: string

  constructor(cmd: string, code: number | null, stdout: string, stderr: string) {
    super(
      `${cmd} 실패(exit=${code ?? 'null'}): ${stderr.trim().slice(0, 800) || stdout.trim().slice(0, 400) || 'stderr 없음'}`,
      '외부 도구 실행에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      'unknown',
    )
    this.name = 'ProcExitError'
    this.code = code
    this.stderr = stderr
    this.stdout = stdout
  }
}

export class ProcTimeoutError extends IngestError {
  constructor(cmd: string, timeoutMs: number, stalled: boolean) {
    const sec = Math.round(timeoutMs / 1000)
    super(
      stalled
        ? `${cmd} 진행 정지 감지(${sec}초간 출력 없음) — 강제 종료`
        : `${cmd} 전체 제한시간(${sec}초) 초과 — 강제 종료`,
      '시간이 너무 오래 걸려 중단했습니다. 잠시 후 다시 시도해 주세요.',
      'timeout',
    )
    this.name = 'ProcTimeoutError'
  }
}

export class ProcNotFoundError extends IngestError {
  constructor(cmd: string, cause?: unknown) {
    super(
      `${cmd} 명령을 실행할 수 없습니다 — 설치 여부와 *_PATH 환경변수를 확인하세요`,
      '서버에 필요한 도구가 없습니다. 관리자에게 문의해 주세요.',
      'tool-missing',
      { cause },
    )
    this.name = 'ProcNotFoundError'
  }
}

/**
 * 인자 검증. **NUL 이 섞이면 spawn 이 던지기 전에 우리가 막는다** — 그래야 어느 인자가
 * 문제인지 로그에 남는다. 인자는 전부 문자열이어야 한다(숫자를 그대로 넘기는 실수 차단).
 */
function assertArgs(cmd: string, args: readonly string[]): void {
  if (typeof cmd !== 'string' || cmd.length === 0) {
    throw new IngestError('실행할 명령이 비어 있습니다', '서버 설정 오류입니다.', 'tool-missing')
  }
  for (const [i, a] of args.entries()) {
    if (typeof a !== 'string') {
      throw new IngestError(`${cmd} 인자 ${i} 가 문자열이 아닙니다`, '요청을 처리할 수 없습니다.', 'unknown')
    }
    if (a.includes('\0')) {
      throw new IngestError(`${cmd} 인자 ${i} 에 NUL 문자가 있습니다`, '요청을 처리할 수 없습니다.', 'invalid-url')
    }
  }
}

/**
 * 상한을 넘으면 **뒤를 남긴다**(오류 메시지는 마지막 줄에 있다). 잘렸는지는 호출부가
 * 알아야 하므로 플래그로 돌려준다 — 조용히 버리면 파싱 실패로 둔갑한다.
 */
function appendCapped(buf: string, chunk: string, cap: number): { text: string; cut: boolean } {
  const next = buf + chunk
  if (next.length <= cap) return { text: next, cut: false }
  return { text: next.slice(next.length - cap), cut: true }
}

/**
 * argv 배열로만 실행한다. 셸 문자열 조립은 이 코드베이스 어디에도 없어야 한다.
 *
 * 자식 프로세스에는 우리 시크릿을 넘기지 않는다 — ffmpeg 에 `DATABASE_URL` 이 필요할 리 없고,
 * 도구가 로그에 env 를 덤프하는 판본이 있으면 그대로 샌다.
 */
export function run(cmd: string, args: readonly string[], opts: RunOptions): Promise<RunResult> {
  assertArgs(cmd, args)
  const cap = opts.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES

  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn(cmd, [...args], {
      cwd: opts.cwd,
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let cutOut = false
    let cutErr = false
    let settled = false
    let killTimer: NodeJS.Timeout | null = null
    let stallTimer: NodeJS.Timeout | null = null
    const hardTimer = setTimeout(() => stop(new ProcTimeoutError(cmd, opts.timeoutMs, false)), opts.timeoutMs)
    const cancelTimer = opts.cancelCheck
      ? setInterval(() => {
          try {
            if (opts.cancelCheck?.()) stop(new IngestCancelledError())
          } catch {
            /* 취소 확인 자체의 실패로 잡을 죽이지는 않는다 */
          }
        }, CANCEL_POLL_MS)
      : null

    function clearTimers(): void {
      clearTimeout(hardTimer)
      if (stallTimer) clearTimeout(stallTimer)
      if (killTimer) clearTimeout(killTimer)
      if (cancelTimer) clearInterval(cancelTimer)
    }

    /** 중단 사유를 정하고 프로세스를 확실히 죽인다(SIGTERM → 3초 → SIGKILL). */
    function stop(error: Error): void {
      if (settled) return
      settled = true
      clearTimers()
      try {
        child.kill('SIGTERM')
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {
            /* 이미 죽었다 */
          }
        }, KILL_GRACE_MS)
        // 죽인 뒤에도 이벤트 루프를 붙잡지 않게 한다.
        killTimer.unref?.()
      } catch {
        /* 이미 죽었다 */
      }
      reject(error)
    }

    function resetStall(): void {
      if (!opts.stallMs) return
      if (stallTimer) clearTimeout(stallTimer)
      stallTimer = setTimeout(() => stop(new ProcTimeoutError(cmd, opts.stallMs as number, true)), opts.stallMs)
    }
    resetStall()

    // **청크 경계에서 한글이 깨지지 않게** StringDecoder 를 쓴다. `chunk.toString('utf8')`
    // 는 3바이트 문자가 두 청크로 갈리면 그 자리에 U+FFFD 를 넣고, 그러면 캡션·제목이
    // 조용히 망가진 채로 AI 프롬프트까지 흘러간다.
    const outDec = new StringDecoder('utf8')
    const errDec = new StringDecoder('utf8')

    child.stdout?.on('data', (d: Buffer) => {
      const text = outDec.write(d)
      if (!text) return
      const r = appendCapped(stdout, text, cap)
      stdout = r.text
      if (r.cut) cutOut = true
      resetStall()
      opts.onStdout?.(text)
    })
    child.stderr?.on('data', (d: Buffer) => {
      const text = errDec.write(d)
      if (!text) return
      const r = appendCapped(stderr, text, cap)
      stderr = r.text
      if (r.cut) cutErr = true
      resetStall()
      opts.onStderr?.(text)
    })

    child.on('error', (e: NodeJS.ErrnoException) => {
      if (settled) return
      settled = true
      clearTimers()
      if (e.code === 'ENOENT' || e.code === 'EACCES') reject(new ProcNotFoundError(cmd, e))
      else reject(new IngestError(`${cmd} 실행 오류: ${e.message}`, '외부 도구 실행에 실패했습니다.', 'unknown', { cause: e }))
    })

    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      clearTimers()
      if (signal !== null) {
        reject(new ProcExitError(cmd, null, stdout, `${stderr}\n(signal: ${signal})`))
        return
      }
      if (code !== 0) {
        reject(new ProcExitError(cmd, code, stdout, stderr))
        return
      }
      resolve({ stdout, stderr, code: code ?? 0, truncated: { stdout: cutOut, stderr: cutErr } })
    })
  })
}

/**
 * 자식에게 넘길 env — **우리 시크릿을 지운다.**
 *
 * `claudeCli.cleanEnv` 와 같은 판단이다. yt-dlp·ffmpeg 는 DB·JWT·OAuth 비밀을 쓸 일이
 * 없고, 도구가 디버그 로그에 환경변수를 찍는 판본이 하나라도 있으면 그대로 새어나간다.
 */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of [
    'DATABASE_URL',
    'JWT_SECRET',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CLIENT_ID',
    'SIGNUP_INVITE_CODE',
    'AI_API_KEY',
    'ANTHROPIC_API_KEY',
  ]) {
    delete env[key]
  }
  return env
}
