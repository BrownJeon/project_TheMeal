/**
 * 발신/수신 주소 해석 **정책** — 설정값 → `.env` 폴백.
 *
 * 사용자 요구(2026-09-12): *"추후에는 도메인의 메일을 가입해서 그걸 사용하는 것으로
 * 변경하도록 해줘. 그러려면 설정 메뉴에 인증메일 발송용 관리자메일 설정항목을 추가해줘"*
 *
 * ## 왜 "소유자(OWNER)의 설정" 하나만 보나
 *
 * 발신·수신 주소는 **서버 전체의 정체성**이지 사용자별 취향이 아니다. 특히 수신 주소는
 * 초대코드가 나가는 유일한 주소라, 회원마다 다르게 두면 "누구의 설정으로 보냈나"가
 * 상황에 따라 갈린다.
 *
 * 그런데 가입요청 메일이 나가는 시점에는 **세션이 없다**(가입 전이다). 그래서 저장은
 * `UserSetting`(userId+key+value)에 하되 **읽는 주체는 언제나 OWNER 한 사람**으로 고정한다.
 * 설정 화면도 OWNER 만 열 수 있으므로, 화면이 보여주는 값과 서버가 실제로 쓰는 값이
 * 절대 갈라지지 않는다(같은 함수를 쓴다).
 *
 * ## ⚠️ Gmail 제약 — 코드로 못 넘는다
 *
 * 발신 주소(`from`)가 `SMTP_USER` 와 다르면 **구글은 거절하지 않는다 — 조용히 바꿔서
 * 보낸다.** 2026-09-12 실측: `no-reply@미라클펭귄.com` 으로 보냈는데 SMTP 는 `250 OK`
 * 였다. 받는 쪽에는 인증 계정 주소가 찍히거나 `on behalf of` 가 붙는다. Gmail 의
 * **"다른 주소에서 메일 보내기"에 등록·인증된 별칭**만 적은 그대로 나간다.
 *
 * **이 실패 방식이 더 나쁘다** — 화면에 "보냈습니다"가 뜨므로 사용자는 잘 된 줄 안다.
 * 그래서 저장은 막지 않되(도메인 메일로 옮기는 과도기에 미리 적어 둘 수 있어야 한다)
 * 화면이 **"받은 메일의 발신자를 직접 확인하라"**고 말해야 한다. 성공 토스트만으로는
 * 확인이 안 된다.
 *
 * ## 이 파일에는 Prisma 가 없다
 *
 * DB 접근은 `src/lib/mail/store.ts` 가 맡는다. 순수 정책이 무거운 런타임 의존을 끌고
 * 다니면 테스트가 DB 없이는 한 줄도 못 돈다 — `signup-gate.ts` 가 `oauth/users.ts` 와
 * 나뉘어 있는 것과 같은 이유다(`auth-gate.test.ts` 상단 주석).
 */
import { isSafeHeaderAddress, sanitizeHeaderText } from '@workspace/mail'

import type { MailSettingsDto, MailValueSource } from '@/types/api'

/** From 헤더 폴백 표시 이름. 요청 입력이 섞이지 않는 **상수**다. */
export const MAIL_FROM_NAME = 'TheMeal'

/** `UserSetting.key` — 다른 설정과 섞이지 않게 `mail.` 접두사를 쓴다. */
export const MAIL_SETTING_KEYS = {
  FROM: 'mail.from',
  ADMIN_EMAIL: 'mail.adminEmail',
} as const

/** 표시 이름 상한 — 헤더 폴딩·표시 안정성. */
const FROM_NAME_MAX = 64

/**
 * 사용자가 입력한 발신 주소를 정규화한다. **순수 함수** — DB·env·네트워크를 보지 않는다.
 *
 * 허용 형태는 `addr` 과 `"표시 이름" <addr>` 둘뿐이다. 표시 이름은 제어문자를 제거하고
 * 길이를 자르며, 주소는 `isSafeHeaderAddress` 를 통과해야 한다 — 개행 한 글자로 From 헤더
 * 뒤에 `Bcc:` 를 붙일 수 있기 때문이다.
 *
 * @returns 정규화된 헤더 값, 형식이 틀리면 `null`
 */
export function normalizeFromInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null

  const angle = /^(?:"?([^"<>]*)"?\s*)?<([^<>]+)>$/.exec(trimmed)
  const addr = (angle ? angle[2] : trimmed).trim()
  if (!isSafeHeaderAddress(addr)) return null

  const name = sanitizeHeaderText(angle ? (angle[1] ?? '') : '', FROM_NAME_MAX)
  return name ? `${name} <${addr}>` : addr
}

/** 관리자 수신 주소 정규화. 표시 이름을 허용하지 않는다 — 수신자는 주소 하나여야 한다. */
export function normalizeAdminEmailInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return isSafeHeaderAddress(trimmed) ? trimmed : null
}

/**
 * 저장된 값 + `.env` 폴백을 합쳐 "지금 실제로 쓰이는 값"을 만든다. **순수 함수**라
 * 테스트가 DB 없이 고정할 수 있다.
 */
export function resolveMailIdentity(params: {
  savedFrom: string | null
  savedAdminEmail: string | null
  envFrom: string | null
  envOwnerEmail: string | null
  smtpUser: string | null
}): MailSettingsDto {
  const { savedFrom, savedAdminEmail, envFrom, envOwnerEmail, smtpUser } = params

  const fromCandidate = normalizeFromInput(savedFrom) ?? normalizeFromInput(envFrom)
  const fromSource: MailValueSource =
    normalizeFromInput(savedFrom) !== null ? 'setting' : fromCandidate !== null ? 'env' : 'none'

  // 어느 쪽에서도 못 구했으면 `이름 <SMTP_USER>` 로 떨어진다. 이 경우 출처는 'none' 이다 —
  // 화면이 "설정에서 온 값"이라고 말하면 안 되기 때문.
  const effectiveFrom =
    fromCandidate ?? (smtpUser !== null ? `${MAIL_FROM_NAME} <${smtpUser}>` : null)

  const adminSaved = normalizeAdminEmailInput(savedAdminEmail)
  const adminEnv = normalizeAdminEmailInput(envOwnerEmail)
  const effectiveAdminEmail = adminSaved ?? adminEnv
  const adminSource: MailValueSource =
    adminSaved !== null ? 'setting' : adminEnv !== null ? 'env' : 'none'

  return {
    enabled: smtpUser !== null,
    from: savedFrom,
    adminEmail: savedAdminEmail,
    effectiveFrom,
    effectiveAdminEmail,
    fromSource,
    adminSource,
    smtpUser,
  }
}
