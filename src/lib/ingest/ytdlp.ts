/**
 * yt-dlp 래퍼 — 설계안 §7-1(1) ①메타 ②다운로드. bjj `services/ytdlp.js` 이식.
 *
 * ── 이 파일이 지키는 것 ───────────────────────────────────────────────────────
 * 1. **argv 배열 spawn 만**(`proc.run`). URL 은 사용자 입력이므로 셸 문자열 조립 금지.
 *    URL 은 항상 **인자 목록의 맨 마지막**에 둔다 — 가변 인자 옵션 뒤에 오면 옵션이
 *    URL 을 삼킨다(bjj 실측).
 * 2. **실행 파일 경로를 직접 해석한다**(PATH 에 의존하지 않는다). bjj 2026-09-09 실측:
 *    pm2 프로세스가 ecosystem 없이 재생성되면 PATH 에서 `~/.local/bin` 이 빠지고 그 순간
 *    yt-dlp 를 쓰는 기능이 **전부 조용히** 죽는다.
 * 3. **상한 셋**: 길이(`MAX_VIDEO_SEC`)는 메타에서 미리 자르고, 크기(`MAX_VIDEO_MB`)는
 *    yt-dlp `--max-filesize` + 내려받은 뒤 실제 크기 재검사, 디스크 여유는 받기 전에 본다.
 * 4. **stderr 원문은 로그로만**. 사용자에게는 `ytdlpErrors` 가 만든 한국어 한 줄만 간다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import { IngestError } from '@/lib/ingest/errors'
import { hasFreeSpace } from '@/lib/ingest/paths'
import { ProcExitError, run, type RunOptions } from '@/lib/ingest/proc'
import { describeYtDlpFailure } from '@/lib/ingest/ytdlpErrors'
import { platformOf } from '@/lib/ingest/urlGuard'

// ── 예산(설계안 §7-1(1) 표) ──────────────────────────────────────────────────
//
// 표의 "예산" 열을 그대로 상수로 옮겼다. **여기가 유일한 조절 지점**이다 —
// 호출부에 숫자를 흩어 놓으면 어느 단계가 얼마를 쓰는지 아무도 모르게 된다.

/** ① 메타. 설계안 예산 15초. 인스타 쿠키 경유가 느릴 때를 대비해 스톨 감시를 함께 건다. */
export const META_TIMEOUT_MS = 15_000
/** ② 다운로드. 설계안 예산 180초. */
export const DOWNLOAD_TIMEOUT_MS = 180_000
/** 다운로드가 이 시간 동안 한 줄도 안 뱉으면 멈춘 것으로 본다(yt-dlp 는 죽지 않고 버틴다). */
export const DOWNLOAD_STALL_MS = 45_000
/** 받기 전에 확보돼 있어야 하는 최소 여유 — 상한의 3배(원본+머지 중간산출+여유). */
export const FREE_SPACE_MULTIPLIER = 3

export function readMaxVideoMb(): number {
  const n = Number(process.env.MAX_VIDEO_MB)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 300
}

export function readMaxVideoSec(): number {
  const n = Number(process.env.MAX_VIDEO_SEC)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 600
}

/**
 * yt-dlp 실행 파일. `YTDLP_PATH` → `~/.local/bin/yt-dlp` → `yt-dlp`(PATH).
 * 모듈 로드 시 1회만 계산한다 — 호출마다 `existsSync` 를 돌 이유가 없다.
 */
export function resolveYtDlpBin(): string {
  const fromEnv = process.env.YTDLP_PATH?.trim()
  if (fromEnv) return fromEnv
  const local = path.join(homedir(), '.local', 'bin', 'yt-dlp')
  try {
    if (existsSync(local)) return local
  } catch {
    /* 접근 불가면 PATH 로 떨어진다 */
  }
  return 'yt-dlp'
}

// ── 공통 인자 ────────────────────────────────────────────────────────────────

/**
 * 어떤 호출에도 붙는 인자.
 * - `--no-playlist`: 플레이리스트 URL 하나로 수백 건을 받는 사고를 막는다.
 * - `--no-warnings`: 경고는 우리가 stderr 정제로 따로 다룬다.
 * - `--no-progress`: 진행률은 `--newline` 을 준 다운로드에서만 쓴다.
 */
const COMMON_ARGS = ['--no-playlist', '--no-warnings', '--socket-timeout', '30'] as const

export interface YtDlpCallOptions {
  /** Instagram 쿠키 파일 절대 경로(없으면 붙이지 않는다). */
  cookieFile?: string | null
  cancelCheck?: () => boolean
}

function cookieArgs(cookieFile: string | null | undefined): string[] {
  return cookieFile ? ['--cookies', cookieFile] : []
}

/**
 * ① 메타 조회 argv. **URL 이 마지막**임을 테스트가 고정한다.
 * `export` 하는 이유는 편의가 아니라 검증 요건이다 — reviewer·QA 가 yt-dlp 를 실제로
 * 띄우지 않고 "셸 조립이 없고 URL 이 마지막이다"를 확인할 수 있어야 한다.
 */
/**
 * 메타에서 실제로 쓰는 필드. **`-J`(전체 덤프)를 쓰지 않는 이유**: YouTube 한 편의 `-J`
 * 출력이 **652KB** 다(2026-09-12 실측) — 대부분 `formats` 배열이고 우리는 한 줄도 안 쓴다.
 * `run()` 의 출력 상한에 걸려 **앞부분이 잘리면 JSON 파싱이 깨지고**, 사용자에게는
 * "주소를 확인해 주세요"라는 엉뚱한 메시지가 나간다(그렇게 한 번 당했다).
 * 필드를 골라 받으면 같은 정보가 **1.7KB** 다.
 */
const META_FIELDS = [
  'id',
  'title',
  'fulltitle',
  'uploader',
  'channel',
  'uploader_id',
  'duration',
  'thumbnail',
  'description',
  'extractor_key',
] as const

export function buildMetaArgs(url: string, opts: YtDlpCallOptions = {}): string[] {
  return [
    '--skip-download',
    '--print',
    `%(.{${META_FIELDS.join(',')}})j`,
    ...COMMON_ARGS,
    ...cookieArgs(opts.cookieFile),
    url,
  ]
}

/** ② 다운로드 argv. 720p 상한 + mp4 머지 + 크기 상한. */
export function buildDownloadArgs(url: string, outTemplate: string, opts: YtDlpCallOptions = {}): string[] {
  return [
    '-f',
    'bv*[height<=720]+ba/b[height<=720]/best',
    '--merge-output-format',
    'mp4',
    '--max-filesize',
    `${readMaxVideoMb()}M`,
    '--retries',
    '3',
    '--fragment-retries',
    '5',
    '--newline',
    ...COMMON_ARGS,
    ...cookieArgs(opts.cookieFile),
    '-o',
    outTemplate,
    url,
  ]
}

// ── 메타 ─────────────────────────────────────────────────────────────────────

/**
 * 파이프라인이 쓰는 메타. `IngestMetaDto`(화면용)보다 넓다 — `caption` 은 **분석 프롬프트의
 * 주 재료**이지만 DB `IngestJob.meta` 에는 넣지 않는다(길고, 화면이 쓰지 않으며,
 * 신뢰할 수 없는 문자열을 굳이 여러 곳에 복제할 이유가 없다).
 */
export interface VideoMeta {
  platform: string | null
  title: string | null
  uploader: string | null
  durationSec: number | null
  thumbUrl: string | null
  caption: string | null
}

/** 호스트에서 유도한 플랫폼 이름. 여기까지 온 URL 은 이미 검증됐지만 방어적으로 감싼다. */
function platformHint(url: string): string | null {
  try {
    return platformOf(new URL(url))
  } catch {
    return null
  }
}

/** yt-dlp 가 돌려주는 한글 제목이 자모분리형(NFD)인 판본이 있다(bjj task-014 실측). */
function nfc(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.normalize('NFC').trim()
  return trimmed.length > 0 ? trimmed : null
}

function toFailure(e: unknown, fallbackKind: IngestError['kind'] = 'unknown'): IngestError {
  if (e instanceof ProcExitError) {
    const { kind, message } = describeYtDlpFailure(e.stderr)
    // 서버 로그에만 원문을 남긴다.
    console.error('[ingest/ytdlp] yt-dlp 실패 — stderr 원문:', e.stderr.slice(0, 2000))
    return new IngestError(e.message, message, kind === 'unknown' ? fallbackKind : kind, { cause: e })
  }
  if (e instanceof IngestError) return e
  return new IngestError(
    `yt-dlp 호출 실패: ${(e as Error)?.message ?? String(e)}`,
    '영상을 받지 못했습니다. 잠시 후 다시 시도해 주세요.',
    fallbackKind,
    { cause: e },
  )
}

export async function fetchMeta(url: string, opts: YtDlpCallOptions = {}): Promise<VideoMeta> {
  const args = buildMetaArgs(url, opts)
  let stdout: string
  let truncated: boolean
  try {
    const r = await run(resolveYtDlpBin(), args, {
      timeoutMs: META_TIMEOUT_MS,
      cancelCheck: opts.cancelCheck,
    })
    stdout = r.stdout
    truncated = r.truncated.stdout
  } catch (e) {
    throw toFailure(e, 'not-found')
  }

  // 잘린 출력을 파싱하면 "JSON 오류"로 보이고 원인이 용량이라는 것을 아무도 모른다.
  if (truncated) {
    throw new IngestError(
      'yt-dlp 메타 출력이 상한을 넘겨 잘렸습니다 — META_FIELDS 를 줄이거나 상한을 올리세요',
      '영상 정보가 너무 커서 읽지 못했습니다.',
      'unsupported',
    )
  }

  let json: Record<string, unknown>
  try {
    json = JSON.parse(stdout.trim()) as Record<string, unknown>
  } catch (e) {
    throw new IngestError(
      `yt-dlp 메타 JSON 파싱 실패: ${(e as Error).message}`,
      '영상 정보를 읽지 못했습니다. 주소를 확인해 주세요.',
      'unsupported',
      { cause: e },
    )
  }

  const duration = Number(json.duration)
  return {
    platform: platformHint(url) ?? nfc(json.extractor_key) ?? null,
    title: nfc(json.title) ?? nfc(json.fulltitle),
    uploader: nfc(json.uploader) ?? nfc(json.channel) ?? nfc(json.uploader_id),
    durationSec: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : null,
    thumbUrl: typeof json.thumbnail === 'string' && /^https?:\/\//i.test(json.thumbnail) ? json.thumbnail : null,
    caption: nfc(json.description),
  }
}

/**
 * 길이 상한 검사 — **받기 전에** 자른다. 10분짜리 상한에 40분 영상을 받아 놓고 버리면
 * 사용자는 3분을 기다린 뒤 실패를 본다.
 */
export function assertDurationWithinLimit(durationSec: number | null): void {
  const max = readMaxVideoSec()
  if (durationSec !== null && durationSec > max) {
    throw new IngestError(
      `영상 길이 ${durationSec}s 가 상한 ${max}s 초과`,
      `영상이 너무 깁니다(${Math.round(durationSec / 60)}분). ${Math.round(max / 60)}분 이하 영상만 분석할 수 있습니다.`,
      'too-long',
    )
  }
}

// ── 다운로드 ─────────────────────────────────────────────────────────────────

export interface DownloadResult {
  /** 내려받은 파일의 절대 경로. */
  filePath: string
  bytes: number
}

export interface DownloadOptions extends YtDlpCallOptions {
  /** 0~100. yt-dlp `[download]  12.3%` 줄에서 뽑아 그대로 넘긴다. */
  onPercent?: (percent: number) => void
}

const PERCENT_LINE = /\[download\]\s+(\d{1,3}(?:\.\d+)?)%/g

/** 진행률 줄 파싱. 여러 줄이 한 청크에 올 수 있으므로 **마지막 값**을 쓴다. */
export function parseDownloadPercent(chunk: string): number | null {
  let last: number | null = null
  PERCENT_LINE.lastIndex = 0
  for (const m of chunk.matchAll(PERCENT_LINE)) {
    const n = Number(m[1])
    if (Number.isFinite(n)) last = Math.max(0, Math.min(100, n))
  }
  return last
}

/**
 * 영상을 `destDir` 에 받는다. 파일명은 yt-dlp 가 정하지 않는다 — `src.%(ext)s` 로 고정해
 * **제목에서 온 문자열이 파일명이 되는 경로를 없앤다**(경로 구분자·NUL·초장문 제목).
 */
export async function downloadVideo(url: string, destDir: string, opts: DownloadOptions = {}): Promise<DownloadResult> {
  const maxBytes = readMaxVideoMb() * 1024 * 1024
  if (!(await hasFreeSpace(destDir, maxBytes * FREE_SPACE_MULTIPLIER))) {
    throw new IngestError(
      `디스크 여유 공간 부족(요구 ${maxBytes * FREE_SPACE_MULTIPLIER} bytes)`,
      '서버 저장 공간이 부족합니다. 관리자에게 문의해 주세요.',
      'no-space',
    )
  }

  const outTemplate = path.join(destDir, 'src.%(ext)s')
  const runOpts: RunOptions = {
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
    stallMs: DOWNLOAD_STALL_MS,
    cancelCheck: opts.cancelCheck,
    onStdout: opts.onPercent
      ? (chunk) => {
          const p = parseDownloadPercent(chunk)
          if (p !== null) opts.onPercent?.(p)
        }
      : undefined,
  }

  try {
    await run(resolveYtDlpBin(), buildDownloadArgs(url, outTemplate, opts), runOpts)
  } catch (e) {
    throw toFailure(e, 'unknown')
  }

  const entries = await fs.readdir(destDir).catch(() => [] as string[])
  const file = entries.find((f) => f.startsWith('src.') && !/\.(part|ytdl|temp)$/i.test(f))
  if (!file) {
    // `--max-filesize` 로 건너뛰면 yt-dlp 가 exit 0 으로 끝나면서 파일을 남기지 않는다.
    throw new IngestError(
      '다운로드된 영상 파일이 없습니다(크기 상한으로 건너뛰었을 수 있음)',
      `영상이 너무 크거나(${readMaxVideoMb()}MB 초과) 받을 수 있는 형식이 없습니다.`,
      'too-large',
    )
  }

  const filePath = path.join(destDir, file)
  const { size } = await fs.stat(filePath)
  if (size > maxBytes) {
    await fs.unlink(filePath).catch(() => {})
    throw new IngestError(
      `내려받은 파일 크기 ${size} > 상한 ${maxBytes}`,
      `영상이 너무 큽니다(${readMaxVideoMb()}MB 초과).`,
      'too-large',
    )
  }
  return { filePath, bytes: size }
}

// ── ③ 검색 (Phase 5 — 영상 찾기, 설계안 §7-4 "영상 찾기") ────────────────────
//
// 레시피 검색 결과가 없을 때 후보 영상을 뽑는 경로. **고르면 기존 URL 인제스트로 넘긴다** —
// 여기서 새 파이프라인을 만들지 않는다.

/** 후보 장수. 5장은 412px 화면에서 스크롤 없이 훑을 수 있는 수다(설계안 `ytsearch5`). */
export const SEARCH_RESULTS_MAX = 5

/** 검색은 메타 조회와 비슷한 무게이지만 **5건을 훑는다** — 예산을 조금 더 준다. */
export const SEARCH_TIMEOUT_MS = 20_000

/** 검색어 길이 상한. 이보다 긴 것은 검색어가 아니라 본문 붙여넣기다. */
export const SEARCH_KEYWORD_MAX = 100

/**
 * 검색 결과에서 실제로 쓰는 필드.
 *
 * ⚠️ **`-J` 를 절대 쓰지 마라.** YouTube 한 편의 `-J` 가 652KB 이고(2026-09-12 실측),
 * `run()` 의 256KB 상한에 걸려 **앞부분이 잘리면 JSON 파싱이 깨진다.** 그때 사용자에게는
 * "주소를 확인해 주세요"라는 엉뚱한 메시지가 나갔다 — 검색은 그 곱하기 5다.
 *
 * `--flat-playlist` 와 함께 쓰므로 5건을 **각각 완전 추출하지 않는다**(그러면 수십 초다).
 * 대신 플랫 모드에서는 `thumbnail` 이 비는 판본이 있어 `id` 로 폴백한다.
 */
const SEARCH_FIELDS = ['id', 'title', 'uploader', 'channel', 'duration', 'thumbnail', 'url', 'webpage_url'] as const

/** 제어문자(개행 포함)와 DEL. 검색어에서 지운다. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g

/**
 * 검색어 정리. 돌려주는 값이 **빈 문자열이면 검색하지 않는다**(호출부가 400 으로 바꾼다).
 *
 * 개행·제어문자를 지우는 이유: argv 배열 spawn 이라 셸 인젝션은 애초에 불가능하지만,
 * 개행이 섞인 검색어는 yt-dlp `--print` 출력을 **줄 단위로** 파싱하는 쪽을 헷갈리게 한다.
 */
export function normalizeSearchKeyword(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.normalize('NFC').replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
  return cleaned.slice(0, SEARCH_KEYWORD_MAX).trim()
}

/**
 * `ytsearch5:<검색어> 레시피` — yt-dlp 의 검색 의사(pseudo) URL.
 *
 * `레시피` 를 덧붙이는 이유: `김치찌개` 만 검색하면 먹방·브이로그가 섞여 나오는데, 이 기능의
 * 목적은 **인제스트할 만한 조리 영상**을 찾는 것이다. 사용자가 이미 그 낱말을 적었으면
 * 두 번 붙이지 않는다.
 */
export function buildSearchQuery(keyword: string, limit: number = SEARCH_RESULTS_MAX): string {
  const n = Number.isFinite(limit)
    ? Math.min(Math.max(Math.floor(limit), 1), SEARCH_RESULTS_MAX)
    : SEARCH_RESULTS_MAX
  const suffix = keyword.includes('레시피') ? '' : ' 레시피'
  return `ytsearch${n}:${keyword}${suffix}`
}

/**
 * 검색 argv. **검색 의사 URL 이 마지막**임을 테스트가 고정한다(`buildMetaArgs` 와 같은 규칙 —
 * 가변 인자 옵션 뒤에 오면 옵션이 그것을 삼킨다).
 *
 * `COMMON_ARGS` 를 그대로 쓰지 않는다: `--no-playlist` 는 "플레이리스트 URL 이면 그 안의 영상
 * 하나만"이라는 뜻인데 **검색 결과 자체가 플레이리스트**라 붙일 자리가 아니다.
 *
 * ⚠️ **`--extractor-args youtube:lang=ko` 를 빼지 마라.** 유튜브는 제목을 열람자 언어로
 * 자동 번역해서 준다. 같은 검색어(`김치찌개 레시피`)를 두 번 재 본 실측이다:
 *
 *   기본            → `Kimchi stew recipe that you can't fail at all.`
 *   `youtube:lang=ko` → `절대 실패할 수 없는 김치찌개 레시피`
 *
 * 한국어 영상인데 후보 목록이 영어로 뜨면 사용자는 **자기가 찾던 그 영상인지 알아볼 수 없고**,
 * "검색 결과가 없을 때 후보를 보고 고른다"는 이 기능의 전제가 무너진다. 비용·속도 차이는 없다.
 */
export function buildSearchArgs(keyword: string, limit: number = SEARCH_RESULTS_MAX): string[] {
  return [
    '--skip-download',
    '--flat-playlist',
    '--no-warnings',
    // 제목을 번역하지 말고 원문으로 (위 주석의 실측)
    '--extractor-args',
    'youtube:lang=ko',
    '--socket-timeout',
    '30',
    '--print',
    `%(.{${SEARCH_FIELDS.join(',')}})j`,
    buildSearchQuery(keyword, limit),
  ]
}

export interface VideoSearchHit {
  url: string
  title: string
  uploader: string | null
  durationSec: number | null
  thumbUrl: string | null
}

/** yt-dlp 가 준 항목 하나 → 후보. 주소나 제목을 못 만들면 `null`(그 줄은 버린다). */
export function toSearchHit(json: Record<string, unknown>): VideoSearchHit | null {
  const id = nfc(json.id)
  const fromUrl =
    typeof json.webpage_url === 'string'
      ? json.webpage_url
      : typeof json.url === 'string'
        ? json.url
        : null
  const url =
    fromUrl !== null && /^https?:\/\//i.test(fromUrl)
      ? fromUrl
      : id !== null
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
        : null
  if (url === null) return null

  const title = nfc(json.title)
  if (title === null) return null

  const duration = Number(json.duration)
  const thumb =
    typeof json.thumbnail === 'string' && /^https?:\/\//i.test(json.thumbnail) ? json.thumbnail : null
  return {
    url,
    title,
    uploader: nfc(json.uploader) ?? nfc(json.channel),
    durationSec: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : null,
    // 플랫 모드에서 `thumbnail` 이 비는 판본이 있다. YouTube 는 id 로 주소가 정해지므로
    // 거기서 만든다 — 후보 카드가 회색 칸으로만 뜨면 무엇을 고를지 알 수 없다.
    thumbUrl: thumb ?? (id === null ? null : `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`),
  }
}

/**
 * 키워드로 후보 영상을 찾는다. 결과가 없으면 **빈 배열**(오류가 아니다).
 *
 * `--print` 는 항목마다 한 줄씩 JSON 을 낸다 — 줄 단위로 파싱하고 깨진 줄은 버린다.
 * 단 **출력이 잘렸으면 던진다**: 잘린 마지막 줄을 조용히 버리면 "5개 찾았는데 3개만 보이는"
 * 결과가 되고 아무도 그 이유를 모른다(`fetchMeta` 와 같은 규칙).
 */
export async function searchVideos(keyword: string, opts: YtDlpCallOptions = {}): Promise<VideoSearchHit[]> {
  const clean = normalizeSearchKeyword(keyword)
  if (clean === '') {
    throw new IngestError('검색어가 비어 있습니다', '검색어를 입력해 주세요.', 'invalid-url')
  }

  let stdout: string
  let truncated: boolean
  try {
    const r = await run(resolveYtDlpBin(), buildSearchArgs(clean), {
      timeoutMs: SEARCH_TIMEOUT_MS,
      cancelCheck: opts.cancelCheck,
    })
    stdout = r.stdout
    truncated = r.truncated.stdout
  } catch (e) {
    throw toFailure(e, 'not-found')
  }

  if (truncated) {
    throw new IngestError(
      'yt-dlp 검색 출력이 상한을 넘겨 잘렸습니다 — SEARCH_FIELDS 를 줄이거나 상한을 올리세요',
      '검색 결과가 너무 많아 읽지 못했습니다. 검색어를 좁혀 주세요.',
      'unsupported',
    )
  }

  const out: VideoSearchHit[] = []
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || !trimmed.startsWith('{')) continue
    let json: Record<string, unknown>
    try {
      json = JSON.parse(trimmed) as Record<string, unknown>
    } catch {
      // 한 줄이 깨졌다고 나머지 후보까지 버리지 않는다(원인은 로그에 남는다).
      console.warn('[ingest/ytdlp] 검색 결과 한 줄을 파싱하지 못했습니다')
      continue
    }
    const hit = toSearchHit(json)
    if (hit !== null) out.push(hit)
    if (out.length >= SEARCH_RESULTS_MAX) break
  }
  return out
}
