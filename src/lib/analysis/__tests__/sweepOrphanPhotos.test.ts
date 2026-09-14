/**
 * 고아 사진 정리가 **지우면 안 되는 것을 지우지 않는지** 고정한다 (2026-09-14 발견).
 *
 * 실행:
 *   cd ~/.node-local/themeal && node --import tsx --test src/lib/analysis/__tests__/sweepOrphanPhotos.test.ts
 *
 * ── 왜 이 테스트가 필요했나 ────────────────────────────────────────────────
 * `sweepOrphanPhotos` 는 `users/<id>/photos/` 를 훑어 **24시간이 지났고 아무도 참조하지 않는**
 * 파일을 지운다. 그런데 참조 목록으로 `MealLog.photoPath` **하나만** 읽었다.
 *
 * 문제는 그 폴더에 사는 것이 끼니 사진만이 아니라는 것이다 — `saveAvatar` 도 **같은 폴더**에
 * 쓰고(`storage/avatar.ts`), 아바타의 참조는 `MealLog` 가 아니라 **`UserSetting`** 에 있다.
 * 그래서 아바타는 언제나 "참조 없는 파일"로 보였고, **하루가 지난 뒤 사용자가 끼니 사진을
 * 한 장 올리는 순간 조용히 사라지는** 상태였다(`savePhoto` 가 업로드 때마다 sweep 을 부른다).
 *
 * 눈으로는 절대 안 잡힌다 — 올린 날에는 멀쩡하고 **다음 날 다른 동작을 해야** 터진다.
 * 그래서 `now` 를 주입해 24시간을 기다리지 않고 고정한다.
 *
 * 고정하는 것:
 *  ① 아바타는 **참조되므로 살아남는다**(이번 결함의 핵심)
 *  ② 진짜 고아(아무도 안 쓰고 24시간 지난 파일)는 **지워진다** — 정리 기능 자체는 살아 있어야 한다
 *  ③ 끼니 기록이 가리키는 사진은 **오래돼도 살아남는다**
 *  ④ **24시간이 안 지난 파일은 고아여도 놔둔다**(방금 올리고 아직 저장 안 한 사진이다)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'

import { prisma } from '@/lib/db'
import { sweepOrphanPhotos } from '@/lib/analysis/photo'
import { AVATAR_SETTING_KEY } from '@/lib/storage/avatar'

const DAY_MS = 24 * 60 * 60 * 1000
const dataRoot = () => process.env.DATA_ROOT ?? ''

async function makeUser(): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `_sweeptest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@themeal.local`,
      name: 'sweep test',
      provider: 'test',
      oauthId: `_sweeptest_${Math.random().toString(36).slice(2, 10)}`,
    },
    select: { id: true },
  })
  return user.id
}

/** 테스트가 만든 것만 지운다 — id 를 직접 받아 실사용자 트리를 건드리지 않는다. */
async function purge(userId: string): Promise<void> {
  await fs.rm(path.join(dataRoot(), 'users', userId), { recursive: true, force: true })
  await prisma.user.delete({ where: { id: userId } }).catch(() => {})
}

async function writePhoto(userId: string, name: string, ageMs: number): Promise<string> {
  const dir = path.join(dataRoot(), 'users', userId, 'photos')
  await fs.mkdir(dir, { recursive: true })
  const abs = path.join(dir, name)
  await fs.writeFile(abs, 'x')
  // mtime 을 과거로 돌린다 — 하루를 기다릴 수는 없다.
  const when = new Date(Date.now() - ageMs)
  await fs.utimes(abs, when, when)
  return `users/${userId}/photos/${name}`
}

const exists = async (rel: string): Promise<boolean> =>
  fs
    .access(path.join(dataRoot(), rel))
    .then(() => true)
    .catch(() => false)

test('아바타는 끼니 기록이 아니라 UserSetting 이 참조한다 — 정리에 지워지면 안 된다', async () => {
  const userId = await makeUser()
  try {
    const avatar = await writePhoto(userId, 'avatar-deadbeef.jpg', 3 * DAY_MS)
    await prisma.userSetting.create({ data: { userId, key: AVATAR_SETTING_KEY, value: avatar } })

    await sweepOrphanPhotos(userId, Date.now())

    assert.equal(await exists(avatar), true, '아바타가 지워졌다 — 참조 목록에서 빠진 것이다')
  } finally {
    await purge(userId)
  }
})

test('진짜 고아는 지운다 — 정리 기능 자체는 살아 있어야 한다', async () => {
  const userId = await makeUser()
  try {
    const orphan = await writePhoto(userId, 'meal-0123456789abcdef.jpg', 3 * DAY_MS)

    const removed = await sweepOrphanPhotos(userId, Date.now())

    assert.equal(await exists(orphan), false, '아무도 안 쓰는 오래된 사진은 지워져야 한다')
    assert.ok(removed >= 1)
  } finally {
    await purge(userId)
  }
})

test('끼니 기록이 가리키는 사진은 오래돼도 살아남는다', async () => {
  const userId = await makeUser()
  try {
    const kept = await writePhoto(userId, 'meal-aaaaaaaaaaaaaaaa.jpg', 5 * DAY_MS)
    await prisma.mealLog.create({
      data: {
        userId,
        date: new Date('2026-09-01'),
        slot: 'LUNCH',
        name: '참조되는 사진',
        source: 'PHOTO',
        photoPath: kept,
        calories: 100,
      },
    })

    await sweepOrphanPhotos(userId, Date.now())

    assert.equal(await exists(kept), true)
  } finally {
    await purge(userId)
  }
})

test('24시간이 안 지난 파일은 고아여도 놔둔다 — 방금 올리고 아직 저장 안 한 사진이다', async () => {
  const userId = await makeUser()
  try {
    const fresh = await writePhoto(userId, 'meal-bbbbbbbbbbbbbbbb.jpg', 60 * 1000)

    await sweepOrphanPhotos(userId, Date.now())

    assert.equal(await exists(fresh), true, '막 올린 사진을 지우면 저장을 누르기도 전에 사라진다')
  } finally {
    await purge(userId)
  }
})
