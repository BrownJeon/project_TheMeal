/**
 * 메일 발송 빈도 제한 — `src/lib/auth/completeRateLimit.ts` 와 같은 인메모리 슬라이딩 윈도우.
 *
 * 왜 필요한가: 같은 사람이 초대코드 화면에서 반복해서 구글 로그인을 누르면 **로그인 한 번에
 * 통보 메일이 한 통씩** 나간다. 사용자가 코드를 기다리며 여러 번 시도하는 것은 오히려
 * 정상 행동이라(실제로 이번 요구가 그 상황에서 나왔다) 관리자 받은편지함이 금세 잠긴다.
 *
 * 기준은 **이메일**이다. `completeRateLimit` 은 IP 기준인데, 그쪽은 초대코드 무차별대입을
 * 막는 것이라 "누가 시도하는가"가 IP 밖에 없다. 여기는 이미 구글이 검증한 이메일을 쥐고
 * 있으므로, IP 가 바뀌어도(LTE↔WiFi) 같은 사람이면 한 통으로 묶이는 이메일 기준이 맞다.
 *
 * ⚠️ 인메모리라 `ecosystem.config.js` 가 **단일 인스턴스**로 기동하는 현재 배포에서만
 *    충분하다. 스케일아웃하면 Redis 등 공유 카운터로 교체해야 한다(재기동하면 카운터가
 *    비는 것도 같은 이유로 감수한다 — 메일이 한 통 더 나가는 정도의 손해다).
 */

/** 가입요청 통보 — 이메일당 시간당 1통. */
export const SIGNUP_NOTIFY_WINDOW_MS = 60 * 60 * 1000
export const SIGNUP_NOTIFY_LIMIT = 1

/** 테스트 메일 — 사용자당 시간당 5통. 설정을 고치며 몇 번 눌러 보는 것은 정상이다. */
export const MAIL_TEST_WINDOW_MS = 60 * 60 * 1000
export const MAIL_TEST_LIMIT = 5

export interface RateDecision {
  allowed: boolean
  /** 거부됐을 때, 다음 시도가 가능해지기까지 남은 밀리초. 허용이면 0. */
  retryAfterMs: number
}

/** 순수 판정 — `timestamps` 는 윈도우 안에 남아 있는 기존 시도들(이번 시도 제외). */
export function decideRate(
  timestamps: readonly number[],
  now: number,
  limit: number,
  windowMs: number,
): RateDecision {
  if (timestamps.length < limit) return { allowed: true, retryAfterMs: 0 }
  // 가장 오래된 시도가 윈도우 밖으로 밀려나야 한 자리가 난다.
  const oldest = Math.min(...timestamps)
  return { allowed: false, retryAfterMs: Math.max(0, oldest + windowMs - now) }
}

export interface SlidingWindow {
  check(key: string, now?: number): RateDecision
  reset(): void
}

/**
 * 키별 슬라이딩 윈도우를 만든다. **허용된 시도만 기록한다** — 거부된 시도까지 세면
 * 창이 영원히 안 열린다(`completeRateLimit` 과 같은 규약).
 */
export function createSlidingWindow(limit: number, windowMs: number): SlidingWindow {
  const attempts = new Map<string, number[]>()

  return {
    check(key: string, now: number = Date.now()): RateDecision {
      const windowStart = now - windowMs
      const pruned = (attempts.get(key) ?? []).filter((t) => t > windowStart)
      const decision = decideRate(pruned, now, limit, windowMs)
      if (decision.allowed) pruned.push(now)
      if (pruned.length > 0) attempts.set(key, pruned)
      else attempts.delete(key)
      return decision
    },
    reset() {
      attempts.clear()
    },
  }
}

/** 이메일을 레이트리밋 키로 정규화한다(대소문자·앞뒤 공백 차이로 제한이 새지 않게). */
export function emailKey(email: string): string {
  return email.trim().toLowerCase()
}

const signupNotifyWindow = createSlidingWindow(SIGNUP_NOTIFY_LIMIT, SIGNUP_NOTIFY_WINDOW_MS)
const mailTestWindow = createSlidingWindow(MAIL_TEST_LIMIT, MAIL_TEST_WINDOW_MS)

/**
 * 가입요청 통보를 지금 보내도 되는가. **동기 함수**라 호출부가 비동기 발송을 시작하기 전에
 * 자리를 예약할 수 있다 — 예약이 발송 뒤에 있으면 동시에 들어온 두 요청이 둘 다 통과한다.
 */
export function checkSignupNotify(email: string, now?: number): RateDecision {
  return signupNotifyWindow.check(emailKey(email), now)
}

export function checkMailTest(userId: string, now?: number): RateDecision {
  return mailTestWindow.check(userId, now)
}

/** 테스트 전용 — 전체 상태 초기화. */
export function resetMailRateLimits(): void {
  signupNotifyWindow.reset()
  mailTestWindow.reset()
}
