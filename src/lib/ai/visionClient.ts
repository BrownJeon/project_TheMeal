/**
 * 비전 분석 인터페이스 — `analyzeImages({paths, prompt, schema})`. 설계안 §8.
 *
 * **1차 구현은 Claude CLI**(M4에 비전 모델이 없다). 나중에 Ollama 비전 모델로 갈아끼울 수
 * 있도록 호출부는 `VisionProvider` 인터페이스만 보고, 구현체는 이 파일에서 교체한다 —
 * 그래서 호출부(사진 칼로리·영상 프레임 분석)는 모델이 바뀌어도 한 줄도 바뀌지 않는다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

import {
  callClaude,
  isCliclaudeInputShim,
  prepareClaudeInputs,
  readVisionModel,
  type AllowedTool,
  type ClaudeCliInputFile,
} from './claudeCli'
import { LlmError } from './llmClient'
import { runJsonWithRetry, withJsonOnly, type RunJsonResult } from './schemaValidate'

// ── DATA_ROOT 경로 방어 ───────────────────────────────────────────────────────
//
// 업로드·프레임·사진은 전부 `DATA_ROOT` 아래에 있다(CLAUDE.md "데이터 루트"). 비전 호출은
// **파일 경로를 프롬프트에 실어 Claude의 Read 도구로 읽게** 하므로, 경로가 한 번이라도
// DATA_ROOT를 벗어나면 그건 곧 임의 파일 읽기다. 그래서 두 겹으로 막는다.
//
//   ① `path.resolve` 후 접두사 검사 — `../`류 탈출 차단
//   ② `realpath` 후 접두사 재검사 — DATA_ROOT 안에 심어둔 심볼릭 링크 탈출 차단
//
// 그리고 DATA_ROOT 안이라고 다 읽혀선 안 된다. 같은 트리에 Instagram 쿠키
// (`users/<id>/cookies`)가 있다 — **확장자 화이트리스트**로 이미지만 허용한다.

export class DataPathError extends LlmError {
  constructor(message: string, userMessage = '분석할 파일을 찾지 못했습니다.') {
    super(message, userMessage)
    this.name = 'DataPathError'
  }
}

/** 허용 이미지 확장자(소문자). 프레임은 jpg, 사진 업로드는 jpg/png/webp/heic 변환 후 jpg. */
export const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'] as const

/** 한 번의 비전 호출에 넣을 수 있는 이미지 수 상한 — 프레임 8~12장을 상정한 값이다. */
export const MAX_IMAGES_PER_CALL = 12

export function getDataRoot(): string {
  const raw = process.env.DATA_ROOT?.trim()
  if (!raw) throw new DataPathError('DATA_ROOT environment variable is not set', '서버 설정 오류입니다. 관리자에게 문의해 주세요.')
  return path.resolve(raw)
}

/**
 * 경로를 `DATA_ROOT` 안으로 정규화·검증한다. 상대 경로는 DATA_ROOT 기준으로 해석한다.
 * 반환값은 **realpath 통과한 절대 경로**다 — 호출부는 반드시 이 반환값만 쓴다(입력 경로를
 * 그대로 쓰면 검사를 우회한 것과 같다).
 */
export function resolveInsideDataRoot(inputPath: string, opts: { mustExist?: boolean } = {}): string {
  const mustExist = opts.mustExist !== false
  if (typeof inputPath !== 'string' || inputPath.length === 0) {
    throw new DataPathError('빈 경로')
  }
  if (inputPath.includes('\0')) {
    throw new DataPathError('경로에 NUL 문자가 포함됨')
  }

  const root = getDataRoot()
  const abs = path.resolve(root, inputPath)
  // ① 문자열 수준 탈출 차단. `root + sep` 접두사 검사여야 한다 — `startsWith(root)`만 하면
  //    `/data/themeal-evil`이 `/data/themeal`의 하위로 통과한다.
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new DataPathError(`DATA_ROOT 밖 경로 접근 시도: ${abs}`, '허용되지 않은 파일 경로입니다.')
  }

  if (!existsSync(abs)) {
    if (mustExist) throw new DataPathError(`파일이 존재하지 않음: ${abs}`)
    return abs
  }

  // ② 심볼릭 링크 탈출 차단. DATA_ROOT 자체도 realpath로 비교해야 한다(마운트/링크 경유).
  const rootReal = realpathSync(root)
  const real = realpathSync(abs)
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new DataPathError(`심볼릭 링크로 DATA_ROOT 밖을 가리킴: ${abs} -> ${real}`, '허용되지 않은 파일 경로입니다.')
  }
  return real
}

/** 이미지 파일 검증 — DATA_ROOT 안 + 확장자 화이트리스트 + 일반 파일. */
export function resolveImagePath(inputPath: string): string {
  const abs = resolveInsideDataRoot(inputPath, { mustExist: true })
  const ext = path.extname(abs).toLowerCase()
  if (!(ALLOWED_IMAGE_EXTS as readonly string[]).includes(ext)) {
    throw new DataPathError(
      `이미지 확장자가 아님: ${abs}(${ext || '확장자 없음'})`,
      '이미지 파일만 분석할 수 있습니다.',
    )
  }
  if (!statSync(abs).isFile()) {
    throw new DataPathError(`일반 파일이 아님: ${abs}`)
  }
  return abs
}

/**
 * 여러 경로의 공통 상위 디렉터리 — Claude 작업 디렉터리로 쓴다.
 *
 * ⚠️ **이 값이 곧 Read 권한 경계다.** `claudeCli` 가 `--permission-mode dontAsk` 로 도니
 * 도구는 cwd 안만 읽을 수 있다([[claude-cli-read-scope]]). 그래서 예전처럼 "공통 상위를
 * 못 찾으면 DATA_ROOT" 로 넓히면 **모든 사용자의 사진·Instagram 쿠키가 한 번에 열린다.**
 * 못 좁히면 넓히는 대신 **거부한다** — 한 번의 분석은 한 디렉터리 안에서 끝나야 한다
 * (프레임은 잡별 디렉터리, 사진은 사용자별 디렉터리).
 */
export function commonDirOf(absPaths: string[]): string {
  // `resolveImagePath` 가 돌려주는 경로는 **realpath** 다. `getDataRoot()` 는 `path.resolve`
  // 까지만 하므로, `DATA_ROOT` 가 심볼릭 링크면 두 문자열이 영영 안 맞아 **모든 비전 호출이
  // 거부된다**. 지금은 링크가 없어 무해하지만 `files/` 를 옮기는 순간 조용히 전부 죽는다.
  const resolved = getDataRoot()
  const root = existsSync(resolved) ? realpathSync(resolved) : resolved
  if (absPaths.length === 0) {
    throw new DataPathError('분석할 이미지가 없어 작업 디렉터리를 정할 수 없습니다', '분석할 이미지가 없습니다.')
  }
  let common = path.dirname(absPaths[0])
  for (const p of absPaths.slice(1)) {
    const dir = path.dirname(p)
    while (dir !== common && !dir.startsWith(common + path.sep)) {
      common = path.dirname(common)
      if (common === path.dirname(common)) break // 파일시스템 루트까지 올라옴
    }
  }
  // DATA_ROOT 자체·그 바깥은 경계로 쓸 수 없다. 여기 걸리면 호출부가 서로 다른 사용자
  // (또는 서로 다른 잡)의 파일을 한 번에 넘긴 것이므로, 넓히지 말고 호출부를 고친다.
  if (common !== root && common.startsWith(root + path.sep)) return common
  throw new DataPathError(
    `이미지들의 공통 디렉터리가 DATA_ROOT 밖이거나 DATA_ROOT 자체입니다(${common}) — 한 번의 분석은 한 디렉터리 안에서 끝나야 합니다`,
    '분석할 파일 구성이 올바르지 않습니다.',
  )
}

// ── 인터페이스 ───────────────────────────────────────────────────────────────

export interface AnalyzeImagesRequest {
  /** 분석할 이미지 경로(DATA_ROOT 기준 상대 또는 절대). 순서가 의미를 갖는다(프레임 시간순). */
  paths: string[]
  /** 도메인 프롬프트. JSON-only 지시문·이미지 경로 목록은 이 모듈이 붙인다. */
  prompt: string
  /** 기대 출력 JSON 스키마(draft-07 서브셋). ajv 검증 + 위반 첨부 1회 재시도에 쓰인다. */
  schema: object
  /** 모델 override(기본 `CLAUDE_VISION_MODEL`). */
  model?: string
  /** 타임아웃(ms) override. */
  timeoutMs?: number
  /** 백그라운드 잡이면 'batch' — 사용자가 기다리는 요청 뒤로 밀린다. */
  priority?: 'interactive' | 'batch'
  /** ajv로 표현 못 하는 추가 검사. 위반 시 재시도한다. */
  extraCheck?: (data: unknown) => string[]
}

export interface VisionProvider {
  readonly name: string
  analyzeImages<T = unknown>(req: AnalyzeImagesRequest): Promise<RunJsonResult<T>>
}

// ── Claude CLI 구현 ──────────────────────────────────────────────────────────

/**
 * cliclaude 입력 이름 — `inputs/01.jpg`, `inputs/02.png` …(번호 = 프레임 시간순). 확장자는
 * `resolveImagePath` 가 화이트리스트로 통과시킨 것을 소문자로 그대로 쓴다. 원래 파일명은 싣지
 * 않는다(사용자·잡 ID 가 프롬프트·job 폴더로 새지 않게).
 */
export function visionInputNames(absPaths: readonly string[]): string[] {
  return absPaths.map((p, i) => `inputs/${String(i + 1).padStart(2, '0')}${path.extname(p).toLowerCase()}`)
}

/**
 * `listed` 는 프롬프트에 적을 경로다 — 예전 경로는 검증된 **절대 경로**, cliclaude 경로는
 * job 폴더 기준 **상대 이름**(`visionInputNames`). 예전 경로의 문구는 한 글자도 바꾸지 않는다.
 */
export function buildVisionPrompt(
  req: Pick<AnalyzeImagesRequest, 'prompt' | 'schema'>,
  listed: readonly string[],
  retryHint?: string,
  mode: 'legacy' | 'cliclaude-inputs' = 'legacy',
): string {
  const fileList = listed.map((p, i) => `${i + 1}. ${p}`).join('\n')
  const header =
    mode === 'cliclaude-inputs'
      ? '[이미지 파일 — Read 도구로 아래 경로(현재 작업 폴더 기준 상대 경로)를 **번호 순서대로** 읽어 시각 분석하라. 파일은 이 목록에 있는 것만 읽는다.]'
      : '[이미지 파일 — Read 도구로 아래 경로를 **번호 순서대로** 읽어 시각 분석하라. 파일은 이 목록에 있는 것만 읽는다.]'
  const base = `${req.prompt.trim()}

${header}
${fileList}`

  const withInstruction = withJsonOnly(base, req.schema)
  if (!retryHint) return withInstruction
  return `${withInstruction}\n\n---\n${retryHint}`
}

export const claudeCliVisionProvider: VisionProvider = {
  name: 'claude-cli',

  async analyzeImages<T = unknown>(req: AnalyzeImagesRequest): Promise<RunJsonResult<T>> {
    if (!Array.isArray(req.paths) || req.paths.length === 0) {
      throw new DataPathError('분석할 이미지가 없습니다', '분석할 이미지가 없습니다.')
    }
    if (req.paths.length > MAX_IMAGES_PER_CALL) {
      throw new DataPathError(
        `이미지가 너무 많습니다(${req.paths.length} > ${MAX_IMAGES_PER_CALL})`,
        '한 번에 분석할 수 있는 이미지 수를 넘었습니다.',
      )
    }

    // 검증된 절대 경로만 프롬프트에 싣는다. 입력 경로를 그대로 쓰면 검사가 무의미해진다.
    const absPaths = req.paths.map((p) => resolveImagePath(p))
    const tools: AllowedTool[] = ['Read']
    // 두 경로 모두 계산한다 — 예전 경로에선 Read 경계이고, cliclaude 경로에선(runner 가 cwd 를
    // 무시한다) "한 번의 분석은 한 디렉터리 안" 검증으로 남는다.
    const cwd = commonDirOf(absPaths)

    // 실행 파일이 cliclaude shim(≥1.2.0)일 때만 fd 3 입력으로 보낸다(claudeCli 판별 규칙).
    // 그 밖(예전 CLAUDE_CLI_PATH·키 없음)은 아래 else 경로 = 이 변경 전과 같은 호출이다.
    let listed: string[] = absPaths
    let inputs: ClaudeCliInputFile[] | undefined
    const mode = isCliclaudeInputShim() ? 'cliclaude-inputs' : 'legacy'
    if (mode === 'cliclaude-inputs') {
      listed = visionInputNames(absPaths)
      // 파일당 16 MiB·합계 64 MiB 를 넘으면 spawn 전에 한국어 문구로 거부한다.
      inputs = await prepareClaudeInputs(absPaths.map((src, i) => ({ src, path: listed[i] })))
    }

    return runJsonWithRetry<T>(
      (retry) =>
        callClaude(buildVisionPrompt(req, listed, retry?.hint, mode), {
          tools,
          model: req.model ?? readVisionModel(),
          jsonSchema: req.schema,
          timeoutMs: req.timeoutMs,
          priority: req.priority ?? 'interactive',
          // Claude의 작업 디렉터리를 이미지가 있는 곳으로 좁힌다 — 소스 트리 안에서 도구가
          // 돌지 않게 하고, 상대 경로 해석이 엉뚱한 곳을 가리키는 사고도 막는다.
          cwd,
          ...(inputs ? { inputs } : {}),
        }),
      { schema: req.schema, extraCheck: req.extraCheck },
    )
  },
}

// ── 교체 가능한 기본 구현 ────────────────────────────────────────────────────

let currentProvider: VisionProvider = claudeCliVisionProvider

/** 구현체 교체(테스트 mock, 훗날 Ollama 비전 모델). 호출부는 이 함수를 알 필요가 없다. */
export function setVisionProvider(provider: VisionProvider): void {
  currentProvider = provider
}

export function getVisionProvider(): VisionProvider {
  return currentProvider
}

/**
 * **비전 분석의 단일 진입점** — 사진 칼로리(§7-5)·영상 프레임 요리 분석(§7-1)이 이 함수만 쓴다.
 * 내부적으로 `extractJson` + ajv 검증 + 위반 목록 첨부 1회 재시도를 거친다.
 */
export function analyzeImages<T = unknown>(req: AnalyzeImagesRequest): Promise<RunJsonResult<T>> {
  return currentProvider.analyzeImages<T>(req)
}
