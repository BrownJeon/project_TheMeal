/**
 * Claude CLI(`claude --print`) spawn 래퍼 — TheMeal에서 비전·웹검색 LLM을 부르는 **유일한
 * 경로**다(CLAUDE.md: 라우트에서 spawn 금지). 설계안 §8·§8-1.
 *
 * bjj `backend/src/services/claudeCli.js`(옵션·큐·재시도가 풍부)와
 * TheThinker `src/lib/ai/claude-cli.ts`(TS)를 하나로 합쳤다.
 *
 * ── 보안 결정 세 가지 ────────────────────────────────────────────────────────
 * 1. **argv 배열 spawn만 쓴다.** 셸을 거치지 않으므로(`shell:false` 기본) 사용자 입력
 *    (레시피 URL·파일명·메모)이 아무리 이상해도 명령이 되지 않는다. 문자열 조립 금지.
 * 2. **프롬프트는 기본적으로 stdin으로 보낸다.** argv에 실으면 (a) 단일 인자 한계
 *    `MAX_ARG_STRLEN`(131,072바이트)에 걸리고, (b) 같은 호스트의 다른 프로세스가
 *    `/proc/<pid>/cmdline`으로 프롬프트 전문을 읽을 수 있다. 사용자 식단·사진 경로가
 *    들어가는 프롬프트라 (b)가 더 중요하다.
 * 3. **`--tools` 화이트리스트 + `--permission-mode dontAsk` 두 겹으로 막는다.**
 *    `--tools`는 도구 **이름**만 제한하고 `Read`가 여는 **경로**는 제한하지 않는다. 예전에
 *    쓰던 `bypassPermissions`는 그 경로 검사마저 꺼서, 프롬프트에 섞인 외부 문자열
 *    (SNS 캡션·자막·사진 속 글자)이 지시문처럼 동작하면 `.env`나 다른 사용자의 쿠키까지
 *    읽어 응답에 실어 보낼 수 있었다.
 *
 *    `dontAsk`는 **묻지 않고 거부**한다 — 비대화 모드에서 멈추지 않으면서(그게 원래
 *    `bypassPermissions`를 쓴 이유였다) cwd 밖 읽기를 막는다. 2026-09-12 실측:
 *      · cwd 안(상대·절대 경로) → 읽힌다
 *      · cwd 밖 절대경로 / `../` / **cwd 안에 심어 둔 심볼릭 링크** → 전부 거부
 *      · `WebSearch`는 dontAsk에서 기본 거부라 `--allowedTools WebSearch`로 되살린다
 *      · `--allowedTools "Read(//<절대경로>/**)"`로 **한 디렉터리만** 추가 허용할 수 있고,
 *        그때도 그 밖(`/etc/…`·다른 디렉터리)은 계속 거부된다
 *    → 그래서 **cwd = 읽어도 되는 디렉터리**가 곧 권한 경계다. 비전 호출은 프레임이 있는
 *      사용자별 디렉터리를 cwd로 넘긴다(visionClient). 자세한 근거·대안 비교는
 *      `agent-vault/30-Knowledge/decisions/claude-cli-read-scope.md`.
 *    (`--tools`를 아예 안 주면 CLI 기본값 = 전체 도구다. 이 모듈은 항상 명시한다.)
 *
 *    **cliclaude shim(task-004 S-C2b)**: `CLAUDE_CLI_PATH` 가 `/opt/cliclaude/…/shim.py` 면 CLI 는
 *    전용 계정·빈 job 폴더에서 돌고 앱의 cwd 는 무시된다. 그때 경계는 job 폴더이고, 이미지는
 *    경로 대신 fd 3 입력(`inputs` 옵션, 아래 "cliclaude shim 판별" 절)으로 넘긴다.
 *
 * ⚠️ 서버 전용 모듈이다. 클라이언트 컴포넌트에서 import하면 `child_process`가 브라우저
 *    번들에 들어가려다 빌드가 깨진다.
 */
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants as fsConstants, existsSync, realpathSync } from 'node:fs'
import { open as openFile, type FileHandle } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

import { LlmError } from './llmClient'

// ── 환경 변수 ────────────────────────────────────────────────────────────────

function readCliPath(): string {
  return process.env.CLAUDE_CLI_PATH?.trim() || 'claude'
}

/** 비전 기본 모델. M4에 비전 모델이 없어 사진·프레임 분석은 Claude가 담당한다(설계안 §0). */
export function readVisionModel(): string {
  return process.env.CLAUDE_VISION_MODEL?.trim() || 'sonnet'
}

function readDefaultTimeoutMs(): number {
  const n = Number(process.env.CLAUDE_TIMEOUT_MS)
  return Number.isFinite(n) && n > 0 ? n : 240_000
}

// ── 오류 ─────────────────────────────────────────────────────────────────────

/** `message`는 서버 로그용 원문, `userMessage`는 화면용 한국어(llmClient와 같은 계약). */
export class ClaudeCliError extends LlmError {
  constructor(message: string, userMessage: string, options?: { cause?: unknown }) {
    super(message, userMessage, options)
    this.name = 'ClaudeCliError'
  }
}

export class ClaudeCliNotFoundError extends ClaudeCliError {
  constructor(cliPath: string, cause?: unknown) {
    super(
      `Claude CLI를 실행할 수 없습니다(경로: ${cliPath}) — 설치 여부와 CLAUDE_CLI_PATH를 확인하세요`,
      'AI 분석 도구를 사용할 수 없습니다. 관리자에게 문의해 주세요.',
      { cause },
    )
    this.name = 'ClaudeCliNotFoundError'
  }
}

export class ClaudeCliTimeoutError extends ClaudeCliError {
  readonly timeoutMs: number

  constructor(timeoutMs: number) {
    const sec = Math.round(timeoutMs / 1000)
    const label = sec >= 120 ? `${Math.round(sec / 60)}분` : `${sec}초`
    super(
      `claude CLI ${timeoutMs}ms 상한 초과로 중단`,
      `AI 분석이 시간 상한(${label})을 넘겨 중단됐습니다. 잠시 후 다시 시도해 주세요.`,
    )
    this.name = 'ClaudeCliTimeoutError'
    this.timeoutMs = timeoutMs
  }
}

export class ClaudeCliExecError extends ClaudeCliError {
  readonly exitCode: number | null

  constructor(exitCode: number | null, stderr: string) {
    super(
      `claude CLI 실패(exit=${exitCode ?? 'null'}): ${stderr.slice(0, 500) || 'stderr 없음'}`,
      'AI 분석에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    )
    this.name = 'ClaudeCliExecError'
    this.exitCode = exitCode
  }
}

// ── argv 조립 ────────────────────────────────────────────────────────────────

/**
 * 허용 도구 화이트리스트. 늘리려면 Leader 승인이 필요하다(모듈 헤더 보안 결정 3).
 * - `Read`   : 비전 — 프레임·사진 파일을 읽는다.
 * - `WebSearch`: 영양정보 웹검색(설계안 §8-1).
 */
export const ALLOWED_TOOLS = ['Read', 'WebSearch'] as const
export type AllowedTool = (typeof ALLOWED_TOOLS)[number]

/** stdin으로 보내도 프롬프트가 무한정 커지면 안 된다 — 비정상 입력의 상한(문자). */
const PROMPT_CHAR_CAP = 200_000
/** argv로 보낼 때의 한계 — `MAX_ARG_STRLEN`(131,072바이트)보다 여유 있게 잡는다. */
const ARGV_PROMPT_BYTE_CAP = 100_000

/**
 * 자식 출력 상한(문자). 없으면 **모델이 폭주할 때 이 서버의 메모리가 먼저 죽는다** —
 * 큐 동시성이 1이라 프로세스는 하나지만, 한 프로세스가 수 GB 를 뱉는 것은 막지 못한다.
 *
 * 넘으면 **잘라서 파싱하지 않고 던진다.** 잘린 JSON 은 "스키마 위반"으로 나타나 원인이
 * 용량이라는 사실을 아무도 모르게 된다(같은 함정을 yt-dlp 메타에서 이미 한 번 밟았다 —
 * [[ingest-toolchain-budgets]]).
 */
const OUTPUT_CHAR_CAP = 4_000_000

export interface ClaudeCliOptions {
  /** 사용할 도구. 생략하면 `--tools ""`(전부 비활성) — 도구 없이 텍스트만 생성한다. */
  tools?: readonly AllowedTool[]
  /** 모델. 생략 시 `CLAUDE_VISION_MODEL`(기본 sonnet). */
  model?: string
  /** 구조화 출력 스키마. 객체를 주면 `--json-schema <inline JSON>`으로 넘긴다.
   *  CLI가 강제해 주더라도 **응답 검증은 우리가 다시 한다**(`schemaValidate`) — 모델이
   *  스키마를 지켜도 값이 자리표시자일 수 있고, CLI 버전에 따라 강제 수준이 다르다. */
  jsonSchema?: object
  /** 타임아웃(ms). 생략 시 `CLAUDE_TIMEOUT_MS`(기본 240초). */
  timeoutMs?: number
  /** 작업 디렉터리. **이것이 곧 Read 권한 경계다**(보안 결정 3) — `dontAsk` 에서 도구는
   *  cwd 안만 읽을 수 있다. 비전 호출은 **읽을 이미지가 있는 디렉터리**를 넘긴다
   *  (visionClient). 기본은 OS 임시 디렉터리 — 소스 트리 안에서 도구가 돌지 않게 한다. */
  cwd?: string
  /** cwd 외에 읽기를 허용할 절대 디렉터리(각각 `Read(//<dir>/**)` 로 들어간다).
   *  **꼭 필요할 때만 쓴다** — 여기에 적은 만큼 권한 경계가 넓어진다. 예: 프레임과 원본
   *  사진이 서로 다른 디렉터리에 있을 때. */
  readDirs?: readonly string[]
  /** `batch`는 백그라운드 잡용 — 사용자가 기다리는 `interactive` 뒤로 밀린다. */
  priority?: 'interactive' | 'batch'
  /** 총 시도 횟수(재시도 포함). 기본 interactive 2 / batch 1. */
  maxAttempts?: number
  /** 프롬프트를 argv로 보낸다(디버깅·argv 비교용). 기본 false = stdin. */
  promptInArgv?: boolean
  /**
   * cliclaude 1.2.0 입력 파일(fd 3 manifest, protocol.md §10). `prepareClaudeInputs` 가
   * 만든 값만 넣는다. **실행 파일이 cliclaude shim 일 때만** 허용된다 — 아니면 spawn 전에
   * 거부한다(실제 `claude` 에 넘기면 프롬프트의 상대 이름이 가리킬 파일이 없다).
   * 비었거나 생략하면 입력 없음 = 기존과 같은 spawn.
   */
  inputs?: readonly ClaudeCliInputFile[]
}

function assertPromptSize(prompt: string, promptInArgv: boolean): void {
  if (prompt.length > PROMPT_CHAR_CAP) {
    throw new ClaudeCliError(
      `프롬프트가 너무 깁니다(${prompt.length}자 > ${PROMPT_CHAR_CAP})`,
      '분석할 내용이 너무 많습니다. 범위를 줄여 다시 시도해 주세요.',
    )
  }
  if (promptInArgv) {
    const bytes = Buffer.byteLength(prompt, 'utf8')
    if (bytes >= ARGV_PROMPT_BYTE_CAP) {
      throw new ClaudeCliError(
        `argv 프롬프트가 너무 깁니다(${bytes}바이트 ≥ ${ARGV_PROMPT_BYTE_CAP}) — stdin 모드를 쓰세요`,
        '분석할 내용이 너무 많습니다. 범위를 줄여 다시 시도해 주세요.',
      )
    }
  }
}

function assertTools(tools: readonly string[] | undefined): void {
  if (!tools) return
  for (const t of tools) {
    if (!(ALLOWED_TOOLS as readonly string[]).includes(t)) {
      throw new ClaudeCliError(
        `허용되지 않은 도구입니다: '${t}' (허용: ${ALLOWED_TOOLS.join(', ')})`,
        'AI 요청을 구성하지 못했습니다.',
      )
    }
  }
}

/**
 * 추가 읽기 허용 디렉터리를 검사한다. 권한 규칙 문자열(`Read(//<dir>/**)`)에 그대로 박히므로
 * **글롭 메타문자가 섞이면 의도보다 넓게 열린다** — `*`·`?`·`[`·`{`·`)` 를 거부한다.
 * 상대 경로도 거부한다(규칙의 `//` 접두사가 절대경로를 뜻한다).
 */
function assertReadDir(dir: string): string {
  const d = dir.replace(/\/+$/, '')
  if (!d.startsWith('/') || d.includes('..') || /[*?[\]{})(]/.test(d)) {
    throw new ClaudeCliError(
      `읽기 허용 디렉터리가 올바르지 않습니다: '${dir}' (글롭 문자 없는 절대 경로여야 함)`,
      'AI 요청을 구성하지 못했습니다.',
    )
  }
  return d
}

/**
 * argv를 만든다. **export하는 것은 편의가 아니라 검증 요건이다** — reviewer·QA가 claude를
 * 실제로 띄우지 않고 "셸 조립이 없고, 도구가 화이트리스트이며, 프롬프트가 argv에 없다"를
 * 확인할 수 있어야 한다.
 *
 * 가변 인자(`--tools a b c`)가 뒤에 오면 프롬프트를 삼키므로, argv 모드의 프롬프트는 반드시
 * `--print` 바로 뒤에 둔다(bjj P0-1 실측).
 */
export function buildClaudeArgs(prompt: string, opts: ClaudeCliOptions = {}): string[] {
  assertTools(opts.tools)
  const readDirs = (opts.readDirs ?? []).map(assertReadDir)

  const args = ['--print']
  if (opts.promptInArgv) args.push(prompt)
  // bypassPermissions 가 아니다 — 그것은 경로 검사까지 껐다(보안 결정 3).
  args.push('--permission-mode', 'dontAsk')
  args.push('--model', opts.model ?? readVisionModel())
  // 항상 명시한다 — 생략하면 CLI 기본값이 "전체 도구"다.
  if (opts.tools && opts.tools.length > 0) args.push('--tools', ...opts.tools)
  else args.push('--tools', '')

  // dontAsk 는 cwd 안 읽기만 자동 허용한다. 그 밖은 여기에 적은 것만 열린다.
  const allow: string[] = []
  if (opts.tools?.includes('WebSearch')) allow.push('WebSearch')
  for (const dir of readDirs) allow.push(`Read(//${dir}/**)`)
  if (allow.length > 0) args.push('--allowedTools', ...allow)

  if (opts.jsonSchema) args.push('--json-schema', JSON.stringify(opts.jsonSchema))
  return args
}

/**
 * 자식 프로세스에 넘길 env. Claude Code가 자기 세션에서 주입한 변수를 지운다 — 남겨두면
 * 중첩 실행으로 오인해 동작이 달라진다. `ANTHROPIC_API_KEY`도 지워 CLI가 구독 인증을 쓰게
 * 한다(서버 env에 키가 있어도 과금 경로가 갈리지 않도록).
 *
 * `~/.npm-global/bin`을 PATH 앞에 붙이는 이유: 시스템 `/usr/bin/claude`가 구버전일 때
 * `--json-schema`/`--tools` 동작이 다르다(bjj에서 실제로 API 400을 유발한 이력).
 */
function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  const drop = [
    'CLAUDECODE',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_SSE_PORT',
    'CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING',
    'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS',
    'CLAUDE_CODE_EXECPATH',
    'CLAUDE_AGENT_SDK_VERSION',
    'VSCODE_IPC_HOOK_CLI',
    'VSCODE_CLI_REQUIRE_TOKEN',
    'VSCODE_HANDLES_UNCAUGHT_ERRORS',
    'VSCODE_HANDLES_SIGPIPE',
    'VSCODE_ESM_ENTRYPOINT',
    'VSCODE_L10N_BUNDLE_LOCATION',
    'VSCODE_NLS_CONFIG',
    'VSCODE_AGENT_FOLDER',
    'VSCODE_CWD',
    'ELECTRON_RUN_AS_NODE',
    'ANTHROPIC_API_KEY',
    // 우리 시크릿이 자식 프로세스로 새지 않게 한다 — Claude CLI는 이 값들이 필요 없다.
    'AI_API_KEY',
    'DATABASE_URL',
    'JWT_SECRET',
    'GOOGLE_CLIENT_SECRET',
    'SIGNUP_INVITE_CODE',
  ]
  for (const k of drop) delete env[k]

  const npmGlobalBin = `${homedir()}/.npm-global/bin`
  if (existsSync(npmGlobalBin) && env.PATH && !env.PATH.startsWith(npmGlobalBin)) {
    env.PATH = `${npmGlobalBin}:${env.PATH}`
  }
  return env
}

// ── cliclaude shim 판별 · 입력 파일(fd 3 manifest) ─────────────────────────
//
// cliclaude(전용 계정 실행 서비스)는 앱 UID 가 아니라 별도 계정으로 CLI 를 돌리고, 앱이 준
// cwd 를 무시한다. 그 계정은 `/home/brownjeon/**` 를 못 읽으므로 비전 이미지는 경로가 아니라
// **fd 3 manifest 로 선언해 shim 이 앱 UID 로 읽어 보내게** 한다(protocol.md §10).
//
// 입력 경로를 쓸지는 **실행 파일 자체**로 정한다(별도 env 스위치 없음). env 롤백
// (`CLAUDE_CLI_PATH` 를 예전 값으로 되돌리거나 지움)만으로 예전 동작 — 절대 경로·cwd 경계·
// fd 3 없음 — 이 그대로 돌아와야 하고, 키가 둘이면 하나만 되돌린 어긋난 조합이 생긴다.

/** 설치본 shim 의 실제 위치 — `/opt/cliclaude/current` 는 이 버전 폴더를 가리키는 링크다. */
const CLICLAUDE_SHIM_REALPATH_RE = /^\/opt\/cliclaude\/(\d+)\.(\d+)\.(\d+)\/shim\.py$/
/** fd 3 입력을 아는 첫 판본. 1.1.0 shim 은 fd 3 를 읽지 않는다. */
const CLICLAUDE_INPUTS_MIN_VERSION: readonly [number, number, number] = [1, 2, 0]

/** cliclaude `policy.py` 상한과 같은 값 — 넘으면 spawn 전에 막는다(서비스 거절 왕복을 없앤다). */
export const CLICLAUDE_INPUT_FILE_MAX_BYTES = 16 * 1024 * 1024
export const CLICLAUDE_INPUT_TOTAL_MAX_BYTES = 64 * 1024 * 1024
export const CLICLAUDE_INPUT_FILES_MAX = 5_000

export interface ClaudeCliInputSource {
  /** 앱이 이미 검증한 호스트 절대 경로(realpath). */
  src: string
  /** job 폴더 안 상대 이름(예: `inputs/01.jpg`). 프롬프트도 이 이름을 쓴다. */
  path: string
}

export interface ClaudeCliInputFile extends ClaudeCliInputSource {
  /** 앱이 읽은 바이트의 sha256(소문자 hex) — shim 이 자기 읽기 결과와 대조한다. */
  sha256: string
  /** 앱이 읽은 바이트 수 — shim 이 대조한다(달라지면 `input_changed`). */
  size: number
}

type RealpathFn = (p: string) => string
let realpathImpl: RealpathFn = (p) => realpathSync(p)
type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess
let spawnImpl: SpawnFn = (command, args, options) => spawn(command, args as string[], options)

/** 테스트 전용 — `/opt/cliclaude` 없이 판별·spawn 을 검증한다. `null` 이면 기본값으로 되돌린다. */
export function _setClaudeCliTestHooks(hooks: { realpath?: RealpathFn | null; spawn?: SpawnFn | null }): void {
  if (hooks.realpath !== undefined) realpathImpl = hooks.realpath ?? ((p) => realpathSync(p))
  if (hooks.spawn !== undefined) {
    spawnImpl = hooks.spawn ?? ((command, args, options) => spawn(command, args as string[], options))
  }
}

/**
 * 실행 파일이 fd 3 입력을 아는 cliclaude shim(≥1.2.0)인가.
 *
 * 규칙: `CLAUDE_CLI_PATH` 가 **절대 경로**이고, 그 realpath 가 `/opt/cliclaude/<M.m.t>/shim.py`
 * 이며 버전이 1.2.0 이상. `claude`(PATH 조회)·예전 절대 경로·없는 파일은 전부 false →
 * 예전 경로. 판별이 false 라도 spawn 하는 실행 파일은 그대로 `CLAUDE_CLI_PATH` 다 — shim 이
 * 실패했다고 `claude` 로 갈아타는 대체 경로는 없다.
 */
export function isCliclaudeInputShim(cliPath: string = readCliPath()): boolean {
  if (!path.isAbsolute(cliPath)) return false
  let real: string
  try {
    real = realpathImpl(cliPath)
  } catch {
    return false
  }
  const m = CLICLAUDE_SHIM_REALPATH_RE.exec(real)
  if (!m) return false
  const v = [Number(m[1]), Number(m[2]), Number(m[3])]
  for (let i = 0; i < 3; i++) {
    if (v[i] !== CLICLAUDE_INPUTS_MIN_VERSION[i]) return v[i] > CLICLAUDE_INPUTS_MIN_VERSION[i]
  }
  return true
}

function inputError(message: string, userMessage = 'AI 요청을 구성하지 못했습니다.'): ClaudeCliError {
  return new ClaudeCliError(message, userMessage)
}

/**
 * 상대 이름 검사. cliclaude `policy.validate_input_path` 보다 **좁게** 잡는다 — ASCII 영숫자·
 * `_`·`-`·`.` 만, 조각이 `.` 으로 시작하면 거부(`.claude/`·`..` 차단), job 루트의
 * `CLAUDE.md`·`CLAUDE.local.md` 거부(job 폴더가 CLI cwd 라 기동 때 읽힐 수 있다).
 */
export function assertInputName(name: string): void {
  const bad = (why: string) => inputError(`입력 파일 이름이 올바르지 않습니다(${why}): '${name}'`)
  if (typeof name !== 'string' || name.length === 0) throw bad('빈 이름')
  if (Buffer.byteLength(name, 'utf8') > 1024) throw bad('1024바이트 초과')
  const parts = name.split('/')
  if (parts.length > 24) throw bad('깊이 24 초과')
  for (const part of parts) {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part)) throw bad('허용 문자·조각 규칙 위반')
    if (part.length > 255) throw bad('조각 255바이트 초과')
  }
  if (parts.length === 1 && /^claude(\.local)?\.md$/i.test(parts[0])) throw bad('job 루트 CLAUDE.md')
}

/**
 * fd 3 manifest(JSON 한 줄)를 만든다. 순수 함수 — 파일을 읽지 않는다. 최상위 키 2개·항목 키
 * 4개 외에는 넣지 않는다(shim 이 모르는 키는 거부한다).
 */
export function buildInputsManifest(inputs: readonly ClaudeCliInputFile[]): string {
  if (inputs.length === 0) throw inputError('입력 파일 목록이 비었습니다')
  if (inputs.length > CLICLAUDE_INPUT_FILES_MAX) {
    throw inputError(`입력 파일이 너무 많습니다(${inputs.length} > ${CLICLAUDE_INPUT_FILES_MAX})`)
  }
  const seen = new Set<string>()
  let total = 0
  const files = inputs.map((f) => {
    if (!path.isAbsolute(f.src) || f.src.includes('\0')) throw inputError('입력 파일 src 는 절대 경로여야 합니다')
    assertInputName(f.path)
    // 대소문자만 다른 이름도 막는다 — 대상 파일시스템이 대소문자를 구분하는지 앱은 모른다.
    const key = f.path.toLowerCase()
    if (seen.has(key)) throw inputError(`입력 파일 이름이 중복됩니다: '${f.path}'`)
    seen.add(key)
    if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw inputError('입력 파일 sha256 형식이 올바르지 않습니다')
    if (!Number.isSafeInteger(f.size) || f.size < 0) throw inputError('입력 파일 크기가 올바르지 않습니다')
    total += f.size
    return { src: f.src, path: f.path, sha256: f.sha256, size: f.size }
  })
  // `a` 와 `a/b` 처럼 파일 이름이 다른 파일의 상위 폴더가 되면 runner 가 거부한다.
  for (const key of seen) {
    const parts = key.split('/')
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/')
      if (seen.has(dir)) throw inputError(`입력 파일 이름이 폴더와 겹칩니다: '${dir}'`)
    }
  }
  assertInputSizes(inputs.map((f) => f.size), total)
  return JSON.stringify({ cliclaude_inputs: 1, files })
}

function assertInputSizes(sizes: readonly number[], total: number): void {
  if (sizes.some((s) => s > CLICLAUDE_INPUT_FILE_MAX_BYTES)) {
    throw inputError(
      `입력 파일이 파일당 상한(${CLICLAUDE_INPUT_FILE_MAX_BYTES}바이트)을 넘습니다`,
      '분석할 사진이 너무 큽니다(한 장에 16MB 이하). 크기를 줄여 다시 시도해 주세요.',
    )
  }
  if (total > CLICLAUDE_INPUT_TOTAL_MAX_BYTES) {
    throw inputError(
      `입력 파일 합계가 상한(${CLICLAUDE_INPUT_TOTAL_MAX_BYTES}바이트)을 넘습니다(${total})`,
      '분석할 사진이 너무 많거나 큽니다(합계 64MB 이하). 범위를 줄여 다시 시도해 주세요.',
    )
  }
}

/**
 * 입력 파일을 읽어 크기·sha256 을 붙인다. **spawn 전에** 상한을 확인한다(파일당 16 MiB·합계
 * 64 MiB). 각 파일은 `O_NOFOLLOW` 로 열어 fstat 크기와 실제 읽은 바이트 수를 대조한다 — 사이에
 * 파일이 바뀌면 여기서 멈춘다. 이후 shim 이 같은 sha256·size 로 한 번 더 대조한다.
 */
export async function prepareClaudeInputs(sources: readonly ClaudeCliInputSource[]): Promise<ClaudeCliInputFile[]> {
  if (sources.length === 0) throw inputError('입력 파일 목록이 비었습니다')
  if (sources.length > CLICLAUDE_INPUT_FILES_MAX) {
    throw inputError(`입력 파일이 너무 많습니다(${sources.length} > ${CLICLAUDE_INPUT_FILES_MAX})`)
  }
  for (const s of sources) {
    if (!path.isAbsolute(s.src) || s.src.includes('\0')) throw inputError('입력 파일 src 는 절대 경로여야 합니다')
    assertInputName(s.path)
  }

  const handles: FileHandle[] = []
  try {
    // 크기를 먼저 모두 본다 — 합계 상한을 넘는데 앞 파일들을 해시하느라 시간을 쓰지 않게.
    const sizes: number[] = []
    for (const s of sources) {
      let fh
      try {
        fh = await openFile(s.src, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW)
      } catch (e) {
        throw new ClaudeCliError(`입력 파일을 열지 못했습니다(${(e as NodeJS.ErrnoException).code ?? 'unknown'})`, '분석할 파일을 찾지 못했습니다.', { cause: e })
      }
      handles.push(fh)
      const st = await fh.stat()
      if (!st.isFile()) throw inputError('입력 파일이 일반 파일이 아닙니다', '분석할 파일을 찾지 못했습니다.')
      sizes.push(st.size)
    }
    assertInputSizes(sizes, sizes.reduce((a, b) => a + b, 0))

    const out: ClaudeCliInputFile[] = []
    for (let i = 0; i < sources.length; i++) {
      const hash = createHash('sha256')
      const buf = Buffer.allocUnsafe(1024 * 1024)
      let read = 0
      for (;;) {
        const { bytesRead } = await handles[i].read(buf, 0, buf.length, read)
        if (bytesRead === 0) break
        read += bytesRead
        if (read > sizes[i]) break
        hash.update(buf.subarray(0, bytesRead))
      }
      if (read !== sizes[i]) {
        throw inputError('입력 파일이 읽는 도중 바뀌었습니다', '분석할 파일이 바뀌었습니다. 다시 시도해 주세요.')
      }
      out.push({ src: sources[i].src, path: sources[i].path, sha256: hash.digest('hex'), size: read })
    }
    // 중복·폴더 충돌 등 manifest 규칙 전체를 여기서 한 번 더 — 큐에 들어가기 전에 거부한다.
    buildInputsManifest(out)
    return out
  } finally {
    await Promise.all(handles.map((h) => h.close().catch(() => {})))
  }
}

/** spawn 에 넘길 값 전부. env 는 제외(`cleanEnv` 고정). export 는 "입력 없으면 예전과 같은 spawn" 검증용. */
export interface ClaudeSpawnPlan {
  command: string
  args: string[]
  cwd: string
  stdio: Array<'pipe' | 'ignore'>
  /** fd 3 로 쓸 manifest. 입력이 없으면 null(4번째 pipe 를 열지 않는다). */
  manifest: string | null
}

export function buildClaudeSpawnPlan(prompt: string, opts: ClaudeCliOptions = {}): ClaudeSpawnPlan {
  const command = readCliPath()
  const args = buildClaudeArgs(prompt, opts)
  const stdio: Array<'pipe' | 'ignore'> = opts.promptInArgv === true ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe']
  const inputs = opts.inputs ?? []
  if (inputs.length === 0) return { command, args, cwd: opts.cwd ?? tmpdir(), stdio, manifest: null }

  if (!isCliclaudeInputShim(command)) {
    throw inputError('입력 파일은 cliclaude shim(≥1.2.0)으로만 보낼 수 있습니다 — CLAUDE_CLI_PATH 를 확인하세요')
  }
  // runner 가 입력 job 에 dontAsk 를 강제한다(P-B). buildClaudeArgs 가 항상 넣지만 여기서도 못 박는다.
  const modes = args.flatMap((a, i) => (a === '--permission-mode' ? [args[i + 1]] : []))
  if (modes.length === 0 || modes.some((m) => m !== 'dontAsk')) {
    throw inputError('입력 파일 요청은 --permission-mode dontAsk 여야 합니다')
  }
  return { command, args, cwd: opts.cwd ?? tmpdir(), stdio: [...stdio, 'pipe'], manifest: buildInputsManifest(inputs) }
}

// ── 실행 ─────────────────────────────────────────────────────────────────────

function runOnce(prompt: string, opts: ClaudeCliOptions): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? readDefaultTimeoutMs()
  const promptInArgv = opts.promptInArgv === true

  return new Promise((resolve, reject) => {
    let plan: ClaudeSpawnPlan
    try {
      plan = buildClaudeSpawnPlan(prompt, opts)
    } catch (e) {
      reject(e)
      return
    }

    // shell 없이 argv 배열로만 실행한다(모듈 헤더 보안 결정 1).
    const proc = spawnImpl(plan.command, plan.args, {
      cwd: plan.cwd,
      env: cleanEnv(),
      stdio: plan.stdio,
    })

    if (plan.manifest !== null) {
      const fd3 = proc.stdio[3] as NodeJS.ReadWriteStream | null | undefined
      if (fd3) {
        // shim 이 manifest 를 읽기 전에 끝나면(거절·kill) EPIPE 가 난다 — 처리기가 없으면 Node 가
        // 그 오류를 uncaught 로 던져 **앱 프로세스가 죽는다**. 결과는 종료 코드로 판정한다.
        fd3.on('error', () => {})
        // shim 이 fd 3 에 쓸 일은 없지만, 쓰더라도 버퍼가 차서 멈추지 않게 흘려 버린다.
        fd3.resume?.()
        fd3.end(plan.manifest, 'utf8')
      }
    }

    let out = ''
    let err = ''
    let settled = false
    let timedOut = false

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      fn()
    }

    // SIGTERM으로 먼저 정리 기회를 주고, 5초 뒤에도 살아 있으면 SIGKILL로 확실히 죽인다.
    // 남은 claude 프로세스가 쌓이면 M4가 아니라 이 서버의 메모리를 갉아먹는다.
    let killTimer: NodeJS.Timeout = setTimeout(() => {}, 0)
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill('SIGTERM')
      killTimer = setTimeout(() => proc.kill('SIGKILL'), 5_000)
    }, timeoutMs)

    if (!promptInArgv && proc.stdin) {
      // stdin이 먼저 닫히는 경쟁 상황(프로세스 즉시 종료)에서 EPIPE로 프로세스가 죽지 않게 한다.
      proc.stdin.on('error', () => {})
      proc.stdin.end(prompt, 'utf8')
    }

    let overflowed = false
    proc.stdout?.on('data', (d: Buffer) => {
      if (out.length > OUTPUT_CHAR_CAP) {
        if (!overflowed) {
          overflowed = true
          proc.kill('SIGTERM')
        }
        return
      }
      out += d.toString('utf8')
    })
    proc.stderr?.on('data', (d: Buffer) => {
      // stderr 는 진단용이라 앞부분만 있으면 충분하다.
      if (err.length < 100_000) err += d.toString('utf8')
    })

    proc.on('error', (e: NodeJS.ErrnoException) => {
      finish(() => {
        if (e.code === 'ENOENT' || e.code === 'EACCES') reject(new ClaudeCliNotFoundError(plan.command, e))
        else reject(new ClaudeCliError(`claude CLI 실행 오류: ${e.message}`, 'AI 분석에 실패했습니다.', { cause: e }))
      })
    })

    proc.on('close', (code: number | null) => {
      finish(() => {
        if (timedOut) {
          reject(new ClaudeCliTimeoutError(timeoutMs))
          return
        }
        if (overflowed) {
          reject(
            new ClaudeCliError(
              `claude 출력이 상한(${OUTPUT_CHAR_CAP}자)을 넘겨 중단`,
              'AI 응답이 너무 길어 처리하지 못했습니다. 범위를 줄여 다시 시도해 주세요.',
            ),
          )
          return
        }
        if (code !== 0 && code !== null) {
          reject(new ClaudeCliExecError(code, err.trim()))
          return
        }
        const trimmed = out.trim()
        // CLI가 exit 0으로 "Execution error"만 뱉는 경우가 있다 — 성공으로 오인하면
        // 그 문자열이 그대로 JSON 파서로 흘러들어가 엉뚱한 스키마 오류로 둔갑한다.
        if (trimmed === 'Execution error' || trimmed.startsWith('Execution error\n')) {
          reject(new ClaudeCliExecError(code, err.trim() || 'Execution error'))
          return
        }
        if (!trimmed) {
          reject(new ClaudeCliExecError(code, err.trim() || '빈 응답'))
          return
        }
        resolve(trimmed)
      })
    })
  })
}

// ── 우선순위 2레인 직렬 큐 ────────────────────────────────────────────────────
//
// 동시성은 1이다. Claude CLI는 구독 rate limit을 공유하고 프로세스 하나가 수백 MB를 쓰므로,
// 사진 칼로리 여러 건이 동시에 뜨면 서버가 먼저 무너진다. 대신 레인을 둘로 나눠 사용자가
// 기다리는 요청(interactive)이 백그라운드 잡(batch) 뒤에서 굶지 않게 한다.

interface QueueItem {
  task: () => Promise<string>
  resolve: (v: string) => void
  reject: (e: unknown) => void
}

const interactiveQueue: QueueItem[] = []
const batchQueue: QueueItem[] = []
let workerBusy = false

function pump(): void {
  if (workerBusy) return
  const item = interactiveQueue.shift() ?? batchQueue.shift()
  if (!item) return
  workerBusy = true
  item.task().then(
    (result) => {
      workerBusy = false
      item.resolve(result)
      pump()
    },
    (e) => {
      workerBusy = false
      item.reject(e)
      pump()
    },
  )
}

function schedule(priority: 'interactive' | 'batch', task: () => Promise<string>): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const item: QueueItem = { task, resolve, reject }
    if (priority === 'batch') batchQueue.push(item)
    else interactiveQueue.push(item)
    pump()
  })
}

/** 재시도해도 의미가 있는 실패인가 — 일시적 실행 오류만 해당. 타임아웃·설치 누락·프롬프트
 *  크기 초과는 다시 걸어도 같은 결과라 재시도하지 않는다(사용자만 두 배로 기다린다). */
function isRetryable(e: unknown): boolean {
  if (e instanceof ClaudeCliTimeoutError) return false
  if (e instanceof ClaudeCliNotFoundError) return false
  if (e instanceof ClaudeCliExecError) return true
  return false
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Claude CLI 호출 — 직렬 큐 + 일시적 실패 재시도.
 *
 * 프롬프트에 사용자 데이터가 들어가므로 **로그에 프롬프트를 남기지 않는다**(길이만 남긴다).
 */
export async function callClaude(prompt: string, opts: ClaudeCliOptions = {}): Promise<string> {
  const priority = opts.priority ?? 'interactive'
  const maxAttempts = opts.maxAttempts ?? (priority === 'batch' ? 1 : 2)
  assertPromptSize(prompt, opts.promptInArgv === true)
  assertTools(opts.tools)

  const task = async (): Promise<string> => {
    let lastErr: unknown
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const startedAt = Date.now()
      try {
        const out = await runOnce(prompt, opts)
        console.info(
          `[claudeCli] 완료 — model=${opts.model ?? readVisionModel()} tools=${(opts.tools ?? []).join(',') || '없음'} ` +
            `promptChars=${prompt.length}${opts.inputs?.length ? ` inputs=${opts.inputs.length}` : ''} ` +
            `elapsed=${Date.now() - startedAt}ms attempt=${attempt}`,
        )
        return out
      } catch (e) {
        lastErr = e
        if (attempt < maxAttempts && isRetryable(e)) {
          console.warn(`[claudeCli] 일시적 실패 — ${attempt}/${maxAttempts} 재시도`)
          await sleep(1000 * attempt)
          continue
        }
        throw e
      }
    }
    throw lastErr ?? new ClaudeCliError('unreachable', 'AI 분석에 실패했습니다.')
  }

  return schedule(priority, task)
}
