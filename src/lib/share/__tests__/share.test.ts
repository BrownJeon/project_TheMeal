/**
 * SNS 공유(Phase 7) 회귀 테스트.
 *
 * 순수 함수·파일 저장은 언제나 돌고, DB 가 필요한 부분은 `DATABASE_URL` 이 있을 때만 돈다.
 * 실행:
 *   bash scripts/sync-local.sh
 *   cd ~/.node-local/themeal && node --env-file=.env --import tsx --test src/lib/share/__tests__/share.test.ts
 *
 * 고정하는 계약 — 전부 **"한 방향만 보면 통과하는"** 결함들이다:
 *
 * 1. **업로드 파일을 믿지 않는다.** 형식은 확장자·`Content-Type` 이 아니라 앞머리 바이트로
 *    판정하고, 파일명은 우리가 만든다. 이 파일은 나중에 우리가 다시 내보낸다.
 * 2. **PNG·JPEG 만.** WebP 는 `saveAvatar` 에서는 통과하지만 공유 카드에서는 막힌다.
 * 3. **실패하면 방금 저장한 파일을 지운다** — 아무도 참조할 수 없는 파일을 남기지 않는다.
 *    단, `VIDEO` 는 우리가 만든 파일이 아니므로 **절대 지우지 않는다**(레시피 원본이다).
 * 4. **남의 레시피로는 공유를 만들 수 없고**(→ `null` → 404), 남의 산출물은 보이지 않는다.
 * 5. **`SharePost` 는 기록이지 캐시가 아니다** — 두 번 공유하면 두 행이 남는다.
 * 6. **레시피를 지우면 공유 파일까지 지운다.** cascade 는 행만 지운다(완료 기준 3).
 */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { SHARE_CAPTION_MAX, SHARE_IMAGE_MAX_BYTES, shareAssetUrl } from '@/types/api'
import { prisma } from '@/lib/db'
import { InvalidInputError } from '@/lib/dates'
import { DataPathError } from '@/lib/ai/visionClient'
import { userShareDir } from '@/lib/ingest/paths'
import { saveShareImage, sniffShareImageType } from '@/lib/share/asset'
import {
  createSharePost,
  findShareAssetPath,
  findShareTarget,
  parseCaption,
  parseShareKind,
  recipeShareAssetPaths,
} from '@/lib/share/service'
import { createRecipe, deleteRecipe } from '@/lib/recipes/service'

const DB = process.env.DATABASE_URL ? false : 'DATABASE_URL 미설정 — DB 테스트 건너뜀'

// ── 매직 바이트 ──────────────────────────────────────────────────────────────

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0]

function pngBytes(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size)
  bytes.set(PNG_HEAD)
  return bytes
}

function jpegBytes(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size)
  bytes.set(JPEG_HEAD)
  return bytes
}

/** 확장자·MIME 를 **일부러 거짓으로** 적는다 — 우리가 보는 것은 앞머리 바이트뿐이다. */
function fileOf(bytes: Uint8Array<ArrayBuffer>, name = '../../etc/passwd.gif', type = 'text/html'): File {
  return new File([bytes], name, { type })
}

// ── 입력 파싱 ────────────────────────────────────────────────────────────────

test('kind: 없으면 IMAGE, 알 수 없는 값은 400 이다(조용히 IMAGE 로 떨어뜨리지 않는다)', () => {
  assert.equal(parseShareKind(null), 'IMAGE')
  assert.equal(parseShareKind(undefined), 'IMAGE')
  assert.equal(parseShareKind(''), 'IMAGE')
  assert.equal(parseShareKind('IMAGE'), 'IMAGE')
  assert.equal(parseShareKind('VIDEO'), 'VIDEO')
  // 오타를 IMAGE 로 받아 주면 "영상을 공유했는데 왜 이미지 기록이 남지"가 된다.
  assert.throws(() => parseShareKind('video'), InvalidInputError)
  assert.throws(() => parseShareKind('PHOTO'), InvalidInputError)
})

test('caption: 공백만이면 null, 상한은 코드포인트로 센다(화면 maxLength 보다 너그럽다)', () => {
  assert.equal(parseCaption(undefined), null)
  assert.equal(parseCaption('   '), null)
  assert.equal(parseCaption('  오늘 저녁은 김치찌개 🍲  '), '오늘 저녁은 김치찌개 🍲')
  assert.equal(parseCaption('가'.repeat(SHARE_CAPTION_MAX)), '가'.repeat(SHARE_CAPTION_MAX))
  assert.throws(() => parseCaption('가'.repeat(SHARE_CAPTION_MAX + 1)), /200자 이하/)
  assert.throws(() => parseCaption(42), InvalidInputError)

  // 화면의 `maxLength={200}` 은 UTF-16 단위라 이모지 200개를 400 으로 센다 → 화면이 먼저
  // 막는다. 서버가 UTF-16 으로 재면 화면이 **허용한** 캡션을 거절하는 구간이 생긴다.
  const emoji = '🍲'.repeat(SHARE_CAPTION_MAX)
  assert.equal(emoji.length, SHARE_CAPTION_MAX * 2)
  assert.equal(parseCaption(emoji), emoji, '코드포인트로 세면 통과해야 한다')
})

// ── 형식 판정 ────────────────────────────────────────────────────────────────

test('형식: PNG·JPEG 만 통과한다(WebP 는 프로필 사진에서는 되지만 공유 카드에서는 안 된다)', () => {
  assert.equal(sniffShareImageType(pngBytes()), 'image/png')
  assert.equal(sniffShareImageType(jpegBytes()), 'image/jpeg')

  // RIFF....WEBP — `sniffImageType` 은 통과시키지만 공유는 막는다.
  const webp = new Uint8Array(16)
  webp.set([0x52, 0x49, 0x46, 0x46])
  webp.set([0x57, 0x45, 0x42, 0x50], 8)
  assert.equal(sniffShareImageType(webp), null)

  assert.equal(sniffShareImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null, 'GIF')
  assert.equal(sniffShareImageType(new TextEncoder().encode('<html>')), null, 'HTML')
  assert.equal(sniffShareImageType(new Uint8Array(0)), null, '빈 파일')
})

// ── 저장 ─────────────────────────────────────────────────────────────────────

async function withDataRoot(fn: (root: string) => Promise<void>): Promise<void> {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'themeal-share-test-'))
  const root = path.join(base, 'dataroot')
  fs.mkdirSync(path.join(root, 'users/u1'), { recursive: true })
  fs.mkdirSync(path.join(root, 'users/u2'), { recursive: true })

  const prev = process.env.DATA_ROOT
  process.env.DATA_ROOT = root
  try {
    // ⚠️ 반드시 await 한다 — 동기 버전으로 두면 fn 이 끝나기 전에 finally 가 임시
    //    디렉터리를 지워, 저장된 파일을 확인하려는 순간 이미 사라져 있다.
    await fn(root)
  } finally {
    if (prev === undefined) delete process.env.DATA_ROOT
    else process.env.DATA_ROOT = prev
    fs.rmSync(base, { recursive: true, force: true })
  }
}

test('저장: 파일명은 우리가 만들고, 확장자는 앞머리 바이트가 정한다', async () => {
  await withDataRoot(async (root) => {
    const rel = await saveShareImage('u1', fileOf(pngBytes()))

    assert.match(rel, /^users\/u1\/share\/card-[0-9a-f]{16}\.png$/)
    assert.equal(fs.existsSync(path.join(root, rel)), true)
    // 사용자가 보낸 이름(`../../etc/passwd.gif`)의 흔적이 하나도 남지 않는다.
    assert.equal(rel.includes('passwd'), false)
    assert.equal(rel.includes('..'), false)
    assert.equal(rel.endsWith('.gif'), false)

    // `Content-Type: text/html` 이라고 우겨도 JPEG 바이트면 `.jpg` 다.
    const jpg = await saveShareImage('u1', fileOf(jpegBytes()))
    assert.match(jpg, /^users\/u1\/share\/card-[0-9a-f]{16}\.jpg$/)
  })
})

test('저장: 형식·크기·빈 파일을 막는다(400)', async () => {
  await withDataRoot(async () => {
    await assert.rejects(
      () => saveShareImage('u1', fileOf(new TextEncoder().encode('<html>bad</html>'))),
      /PNG · JPEG/,
    )
    await assert.rejects(() => saveShareImage('u1', fileOf(new Uint8Array(0))), /빈 파일/)
    // 화면이 `pixelRatio: 1` 을 안 넘기면 2835×3544 짜리가 올라온다 — 1080×1350 산출물이
    // 아니므로 여기서 걸리는 편이 낫다(가이드 §12-6).
    await assert.rejects(
      () => saveShareImage('u1', fileOf(pngBytes(SHARE_IMAGE_MAX_BYTES + 1))),
      /8MB 이하/,
    )
  })
})

test('저장: userId 가 경로에 쓸 수 없는 값이면 디렉터리를 만들기 전에 막는다', async () => {
  await withDataRoot(async () => {
    assert.throws(() => userShareDir('../../etc'), DataPathError)
    assert.throws(() => userShareDir('u1/../u2'), DataPathError)
    await assert.rejects(() => saveShareImage('../../etc', fileOf(pngBytes())), DataPathError)
  })
})

test('서빙 URL: 경로가 아니라 id 로 만든다', () => {
  assert.equal(shareAssetUrl('abc123'), '/api/files/share/abc123')
  assert.equal(shareAssetUrl('a/b'), '/api/files/share/a%2Fb')
})

// ── DB: 소유자 검사 · 기록 · 정리 ────────────────────────────────────────────

let userId = ''
let strangerId = ''
let dataRoot = ''
let prevDataRoot: string | undefined

async function purge(id: string) {
  if (id === '') return
  await prisma.sharePost.deleteMany({ where: { userId: id } })
  await prisma.recipeIngredient.deleteMany({ where: { recipe: { userId: id } } })
  await prisma.recipe.deleteMany({ where: { userId: id } })
  await prisma.user.deleteMany({ where: { id } })
}

before(async () => {
  if (DB !== false) return
  // DB 테스트도 **진짜 DATA_ROOT 를 건드리지 않는다** — 임시 루트를 세워 두고 끝나면 지운다.
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'themeal-share-db-'))
  prevDataRoot = process.env.DATA_ROOT
  process.env.DATA_ROOT = dataRoot

  const stamp = Date.now()
  const owner = await prisma.user.create({
    data: {
      email: `dev-share-owner-${stamp}@example.invalid`,
      provider: 'dev-share-test',
      oauthId: `dev-share-owner-${stamp}`,
    },
  })
  const stranger = await prisma.user.create({
    data: {
      email: `dev-share-other-${stamp}@example.invalid`,
      provider: 'dev-share-test',
      oauthId: `dev-share-other-${stamp}`,
    },
  })
  userId = owner.id
  strangerId = stranger.id
})

after(async () => {
  await purge(userId)
  await purge(strangerId)
  await prisma.$disconnect()
  if (dataRoot !== '') {
    if (prevDataRoot === undefined) delete process.env.DATA_ROOT
    else process.env.DATA_ROOT = prevDataRoot
    fs.rmSync(dataRoot, { recursive: true, force: true })
  }
})

async function makeRecipe(owner: string, title: string) {
  return createRecipe(owner, { title, cookTimeMin: 20, calories: 640, ingredients: [{ name: '두부' }] })
}

test('남의 레시피로는 공유를 만들 수 없다(null → 404, 403 이 아니다)', { skip: DB }, async () => {
  const mine = await makeRecipe(userId, '내 레시피')
  try {
    assert.equal(await findShareTarget(strangerId, mine.id), null)
    const post = await createSharePost(strangerId, mine.id, {
      kind: 'IMAGE',
      caption: null,
      file: fileOf(pngBytes()),
    })
    assert.equal(post, null, '남의 레시피 id 로 기록이 생기면 안 된다')
    assert.equal(await prisma.sharePost.count({ where: { recipeId: mine.id } }), 0)
  } finally {
    await deleteRecipe(userId, mine.id)
  }
})

test('IMAGE: 파일을 저장하고 기록을 남긴다 — 응답에 경로가 아니라 서빙 URL 이 실린다', { skip: DB }, async () => {
  const recipe = await makeRecipe(userId, '공유 대상')
  try {
    const post = await createSharePost(userId, recipe.id, {
      kind: 'IMAGE',
      caption: '오늘 저녁은 공유 대상 🍲 #집밥',
      file: fileOf(pngBytes()),
    })
    assert.ok(post)
    assert.equal(post.kind, 'IMAGE')
    assert.equal(post.url, `/api/files/share/${post.id}`)
    assert.equal(post.caption, '오늘 저녁은 공유 대상 🍲 #집밥')
    // DTO 어디에도 `users/<id>/share/...` 가 나오지 않는다.
    assert.equal(JSON.stringify(post).includes('users/'), false)

    const stored = await findShareAssetPath(userId, post.id)
    assert.ok(stored)
    assert.match(stored, /^users\/[^/]+\/share\/card-[0-9a-f]{16}\.png$/)
    assert.equal(fs.existsSync(path.join(dataRoot, stored)), true)

    // 남의 산출물은 보이지 않는다(→ 404).
    assert.equal(await findShareAssetPath(strangerId, post.id), null)
  } finally {
    await deleteRecipe(userId, recipe.id)
  }
})

test('IMAGE: 파일이 없으면 400 이고, 그때 디스크에 남는 것이 없다', { skip: DB }, async () => {
  const recipe = await makeRecipe(userId, '파일 없음')
  try {
    await assert.rejects(
      () => createSharePost(userId, recipe.id, { kind: 'IMAGE', caption: null, file: null }),
      /file 필드/,
    )
    assert.deepEqual(await recipeShareAssetPaths(userId, recipe.id), [])
  } finally {
    await deleteRecipe(userId, recipe.id)
  }
})

test('VIDEO: 파일을 올리지 않고 원본 mp4 를 가리킨다. 영상이 없으면 400', { skip: DB }, async () => {
  const recipe = await makeRecipe(userId, '영상 공유')
  try {
    // 영상이 없는 레시피 → 죽은 행을 만들지 않는다.
    await assert.rejects(
      () => createSharePost(userId, recipe.id, { kind: 'VIDEO', caption: null, file: null }),
      /공유할 영상이 없습니다/,
    )

    const videoRel = `users/${userId}/videos/clip.mp4`
    fs.mkdirSync(path.join(dataRoot, 'users', userId, 'videos'), { recursive: true })
    fs.writeFileSync(path.join(dataRoot, videoRel), 'fake mp4')
    await prisma.recipe.update({ where: { id: recipe.id }, data: { videoPath: videoRel } })

    const post = await createSharePost(userId, recipe.id, { kind: 'VIDEO', caption: null, file: null })
    assert.ok(post)
    assert.equal(post.kind, 'VIDEO')
    // 새 파일을 만들지 않는다(Leader 판단 ③) — 원본을 그대로 가리킨다.
    assert.equal(await findShareAssetPath(userId, post.id), videoRel)
    assert.equal(fs.readdirSync(path.join(dataRoot, 'users', userId, 'videos')).length, 1)
  } finally {
    await deleteRecipe(userId, recipe.id)
  }
})

test('SharePost 는 기록이지 캐시가 아니다 — 두 번 공유하면 두 행이 남는다', { skip: DB }, async () => {
  const recipe = await makeRecipe(userId, '두 번 공유')
  try {
    const first = await createSharePost(userId, recipe.id, {
      kind: 'IMAGE',
      caption: '첫 번째',
      file: fileOf(pngBytes()),
    })
    const second = await createSharePost(userId, recipe.id, {
      kind: 'IMAGE',
      caption: '두 번째',
      file: fileOf(jpegBytes()),
    })
    assert.ok(first && second)
    assert.notEqual(first.id, second.id)
    assert.equal(await prisma.sharePost.count({ where: { recipeId: recipe.id } }), 2)
    // 파일도 각각 남는다 — 두 번째가 첫 번째를 덮어쓰지 않는다.
    assert.equal((await recipeShareAssetPaths(userId, recipe.id)).length, 2)
  } finally {
    await deleteRecipe(userId, recipe.id)
  }
})

/**
 * **완료 기준 3.** `SharePost.recipe` 는 `onDelete: Cascade` 라 행은 저절로 사라지지만
 * 파일은 그대로 남는다. 그 자리를 `deleteRecipe` 가 메운다.
 */
test('레시피를 지우면 공유 파일까지 지운다(cascade 는 행만 지운다)', { skip: DB }, async () => {
  const recipe = await makeRecipe(userId, '삭제 정리')

  const videoRel = `users/${userId}/videos/del-clip.mp4`
  fs.mkdirSync(path.join(dataRoot, 'users', userId, 'videos'), { recursive: true })
  fs.writeFileSync(path.join(dataRoot, videoRel), 'fake mp4')
  await prisma.recipe.update({ where: { id: recipe.id }, data: { videoPath: videoRel } })

  const image = await createSharePost(userId, recipe.id, {
    kind: 'IMAGE',
    caption: null,
    file: fileOf(pngBytes()),
  })
  const video = await createSharePost(userId, recipe.id, { kind: 'VIDEO', caption: null, file: null })
  assert.ok(image && video)

  const imagePath = await findShareAssetPath(userId, image.id)
  assert.ok(imagePath)
  assert.equal(fs.existsSync(path.join(dataRoot, imagePath)), true)

  assert.equal(await deleteRecipe(userId, recipe.id), true)

  assert.equal(await prisma.sharePost.count({ where: { recipeId: recipe.id } }), 0, '행은 cascade')
  assert.equal(fs.existsSync(path.join(dataRoot, imagePath)), false, '카드 이미지가 남았다')
  // `VIDEO` 기록의 assetPath 는 videoPath 와 같은 파일이다 — 한 번만 지워지고 경고도 없다.
  assert.equal(fs.existsSync(path.join(dataRoot, videoRel)), false, '영상이 남았다')
})
