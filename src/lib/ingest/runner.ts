/**
 * URL 인제스트 잡 러너 — 설계안 §7-1(1)의 6단계를 순서대로 돌린다.
 *
 *   ① 메타(yt-dlp) → ② 다운로드 → ③ 프레임 → ④ 전사(선택) → ⑤ 분석 → ⑥ 검증·저장
 *
 * ── 왜 잡인가 ────────────────────────────────────────────────────────────────
 * 한 건이 1~3분 걸린다. 요청-응답 하나로 묶으면 프록시 타임아웃·화면 이탈에 그대로 날아간다.
 * 그래서 시작은 즉시 돌려주고 화면이 폴링한다(`src/types/api.ts` URL 인제스트 절).
 *
 * ── 이 파일이 지키는 네 가지 ─────────────────────────────────────────────────
 * 1. **사용자당 동시 1건 · 멱등.** 두 번째 요청은 새 잡을 만들지 않고 **진행 중인 잡을 그대로
 *    돌려준다.** 만들어 버리면 사용자는 두 개의 진행바를 보게 되고, 둘 다 같은 영상을 받는다.
 * 2. **상태는 되돌아가지 않는다.** 전이는 전부 `sourceStatesFor` 가드를 건 `updateMany` 다 —
 *    읽고-쓰기를 두 문장으로 나누면 그 사이 취소가 끼어들어 취소된 잡이 되살아난다.
 * 3. **서버가 기동하면 남아 있던 진행 중 잡을 FAILED 로 정리한다.** 프로세스가 죽으면
 *    인메모리 큐도 함께 죽는데 DB 의 상태는 `ANALYZING` 인 채로 남는다 — 화면은 영원히
 *    폴링하고 사용자는 영원히 기다린다(VoiceVault task-025 orphan 교훈).
 * 4. **임시 파일은 반드시 지운다**(성공·실패·취소 모두). 영상은 300MB 까지 간다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import path from 'node:path'

import type { Prisma } from '@prisma/client'
import type { IngestJobDto, IngestMetaDto, IngestStatus } from '@/types/api'
import { prisma } from '@/lib/db'
import { createRecipeFromDraft, deleteRecipe, type RecipeDraftSave } from '@/lib/recipes/service'
import { normalizeIngredientName } from '@/lib/recipes/normalize'
import { analyzeMedia, analyzeTextOnly, type RecipeDraft } from '@/lib/ingest/analyze'
import { IngestCancelledError, IngestError, toIngestUserMessage } from '@/lib/ingest/errors'
import { chooseThumbFrame, extractFrames } from '@/lib/ingest/frames'
import { instagramCookieFileFor } from '@/lib/ingest/instagramCookie'
import { downloadPlatformThumb } from '@/lib/ingest/remoteThumb'
import {
  copyInsideDataRoot,
  ensureDir,
  jobFramesDir,
  jobTmpDir,
  moveInsideDataRoot,
  removeDirIfInside,
  toDataRootRelative,
  userThumbsDir,
  userVideosDir,
} from '@/lib/ingest/paths'
import {
  INGEST_ACTIVE,
  STAGE_PROGRESS,
  clampProgress,
  sourceStatesFor,
  toIngestJobDto,
  type IngestJobRow,
} from '@/lib/ingest/status'
import { transcribe } from '@/lib/ingest/transcript'
import {
  assertHostResolvesPublic,
  displaySource,
  isVideoPlatform,
  parseIngestUrl,
  platformOf,
} from '@/lib/ingest/urlGuard'
import { assertDurationWithinLimit, downloadVideo, fetchMeta, type VideoMeta } from '@/lib/ingest/ytdlp'
import { fetchArticle, resolveRedirects } from '@/lib/ingest/webpage'
import { removeStoredFiles } from '@/lib/storage/removeStored'

const JOB_SELECT = {
  id: true,
  url: true,
  status: true,
  progress: true,
  stage: true,
  error: true,
  recipeId: true,
  meta: true,
  createdAt: true,
  finishedAt: true,
} as const

/** 전역 동시 실행 수. ffmpeg 가 CPU 를 다 쓰므로 기본 1이다(`.env` `INGEST_CONCURRENCY`). */
function readConcurrency(): number {
  const n = Number(process.env.INGEST_CONCURRENCY)
  return Number.isFinite(n) && n >= 1 ? Math.min(3, Math.floor(n)) : 1
}

// ── 살아 있는 잡(취소 신호) ──────────────────────────────────────────────────
//
// 취소는 DB 플래그로 오지만 이미 돌고 있는 자식 프로세스를 실제로 죽여야 한다.
// `proc.run` 이 이 플래그를 1초마다 들여다본다.

interface LiveJob {
  cancelled: boolean
}
const live = new Map<string, LiveJob>()

function cancelChecker(jobId: string): () => boolean {
  return () => live.get(jobId)?.cancelled === true
}

/** 취소 신호가 켜졌으면 즉시 중단한다 — 프로세스 사이 구간에서도 확인한다. */
function assertNotCancelled(jobId: string): void {
  if (live.get(jobId)?.cancelled === true) throw new IngestCancelledError()
}

// ── 상태 전이 ────────────────────────────────────────────────────────────────

/**
 * 앞 단계로 돌아가지 않는 전이. 가드에 걸려 아무 행도 안 바뀌면 **그 잡은 이미 끝났거나
 * 취소된 것**이므로 파이프라인을 세운다.
 */
async function advance(jobId: string, to: IngestStatus, stage: string, progress: number): Promise<void> {
  const updated = await prisma.ingestJob.updateMany({
    where: { id: jobId, status: { in: sourceStatesFor(to) } },
    data: { status: to, stage, progress: clampProgress(progress) },
  })
  if (updated.count === 0) throw new IngestCancelledError()
}

/** 같은 단계 안에서의 진행률. **뒤로 가지 않는다**(`progress: { lt }` 가드). */
async function bumpProgress(jobId: string, progress: number, stage?: string): Promise<void> {
  const value = clampProgress(progress)
  await prisma.ingestJob
    .updateMany({
      where: { id: jobId, status: { in: [...INGEST_ACTIVE] }, progress: { lt: value } },
      data: stage === undefined ? { progress: value } : { progress: value, stage },
    })
    .catch(() => {
      /* 진행률은 부가 정보다 — 여기서 실패해도 잡을 죽이지 않는다 */
    })
}

async function saveMeta(jobId: string, meta: IngestMetaDto): Promise<void> {
  await prisma.ingestJob
    .updateMany({
      where: { id: jobId, status: { in: [...INGEST_ACTIVE] } },
      // `meta` 는 Json 컬럼이다 — Prisma 입력 타입으로 좁혀 넘긴다.
      data: { meta: meta as unknown as Prisma.InputJsonValue },
    })
    .catch(() => {})
}

/**
 * 완료 기록. **이겼는지를 돌려준다** — 가드에 걸려 0 행이면 그 사이에 취소·실패로 끝난
 * 잡이고, 그러면 방금 만든 레시피는 **주인 없는 결과물**이 된다(사용자는 취소했는데
 * 레시피가 생기는 상태). 호출부가 그때 레시피를 되돌린다.
 */
async function finishDone(jobId: string, recipeId: string): Promise<boolean> {
  const r = await prisma.ingestJob.updateMany({
    where: { id: jobId, status: { in: [...INGEST_ACTIVE] } },
    data: {
      status: 'DONE',
      progress: STAGE_PROGRESS.done,
      stage: '완료',
      error: null,
      recipeId,
      finishedAt: new Date(),
    },
  })
  return r.count > 0
}

/** 실패 기록. `error` 는 **사용자용 한국어**다(계약 주석) — 원문은 로그에만 남긴다. */
async function finishFailed(jobId: string, userMessage: string, stage: string): Promise<void> {
  await prisma.ingestJob.updateMany({
    where: { id: jobId, status: { in: [...INGEST_ACTIVE] } },
    data: { status: 'FAILED', stage, error: userMessage.slice(0, 500), finishedAt: new Date() },
  })
}

// ── 기동 시 orphan 정리 ──────────────────────────────────────────────────────

let cleanupPromise: Promise<void> | null = null

/**
 * 프로세스가 죽으면서 남은 진행 중 잡을 FAILED 로 정리한다.
 *
 * **모듈 로드 시점이 아니라 첫 호출 때 돈다.** `next build` 는 라우트 모듈을 평가하므로,
 * import 부수효과로 DB 를 때리면 빌드가 DB 연결을 기다리게 된다. 잡을 만들기 전에 한 번만
 * 돌면 목적(유령 잡 제거)은 똑같이 달성된다.
 *
 * 이 프로세스가 방금 시작한 잡(`live`)은 제외한다 — 동시에 첫 요청 두 개가 들어와도
 * 자기 잡을 자기가 죽이지 않게.
 */
export function ensureStartupCleanup(): Promise<void> {
  if (cleanupPromise !== null) return cleanupPromise
  cleanupPromise = (async () => {
    try {
      const result = await prisma.ingestJob.updateMany({
        where: { status: { in: [...INGEST_ACTIVE] }, id: { notIn: [...live.keys()] } },
        data: {
          status: 'FAILED',
          stage: '중단됨',
          error: '서버가 재시작되어 분석이 중단됐습니다. 다시 시도해 주세요.',
          finishedAt: new Date(),
        },
      })
      if (result.count > 0) {
        console.warn(`[ingest/runner] 서버 기동 정리 — 진행 중이던 잡 ${result.count}건을 FAILED 로 바꿨습니다`)
      }
    } catch (e) {
      // 정리에 실패해도 새 잡은 받을 수 있어야 한다. 다음 호출에서 다시 시도하도록 잠금을 푼다.
      cleanupPromise = null
      console.error('[ingest/runner] 기동 정리 실패', e)
    }
  })()
  return cleanupPromise
}

// ── 인프로세스 큐 ────────────────────────────────────────────────────────────

interface QueuedJob {
  jobId: string
  userId: string
  url: URL
}

const queue: QueuedJob[] = []
let running = 0

function pump(): void {
  while (running < readConcurrency() && queue.length > 0) {
    const item = queue.shift() as QueuedJob
    running += 1
    void runPipeline(item)
      .catch((e) => console.error('[ingest/runner] 파이프라인이 예상 밖 오류로 끝났습니다', e))
      .finally(() => {
        running -= 1
        live.delete(item.jobId)
        pump()
      })
  }
}

// ── 공개 API ─────────────────────────────────────────────────────────────────

/**
 * 잡 시작. **멱등**: 진행 중인 잡이 있으면 새로 만들지 않고 그 잡을 돌려준다.
 *
 * 경합(같은 사용자가 동시에 두 번 눌러 둘 다 만든 경우)은 만든 직후 다시 확인해
 * **가장 오래된 하나만 남기고 자기 것을 지운다.** 잠금 없이 "만들고 나서 양보"하는 쪽이
 * 단일 사용자 앱에서 가장 싸고 결과가 같다.
 */
export async function startIngest(userId: string, rawUrl: unknown): Promise<IngestJobDto> {
  const url = parseIngestUrl(rawUrl)
  // 리터럴 IP 검사만으로는 `evil.example → 192.168.219.154` 를 못 막는다. yt-dlp 는
  // 리다이렉트를 내부에서 따라가 홉마다 끼어들 수 없으므로 **이름을 해석해** 한 번 본다.
  await assertHostResolvesPublic(url.hostname)
  await ensureStartupCleanup()

  const existing = await prisma.ingestJob.findFirst({
    where: { userId, status: { in: [...INGEST_ACTIVE] } },
    orderBy: { createdAt: 'asc' },
    select: JOB_SELECT,
  })
  if (existing !== null) return toIngestJobDto(existing as IngestJobRow)

  const created = await prisma.ingestJob.create({
    data: { userId, url: url.toString(), status: 'QUEUED', progress: STAGE_PROGRESS.queued, stage: '대기 중' },
    select: JOB_SELECT,
  })

  const oldest = await prisma.ingestJob.findFirst({
    where: { userId, status: { in: [...INGEST_ACTIVE] } },
    orderBy: { createdAt: 'asc' },
    select: JOB_SELECT,
  })
  if (oldest !== null && oldest.id !== created.id) {
    await prisma.ingestJob.deleteMany({ where: { id: created.id } })
    return toIngestJobDto(oldest as IngestJobRow)
  }

  live.set(created.id, { cancelled: false })
  queue.push({ jobId: created.id, userId, url })
  pump()
  return toIngestJobDto(created as IngestJobRow)
}

/** 단건 조회(폴링). **남의 잡은 `null`** → 라우트가 404 로 바꾼다. */
export async function getIngestJob(userId: string, jobId: string): Promise<IngestJobDto | null> {
  await ensureStartupCleanup()
  const row = await prisma.ingestJob.findFirst({ where: { id: jobId, userId }, select: JOB_SELECT })
  return row === null ? null : toIngestJobDto(row as IngestJobRow)
}

/** 진행 중인 잡 목록. 사용자당 1건이지만 계약이 배열이라 배열로 돌려준다. */
export async function listActiveIngestJobs(userId: string): Promise<IngestJobDto[]> {
  await ensureStartupCleanup()
  const rows = await prisma.ingestJob.findMany({
    where: { userId, status: { in: [...INGEST_ACTIVE] } },
    orderBy: { createdAt: 'asc' },
    select: JOB_SELECT,
  })
  return rows.map((row) => toIngestJobDto(row as IngestJobRow))
}

/**
 * 취소. 진행 중이면 FAILED 로 바꾸고 **돌고 있는 외부 프로세스도 죽인다**(`live` 플래그).
 * 이미 끝난 잡은 그대로 돌려준다 — 취소는 몇 번 눌러도 같은 결과여야 한다.
 */
export async function cancelIngestJob(userId: string, jobId: string): Promise<IngestJobDto | null> {
  const row = await prisma.ingestJob.findFirst({ where: { id: jobId, userId }, select: { id: true, status: true } })
  if (row === null) return null

  const record = live.get(jobId)
  if (record) record.cancelled = true
  // 아직 큐에서 대기 중이면 꺼내 버린다(시작조차 하지 않게). 이 경우 `runPipeline` 이
  // 영영 돌지 않으므로 `live` 정리도 여기서 한다 — 안 그러면 항목이 프로세스 수명 내내 남는다.
  const queuedAt = queue.findIndex((q) => q.jobId === jobId)
  if (queuedAt >= 0) {
    queue.splice(queuedAt, 1)
    live.delete(jobId)
  }

  await prisma.ingestJob.updateMany({
    where: { id: jobId, userId, status: { in: [...INGEST_ACTIVE] } },
    data: { status: 'FAILED', stage: '취소됨', error: '취소했습니다.', finishedAt: new Date() },
  })
  return getIngestJob(userId, jobId)
}

// ── 파이프라인 ───────────────────────────────────────────────────────────────

async function runPipeline(item: QueuedJob): Promise<void> {
  const { jobId, userId, url } = item
  const tmpDir = jobTmpDir(jobId)
  let stage = '시작'

  try {
    await ensureDir(tmpDir)
    stage = '영상 정보 확인'
    assertNotCancelled(jobId)

    const cookieFile = await instagramCookieFileFor(userId, url)
    const cancelCheck = cancelChecker(jobId)

    // ① 메타 ----------------------------------------------------------------
    await advance(jobId, 'DOWNLOADING', '영상 정보 확인 중', STAGE_PROGRESS.meta)

    // **yt-dlp 에 넘기기 전에 리다이렉트를 우리가 먼저 따라간다**(REV-005 High-1).
    // yt-dlp 는 리다이렉트를 자기 안에서 처리해 홉마다 끼어들 수 없으므로, 공인 주소가
    // 302 로 사설망을 가리키면 우리 검증을 지나쳐 버린다. 알려진 영상 플랫폼은 그럴 일이
    // 없고 요청만 늘어나므로 건너뛴다.
    const target = isVideoPlatform(url) ? url : await resolveRedirects(url)

    let meta: VideoMeta | null = null
    let metaError: unknown = null
    try {
      meta = await fetchMeta(target.toString(), { cookieFile, cancelCheck })
      assertDurationWithinLimit(meta.durationSec)
      await saveMeta(jobId, toMetaDto(meta))
    } catch (e) {
      if (e instanceof IngestCancelledError) throw e
      // 길이 상한은 폴백 대상이 아니다 — 블로그 본문으로 우회할 문제가 아니라 사용자에게
      // "짧은 영상을 넣어라"라고 말해야 하는 상황이다.
      if (e instanceof IngestError && e.kind === 'too-long') throw e
      metaError = e
    }

    if (meta === null) {
      // 영상 플랫폼에서 실패했으면 HTML 폴백을 **쓰지 않는다** — 인스타 로그인 페이지를
      // 레시피로 분석하면 "로그인하세요"가 조리법이 된다.
      if (isVideoPlatform(url)) throw metaError
      stage = '페이지 읽기'
      await runWebpagePipeline(item, tmpDir)
      return
    }

    // ② 다운로드 ------------------------------------------------------------
    stage = '영상 내려받기'
    await bumpProgress(jobId, STAGE_PROGRESS.downloadStart, '영상 받는 중')
    const { filePath } = await downloadVideo(target.toString(), tmpDir, {
      cookieFile,
      cancelCheck,
      onPercent: (percent) => {
        const span = STAGE_PROGRESS.downloadEnd - STAGE_PROGRESS.downloadStart
        void bumpProgress(jobId, STAGE_PROGRESS.downloadStart + (span * percent) / 100)
      },
    })
    assertNotCancelled(jobId)

    // ③ 프레임 --------------------------------------------------------------
    stage = '장면 뽑기'
    await advance(jobId, 'EXTRACTING', '장면 뽑는 중', STAGE_PROGRESS.downloadEnd)
    const frames = await extractFrames(filePath, jobFramesDir(jobId), {
      durationSec: meta.durationSec,
      cancelCheck,
      onProgress: (done, total) => {
        const span = STAGE_PROGRESS.frames - STAGE_PROGRESS.downloadEnd
        void bumpProgress(jobId, STAGE_PROGRESS.downloadEnd + (span * done) / Math.max(1, total))
      },
    })
    assertNotCancelled(jobId)

    // ④ 전사(선택) ----------------------------------------------------------
    stage = '음성 전사'
    await bumpProgress(jobId, STAGE_PROGRESS.frames, '음성 전사 중')
    // 전사 예산은 **영상 길이에 비례한다** — 고정 90초면 긴 영상이 늘 잘린다
    // ([[ingest-toolchain-budgets]]: whisper base ≈ 0.25× 실시간).
    const transcript = await transcribe(filePath, tmpDir, { cancelCheck, durationSec: meta.durationSec })
    await bumpProgress(jobId, STAGE_PROGRESS.transcript)
    assertNotCancelled(jobId)

    // ⑤ 분석 ----------------------------------------------------------------
    stage = 'AI 분석'
    await advance(jobId, 'ANALYZING', 'AI 분석 중', STAGE_PROGRESS.analyze)
    const draft = await analyzeMedia({
      framePaths: frames.paths,
      title: meta.title,
      uploader: meta.uploader,
      caption: meta.caption,
      transcript,
      durationSec: meta.durationSec,
      platform: meta.platform,
    })
    assertNotCancelled(jobId)

    // ⑥ 저장 ----------------------------------------------------------------
    //
    // 이 구간에는 **되돌릴 것이 둘** 있다(REV-004 High): 영상·썸네일을 사용자 폴더로
    // 옮긴 뒤 레시피 생성이 실패하면 파일이 영구 고아가 되고, 레시피를 만든 뒤 그 사이에
    // 취소가 들어오면 "취소했는데 레시피는 생긴" 상태가 된다. 둘 다 여기서 정리한다.
    stage = '저장'
    await bumpProgress(jobId, STAGE_PROGRESS.save, '레시피 저장 중')
    const thumbSource = await pickThumbSource(tmpDir, meta.thumbUrl, frames.paths, draft.finishedDishFrame, cancelCheck)
    const stored = await storeMedia(userId, jobId, filePath, thumbSource)

    let recipeId: string
    try {
      const recipe = await createRecipeFromDraft(userId, toDraftSave(draft, {
        sourceType: 'URL',
        sourceUrl: url.toString(),
        platform: meta.platform ?? displaySource(url),
        videoPath: stored.videoPath,
        thumbPath: stored.thumbPath,
        // 프레임 단계가 실측한 길이를 쓴다 — 메타의 길이는 플랫폼이 반올림해 줄 때가 있다.
        durationSec: frames.durationSec ?? meta.durationSec,
      }))
      recipeId = recipe.id
    } catch (e) {
      // 옮겨 둔 파일을 도로 지운다 — 이 실패는 사용자에게 "실패"로 보이는데 디스크에는
      // 30MB 가 남는다.
      await removeStoredFiles([stored.videoPath, stored.thumbPath])
      throw e
    }

    if (!(await finishDone(jobId, recipeId))) {
      // 잡이 이미 끝나 있었다(대개 취소). 사용자는 "그만두겠다"고 했으므로 결과물을 남기지
      // 않는다 — `deleteRecipe` 가 영상·썸네일까지 함께 지운다.
      await deleteRecipe(userId, recipeId)
      throw new IngestCancelledError()
    }
  } catch (e) {
    await handleFailure(jobId, e, stage)
  } finally {
    // 성공·실패·취소 어느 쪽이든 임시 파일은 남기지 않는다.
    await removeDirIfInside(tmpDir)
  }
}

/** 영상이 없는 웹페이지 경로(설계안 §7-1(1) 마지막 항목). 프레임·전사가 없다. */
async function runWebpagePipeline(item: QueuedJob, tmpDir: string): Promise<void> {
  const { jobId, userId, url } = item
  let stage = '페이지 읽기'
  try {
    await bumpProgress(jobId, STAGE_PROGRESS.downloadStart, '페이지 읽는 중')
    const article = await fetchArticle(url)
    assertNotCancelled(jobId)
    await saveMeta(jobId, {
      platform: platformOf(url) ?? displaySource(url),
      title: article.title,
      uploader: null,
      durationSec: null,
      // 블로그가 스스로 내건 `og:image`. 영상 경로의 플랫폼 대표이미지와 **같은 자리**다
      // — 화면은 분석 전에도 이 그림을 보여 줄 수 있다.
      thumbUrl: article.imageUrl,
    })

    stage = 'AI 분석'
    await advance(jobId, 'ANALYZING', 'AI 분석 중', STAGE_PROGRESS.analyze)
    const draft = await analyzeTextOnly({
      title: article.title,
      platform: displaySource(url),
      body: article.text,
    })
    assertNotCancelled(jobId)

    stage = '저장'
    await bumpProgress(jobId, STAGE_PROGRESS.save, '레시피 저장 중')
    // 블로그 경로는 프레임이 없어 지금까지 **사진이 아예 없었다**. `og:image` 가 있으면
    // 영상 경로와 같은 검증·재인코딩을 거쳐 쓴다(실패하면 예전처럼 사진 없음).
    const thumbAbs = await downloadPlatformThumb(article.imageUrl, tmpDir, { cancelCheck: cancelChecker(jobId) })
    const thumbPath = thumbAbs === null ? null : await storeThumb(userId, jobId, thumbAbs)

    let recipeId: string
    try {
      const recipe = await createRecipeFromDraft(userId, toDraftSave(draft, {
        // 영상이 없으므로 출처는 `URL` 이지만 미디어는 없다. 'AI' 로 두지 않는 이유:
        // `AI` 는 Phase 5 의 '키워드로 레시피 만들기'(출처 URL 이 없는 생성물)를 위해 남겨 둔다.
        sourceType: 'URL',
        sourceUrl: url.toString(),
        platform: displaySource(url),
        videoPath: null,
        thumbPath,
        // 웹페이지 경로는 영상이 없다 — 프롬프트가 `atSec` 을 항상 null 로 지시하지만,
        // 모델이 어기면 누를 수 없는 구간 링크가 생기므로 여기서도 막는다.
        durationSec: null,
      }))
      recipeId = recipe.id
    } catch (e) {
      // 영상 경로와 같은 규칙 — 옮겨 둔 파일이 주인 없이 남지 않게 되돌린다.
      await removeStoredFiles([thumbPath])
      throw e
    }

    if (!(await finishDone(jobId, recipeId))) {
      // 영상 경로와 같은 취소 경쟁 — `deleteRecipe` 가 썸네일까지 함께 지운다.
      await deleteRecipe(userId, recipeId)
      throw new IngestCancelledError()
    }
  } catch (e) {
    await handleFailure(jobId, e, stage)
  } finally {
    await removeDirIfInside(tmpDir)
  }
}

async function handleFailure(jobId: string, e: unknown, stage: string): Promise<void> {
  if (e instanceof IngestCancelledError) {
    // 취소는 `cancelIngestJob` 이 이미 FAILED 로 바꿔 뒀다. 덮어쓰지 않는다.
    await finishFailed(jobId, '취소했습니다.', '취소됨')
    return
  }
  // 서버 로그에는 원문 전체, 화면에는 한국어 한 줄.
  console.error(`[ingest/runner] 잡 ${jobId} 실패(단계: ${stage})`, e)
  await finishFailed(jobId, toIngestUserMessage(e), `${stage} 실패`)
}

// ── 저장 보조 ────────────────────────────────────────────────────────────────

/**
 * 썸네일로 쓸 **원본 파일**을 고른다(2026-09-12 실사용 피드백 1-1).
 *
 * 우선순위가 곧 이 함수다:
 *   ① **플랫폼 대표이미지** — yt-dlp 가 준 `thumbnail`. 플랫폼(또는 올린 사람)이 직접 고른
 *      그림이라 사람이 목록에서 알아보는 바로 그 사진이다.
 *   ② **AI 가 고른 완성 요리 프레임** — 비전 호출이 이미 12장을 보고 있으므로 추가 호출이
 *      없다(`finishedDishFrame`).
 *   ③ **30% 지점 프레임** — 예전 방식. '간장계란김밥'에 김치 써는 장면이 잡힌 그 규칙이다.
 *
 * **①이 실패해도 조용히 ②로 떨어진다.** 썸네일 한 장 때문에 2분짜리 분석 결과를 버리지 않는다.
 * 대표이미지는 잡 **임시** 디렉터리에 받는다 — 프레임 디렉터리는 Claude 의 Read 권한
 * 경계라서 외부에서 받은 바이트를 섞지 않는다([[claude-cli-read-scope]]).
 */
async function pickThumbSource(
  tmpDir: string,
  remoteThumbUrl: string | null,
  framePaths: string[],
  finishedDishFrame: number | null,
  cancelCheck: () => boolean,
): Promise<string | null> {
  const remote = await downloadPlatformThumb(remoteThumbUrl, tmpDir, { cancelCheck })
  if (remote !== null) return remote
  return chooseThumbFrame(framePaths, finishedDishFrame)
}

function toMetaDto(meta: VideoMeta): IngestMetaDto {
  return {
    platform: meta.platform,
    title: meta.title,
    uploader: meta.uploader,
    durationSec: meta.durationSec,
    thumbUrl: meta.thumbUrl,
  }
}

/**
 * 임시 디렉터리의 영상·썸네일을 사용자 디렉터리로 옮긴다.
 *
 * 파일명은 **잡 id** 다. yt-dlp 가 받은 제목을 파일명으로 쓰면 경로 구분자·초장문·NUL 이
 * 그대로 파일시스템에 닿는다(`downloadVideo` 가 `src.%(ext)s` 로 고정하는 것과 같은 이유).
 */
async function storeMedia(
  userId: string,
  jobId: string,
  videoAbsPath: string,
  thumbAbsPath: string | null,
): Promise<{ videoPath: string | null; thumbPath: string | null }> {
  let videoPath: string | null = null
  let thumbPath: string | null = null

  try {
    const videosDir = await ensureDir(userVideosDir(userId))
    const moved = await moveInsideDataRoot(videoAbsPath, path.join(videosDir, `${jobId}.${safeExt(videoAbsPath)}`))
    videoPath = toDataRootRelative(moved)
  } catch (e) {
    // 영상 보관에 실패해도 **레시피는 저장한다** — 분석 결과(재료·조리순서)가 본체다.
    console.error('[ingest/runner] 영상 보관 실패(레시피는 저장 계속)', e)
  }

  if (thumbAbsPath !== null) thumbPath = await storeThumb(userId, jobId, thumbAbsPath)
  return { videoPath, thumbPath }
}

/**
 * 썸네일 한 장을 사용자 디렉터리로 복사하고 **DB 에 저장할 상대 경로**를 돌려준다.
 * 실패하면 `null` — **썸네일이 없다고 레시피를 버리지 않는다.**
 *
 * 영상 경로와 블로그 경로가 이 함수를 함께 쓴다. 두 벌로 두면 한쪽만 경로 규칙이 바뀌고,
 * 그러면 파일은 생겼는데 서빙 라우트가 못 찾는 상태가 된다.
 */
async function storeThumb(userId: string, jobId: string, thumbAbsPath: string): Promise<string | null> {
  try {
    const thumbsDir = await ensureDir(userThumbsDir(userId))
    const copied = await copyInsideDataRoot(thumbAbsPath, path.join(thumbsDir, `${jobId}.jpg`))
    return toDataRootRelative(copied)
  } catch (e) {
    console.error('[ingest/runner] 썸네일 보관 실패(레시피는 저장 계속)', e)
    return null
  }
}

/** 확장자만 뽑아 안전한 글자로 조인다. yt-dlp 는 `src.mp4`/`src.webm` 만 만든다. */
function safeExt(absPath: string): string {
  const ext = path.extname(absPath).replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase()
  return ext.length > 0 ? ext : 'mp4'
}

interface DraftSource {
  sourceType: RecipeDraftSave['sourceType']
  sourceUrl: string | null
  platform: string | null
  videoPath: string | null
  thumbPath: string | null
  /** 영상 길이(초). `atSec` 을 이 안으로 가둔다 — 없으면 가두지 않는다. */
  durationSec?: number | null
}

/**
 * 조리 단계의 영상 구간을 **영상 길이 안으로 가둔다**.
 *
 * `atSec` 은 모델이 화면·음성을 보고 **추정한 값**이지 프레임에서 뽑은 값이 아니다
 * (2026-09-12 실측: 225초 영상에서 0:00·0:20·0:40… 처럼 깔끔한 값이 나왔고, 프레임 시각
 * 11.3s·29.7s… 과 다르다). 추정이라 길이를 넘을 수 있고, 넘으면 그 링크를 누른 사람은
 * **영상 끝으로 튕긴다** — 링크가 고장 난 것처럼 보인다. 넘으면 링크를 아예 달지 않는다:
 * 틀린 곳으로 보내는 것보다 안 보내는 편이 낫다.
 */
export function clampAtSec(atSec: number | null, durationSec: number | null | undefined): number | null {
  if (atSec === null || atSec < 0) return null
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) return atSec
  return atSec < durationSec ? atSec : null
}

/** `RecipeDraft`(모델 출력) → `RecipeDraftSave`(저장 입력). 재고 매칭 키는 여기서 만든다. */
function toDraftSave(draft: RecipeDraft, source: DraftSource): RecipeDraftSave {
  const n = draft.nutritionPerServing
  return {
    ...source,
    title: draft.title,
    servings: draft.servings,
    cookTimeMin: draft.cookTimeMin,
    difficulty: draft.difficulty,
    cuisine: draft.cuisine,
    method: draft.method,
    tags: draft.tags,
    calories: n?.calories ?? null,
    carbG: n?.carbG ?? null,
    proteinG: n?.proteinG ?? null,
    fatG: n?.fatG ?? null,
    summary: draft.summary,
    steps: draft.steps.map((s, i) => ({
      order: i,
      text: s.text,
      durationMin: s.durationMin,
      atSec: clampAtSec(s.atSec, source.durationSec),
    })),
    ingredients: draft.ingredients.map((item, i) => ({
      order: i,
      name: item.name,
      // 보유/부족 매칭 키(§7-3). 직접 입력과 **같은 함수**를 써야 두 경로가 같은 재고에 걸린다.
      normalizedName: normalizeIngredientName(item.name),
      amount: item.amount,
      unit: item.unit,
      note: item.note,
      optional: false,
    })),
  }
}
