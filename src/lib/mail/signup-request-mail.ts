/**
 * 가입요청 통보 메일 본문 조립 — StockInvest `src/lib/mail/signup-request-mail.ts` 이식.
 *
 * **순수 함수다.** 네트워크·env·DB 접근이 없고, 무엇보다 **수신자 주소를 만들지 않는다** —
 * 반환 타입(`AdminMailBody`)에 `to`·`cc`·`bcc` 가 없다. 수신자는 `sendAdminMail` 이 호출부가
 * 넘긴 설정(`adminEmail`)에서만 읽는다.
 *
 * ## 🔒 이 메일의 보안 불변식
 *
 * **초대코드는 관리자 주소로만 간다. 가입을 시도한 사람에게는 어떤 경우에도 가지 않는다.**
 * 보내면 아무나 구글 로그인 → 메일로 코드 수령 → 가입이 되어 자물쇠가 통째로 풀린다.
 *
 * ## 이 메일이 이렇게 생긴 이유
 *
 *  1. **초대코드를 메일에 같이 넣는다.** 그래야 관리자가 서버에 들어가 `.env` 를 열지
 *     않아도 된다 — 이게 이 기능의 애초 목적이다.
 *  2. 코드는 **관리자 주소로만** 간다. 요청자 주소로는 어떤 경로로도 가지 않는다.
 *  3. **StockInvest 에 있던 "이메일이 검증되지 않았다"는 경고는 뺐다.** 여기서는 주소가
 *     구글 OAuth 콜백이 `emailVerified` 를 확인한 뒤 넘긴 값이다(미검증 이메일은 그 전에
 *     차단된다 — `api/auth/google/callback/route.ts` 판정 2). 사실이 아닌 경고를 달면
 *     관리자가 진짜 경고까지 흘려보게 된다.
 *  4. 그래도 **"아는 사람인지 확인하고 직접 전달하라"** 는 문구는 남긴다. 검증된 주소라는
 *     것은 "그 구글 계정이 실재한다"는 뜻이지 "초대할 사람이 맞다"는 뜻이 아니다.
 *
 * 요청자 입력(이메일·이름)은 전부 `escapeHtml` 을 거쳐 HTML 에 들어가고, 헤더(제목)에
 * 들어가는 값은 `sanitizeHeaderText` 로 제어문자를 제거한다 — 개행 한 글자로 헤더가
 * 조작되면 초대코드가 제3자에게 복사된다.
 */
import { escapeHtml, sanitizeHeaderText } from '@workspace/mail'

export interface SignupRequestMailInput {
  /** 요청자 이메일 — **구글이 검증한 값**(콜백이 `emailVerified` 를 확인한 뒤 넘긴다). */
  email: string
  /** 구글 프로필 이름. 없을 수 있다. */
  name: string | null
  /**
   * 현재 초대코드. `SIGNUP_INVITE_CODE` 미설정이면 `null` —
   * 그 경우 "가입이 개방돼 있다"는 경고를 대신 싣는다(빈 코드 박스를 보여주지 않는다).
   */
  inviteCode: string | null
  /** 요청 시각 */
  requestedAt: Date
}

/** 🔒 수신자 필드가 없는 본문. `@workspace/mail` 의 `AdminMailBody` 와 같은 모양이다. */
export interface AdminMailBody {
  subject: string
  text: string
  html?: string
}

/** 제목에 들어가는 이름 길이 상한 — 나머지는 본문에서 온전히 보인다. */
export const SUBJECT_NAME_MAX = 40

const APP_HOST = 'meal.미라클펭귄.com'

function kst(d: Date): string {
  return `${d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false })} KST`
}

/**
 * 제목·본문(text/html) 조립.
 *
 * @returns 수신자 없는 본문. 발송은 `sendAdminMail(body, { adminEmail })` 가 담당한다.
 */
export function buildSignupRequestMail(input: SignupRequestMailInput): AdminMailBody {
  // 제목은 유일하게 요청자 값이 닿는 헤더다 — 제어문자를 제거하고 길이를 자른다.
  // 이름이 없으면 이메일을 쓴다(이메일도 같은 안전화를 거친다).
  const subjectWho =
    sanitizeHeaderText(input.name, SUBJECT_NAME_MAX) ||
    sanitizeHeaderText(input.email, SUBJECT_NAME_MAX) ||
    '알 수 없음'
  const subject = `[TheMeal] 가입 요청 — ${subjectWho}`

  const when = kst(input.requestedAt)
  const displayName = input.name && input.name.trim().length > 0 ? input.name.trim() : '(없음)'

  const codeLineText =
    input.inviteCode !== null
      ? `현재 초대코드: ${input.inviteCode}`
      : '⚠️ SIGNUP_INVITE_CODE 가 설정돼 있지 않습니다 — 지금은 코드 없이 누구나 가입할 수 있는 상태입니다.'

  const text = [
    'TheMeal 에 새 가입 요청이 도착했습니다',
    '',
    `이메일     : ${input.email}`,
    `이름       : ${displayName}`,
    `요청 시각  : ${when}`,
    '',
    codeLineText,
    '',
    '⚠️ 이 코드는 자동으로 요청자에게 가지 않습니다.',
    '   아는 사람이 맞는지 확인한 뒤, 카톡 등으로 직접 전달해 주세요.',
    '',
    '위 이메일은 구글이 검증한 주소입니다(미검증 계정은 로그인 단계에서 차단됩니다).',
    '다만 "실재하는 계정"이라는 뜻일 뿐이니, 초대할 사람이 맞는지는 직접 확인하세요.',
    '',
    '─'.repeat(30),
    `이 메일은 ${APP_HOST} 의 로그인 화면에서 자동 발송되었습니다.`,
    '초대코드를 바꾸려면 서버 .env 의 SIGNUP_INVITE_CODE 를 수정하세요.',
    '같은 사람이 반복 로그인해도 이 메일은 시간당 1통만 나갑니다.',
  ].join('\n')

  // 메일 클라이언트 호환을 위해 인라인 스타일만 쓴다(외부 CSS·<style> 은 대부분 잘린다).
  const codeBoxHtml =
    input.inviteCode !== null
      ? `<div style="background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:13px 15px;margin:14px 0;text-align:center">
      <div style="font-size:11.5px;color:#5f6368;margin-bottom:5px">현재 초대코드</div>
      <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:21px;font-weight:700;letter-spacing:.1em;color:#2e7d32">${escapeHtml(input.inviteCode)}</div>
    </div>`
      : `<div style="background:#fce8e6;border:1px solid #f5b7b1;border-radius:8px;padding:13px 15px;margin:14px 0;color:#5f2120;font-size:12.5px">
      ⚠️ <b>SIGNUP_INVITE_CODE 가 설정돼 있지 않습니다.</b> 지금은 코드 없이 누구나 가입할 수 있는 상태입니다.
    </div>`

  const html = `<div style="font-family:ui-sans-serif,system-ui,-apple-system,'Noto Sans KR',sans-serif;font-size:13.5px;line-height:1.75;color:#202124;max-width:520px">
  <h2 style="margin:0 0 12px;font-size:15px">TheMeal 에 새 가입 요청이 도착했습니다</h2>
  <table style="border-collapse:collapse;width:100%;margin:10px 0 14px">
    <tr><td style="padding:6px 0;border-bottom:1px solid #e8eaed;color:#5f6368;width:92px;white-space:nowrap;font-size:13px">이메일</td><td style="padding:6px 0;border-bottom:1px solid #e8eaed;font-size:13px">${escapeHtml(input.email)}</td></tr>
    <tr><td style="padding:6px 0;border-bottom:1px solid #e8eaed;color:#5f6368;font-size:13px">이름</td><td style="padding:6px 0;border-bottom:1px solid #e8eaed;font-size:13px">${escapeHtml(displayName)}</td></tr>
    <tr><td style="padding:6px 0;border-bottom:1px solid #e8eaed;color:#5f6368;font-size:13px">요청 시각</td><td style="padding:6px 0;border-bottom:1px solid #e8eaed;font-size:13px">${escapeHtml(when)}</td></tr>
  </table>
  ${codeBoxHtml}
  <div style="background:#fef7e0;border:1px solid #fdd663;border-radius:8px;padding:11px 13px;font-size:12.5px;color:#5f4b1f;margin:12px 0">
    ⚠️ <b>이 코드는 자동으로 요청자에게 가지 않습니다.</b> 아는 사람이 맞는지 확인한 뒤, 카톡 등으로 <b>직접</b> 전달해 주세요.
  </div>
  <div style="background:#f1f3f4;border:1px solid #dadce0;border-radius:8px;padding:11px 13px;font-size:12.5px;color:#3c4043;margin:12px 0">
    위 이메일은 <b>구글이 검증한 주소</b>입니다(미검증 계정은 로그인 단계에서 차단됩니다).
    다만 "실재하는 계정"이라는 뜻일 뿐이니, 초대할 사람이 맞는지는 직접 확인하세요.
  </div>
  <div style="font-size:11.5px;color:#80868b;border-top:1px solid #e8eaed;padding-top:11px;margin-top:14px">
    이 메일은 ${APP_HOST} 의 로그인 화면에서 자동 발송되었습니다.<br>
    초대코드를 바꾸려면 서버 <code>.env</code> 의 <code>SIGNUP_INVITE_CODE</code> 를 수정하세요.<br>
    같은 사람이 반복 로그인해도 이 메일은 시간당 1통만 나갑니다.
  </div>
</div>`

  return { subject, text, html }
}

/** 테스트 메일 본문. 설정 화면의 "테스트 메일 보내기"가 쓴다. 여기도 수신자를 만들지 않는다. */
export function buildMailTestBody(params: { requestedAt: Date; from: string }): AdminMailBody {
  const when = kst(params.requestedAt)
  const text = [
    'TheMeal 알림 메일 설정 테스트입니다.',
    '',
    `발신 표시 : ${params.from}`,
    `보낸 시각 : ${when}`,
    '',
    '이 메일이 보인다면 관리자 알림(가입 요청 통보 등)이 정상적으로 도착합니다.',
    '',
    '※ 이 메일의 발신자가 설정한 주소와 다르다면, Gmail 이 인증 계정으로 바꿔 보낸 것입니다.',
    '  적은 그대로 나가게 하려면 Gmail 의 \'다른 주소에서 메일 보내기\'에 등록·인증해야 합니다.',
    '   이 메일이 오지 않는다면 발신 주소부터 확인하세요.',
  ].join('\n')

  const html = `<div style="font-family:ui-sans-serif,system-ui,-apple-system,'Noto Sans KR',sans-serif;font-size:13.5px;line-height:1.75;color:#202124;max-width:520px">
  <h2 style="margin:0 0 12px;font-size:15px">TheMeal 알림 메일 설정 테스트</h2>
  <table style="border-collapse:collapse;width:100%;margin:10px 0 14px">
    <tr><td style="padding:6px 0;border-bottom:1px solid #e8eaed;color:#5f6368;width:92px;white-space:nowrap;font-size:13px">발신 표시</td><td style="padding:6px 0;border-bottom:1px solid #e8eaed;font-size:13px">${escapeHtml(params.from)}</td></tr>
    <tr><td style="padding:6px 0;border-bottom:1px solid #e8eaed;color:#5f6368;font-size:13px">보낸 시각</td><td style="padding:6px 0;border-bottom:1px solid #e8eaed;font-size:13px">${escapeHtml(when)}</td></tr>
  </table>
  <div style="font-size:12.5px;color:#3c4043">이 메일이 보인다면 관리자 알림(가입 요청 통보 등)이 정상적으로 도착합니다.</div>
  <div style="background:#fef7e0;border:1px solid #fdd663;border-radius:8px;padding:11px 13px;font-size:12.5px;color:#5f4b1f;margin:12px 0">
    ※ 이 메일의 발신자가 설정한 주소와 다르다면 Gmail 이 인증 계정으로 바꿔 보낸 것입니다 —
    적은 그대로 나가게 하려면 Gmail 의 &lsquo;다른 주소에서 메일 보내기&rsquo;에 등록·인증해야 합니다.
  </div>
</div>`

  return { subject: 'TheMeal 알림 메일 테스트', text, html }
}
