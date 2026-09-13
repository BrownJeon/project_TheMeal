'use client'

/**
 * 프로필 > **알림 메일** (task-008).
 *
 * 가입 요청 통보·서버 알림이 **어디서 나가고 어디로 받는지**를 여기서 정한다.
 * 값을 비우면 서버 `.env`(`SMTP_FROM`·`OWNER_EMAIL`)로 떨어진다 — 그래서 지금 무엇이
 * 쓰이고 있는지(설정값인지 서버 기본값인지)를 항상 함께 보여준다.
 *
 * ## ⚠️ Gmail 제약을 숨기지 않는다
 *
 * 발신 주소가 `SMTP_USER` 와 다르면 구글은 **거절하지 않고 조용히 바꿔서 보낸다**(실측).
 * 그래서 성공 토스트만으로는 확인이 안 되고, 받은 메일의 발신자를 직접 봐야 한다.
 * 이 제약은 **화면으로 못 넘는다** — 별칭을 등록했는지 서버가 알 수 없어서 저장 자체는
 * 막지 않는다. 대신 다를 때 경고를 띄우고, **테스트 메일로 즉시 확인**하게 한다.
 * 숨기면 나중에 "메일이 안 온다"의 원인을 찾을 수 없다.
 *
 * ## 테스트는 저장된 값으로만
 *
 * 입력만 바꾼 채로는 테스트할 수 없다(버튼이 잠긴다). 테스트 발송이 화면의 임시 값을
 * 받으면 수신자를 요청으로 정하는 경로가 생기고, 그러면 "실제 발송과 같은 경로"라는
 * 테스트의 전제도 깨진다.
 */
import { useEffect, useState } from 'react'

import { errorMessage } from '@/components/common/api'
import { Badge, Btn, Card, Field, Section, SectionHeader } from '@/components/common/ui'
import type { MailSettingsDto, MailValueSource } from '@/types/api'
import { fetchMailSettings, saveMailSettings, sendMailTest } from './mailSettingsActions'

const SOURCE_LABEL: Record<MailValueSource, string> = {
  setting: '설정값',
  env: '서버 기본값',
  none: '없음',
}

const inputClass =
  'h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-[14px] outline-none focus:border-accent'

/** `"이름" <addr>` 에서 주소만. 화면이 Gmail 제약을 비교할 때만 쓰는 표시용 추출이다. */
function addressOf(raw: string | null): string | null {
  if (!raw) return null
  const m = /<([^<>]+)>\s*$/.exec(raw.trim())
  const addr = (m ? m[1] : raw).trim()
  return addr.includes('@') ? addr : null
}

export default function MailSettingsCard({ onToast }: { onToast: (msg: string) => void }) {
  const [settings, setSettings] = useState<MailSettingsDto | null>(null)
  const [from, setFrom] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null)

  function apply(next: MailSettingsDto) {
    setSettings(next)
    setFrom(next.from ?? '')
    setAdminEmail(next.adminEmail ?? '')
  }

  // 언마운트 후 setState 가 날아가지 않게 취소 플래그를 둔다(InstagramCookieCard 와 같은 이유).
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const next = await fetchMailSettings()
        if (!cancelled) apply(next)
      } catch (e) {
        // 이 카드가 실패해도 프로필의 나머지는 멀쩡해야 한다.
        if (!cancelled) setError(errorMessage(e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const dirty =
    settings !== null && (from.trim() !== (settings.from ?? '') || adminEmail.trim() !== (settings.adminEmail ?? ''))

  async function onSave() {
    setBusy(true)
    setError(null)
    setTestNote(null)
    try {
      // 빈 문자열은 서버에서 "설정 삭제"(= .env 폴백)로 해석된다.
      const next = await saveMailSettings({ from: from.trim(), adminEmail: adminEmail.trim() })
      apply(next)
      onToast('메일 설정을 저장했습니다')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function onTest() {
    setBusy(true)
    setError(null)
    setTestNote(null)
    try {
      const res = await sendMailTest()
      apply(res.settings)
      setTestNote(
        res.ok
          ? { ok: true, text: `${res.sentTo ?? '관리자 주소'} 로 보냈습니다. 받은편지함을 확인해 주세요.` }
          : {
              ok: false,
              text: `보내지 못했습니다 — ${res.reason ?? '알 수 없는 오류'}. 발신 주소(${res.sentFrom ?? '미설정'})와 SMTP 계정 설정을 확인해 주세요.`,
            },
      )
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (settings === null) {
    return (
      <Section>
        <SectionHeader title="알림 메일" />
        <Card flat>
          <div className="text-[13px] text-ink3">
            {error ?? '불러오는 중…'}
          </div>
        </Card>
      </Section>
    )
  }

  const fromAddr = addressOf(from.trim() || settings.effectiveFrom)
  const gmailMismatch =
    settings.smtpUser !== null && fromAddr !== null && fromAddr.toLowerCase() !== settings.smtpUser.toLowerCase()

  return (
    <Section>
      <SectionHeader
        title="알림 메일"
        right={
          <span className="flex flex-none items-center gap-1">
            <Badge tone={settings.enabled ? (settings.effectiveAdminEmail ? 'good' : 'warn') : 'bad'}>
              {settings.enabled ? (settings.effectiveAdminEmail ? '사용 중' : '수신 주소 없음') : 'SMTP 미설정'}
            </Badge>
          </span>
        }
      />
      <Card flat>
        <div className="text-[13px] leading-relaxed text-ink2">
          가입 요청 통보·서버 알림이 나가는 주소입니다. <b>비우면 서버 기본값</b>(<code>.env</code> 의
          {' '}<code>SMTP_FROM</code>·<code>OWNER_EMAIL</code>)을 씁니다.
        </div>

        <div className="mt-3">
          <Field label="발신 표시 주소" htmlFor="mail-from">
            <input
              id="mail-from"
              type="text"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              placeholder="TheMeal <me@gmail.com>"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="mt-1 text-[11.5px] text-ink3">
            지금 쓰이는 값: {settings.effectiveFrom ?? '없음'} · {SOURCE_LABEL[settings.fromSource]}
          </div>
        </div>

        <div className="mt-3">
          <Field label="수신 관리자 주소" htmlFor="mail-admin">
            <input
              id="mail-admin"
              type="email"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              placeholder="admin@gmail.com"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="mt-1 text-[11.5px] text-ink3">
            지금 쓰이는 값: {settings.effectiveAdminEmail ?? '없음'} · {SOURCE_LABEL[settings.adminSource]}
          </div>
        </div>

        {/* Gmail 제약 — 서버가 막을 수 없는 조건이라 화면이 반드시 말해 준다 */}
        <div
          className={`mt-3 max-w-full rounded-lg px-3 py-2 text-[12px] leading-relaxed [overflow-wrap:anywhere] ${
            gmailMismatch ? 'bg-warn-soft text-warn' : 'bg-surface2 text-ink2'
          }`}
        >
          {settings.smtpUser === null ? (
            <>
              서버에 SMTP 계정이 설정돼 있지 않습니다. <code>.env</code> 의 <code>SMTP_*</code> 를 채우고
              재시작해야 메일이 나갑니다.
            </>
          ) : gmailMismatch ? (
            <>
              ⚠️ 발신 주소가 SMTP 계정(<b>{settings.smtpUser}</b>)과 다릅니다. Gmail 은 이걸
              <b>거절하지 않고 조용히 인증 계정으로 바꿔서</b> 보냅니다 — 발송은 성공했다고 뜨는데
              받는 쪽에는 다른 주소가 찍힙니다. 테스트 메일을 보낸 뒤 <b>받은 메일의 발신자</b>를
              직접 확인해 주세요. 적은 그대로 나가게 하려면 Gmail 의 &lsquo;다른 주소에서 메일
              보내기&rsquo;에 그 주소를 등록·인증해야 합니다.
            </>
          ) : (
            <>
              발신 주소는 SMTP 계정(<b>{settings.smtpUser}</b>)과 같습니다. 다른 주소로 바꾸면 Gmail 이
              조용히 이 계정으로 되돌려 보내므로, 도메인 메일로 옮길 때는 <code>SMTP_USER</code> 도 함께
              바꾸거나 Gmail 에 그 주소를 별칭으로 등록·인증해야 합니다.
            </>
          )}
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-2 max-w-full rounded-lg bg-bad-soft px-3 py-2 text-[12px] leading-relaxed text-bad [overflow-wrap:anywhere]"
          >
            {error}
          </div>
        ) : null}

        {testNote ? (
          <div
            className={`mt-2 max-w-full rounded-lg px-3 py-2 text-[12px] leading-relaxed [overflow-wrap:anywhere] ${
              testNote.ok ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'
            }`}
          >
            {testNote.text}
          </div>
        ) : null}

        {/* 확정 → 보조 순서(§11) */}
        <div className="mt-3 flex gap-2 [&>*]:min-w-0 [&>*]:flex-1">
          <Btn disabled={busy || !dirty} onClick={() => void onSave()}>
            {busy ? '처리 중…' : '저장'}
          </Btn>
          <Btn variant="ghost" disabled={busy || dirty || !settings.enabled} onClick={() => void onTest()}>
            테스트 메일 보내기
          </Btn>
        </div>

        <div className="mt-2 text-[11px] leading-relaxed text-ink3">
          테스트 메일은 <b>저장된 값</b>으로만 보냅니다 — 바꾼 값이 있으면 먼저 저장하세요. 메일은 항상
          위 <b>수신 관리자 주소</b>로만 가며, 가입을 시도한 사람에게는 가지 않습니다.
        </div>
      </Card>
    </Section>
  )
}
