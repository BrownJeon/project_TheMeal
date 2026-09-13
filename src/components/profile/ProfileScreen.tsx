'use client'

/**
 * 프로필 — 데모 S13 / 설계안 §7-7.
 *
 * 두 가지가 이 화면의 핵심이다.
 *  ① **즉시 다시 계산**: 체중·키·나이·활동량·목표를 바꾸면 권장 칼로리와 계산 근거가
 *     그 자리에서 다시 보인다(미리보기 — `targetFormula.ts`).
 *  ② **저장은 명시적**: 변경이 있어야 버튼이 켜지고, 저장해야 그날 목표와 홈에 반영된다.
 *     권장 칼로리는 그날 기록 전체의 기준이라, 실수로 건드린 채 화면을 떠나면 기준이 틀어진다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import AppBar from '@/components/shell/AppBar'
import TargetCard from './TargetCard'
import WeightSpark from './WeightSpark'
import ProfileAvatar from './ProfileAvatar'
import InstagramCookieCard from './InstagramCookieCard'
import MailSettingsCard from './MailSettingsCard'
import UnitInput from '@/components/common/UnitInput'
import Segmented from '@/components/common/Segmented'
import ConfirmButton from '@/components/common/ConfirmButton'
import Toast, { useToast } from '@/components/common/Toast'
import { apiGet, apiPost, apiPut, errorMessage } from '@/components/common/api'
import {
  BIRTH_DATE_MAX,
  BIRTH_DATE_MIN,
  ageFromBirthDate,
  fmtNum,
  normalizeBirthDate,
  todayIso,
} from '@/components/common/format'
import {
  Btn,
  Card,
  ErrorBlock,
  Field,
  LoadingBlock,
  Section,
  SectionHeader,
} from '@/components/common/ui'
import {
  ACTIVITY_LEVELS,
  ALL_ACTIVITY_LEVELS,
  GOAL_LABEL,
  previewTarget,
  type TargetPreview,
} from './targetFormula'
import type { BodyLogDto, Goal, ProfileDto, Sex, TargetDto } from '@/types/api'

const toOptions = (levels: readonly { level: number; label: string }[]) =>
  levels.map((a) => ({ value: a.level, label: a.label }))
const GOAL_OPTIONS: { value: Goal; label: string }[] = (['LOSE', 'KEEP', 'GAIN'] as const).map((g) => ({
  value: g,
  label: GOAL_LABEL[g],
}))

interface FormState {
  heightCm: string
  weightKg: string
  /**
   * **생년월일**(`YYYY-MM-DD`). 미입력은 `''`(피드백 3-1).
   *
   * 예전에는 나이를 숫자로 받아 `birthDateFromAge` 로 1월 1일에 뭉개 저장했다. 그러면
   * ① 실제 생일이 저장돼 있어도 되읽어 되보내는 순간 1월 1일로 덮이고
   * ② 해가 바뀌면 사용자가 직접 안 고치는 한 나이가 조용히 틀린다 — 나이는 BMR 에 직접
   *    들어가므로 그날 목표 칼로리가 통째로 어긋난다.
   */
  birthDate: string
  /** 미입력을 `''` 로 구분한다 — `Sex` 만 쓰면 서버의 `null` 을 화면이 '남'으로 보여주고,
   *  저장할 때 그 값을 그대로 되보내 **고른 적 없는 성별이 확정된다**(REV-002 HIGH-1). */
  sex: Sex | ''
  activityLevel: number
  goal: Goal
}

const num = (v: string): number | null => {
  const t = v.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? n : null
}

function formFrom(p: ProfileDto): FormState {
  return {
    heightCm: p.heightCm === null ? '' : String(p.heightCm),
    weightKg: p.latestWeightKg === null ? '' : String(p.latestWeightKg),
    birthDate: p.birthDate ?? '',
    sex: p.sex ?? '',
    activityLevel: p.activityLevel,
    goal: p.goal,
  }
}

const sameForm = (a: FormState, b: FormState) =>
  a.heightCm === b.heightCm &&
  a.weightKg === b.weightKg &&
  a.birthDate === b.birthDate &&
  a.sex === b.sex &&
  a.activityLevel === b.activityLevel &&
  a.goal === b.goal

export default function ProfileScreen() {
  // `role` 은 알림 메일 카드 노출 판정에 쓴다 — 서버도 OWNER 만 허용하므로(403),
  // 회원에게 보여 주면 눌러도 오류만 나는 카드가 된다.
  const [user, setUser] = useState<{ name: string | null; email: string; role: string } | null>(null)
  const [profile, setProfile] = useState<ProfileDto | null>(null)
  const [serverTarget, setServerTarget] = useState<TargetDto | null>(null)
  const [bodyLogs, setBodyLogs] = useState<BodyLogDto[]>([])
  const [form, setForm] = useState<FormState | null>(null)
  const [baseline, setBaseline] = useState<FormState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { message, show } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const today = todayIso()
      const [me, p, t, logs] = await Promise.all([
        apiGet<{ user: { name: string | null; email: string; role: string } }>('/api/auth/me'),
        apiGet<ProfileDto>('/api/profile'),
        apiGet<TargetDto>(`/api/profile/target?date=${today}`),
        apiGet<BodyLogDto[]>('/api/profile/body-logs'),
      ])
      setUser(me.user)
      setProfile(p)
      setServerTarget(t)
      setBodyLogs(logs)
      const f = formFrom(p)
      setForm(f)
      setBaseline(f)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const dirty = useMemo(
    () => (form && baseline ? !sameForm(form, baseline) : false),
    [form, baseline],
  )

  // 화면은 네 단계만 내놓지만(§7-7·데모), 서버 계약은 1~5 다. 저장된 값이 5 면
  // 아무 칩도 안 눌린 것처럼 보이므로 그때만 다섯 번째를 드러낸다.
  const activityOptions = useMemo(
    () => toOptions(form && form.activityLevel > ACTIVITY_LEVELS.length ? ALL_ACTIVITY_LEVELS : ACTIVITY_LEVELS),
    [form],
  )

  /**
   * 생년월일 → 만 나이. **KST 오늘** 기준이다(`ageFromBirthDate` 기본값) — 기기 시각으로
   * 재면 생일 당일에 한 살이 어긋나고 그날 권장 칼로리가 통째로 달라진다.
   * 범위(1970~2020) 밖이거나 형식이 틀리면 `null` = 아직 나이를 모르는 상태다.
   */
  const age = useMemo(
    () => (form ? ageFromBirthDate(normalizeBirthDate(form.birthDate)) : null),
    [form],
  )

  const preview: TargetPreview | null = useMemo(() => {
    if (!form) return null
    return previewTarget({
      weightKg: num(form.weightKg),
      heightCm: num(form.heightCm),
      age,
      sex: form.sex === '' ? null : form.sex,
      activityLevel: form.activityLevel,
      goal: form.goal,
      calorieOverride: profile?.calorieOverride ?? null,
    })
  }, [form, profile, age])

  /** 저장 전에는 **서버가 준 값**이 진실이다 — 미리보기는 바뀐 값이 있을 때만 대신 보여준다. */
  const shown: TargetPreview | null = useMemo(() => {
    if (!preview) return null
    if (dirty || !serverTarget) return preview
    return {
      bmr: serverTarget.bmr,
      activityFactor: serverTarget.activityFactor,
      goalAdjust: serverTarget.goalAdjust,
      target: serverTarget.target,
      incomplete: serverTarget.incomplete,
      overridden: serverTarget.overridden,
      clampedToMinimum: false,
    }
  }, [preview, dirty, serverTarget])

  function patch(next: Partial<FormState>) {
    setForm((f) => (f ? { ...f, ...next } : f))
  }

  async function onSave() {
    if (!form || !baseline) return
    // `<input type="date" min max>` 는 **키보드로 친 값을 막지 못한다**(브라우저마다 다르다).
    // 저장 전에 한 번 더 본다 — 서버도 `parseBirthDate` 로 다시 검증한다.
    if (form.birthDate !== '' && normalizeBirthDate(form.birthDate) === null) {
      show(`생년월일은 ${BIRTH_DATE_MIN} ~ ${BIRTH_DATE_MAX} 사이여야 합니다`)
      return
    }
    setSaving(true)
    try {
      // 응답은 `{ profile, target }` 이지만 체중 추이도 함께 새로 받아야 하므로 전량 재조회한다.
      await apiPut<{ profile: ProfileDto; target: TargetDto }>('/api/profile', {
        heightCm: num(form.heightCm),
        // 성별도 나이와 같은 이유로 **바뀌었을 때만** 보낸다. 한 번도 고르지 않은 사용자가
        // 체중만 기록하려고 저장을 눌러도 `sex:'MALE'` 이 실려 가면 BMR 이 166kcal,
        // 목표가 130~230kcal 어긋난 채 링·달력 점 색까지 왜곡된다(REV-002 HIGH-1).
        ...(form.sex === baseline.sex ? {} : { sex: form.sex === '' ? null : form.sex }),
        // 생년월일을 건드리지 않았으면 보내지 않는다(성별과 같은 이유). 이제 **고른 날짜
        // 그대로** 간다 — 나이로 환산해 되보내며 1월 1일로 뭉개던 경로가 없어졌다.
        ...(form.birthDate === baseline.birthDate
          ? {}
          : { birthDate: normalizeBirthDate(form.birthDate) }),
        activityLevel: form.activityLevel,
        goal: form.goal,
        weightKg: num(form.weightKg),
      })
      await load()
      show(
        `저장했습니다${form.weightKg ? ` · 체중 ${form.weightKg}kg 오늘 기록` : ''}`,
      )
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function onLogout() {
    try {
      await apiPost('/api/auth/logout')
    } catch {
      // 이미 끊긴 세션이어도 로그인 화면으로 보낸다.
    }
    window.location.href = '/login'
  }

  const weightDelta = useMemo(() => {
    if (bodyLogs.length < 2) return null
    const first = bodyLogs[0].weightKg
    const last = bodyLogs[bodyLogs.length - 1].weightKg
    const d = Math.round((last - first) * 10) / 10
    return `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} kg`
  }, [bodyLogs])

  return (
    <>
      <AppBar title="프로필" />
      <div className="min-w-0 px-4 pb-8">
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : form && shown ? (
          <>
            <div className="mt-1.5 flex min-w-0 items-center gap-3">
              <ProfileAvatar
                fallbackText={(user?.name ?? user?.email ?? '나').trim().slice(0, 1)}
                hasAvatar={profile?.hasAvatar ?? false}
                onToast={show}
              />
              <div className="min-w-0">
                <div className="truncate text-base font-semibold">{user?.name ?? '사용자'}</div>
                <div className="truncate text-xs text-ink3">{user?.email} · Google</div>
              </div>
            </div>

            <div className="mt-3.5">
              <TargetCard value={shown} dirty={dirty} />
            </div>

            <div className="mt-3 flex min-w-0 gap-2">
              <Field label="키" htmlFor="pf-h" className="flex-1">
                <UnitInput
                  id="pf-h"
                  unit="cm"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.heightCm}
                  onChange={(e) => patch({ heightCm: e.target.value })}
                />
              </Field>
              <Field label="체중 (오늘)" htmlFor="pf-w" className="flex-1">
                <UnitInput
                  id="pf-w"
                  unit="kg"
                  type="number"
                  inputMode="decimal"
                  step={0.1}
                  min={0}
                  value={form.weightKg}
                  onChange={(e) => patch({ weightKg: e.target.value })}
                />
              </Field>
            </div>

            <div className="mt-3 flex min-w-0 gap-2">
              <Field label="성별" htmlFor="pf-sex" className="flex-1">
                <select
                  id="pf-sex"
                  value={form.sex}
                  onChange={(e) => patch({ sex: e.target.value as Sex | '' })}
                  className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
                >
                  <option value="">미입력</option>
                  <option value="MALE">남</option>
                  <option value="FEMALE">여</option>
                </select>
              </Field>
              {/* 생년월일 — 한 번만 넣으면 나이가 매년 저절로 맞는다(피드백 3-1).
                  `type="date"` 는 안드로이드 크롬에서 네이티브 달력 피커를 띄우고 `min`·`max`
                  로 1970~2020 범위를 안내한다. 다만 **키보드 입력은 못 막으므로** 저장 전에
                  `normalizeBirthDate` 로 한 번 더 본다. */}
              {/* 날짜 입력은 `yyyy-mm-dd`+달력 아이콘이라 min-content 가 넓다 — 360px 에서
                  반반으로 나누면 눌린다. 성별보다 넓게 잡는다([[mobile-viewport-checklist]]). */}
              <Field label="생년월일" htmlFor="pf-birth" className="flex-[1.4]">
                <input
                  id="pf-birth"
                  type="date"
                  min={BIRTH_DATE_MIN}
                  max={BIRTH_DATE_MAX}
                  value={form.birthDate}
                  onChange={(e) => patch({ birthDate: e.target.value })}
                  className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3 tabular-nums outline-none focus:border-accent"
                />
              </Field>
            </div>

            <div className="mt-1 text-[11.5px] text-ink3">
              {age === null
                ? `생년월일을 고르면 나이가 자동으로 계산됩니다 (${BIRTH_DATE_MIN.slice(0, 4)}~${BIRTH_DATE_MAX.slice(0, 4)})`
                : `만 ${age}세 — 나이는 생년월일에서 자동 계산됩니다(오늘 기준)`}
            </div>

            <div className="mt-3">
              <Field label="활동량">
                <Segmented
                  options={activityOptions}
                  value={form.activityLevel}
                  onChange={(v) => patch({ activityLevel: v })}
                  ariaLabel="활동량"
                />
              </Field>
            </div>

            <div className="mt-3">
              <Field label="목표">
                <Segmented
                  options={GOAL_OPTIONS}
                  value={form.goal}
                  onChange={(v) => patch({ goal: v })}
                  ariaLabel="목표"
                />
              </Field>
            </div>

            {/* 저장 버튼은 화면을 따라다닌다 — 목표·활동량을 고른 뒤 아래로 밀려 안 보이면
                저장하지 않은 채 화면을 떠나게 된다. 배경은 토큰 그라데이션으로 본문을 가린다. */}
            <div
              className="sticky bottom-0 mt-2 pb-2 pt-4"
              style={{ background: 'linear-gradient(transparent, var(--ground) 28%)' }}
            >
              <Btn className="w-full" onClick={onSave} disabled={!dirty || saving}>
                저장
              </Btn>
              <div className="mt-2 text-center text-[11px] leading-relaxed text-ink3">
                자동 저장이 아닙니다 — 저장해야 오늘 목표와 홈 화면에 반영됩니다. 체중은 오늘
                날짜 기록으로 함께 저장됩니다.
              </div>
            </div>

            <Section>
              <SectionHeader
                title="체중 추이"
                right={
                  <span className="flex-none text-xs text-ink3">
                    {bodyLogs.length > 0 ? `기록 ${fmtNum(bodyLogs.length)}건` : '기록 없음'}
                    {weightDelta ? ` · ${weightDelta}` : ''}
                  </span>
                }
              />
              <Card>
                <WeightSpark logs={bodyLogs.slice(-30)} />
              </Card>
            </Section>

            <InstagramCookieCard onToast={show} />

            {user?.role === 'OWNER' ? <MailSettingsCard onToast={show} /> : null}

            <div className="my-3.5 h-px bg-line" />
            {/* 로그아웃도 두 번 묻는다(피드백 3-2). 되돌릴 수 없는 동작은 아니지만, 다시
                들어오려면 Google 로그인을 처음부터 거쳐야 한다 — 앱에서는 Custom Tabs 왕복까지
                필요해 실수로 누르면 대가가 크다(설계안 §5-2 · §11). */}
            <ConfirmButton
              label="로그아웃"
              confirmLabel="정말 로그아웃할까요?"
              disabled={saving}
              onArm={() => show('한 번 더 누르면 로그아웃됩니다')}
              onConfirm={() => void onLogout()}
              className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold disabled:opacity-40"
            />
          </>
        ) : null}
      </div>
      <Toast message={message} />
    </>
  )
}
