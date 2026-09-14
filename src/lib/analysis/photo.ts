/**
 * 사진 칼로리 — `POST /api/meals/photo`(설계안 §7-5, Leader 판단 ④).
 *
 * ── **사진은 저장 전까지 `MealLog` 가 아니다** ──────────────────────────────
 * 추정 결과를 바로 기록으로 만들면 사용자가 항목을 고치기도 전에 달력에 남는다. 그래서
 * 이 함수는 **파일을 저장하고 추정만 돌려준다.** 기록이 되는 것은 사용자가 저장을 눌러
 * `MealLog.photoPath` 로 연결될 때다.
 *
 * ⚠️ **그 연결 지점이 아직 없다** — `POST /api/meals` 가 `photoPath`·`items` 를 받지 않는다
 * (`src/types/api.ts` 맨 아래 Leader 확인 항목 ①). 그 라우트를 고칠 때 경로 소유자 검사는
 * 여기 `assertOwnedPhotoPath` 를 쓰면 된다 — 클라이언트가 보낸 경로를 그대로 믿으면
 * 남의 `users/<id>/photos` 파일을 자기 기록에 붙일 수 있다.
 *
 * ── Read 권한 경계 ───────────────────────────────────────────────────────────
 * `visionClient` 가 이미지들의 공통 디렉터리를 Claude 의 cwd 로 넘기고 **그 cwd 가 곧 Read
 * 권한 경계**다([[claude-cli-read-scope]]). 사진은 `users/<userId>/photos` 한 곳에 있으므로
 * 경계는 **그 사용자 자신의 사진 디렉터리**다 — 다른 사용자의 파일도, 바로 옆
 * `users/<id>/cookies` 도 열리지 않는다(`paths.ts` 가 사진 디렉터리에 이미지만 두는 이유).
 *
 * ⚠️ 서버 전용 모듈. Claude CLI 비전 경유라 **CLI 인증이 만료되면 동작하지 않는다.**
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import type {
  Macros,
  OrderScreenshotItemDto,
  OrderScreenshotReadDto,
  PhotoEstimateDto,
  PhotoItemDto,
} from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { analyzeImages, resolveInsideDataRoot, DataPathError } from '@/lib/ai/visionClient'
import { ensureDir, toDataRootRelative, userPhotosDir } from '@/lib/ingest/paths'
import { readAvatarPath } from '@/lib/storage/avatar'
import { sniffImageType } from '@/lib/storage/avatar'
import { removeStoredFiles } from '@/lib/storage/removeStored'
import { roundMacros } from '@/lib/nutrition/macros'
import {
  PHOTO_CALORIE_SCHEMA,
  buildPhotoCaloriePrompt,
  photoCalorieExtraCheck,
} from '@/lib/ai/prompts/photoCalorie'
import {
  ORDER_ITEMS_MAX,
  ORDER_QUANTITY_MAX,
  ORDER_SCREENSHOT_SCHEMA,
  buildOrderScreenshotPrompt,
  orderScreenshotExtraCheck,
} from '@/lib/ai/prompts/orderScreenshot'

/**
 * 12MB. 프로필 사진(5MB)보다 넉넉한 이유는 **식사 사진은 원본 그대로 올라오기** 때문이다 —
 * 최근 폰의 기본 화질이 4~8MB 다. 그보다 크면 줄여 달라고 말한다(원본을 통째로 쌓아 두면
 * 개인 NAS 디스크만 찬다).
 */
export const PHOTO_MAX_BYTES = 12 * 1024 * 1024

/**
 * 비전 호출 상한. 설계안 §8 은 사진 칼로리를 `10~30초` 로 잡았지만, Phase 5 에서 그런
 * 추정이 **실측과 크게 달랐다**(추천 `10~40초` 추정 → 실제 43~140초). 그래서 넉넉히 두고,
 * **실측은 CLI 재인증 후에 다시 적는다.**
 *
 * ⚠️ 화면 타임아웃은 이 값보다 **길어야** 한다. 재시도(1회)까지 겹치면 최악 240초다.
 */
export const PHOTO_VISION_TIMEOUT_MS = 120_000

const TYPE_EXT: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}

/** 소수 4자리 — **1단위당 값은 아주 작을 수 있다**(밥 1g당 탄수화물 0.3524g). 그램처럼
 *  소수 1자리로 접으면 210g 을 곱하는 순간 10% 넘게 틀어진다. */
function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

/** amount 기준값 → **1단위당 값**(§8-1·§7-5 같은 규칙). */
export function toPerUnit(amount: number, macros: Macros): Macros {
  return {
    calories: round4(macros.calories / amount),
    carbG: round4(macros.carbG / amount),
    proteinG: round4(macros.proteinG / amount),
    fatG: round4(macros.fatG / amount),
  }
}

/**
 * 모델 응답 → `PhotoItemDto[]` + 합계.
 *
 * **합계는 `perUnit × amount` 로 다시 만든다.** 모델이 준 원래 값을 그대로 더하면, 화면이
 * 양을 건드리지 않았는데도 합계가 `perUnit × amount` 와 미세하게 어긋나 "고치지도 않았는데
 * 숫자가 달라지는" 화면이 된다. 기준을 하나로 둔다.
 */
export function toPhotoItems(raw: unknown): { items: PhotoItemDto[]; totals: Macros } {
  const list = (raw as { items?: unknown })?.items
  const items: PhotoItemDto[] = []
  if (Array.isArray(list)) {
    for (const entry of list) {
      const e = entry as Record<string, unknown>
      const amount = typeof e.amount === 'number' && Number.isFinite(e.amount) ? e.amount : 0
      // ajv 가 `exclusiveMinimum: 0` 으로 막지만, 통과한 뒤에도 0 이면 여기서 나눗셈이
      // Infinity 가 된다. 계약을 두 번 믿지 않는다.
      if (amount <= 0) continue
      const name = typeof e.name === 'string' ? e.name.trim() : ''
      if (name === '') continue
      items.push({
        name,
        amount,
        unit: typeof e.unit === 'string' && e.unit.trim() !== '' ? e.unit.trim() : '개',
        perUnit: toPerUnit(amount, {
          calories: Number(e.calories) || 0,
          carbG: Number(e.carbG) || 0,
          proteinG: Number(e.proteinG) || 0,
          fatG: Number(e.fatG) || 0,
        }),
      })
    }
  }

  const totals = roundMacros(
    items.reduce<Macros>(
      (acc, it) => ({
        calories: acc.calories + it.perUnit.calories * it.amount,
        carbG: acc.carbG + it.perUnit.carbG * it.amount,
        proteinG: acc.proteinG + it.perUnit.proteinG * it.amount,
        fatG: acc.fatG + it.perUnit.fatG * it.amount,
      }),
      { calories: 0, carbG: 0, proteinG: 0, fatG: 0 },
    ),
  )
  return { items, totals }
}

/**
 * 업로드 파일을 `users/<userId>/photos/` 에 저장하고 **DATA_ROOT 상대 경로**를 돌려준다.
 *
 * 파일명은 **우리가 만든다** — 사용자가 보낸 이름은 경로 조작·확장자 위장의 손잡이다.
 * 형식은 선언(`file.type`·확장자)이 아니라 **앞머리 바이트로 판정**한다(`saveAvatar` 와
 * 같은 이유: 저장된 파일을 나중에 이 서버가 내보내고, Claude 가 읽는다).
 */
/**
 * 참조 없는 사진을 지우기까지 기다리는 시간.
 *
 * **왜 필요한가**(REV-007 MEDIUM-4): `estimatePhoto` 는 **비전 호출이 실패할 때만** 방금
 * 저장한 파일을 지운다. 추정이 성공했는데 사용자가 저장을 누르지 않고 시트를 닫으면
 * (마음에 안 들어서·다시 찍으려고·그냥 나가서) **아무도 참조하지 않는 파일이 영구히 남는다.**
 * 사진은 최대 12MB 라 이게 쌓이면 디스크를 먹는다.
 *
 * **기동 훅이 아니라 나이로 판정한다** — 바코드 `PENDING_TTL_MS` 와 같은 방식이다.
 * 사진을 새로 올릴 때마다 그 사용자 디렉터리만 훑으므로 별도 청소 경로·스케줄러가 필요 없다.
 *
 * 24시간인 근거: 추정 직후 저장하지 않고 **앱을 닫았다가 다음 날 다시 열어 이어서 저장하는**
 * 경우를 살려 둔다. 그보다 짧게 잡으면 사용자가 돌아왔을 때 사진이 사라져 있다.
 */
export const ORPHAN_PHOTO_TTL_MS = 24 * 60 * 60 * 1000

/**
 * 그 사용자의 `photos/` 에서 **어떤 기록도 참조하지 않는** 오래된 파일을 지운다.
 *
 * 실패해도 던지지 않는다 — 청소가 안 된 것은 사용자가 할 일이 아니고, 이 때문에 사진
 * 업로드가 실패하면 **본래 기능이 부가 기능에 발목 잡히는** 꼴이다(장보기 대체 재료 제안과
 * 같은 규약).
 */
export async function sweepOrphanPhotos(userId: string, now: number = Date.now()): Promise<number> {
  try {
    const dir = userPhotosDir(userId)
    const names = await fs.readdir(dir).catch(() => [] as string[])
    if (names.length === 0) return 0

    // **참조 목록을 먼저 읽는다** — 파일을 지운 뒤 확인하면 되돌릴 수 없다.
    const rows = await prisma.mealLog.findMany({
      where: { userId, photoPath: { not: null } },
      select: { photoPath: true },
    })
    const referenced = new Set(rows.map((r) => r.photoPath).filter((p): p is string => p !== null))

    // ── 🔴 이 폴더에 사는 것이 끼니 사진만이 아니다 (2026-09-14 발견) ──────────
    // `saveAvatar` 도 **같은 `users/<id>/photos/`** 에 쓰는데(`storage/avatar.ts`), 아바타의
    // 참조는 `MealLog.photoPath` 가 아니라 **`UserSetting`** 에 있다. 위 목록에만 의존하면
    // 아바타는 언제나 "참조 없는 파일"로 보이고, **24시간이 지난 뒤 사용자가 끼니 사진을
    // 한 장 올리는 순간 조용히 지워진다.**
    //
    // 아직 아무도 안 물렸다 — 확인 시점에 아바타 설정 행이 0개였다. 물리기 전에 막는다.
    //
    // 앞으로 이 폴더에 **다른 종류의 파일을 두려거든 여기 참조도 함께 추가하라.** 그게 싫으면
    // 폴더를 나눠라 — 레시피 사진이 `thumbs/` 로 간 것이 그 판단이다(`lib/recipes/media.ts`).
    const avatarPath = await readAvatarPath(userId)
    if (avatarPath !== null) referenced.add(avatarPath)

    let removed = 0
    for (const name of names) {
      const abs = path.join(dir, name)
      const rel = toDataRootRelative(abs)
      if (referenced.has(rel)) continue
      const stat = await fs.stat(abs).catch(() => null)
      if (stat === null || !stat.isFile()) continue
      if (now - stat.mtimeMs < ORPHAN_PHOTO_TTL_MS) continue
      await fs.unlink(abs).catch(() => {})
      removed += 1
    }
    if (removed > 0) console.warn(`[analysis/photo] 참조 없는 사진 ${removed}건을 정리했습니다`)
    return removed
  } catch (e) {
    console.warn('[analysis/photo] 고아 사진 정리 실패(무시)', e)
    return 0
  }
}

export async function savePhoto(userId: string, file: File): Promise<string> {
  if (file.size <= 0) throw new InvalidInputError('빈 파일입니다')
  const limitMb = Math.round(PHOTO_MAX_BYTES / (1024 * 1024))
  if (file.size > PHOTO_MAX_BYTES) throw new InvalidInputError(`사진은 ${limitMb}MB 이하여야 합니다`)

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength > PHOTO_MAX_BYTES) throw new InvalidInputError(`사진은 ${limitMb}MB 이하여야 합니다`)

  const type = sniffImageType(bytes)
  if (type === null) {
    // 아이폰 기본 포맷(HEIC)이 여기로 온다 — "이미지가 아니다"로 끝내면 사용자는 왜인지
    // 모른다. 갤럭시 기준 앱이지만 웹으로도 열리므로 형식을 적어 준다.
    throw new InvalidInputError('JPG · PNG · WebP 사진만 분석할 수 있습니다(HEIC 는 지원하지 않습니다)')
  }

  // 새 사진을 저장하는 김에 **그 사용자의 남은 찌꺼기**를 치운다(위 주석의 나이 기준).
  // `await` 하지 않는다 — 청소 때문에 업로드가 느려질 이유가 없다.
  void sweepOrphanPhotos(userId)

  const dir = await ensureDir(userPhotosDir(userId))
  const abs = resolveInsideDataRoot(path.join(dir, `meal-${randomBytes(8).toString('hex')}${TYPE_EXT[type]}`), {
    mustExist: false,
  })
  await fs.writeFile(abs, bytes, { mode: 0o600 })
  return toDataRootRelative(abs)
}

/**
 * 클라이언트가 보낸 `photoPath` 가 **이 사용자의 사진인지** 확인하고 정규화한다.
 *
 * 이 검사가 없으면 `users/<남의id>/photos/...` 를 보내 남의 사진을 자기 기록에 붙일 수 있다
 * (그리고 그 기록을 열 때 우리가 그 파일을 내보낸다). 두 겹으로 막는다:
 *   ① `resolveInsideDataRoot` — `../` · 절대경로 · 심볼릭 링크 탈출 차단
 *   ② 접두사 검사 — 그 사용자의 `photos` 디렉터리 아래인가
 */
export function assertOwnedPhotoPath(userId: string, photoPath: unknown): string {
  if (typeof photoPath !== 'string' || photoPath.trim() === '') {
    throw new InvalidInputError('photoPath 가 비어 있습니다')
  }
  const abs = resolveInsideDataRoot(photoPath, { mustExist: true })
  const mine = resolveInsideDataRoot(userPhotosDir(userId), { mustExist: true })
  if (!abs.startsWith(mine + path.sep)) {
    throw new DataPathError(
      `다른 사용자의 사진 경로 접근 시도: ${abs}`,
      '허용되지 않은 사진 경로입니다.',
    )
  }
  return toDataRootRelative(abs)
}

/**
 * 사진 한 장 → 추정. **실패하면 방금 저장한 파일을 지운다** — 응답에 경로가 실리지 않으므로
 * 아무도 참조할 수 없는 파일이 디스크에만 남는다.
 */
export async function estimatePhoto(userId: string, file: File): Promise<PhotoEstimateDto> {
  const photoPath = await savePhoto(userId, file)

  try {
    const { data } = await analyzeImages<unknown>({
      paths: [photoPath],
      prompt: buildPhotoCaloriePrompt(),
      schema: PHOTO_CALORIE_SCHEMA,
      extraCheck: photoCalorieExtraCheck,
      timeoutMs: PHOTO_VISION_TIMEOUT_MS,
      // 사용자가 화면에서 기다리고 있다 — 백그라운드 잡 뒤로 밀지 않는다.
      priority: 'interactive',
    })
    const { items, totals } = toPhotoItems(data)
    if (items.length === 0) {
      // 스키마는 통과했는데 쓸 만한 항목이 하나도 남지 않은 경우(양이 전부 0 등).
      throw new InvalidInputError('사진에서 음식을 알아보지 못했습니다. 다시 찍거나 직접 입력해 주세요.')
    }
    return { photoPath, items, totals }
  } catch (e) {
    await removeStoredFiles([photoPath])
    throw e
  }
}

// ── 배달 주문내역 스크린샷 (mode=order · task-013) ───────────────────────────
//
// **같은 업로드·저장 경로를 쓴다**(`savePhoto`). 스크린샷도 사진이고 같은 자리에 둔다
// (판단 ③ — 기록에 붙여 두면 "그때 뭘 시켰지"를 되짚는 영수증이 된다). 그래서 Read 권한
// 경계도 위와 똑같이 **그 사용자의 photos 디렉터리 하나**다.
//
// 다른 것은 **모델에게 시키는 일**뿐이다: 여기서는 양을 추정하지 않고 인쇄된 글자를 읽는다.

/**
 * 모델 응답 → `OrderScreenshotItemDto[]`.
 *
 * `toPhotoItems` 와 달리 **빈 배열이 정상 결과다**(판단 ④) — 호출부가 던지지 않는다.
 * ajv 가 이미 모양을 보장하지만 여기서 한 번 더 접는 것은 `toPhotoItems` 와 같은 이유다:
 * **계약을 두 번 믿지 않는다.** 스키마가 바뀌거나 provider 가 교체돼도 이 함수를 지난 값은
 * 언제나 `{name: 비어있지 않은 문자열, quantity: 1..ORDER_QUANTITY_MAX 정수}` 다.
 *
 * 같은 메뉴가 두 줄로 찍힌 주문(옵션이 달라 따로 담긴 경우)은 **합치지 않는다** — 화면에
 * 그렇게 인쇄돼 있었다는 것이 이 응답이 말하는 전부이고, 합치는 판단은 사용자 몫이다.
 */
export function toOrderItems(raw: unknown): OrderScreenshotItemDto[] {
  const list = (raw as { items?: unknown })?.items
  const out: OrderScreenshotItemDto[] = []
  if (!Array.isArray(list)) return out

  for (const entry of list) {
    if (out.length >= ORDER_ITEMS_MAX) break
    const e = entry as Record<string, unknown>
    const name = typeof e.name === 'string' ? e.name.trim() : ''
    if (name === '') continue
    // 수량이 없거나 이상하면 **1 로 접는다.** 버리면 사용자가 주문한 메뉴 한 줄이 통째로
    // 사라지는데, 수량은 화면에서 고칠 수 있다 — 이름이 남는 쪽이 언제나 낫다.
    const rawQty = typeof e.quantity === 'number' && Number.isFinite(e.quantity) ? Math.floor(e.quantity) : 1
    out.push({ name, quantity: Math.min(Math.max(rawQty, 1), ORDER_QUANTITY_MAX) })
  }
  return out
}

/**
 * 주문내역 스크린샷 한 장 → 메뉴명·수량.
 *
 * **메뉴를 하나도 못 읽어도 던지지 않는다**(판단 ④ · `estimatePhoto` 와 다른 점). 빈 결과는
 * 실패가 아니라 결과이고, 화면은 그대로 직접 입력으로 잇는다. 그래서 **사진도 지우지 않는다** —
 * 사용자가 메뉴를 손으로 적고 스크린샷을 영수증으로 붙여 저장할 수 있어야 한다. 끝내 저장하지
 * 않고 나가면 `sweepOrphanPhotos` 가 24시간 뒤 치운다.
 *
 * 반대로 **호출이 실패하면** 방금 저장한 파일을 지운다 — 응답에 경로가 실리지 않으므로
 * 아무도 참조할 수 없다(`estimatePhoto` 와 같은 규약).
 */
export async function readOrderScreenshot(userId: string, file: File): Promise<OrderScreenshotReadDto> {
  const photoPath = await savePhoto(userId, file)

  try {
    const { data } = await analyzeImages<unknown>({
      paths: [photoPath],
      prompt: buildOrderScreenshotPrompt(),
      schema: ORDER_SCREENSHOT_SCHEMA,
      extraCheck: orderScreenshotExtraCheck,
      timeoutMs: PHOTO_VISION_TIMEOUT_MS,
      // 사용자가 화면에서 기다리고 있다 — 백그라운드 잡 뒤로 밀지 않는다.
      priority: 'interactive',
    })
    return { photoPath, items: toOrderItems(data) }
  } catch (e) {
    await removeStoredFiles([photoPath])
    throw e
  }
}
