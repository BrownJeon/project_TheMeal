/**
 * 메일 설정 저장소 — `UserSetting` 접근. 정책(정규화·폴백 규칙)은 `identity.ts` 에 있다.
 *
 * ## 왜 "소유자(OWNER) 한 행"만 읽고 쓰나
 *
 * 발신·수신 주소는 서버 전체의 정체성이지 사용자별 취향이 아니다. 게다가 가입요청 메일이
 * 나가는 시점에는 **세션이 없다**(가입 전이다) — 그래서 저장은 `UserSetting`(userId+key)에
 * 하되 읽고 쓰는 주체를 **가장 먼저 만들어진 OWNER 한 사람**으로 고정한다. 설정 화면도
 * OWNER 만 열 수 있으므로, 화면이 보여주는 값과 서버가 실제로 쓰는 값이 갈라지지 않는다.
 */
import { getSmtpConfig } from '@workspace/mail'

import { prisma } from '@/lib/db'
import { MAIL_SETTING_KEYS, resolveMailIdentity } from '@/lib/mail/identity'
import type { MailSettingsDto } from '@/types/api'

function envValue(name: string): string | null {
  const v = process.env[name]
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

/** 소유자 계정 id. 없으면 null(설치 직후·시드 전). */
async function findOwnerUserId(): Promise<string | null> {
  const owner = await prisma.user.findFirst({
    where: { role: 'OWNER' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  return owner?.id ?? null
}

async function readSettings(userId: string): Promise<{ from: string | null; adminEmail: string | null }> {
  const rows = await prisma.userSetting.findMany({
    where: { userId, key: { in: [MAIL_SETTING_KEYS.FROM, MAIL_SETTING_KEYS.ADMIN_EMAIL] } },
    select: { key: true, value: true },
  })
  const pick = (key: string) => rows.find((r) => r.key === key)?.value ?? null
  return { from: pick(MAIL_SETTING_KEYS.FROM), adminEmail: pick(MAIL_SETTING_KEYS.ADMIN_EMAIL) }
}

/**
 * 서버가 실제로 쓰는 메일 정체성. **가입요청 통보와 설정 화면이 모두 이 함수를 쓴다** —
 * 판정이 둘로 갈리면 "화면엔 저 주소인데 메일은 딴 데로 가는" 상태가 된다.
 *
 * 실패(DB 오류)해도 던지지 않는다: `.env` 만으로 계산한 값을 돌려준다. 통보 메일이
 * DB 장애 때문에 통째로 멈추는 것보다 낫다.
 */
export async function loadMailIdentity(): Promise<MailSettingsDto> {
  const smtp = getSmtpConfig(process.env)
  const base = {
    envFrom: envValue('SMTP_FROM'),
    envOwnerEmail: envValue('OWNER_EMAIL'),
    smtpUser: smtp?.user ?? null,
  }

  try {
    const ownerId = await findOwnerUserId()
    if (ownerId === null) {
      return resolveMailIdentity({ savedFrom: null, savedAdminEmail: null, ...base })
    }
    const saved = await readSettings(ownerId)
    return resolveMailIdentity({ savedFrom: saved.from, savedAdminEmail: saved.adminEmail, ...base })
  } catch (e) {
    console.error('[mail] 설정 조회 실패 — .env 값으로 대체합니다', e)
    return resolveMailIdentity({ savedFrom: null, savedAdminEmail: null, ...base })
  }
}

/**
 * 설정 저장. **호출 전에 라우트가 OWNER 임을 확인한다**(이 함수는 권한을 보지 않는다).
 *
 * ⚠️ **세션 사용자가 아니라 "정규 소유자 행"에 쓴다.** 읽는 쪽(`loadMailIdentity`)이
 * 언제나 가장 먼저 만들어진 OWNER 의 행을 보기 때문이다 — 쓰는 행과 읽는 행이 갈리면
 * "저장은 됐다는데 화면 값이 안 바뀌는" 상태가 된다. 이 값은 개인 설정이 아니라
 * 서버 전체의 정체성이므로 행이 하나인 것이 맞다.
 *
 * `null` 을 주면 행을 지운다 = `.env` 로 떨어진다. 값이 있으면 정규화된 형태로만 저장한다 —
 * 원문을 그대로 두면 나중에 읽는 쪽이 매번 다시 검증해야 한다.
 *
 * @returns 저장했으면 true. 소유자 계정이 없으면 false(저장할 자리가 없다).
 */
export async function saveMailSettings(patch: {
  from?: string | null
  adminEmail?: string | null
}): Promise<boolean> {
  const userId = await findOwnerUserId()
  if (userId === null) return false

  const ops: Promise<unknown>[] = []

  const put = (key: string, value: string | null) => {
    if (value === null) {
      ops.push(prisma.userSetting.deleteMany({ where: { userId, key } }))
    } else {
      ops.push(
        prisma.userSetting.upsert({
          where: { userId_key: { userId, key } },
          create: { userId, key, value },
          update: { value },
        }),
      )
    }
  }

  if (patch.from !== undefined) put(MAIL_SETTING_KEYS.FROM, patch.from)
  if (patch.adminEmail !== undefined) put(MAIL_SETTING_KEYS.ADMIN_EMAIL, patch.adminEmail)

  await Promise.all(ops)
  return true
}
