/**
 * ③ 프레임 추출 — ffprobe 로 길이를 재고 ffmpeg 로 균등 간격 스틸을 뽑는다(설계안 §7-1(1)).
 *
 * ── 지키는 것 ────────────────────────────────────────────────────────────────
 * 1. **한 디렉터리에만 쓴다.** 뽑은 프레임 디렉터리가 그대로 Claude 의 cwd 가 되고,
 *    **cwd 가 곧 Read 권한 경계**다([[claude-cli-read-scope]]). 잡별 디렉터리 하나로
 *    한정해야 한 번의 분석이 다른 잡·다른 사용자의 파일에 닿을 수 없다.
 * 2. **파일명은 시간 순 = 사전 순**(`frame-01.jpg`). 비전 호출은 "번호 순서대로 읽어라"를
 *    전제로 하므로, 10 이 2 앞에 오는 정렬은 분석 순서를 조용히 뒤집는다.
 * 3. **장수는 `MAX_IMAGES_PER_CALL` 을 넘지 않는다.** 설계안은 12~15장이라고 적었지만
 *    `visionClient` 의 한 호출 상한이 12장이다. 13장째부터는 뽑아 놔도 분석에 못 들어가므로
 *    ffmpeg 시간만 버린다 — **코드 계약(12)이 이긴다.** 상한을 올리려면 visionClient 부터
 *    올려야 한다(Leader 보고 항목).
 * 4. **한 장이 실패해도 계속한다.** 마지막 프레임이 파일 끝 경계에서 안 나오는 일이 흔하다.
 *    전부 실패했을 때만 던진다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

import { MAX_IMAGES_PER_CALL } from '@/lib/ai/visionClient'
import { IngestCancelledError, IngestError } from '@/lib/ingest/errors'
import { ensureDir } from '@/lib/ingest/paths'
import { run } from '@/lib/ingest/proc'

/**
 * 프레임 1장당 상한. 설계안 예산은 30초지만 실측은 **12장 합계 1.3초**였다
 * ([[ingest-toolchain-budgets]]) — 넉넉히 남겨 두되, 한 장이 막히면 빨리 포기하고
 * 다음 장으로 넘어가는 편이 낫다(한 장은 건너뛰어도 분석이 성립한다).
 */
export const FRAME_TIMEOUT_MS = 30_000
export const PROBE_TIMEOUT_MS = 15_000

/** 실측 구성과 같은 값 — 긴 변 768px, jpeg 품질 4(12장 합계 488KB). */
export const FRAME_MAX_WIDTH = 768
export const FRAME_JPEG_QUALITY = '4'

/** 5%~95% 구간에서 균등하게 뽑는다 — 시작·끝의 인트로·아웃트로를 피하기 위한 값. */
export const FRAME_SPAN_START = 0.05
export const FRAME_SPAN_END = 0.95

/** 90초 이상이면 더 많이 뽑고 싶지만 `MAX_IMAGES_PER_CALL` 에서 잘린다(모듈 주석 3번). */
export const FRAME_COUNT_SHORT = 12
export const FRAME_COUNT_LONG = 15

export function ffmpegBin(): string {
  return process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
}

export function ffprobeBin(): string {
  return process.env.FFPROBE_PATH?.trim() || 'ffprobe'
}

export function frameCountFor(durationSec: number): number {
  return Math.min(MAX_IMAGES_PER_CALL, durationSec >= 90 ? FRAME_COUNT_LONG : FRAME_COUNT_SHORT)
}

/**
 * 5%~95% **양 끝을 포함**하는 균등 분할. bjj 는 `interval = dur*0.9/count` 를 써서 마지막
 * 프레임이 85% 부근에서 멈췄는데, 요리 영상은 **완성 장면이 끝에 있다** — 완성샷을 놓치면
 * 제목·플레이팅 단서를 통째로 잃는다.
 */
export function frameTimestamps(durationSec: number, count: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || count <= 0) return []
  if (count === 1) return [Number((durationSec * 0.5).toFixed(2))]
  const start = durationSec * FRAME_SPAN_START
  const span = durationSec * (FRAME_SPAN_END - FRAME_SPAN_START)
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    out.push(Number((start + (span * i) / (count - 1)).toFixed(2)))
  }
  return out
}

/** 영상 길이(초). 못 읽으면 `null` — 호출부가 기본값으로 떨어진다. */
export async function probeDurationSec(videoPath: string, cancelCheck?: () => boolean): Promise<number | null> {
  try {
    const { stdout } = await run(
      ffprobeBin(),
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        videoPath,
      ],
      { timeoutMs: PROBE_TIMEOUT_MS, cancelCheck },
    )
    const n = Number.parseFloat(stdout.trim())
    return Number.isFinite(n) && n > 0 ? n : null
  } catch (e) {
    if (e instanceof IngestCancelledError) throw e
    console.warn('[ingest/frames] ffprobe 길이 확인 실패:', (e as Error).message)
    return null
  }
}

/** 오디오 트랙이 있는지 — 없으면 전사 단계를 아예 건너뛴다(무음 영상에 whisper 90초 낭비 금지). */
export async function hasAudioTrack(videoPath: string, cancelCheck?: () => boolean): Promise<boolean> {
  try {
    const { stdout } = await run(
      ffprobeBin(),
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', videoPath],
      { timeoutMs: PROBE_TIMEOUT_MS, cancelCheck },
    )
    return stdout.trim().length > 0
  } catch (e) {
    if (e instanceof IngestCancelledError) throw e
    return false
  }
}

export interface ExtractFramesOptions {
  durationSec?: number | null
  cancelCheck?: () => boolean
  /** 0~1. 몇 장째를 뽑고 있는지 — 잡 진행률에 반영한다. */
  onProgress?: (done: number, total: number) => void
}

export interface ExtractedFrames {
  /** 절대 경로. 시간 순. */
  paths: string[]
  durationSec: number
}

/** 폴백 썸네일 위치(전체 프레임 중 몇 번째). 30% 지점 = 조리 중간. */
export const FALLBACK_THUMB_RATIO = 0.3

/**
 * 썸네일로 쓸 프레임 한 장을 고른다.
 *
 * `preferredIndex` 는 **모델이 고른 1부터 시작하는 번호**다(`RecipeDraft.finishedDishFrame`).
 * 비전 프롬프트의 `[이미지 파일]` 목록 번호와 같은 체계라 그대로 배열 첨자로 바꿀 수 있다.
 *
 * ⚠️ **여기서 고르는 값은 `pickThumbSource` 의 마지막 수단이다.** 우선순위는
 *   ① 플랫폼 대표이미지(`remoteThumb`) → ② AI 가 고른 완성 요리 프레임 → ③ 30% 지점.
 * 2026-09-12 실사용에서 '초간단 간장계란김밥'에 **김치 써는 장면**이 잡힌 것이 ③ 이다 —
 * 기계적으로 고른 위치는 요리와 아무 상관이 없다.
 *
 * **범위를 벗어나면 조용히 ③으로 떨어진다 — 재시도하지 않는다.** 썸네일 한 장 때문에
 * 2분짜리 분석을 다시 돌리는 것은 남는 장사가 아니다(비전 호출 실측 118초,
 * [[ingest-toolchain-budgets]]).
 */
export function chooseThumbFrame(paths: string[], preferredIndex: number | null | undefined): string | null {
  if (paths.length === 0) return null
  if (typeof preferredIndex === 'number' && Number.isInteger(preferredIndex)) {
    const picked = paths[preferredIndex - 1]
    if (picked !== undefined) return picked
  }
  const fallback = Math.min(paths.length - 1, Math.floor(paths.length * FALLBACK_THUMB_RATIO))
  return paths[fallback] ?? null
}

/**
 * 프레임을 뽑아 `framesDir` 에만 쓴다.
 *
 * 긴 변을 720px 로 줄인다: Claude 가 어차피 리사이즈해서 읽고, 원본 해상도로 두면 한 잡이
 * 수십 MB 를 임시로 차지한다. `scale` 필터는 홀수 폭을 싫어하므로 `-2` 로 짝수 보정한다.
 */
export async function extractFrames(
  videoPath: string,
  framesDir: string,
  opts: ExtractFramesOptions = {},
): Promise<ExtractedFrames> {
  const safeDir = await ensureDir(framesDir)
  const durationSec = opts.durationSec ?? (await probeDurationSec(videoPath, opts.cancelCheck)) ?? 30
  const count = frameCountFor(durationSec)
  const stamps = frameTimestamps(durationSec, count)

  const paths: string[] = []
  for (const [i, ts] of stamps.entries()) {
    const out = path.join(safeDir, `frame-${String(i + 1).padStart(2, '0')}.jpg`)
    try {
      await run(
        ffmpegBin(),
        [
          '-y',
          '-ss',
          String(ts),
          '-i',
          videoPath,
          '-frames:v',
          '1',
          '-q:v',
          FRAME_JPEG_QUALITY,
          // 원본보다 키우지 않는다(`min`) — 세로 릴을 늘리면 용량만 늘고 정보는 그대로다.
          // `-2` 는 짝수 보정(홀수 폭을 인코더가 싫어한다).
          '-vf',
          `scale='min(${FRAME_MAX_WIDTH},iw)':-2`,
          out,
        ],
        { timeoutMs: FRAME_TIMEOUT_MS, cancelCheck: opts.cancelCheck },
      )
      // ffmpeg 는 실패해도 0바이트 파일을 남기는 경우가 있다 — 크기로 확인한다.
      const stat = await fs.stat(out).catch(() => null)
      if (stat && stat.size > 0) paths.push(out)
      else await fs.unlink(out).catch(() => {})
    } catch (e) {
      if (e instanceof IngestCancelledError) throw e
      console.warn(`[ingest/frames] ${ts}s 프레임 추출 실패(건너뜀):`, (e as Error).message)
      await fs.unlink(out).catch(() => {})
    }
    opts.onProgress?.(i + 1, stamps.length)
  }

  if (paths.length === 0) {
    throw new IngestError(
      `프레임을 한 장도 뽑지 못했습니다: ${videoPath}`,
      '영상에서 장면을 뽑지 못했습니다. 다른 영상으로 시도해 주세요.',
      'no-video',
    )
  }

  return { paths, durationSec }
}
