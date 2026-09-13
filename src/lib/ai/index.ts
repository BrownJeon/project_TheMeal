/**
 * AI 계층 공개 표면 — 라우트·잡 러너·프롬프트 모듈은 여기서만 가져다 쓴다.
 *
 * 규약(CLAUDE.md "AI 연동 원칙"):
 * - 텍스트 LLM(home-m4-api)  → `chatCompletion`/`chatMessages`, 구조화 출력은 `runJsonAnalysis`
 * - 비전(Claude CLI)          → `analyzeImages`
 * - 웹검색(영양정보 §8-1)     → `callClaude(prompt, { tools: ['WebSearch'], ... })`
 * - 모든 구조화 프롬프트는 `withJsonOnly`를 거쳐 "응답은 JSON 객체 하나뿐" 지시문을 갖는다.
 * - 사용자에게 보일 문구는 `toUserMessage(err)`로만 만든다(원문은 서버 로그에만 남긴다).
 *
 * `export *`를 쓰지 않는다 — 무엇이 공개 표면인지 이 목록 하나로 읽히게 하기 위해서다.
 */

// ── 텍스트 LLM (home-m4-api /v1/chat) ────────────────────────────────────────
export {
  HomeM4ApiCaller,
  chatCompletion,
  chatMessages,
  resetLlmClientCache,
  countPromptChars,
  resolveLlmTimeoutMs,
  resolveBackgroundLlmTimeoutMs,
  parseRetryAfterMs,
  toUserMessage,
  LlmError,
  LlmTimeoutError,
  LlmHttpError,
  LlmContractError,
  LLM_BASE_TIMEOUT_MS,
  LLM_MS_PER_1K_PROMPT_CHARS,
  LLM_MAX_TIMEOUT_MS,
  LLM_QUEUE_ALLOWANCE_MS,
  LLM_BACKGROUND_MAX_TIMEOUT_MS,
  NGINX_PROXY_READ_TIMEOUT_MS,
  type LlmMessage,
  type LlmCallOptions,
} from './llmClient'

// ── Claude CLI (비전·웹검색) ─────────────────────────────────────────────────
export {
  callClaude,
  buildClaudeArgs,
  readVisionModel,
  ALLOWED_TOOLS,
  ClaudeCliError,
  ClaudeCliNotFoundError,
  ClaudeCliTimeoutError,
  ClaudeCliExecError,
  type AllowedTool,
  type ClaudeCliOptions,
} from './claudeCli'

// ── JSON 추출·검증·재시도 ────────────────────────────────────────────────────
export { extractJson, extractJsonObject } from './extractJson'
export {
  JSON_ONLY_INSTRUCTION,
  withJsonOnly,
  validateOutput,
  extractAndValidate,
  runJsonWithRetry,
  runJsonAnalysis,
  JsonSchemaError,
  RETRY_SCHEMA,
  RETRY_PARSE,
  type ValidateResult,
  type AnalyzeResult,
  type JsonAttemptFn,
  type RunJsonOptions,
  type RunJsonResult,
  type RunJsonAnalysisOptions,
  type ChatFn,
} from './schemaValidate'

// ── 비전 (교체 가능한 provider) ──────────────────────────────────────────────
export {
  analyzeImages,
  getVisionProvider,
  setVisionProvider,
  claudeCliVisionProvider,
  resolveInsideDataRoot,
  resolveImagePath,
  getDataRoot,
  DataPathError,
  ALLOWED_IMAGE_EXTS,
  MAX_IMAGES_PER_CALL,
  type VisionProvider,
  type AnalyzeImagesRequest,
} from './visionClient'
