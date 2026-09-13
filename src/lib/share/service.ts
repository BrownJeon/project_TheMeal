/**
 * 공유 기록(`SharePost`) 읽기·쓰기 — 라우트가 아니라 여기에 둔다.
 *
 * 이유는 `lib/recipes/service.ts` 와 같다: **소유자 검사와 "없으면 404"** 를 라우트마다
 * 적으면 언젠가 한 곳이 빠지고, 그 한 곳이 남의 레시피로 공유를 만들거나 남의 산출물을
 * 내보낸다. 여기 함수들은 **남의 것/없는 것 모두 `null`** 을 돌려주고 라우트가 404 로
 * 바꾼다(403 은 그 id 가 존재한다는 것을 알려 준다).
 *
 * HTTP 없이 호출·검증할 수 있어야 소유자 검사를 테스트로 고정할 수 있다.
 *
 * ── 이 모델이 무엇인가 ───────────────────────────────────────────────────────
 * `SharePost` 는 **기록이지 캐시가 아니다**(Leader 판단 ④). 같은 레시피를 두 번 공유하면
 * 두 행이 남는다 — 이미 있는 행을 찾아 재사용하지 않는다. "언제 무엇을 내보냈는가"가
 * 이 모델의 목적이고, 그걸 캐시로 접으면 두 번째 공유가 첫 번째 시각으로 기록된다.
 *
 * ⚠️ 서버 전용 모듈.
 */
import type { SharePostDto, ShareKind } from '@/types/api'
import { SHARE_CAPTION_MAX, shareAssetUrl } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { removeStoredFiles } from '@/lib/storage/removeStored'
import { saveShareImage } from '@/lib/share/asset'

export interface ShareCardInput {
  kind: ShareKind
  caption: string | null
  /** `IMAGE` 일 때만 온다. `VIDEO` 는 서버에 이미 있는 원본을 가리키므로 업로드가 없다. */
  file: File | null
}

const SHARE_POST_SELECT = {
  id: true,
  recipeId: true,
  kind: true,
  caption: true,
  createdAt: true,
} as const

function toShareDto(row: {
  id: string
  recipeId: string
  kind: ShareKind
  caption: string | null
  createdAt: Date
}): SharePostDto {
  return {
    id: row.id,
    recipeId: row.recipeId,
    kind: row.kind,
    // **`assetPath` 를 그대로 내보내지 않는다** — 서버 경로 대신 소유자 검사를 거치는
    // 서빙 주소를 준다(`SharePostDto.url` 주석 참고).
    url: shareAssetUrl(row.id),
    caption: row.caption,
    createdAt: row.createdAt.toISOString(),
  }
}

/**
 * `kind` 는 멀티파트의 **텍스트 필드**로 온다(`FormDataEntryValue`).
 *
 * 없으면 `IMAGE` 로 본다 — 카드 이미지가 기본 갈래이고, 영상 공유만 명시적으로 `VIDEO` 를
 * 보낸다. 알 수 없는 값은 400 이다: 조용히 `IMAGE` 로 떨어뜨리면 오타 하나에
 * "영상을 공유했는데 왜 이미지 기록이 남지" 가 된다.
 */
export function parseShareKind(value: unknown): ShareKind {
  if (value === undefined || value === null || value === '') return 'IMAGE'
  if (value === 'IMAGE' || value === 'VIDEO') return value
  throw new InvalidInputError('kind 는 IMAGE 또는 VIDEO 여야 합니다')
}

/**
 * 캡션. 빈 문자열은 `null` 로 접는다(`caption: ''` 인 행은 "캡션 없음"과 같은 뜻인데
 * 화면에서는 다르게 보인다).
 *
 * 길이는 **코드포인트**로 센다. 화면의 `maxLength` 는 UTF-16 단위라 `🍲` 하나를 2로 세므로,
 * 여기서 UTF-16 으로 재면 **화면이 허용한 캡션을 서버가 거절**하는 구간이 생긴다.
 * 서버가 조금 더 너그러운 쪽이 맞다.
 */
export function parseCaption(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new InvalidInputError('caption 은 문자열이어야 합니다')
  const trimmed = value.trim()
  if (trimmed === '') return null
  if ([...trimmed].length > SHARE_CAPTION_MAX) {
    throw new InvalidInputError(`캡션은 ${SHARE_CAPTION_MAX}자 이하여야 합니다`)
  }
  return trimmed
}

/**
 * 공유 대상 레시피를 **소유자 조건과 함께** 찾는다. 남의 것·없는 것 모두 `null`.
 *
 * 라우트가 **본문(최대 8MB)을 버퍼링하기 전에** 먼저 부르는 용도다. 같은 검사를
 * `createSharePost` 가 다시 하지만(그쪽이 테스트로 고정되는 지점이다), 두 번 물어도
 * 인덱스 한 번이고 남의 id 로 8MB 를 받아 읽고 나서 404 를 내는 것보다 낫다.
 */
export async function findShareTarget(
  userId: string,
  recipeId: string,
): Promise<{ videoPath: string | null } | null> {
  return prisma.recipe.findFirst({
    where: { id: recipeId, userId },
    select: { videoPath: true },
  })
}

/**
 * 공유 산출물을 보관하고 기록 한 행을 남긴다. 레시피가 없거나 남의 것이면 `null`(→ 404).
 *
 * - `IMAGE`: 올라온 파일을 `users/<id>/share/` 에 저장하고 그 경로를 기록한다.
 * - `VIDEO`: **아무것도 저장하지 않는다.** Phase 3 이 받아 둔 원본 mp4 의 경로를 그대로
 *   기록한다(Leader 판단 ③ — 새 미디어 파이프라인을 만들지 않는다). 영상이 없는 레시피는
 *   400 이다: 기록만 남기고 파일이 없으면 나중에 그 기록을 열 때 404 가 나는 **죽은 행**이 된다.
 */
export async function createSharePost(
  userId: string,
  recipeId: string,
  input: ShareCardInput,
): Promise<SharePostDto | null> {
  // 소유자 조건을 **쿼리에 넣는다** — 가져온 뒤 비교하면 한 곳만 빠뜨려도 뚫린다.
  const recipe = await findShareTarget(userId, recipeId)
  if (!recipe) return null

  /** 이번 호출이 **직접 만든** 파일. 실패하면 이것만 지운다(영상은 우리 것이 아니다). */
  let saved: string | null = null
  let assetPath: string

  if (input.kind === 'VIDEO') {
    if (!recipe.videoPath) {
      throw new InvalidInputError('이 레시피에는 공유할 영상이 없습니다')
    }
    assetPath = recipe.videoPath
  } else {
    if (!input.file) {
      throw new InvalidInputError('file 필드에 카드 이미지를 담아 보내 주세요')
    }
    saved = await saveShareImage(userId, input.file)
    assetPath = saved
  }

  try {
    const row = await prisma.sharePost.create({
      data: { userId, recipeId, kind: input.kind, assetPath, caption: input.caption },
      select: SHARE_POST_SELECT,
    })
    return toShareDto(row)
  } catch (e) {
    // **방금 저장한 파일을 지운다** — 응답에 참조가 실리지 않으므로 아무도 열 수 없는 파일이
    // 디스크에만 남는다(`estimatePhoto` 와 같은 규약). `VIDEO` 는 `saved === null` 이라
    // 건드리지 않는다: 그건 레시피의 원본이고, 지우면 레시피 자체가 망가진다.
    if (saved !== null) await removeStoredFiles([saved])
    throw e
  }
}

/**
 * 서빙용 — 그 사용자의 공유 산출물 경로. 남의 것·없는 것 모두 `null`(→ 404).
 *
 * 반환값은 **DB 에서 읽은 값**이라 그대로 `serveStoredFile` 에 넘겨도 된다(그 함수 머리말이
 * 요구하는 조건이다 — 요청에서 온 경로를 넘기면 안 된다).
 */
export async function findShareAssetPath(userId: string, shareId: string): Promise<string | null> {
  const row = await prisma.sharePost.findFirst({
    where: { id: shareId, userId },
    select: { assetPath: true },
  })
  return row?.assetPath ?? null
}

/**
 * 한 레시피에 딸린 공유 산출물 경로들(중복 제거).
 *
 * **왜 필요한가**: `SharePost.recipe` 는 `onDelete: Cascade` 라 레시피를 지우면 **행만**
 * 사라지고 `users/<id>/share/*.png` 는 그대로 남는다 — 아무도 참조하지 않는 파일이
 * 디스크에만 쌓인다(`removeStored.ts` 머리말과 같은 문제).
 *
 * 중복을 접는 이유: `VIDEO` 기록의 `assetPath` 는 **레시피의 `videoPath` 와 같은 파일**이고,
 * 같은 영상을 두 번 공유하면 같은 경로가 여러 행에 적힌다. 그대로 넘기면 두 번째부터
 * `ENOENT` 경고만 남는다.
 */
export async function recipeShareAssetPaths(userId: string, recipeId: string): Promise<string[]> {
  const rows = await prisma.sharePost.findMany({
    where: { recipeId, userId },
    select: { assetPath: true },
  })
  return [...new Set(rows.map((r) => r.assetPath))]
}
