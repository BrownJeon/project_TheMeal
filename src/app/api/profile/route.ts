import { NextResponse } from 'next/server'
import type { ProfileDto } from '@/types/api'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { readAvatarPath } from '@/lib/storage/avatar'
import { InvalidInputError, fromDbDate, todayKst, toDbDate } from '@/lib/dates'
import { PROFILE_SELECT, buildTarget, resolveWeightForDate } from '@/lib/meals/day'
import {
  DEFAULT_ACTIVITY_LEVEL,
  parseActivityLevel,
  parseBirthDate,
  parseBodyFatPct,
  parseCalorieOverride,
  parseGoal,
  parseHeightCm,
  parseSex,
  parseWeightKg,
} from '@/lib/nutrition/target'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ok<T>(data: T, message: string | null = null) {
  return NextResponse.json({ success: true, data, message })
}
function fail(status: number, message: string) {
  return NextResponse.json({ success: false, data: null, message }, { status })
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = await request.json()
  } catch {
    throw new InvalidInputError('JSON 본문을 읽을 수 없습니다')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidInputError('본문은 JSON 객체여야 합니다')
  }
  return parsed as Record<string, unknown>
}

async function loadProfileDto(userId: string): Promise<ProfileDto> {
  const [profile, latest, avatarPath] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: PROFILE_SELECT }),
    prisma.bodyLog.findFirst({
      where: { userId },
      orderBy: { date: 'desc' },
      select: { weightKg: true },
    }),
    readAvatarPath(userId),
  ])
  return {
    heightCm: profile?.heightCm ?? null,
    sex: profile?.sex ?? null,
    birthDate: profile?.birthDate ? fromDbDate(profile.birthDate) : null,
    activityLevel: profile?.activityLevel ?? DEFAULT_ACTIVITY_LEVEL,
    goal: profile?.goal ?? 'KEEP',
    calorieOverride: profile?.calorieOverride ?? null,
    latestWeightKg: latest?.weightKg ?? null,
    // `<img onError>` 로 판정하면 사진이 없을 때마다 404 요청이 한 번씩 나가고 콘솔에
    // 오류가 쌓인다. 없는 것과 못 불러온 것도 구분되지 않는다 — 서버가 알려 준다.
    hasAvatar: avatarPath !== null,
  }
}

/** GET /api/profile — 프로필 + 가장 최근 체중. 행이 없어도 기본값으로 응답한다. */
export async function GET() {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')

  try {
    return ok(await loadProfileDto(session.user.id))
  } catch (e) {
    console.error('[api/profile] GET failed', e)
    return fail(500, '프로필을 불러오지 못했습니다')
  }
}

/**
 * PUT /api/profile — 보낸 키만 바꾼다(`undefined` = 안 건드림, `null` = 비움).
 *
 * `weightKg` 가 함께 오면 **오늘(KST) `BodyLog` 를 같은 트랜잭션에서** 기록한다 —
 * 설계안 §7-7 "저장 시 프로필 갱신과 오늘 날짜 체중 기록이 함께 처리된다". 둘을 나누면
 * 하나만 성공했을 때 권장 칼로리의 근거(체중)와 프로필이 어긋난다.
 */
export async function PUT(request: Request) {
  const session = await auth()
  if (!session) return fail(401, '로그인이 필요합니다')
  const userId = session.user.id
  const today = todayKst()

  try {
    const body = await readBody(request)

    const profileData: {
      heightCm?: number | null
      sex?: 'MALE' | 'FEMALE' | null
      birthDate?: Date | null
      activityLevel?: number
      goal?: 'LOSE' | 'KEEP' | 'GAIN'
      calorieOverride?: number | null
    } = {}

    if (body.heightCm !== undefined) {
      profileData.heightCm = body.heightCm === null ? null : parseHeightCm(body.heightCm)
    }
    if (body.sex !== undefined) {
      profileData.sex = body.sex === null ? null : parseSex(body.sex)
    }
    if (body.birthDate !== undefined) {
      profileData.birthDate =
        body.birthDate === null ? null : toDbDate(parseBirthDate(body.birthDate, today), 'birthDate')
    }
    if (body.activityLevel !== undefined) {
      profileData.activityLevel = parseActivityLevel(body.activityLevel)
    }
    if (body.goal !== undefined) profileData.goal = parseGoal(body.goal)
    if (body.calorieOverride !== undefined) {
      profileData.calorieOverride =
        body.calorieOverride === null ? null : parseCalorieOverride(body.calorieOverride)
    }

    // `weightKg: null` 은 "체중을 지운다"가 아니라 "이번엔 안 보냄"으로 본다 —
    // 지난 체중 기록을 지우는 경로는 프로필 저장이 아니다.
    const weightKg =
      body.weightKg === undefined || body.weightKg === null ? null : parseWeightKg(body.weightKg)
    const bodyFatPct =
      body.bodyFatPct === undefined || body.bodyFatPct === null
        ? null
        : parseBodyFatPct(body.bodyFatPct)
    if (weightKg === null && bodyFatPct !== null) {
      throw new InvalidInputError('bodyFatPct 는 weightKg 와 함께 보내야 합니다')
    }

    await prisma.$transaction(async (tx) => {
      await tx.profile.upsert({
        where: { userId },
        create: { userId, ...profileData },
        update: profileData,
      })
      if (weightKg !== null) {
        const date = toDbDate(today)
        await tx.bodyLog.upsert({
          where: { userId_date: { userId, date } },
          create: { userId, date, weightKg, bodyFatPct },
          update: { weightKg, bodyFatPct },
        })
      }
    })

    const [profile, weightForToday] = await Promise.all([
      loadProfileDto(userId),
      resolveWeightForDate(userId, today),
    ])
    const target = buildTarget(
      today,
      {
        heightCm: profile.heightCm,
        sex: profile.sex,
        birthDate: profile.birthDate === null ? null : toDbDate(profile.birthDate),
        activityLevel: profile.activityLevel,
        goal: profile.goal,
        calorieOverride: profile.calorieOverride,
      },
      weightForToday,
    )
    return ok({ profile, target })
  } catch (e) {
    if (e instanceof InvalidInputError) return fail(400, e.message)
    console.error('[api/profile] PUT failed', e)
    return fail(500, '프로필을 저장하지 못했습니다')
  }
}
