/**
 * ④ 음성 전사(**선택 단계**) — ffmpeg 로 오디오를 뽑아 whisper CLI 에 넘긴다(설계안 §7-1(1)).
 *
 * ── 이 단계의 규칙: 실패해도 파이프라인은 계속된다 ───────────────────────────
 * 전사는 **보조 단서**다. 요리 릴은 캡션에 정량 정보가 있는 경우가 많고, 음성은 BGM 뿐인
 * 경우도 흔하다. whisper 가 없거나 죽거나 90초를 넘겨도 캡션+프레임으로 분석은 성립한다.
 * 그래서 이 모듈은 **취소를 제외하고 아무것도 던지지 않는다** — 전부 `null` 로 떨어진다.
 * (취소는 예외다. 사용자가 멈추라고 했는데 다음 단계로 넘어가면 안 된다.)
 *
 * `WHISPER_MODEL` 이 비어 있으면 **단계 자체를 건너뛴다**(.env.example 에 명시된 동작).
 *
 * ⚠️ 서버 전용 모듈.
 */
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import { IngestCancelledError } from '@/lib/ingest/errors'
import { hasAudioTrack, ffmpegBin } from '@/lib/ingest/frames'
import { ensureDir } from '@/lib/ingest/paths'
import { run } from '@/lib/ingest/proc'

// ── 예산: **영상 길이에 비례한다** ([[ingest-toolchain-budgets]]) ───────────
//
// 설계안의 고정 90초는 추정치였다. 2026-09-12 실측: whisper `base`(CPU)가 225초 오디오를
// **56초**에 전사했다 — 약 0.25× 실시간. `MAX_VIDEO_SEC=600` 짜리면 150초가 필요해서
// 고정 90초로는 **긴 영상이 항상 잘린다**(그리고 전사 없이 분석으로 넘어간다).
//
// 계수 0.5 = 실측 0.25 × 여유 2.0(M4 부하·CPU 경합). 바닥 90초는 모델 로딩 몫이다.

export const AUDIO_TIMEOUT_MS = 60_000
export const TRANSCRIPT_MIN_TIMEOUT_MS = 90_000
export const TRANSCRIPT_MAX_TIMEOUT_MS = 300_000
export const TRANSCRIPT_MS_PER_VIDEO_SEC = 500

export function transcriptTimeoutMs(durationSec: number | null | undefined): number {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    return TRANSCRIPT_MIN_TIMEOUT_MS
  }
  const scaled = Math.round(durationSec * TRANSCRIPT_MS_PER_VIDEO_SEC)
  return Math.min(TRANSCRIPT_MAX_TIMEOUT_MS, Math.max(TRANSCRIPT_MIN_TIMEOUT_MS, scaled))
}

/**
 * 프롬프트에 싣는 전사 상한(설계안 "텍스트 ≤3,500자").
 *
 * **앞을 남기고 뒤를 자른다.** 실측 전사가 4,082자로 상한을 넘겼는데 첫 줄이
 * "김치를 600g 준비해주세요" 였다 — **재료·분량은 영상 앞부분에 나오고** 뒤에는 마무리
 * 인사·구독 요청이 온다. 앞을 자르면 정량 정보를 통째로 버린다.
 */
export const TRANSCRIPT_MAX_CHARS = 3_500

/** 비면 전사 단계를 건너뛴다는 뜻이다(.env.example 주석). */
export function readWhisperModel(): string {
  return process.env.WHISPER_MODEL?.trim() ?? ''
}

export function resolveWhisperBin(): string {
  const fromEnv = process.env.WHISPER_PATH?.trim()
  if (fromEnv) return fromEnv
  const local = path.join(homedir(), '.local', 'bin', 'whisper')
  try {
    if (existsSync(local)) return local
  } catch {
    /* PATH 로 떨어진다 */
  }
  return 'whisper'
}

export interface TranscribeOptions {
  cancelCheck?: () => boolean
  /** 전사 예산 계산에 쓴다(길이 비례). 모르면 바닥값 90초. */
  durationSec?: number | null
}

/**
 * 영상 → 전사 텍스트. 불가능하면 `null`.
 *
 * 산출물은 전부 `workDir`(잡 임시 디렉터리) 안에만 만든다 — whisper 의 `--output_dir` 기본값이
 * cwd 라 지정하지 않으면 서버 프로세스의 작업 디렉터리에 `.txt` 가 쌓인다.
 */
export async function transcribe(
  videoPath: string,
  workDir: string,
  opts: TranscribeOptions = {},
): Promise<string | null> {
  const model = readWhisperModel()
  if (model === '') {
    console.info('[ingest/transcript] WHISPER_MODEL 미설정 — 전사 단계 건너뜀')
    return null
  }

  try {
    if (!(await hasAudioTrack(videoPath, opts.cancelCheck))) {
      console.info('[ingest/transcript] 오디오 트랙 없음 — 전사 건너뜀')
      return null
    }

    const dir = await ensureDir(workDir)
    const audioPath = path.join(dir, 'audio.m4a')
    await run(
      ffmpegBin(),
      ['-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'aac', '-b:a', '64k', audioPath],
      { timeoutMs: AUDIO_TIMEOUT_MS, cancelCheck: opts.cancelCheck },
    )

    const budgetMs = transcriptTimeoutMs(opts.durationSec)
    await run(
      resolveWhisperBin(),
      [
        audioPath,
        '--model',
        model,
        '--output_format',
        'txt',
        '--output_dir',
        dir,
        '--verbose',
        'False',
        // CPU 에서는 fp16 이 지원되지 않아 경고를 쏟고 판본에 따라 실패한다(실측 구성과 동일).
        '--fp16',
        'False',
      ],
      { timeoutMs: budgetMs, cancelCheck: opts.cancelCheck },
    )

    const txtPath = path.join(dir, 'audio.txt')
    const raw = await fs.readFile(txtPath, 'utf8').catch(() => '')
    const text = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
    if (text.length === 0) return null
    return text.length > TRANSCRIPT_MAX_CHARS ? `${text.slice(0, TRANSCRIPT_MAX_CHARS)}…` : text
  } catch (e) {
    if (e instanceof IngestCancelledError) throw e
    // 선택 단계다 — 실패를 잡 실패로 올리지 않는다. 원문은 로그에만.
    console.warn('[ingest/transcript] 전사 실패(건너뛰고 계속):', (e as Error).message)
    return null
  }
}
