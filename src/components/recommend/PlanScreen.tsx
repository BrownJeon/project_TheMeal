'use client'

/**
 * S9b 식단 계획표 `/recommend/plan` — 기간·끼니 → 초안 표 → 셀 손질 → 저장.
 *
 * `setup`(기간·끼니) → `busy`(생성 중 + 취소) → `draft`(표).
 *
 * ── 초안이 나오면 조건 카드는 **한 줄로 접는다** ────────────────────────────
 * 안 접으면 표 머리가 접히는 선(780px) 근처에서 시작해 초안이 3행도 안 보인다.
 * S9(form↔deck)·S8b(pick↔result)와 같은 관용구다.
 *
 * ── 초안은 **저장되지 않은 값**이다 ─────────────────────────────────────────
 * `달력에 저장` 을 눌러야 `MealPlan` 이 된다. 저장은 `POST /api/meals/plans/bulk` **한 번**
 * 이고, 비운 칸은 payload 에서 빠진 채 서버가 "그 구간 × 그 끼니"를 통째로 갈아 끼운다
 * (Leader 판단 ④ — 그래서 `startDate`·`endDate`·`slots` 를 함께 보낸다).
 *
 * 셀을 고칠 때는 `days` **전체를 갈아 끼운다** — "바뀐 칸만" 들고 있으면 되돌리는 경로가
 * 빠진다([[derived-state-not-incremental]]).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, BtnRow, Card, ErrorBlock } from '@/components/common/ui'
import { errorMessage, isAbort } from '@/components/common/api'
import { fmtNum, todayIso } from '@/components/common/format'
import { goBackOr } from '@/components/common/navigation'
import GeneratingBlock from './GeneratingBlock'
import PlanCellSheet from './PlanCellSheet'
import PlanRangeCard, { type PresetValue } from './PlanRangeCard'
import PlanTable from './PlanTable'
import {
  fetchTarget,
  requestPlanDraft,
  savePlansBulk,
  startDeadline,
  TIMEOUT_MESSAGE,
  warmUpModel,
} from './recommendActions'
import {
  PLAN_CLAMP_MESSAGE,
  clampPlanRange,
  eachDate,
  isDateInput,
  orderSlots,
  planAverageCalories,
  planCellOf,
  planRangeLabel,
  presetRange,
  setPlanCell,
  toBulkInput,
  type PlanDay,
  type PlanPreset,
} from './recommendView'
import type { MealSlot, RecommendPlanCellDto } from '@/types/api'

/** 토스트를 읽을 시간을 주고 달력으로 넘어간다. */
const LEAVE_DELAY_MS = 800

type Phase = 'setup' | 'busy' | 'draft'

const DEFAULT_SLOTS: MealSlot[] = ['BREAKFAST', 'LUNCH', 'DINNER']

export default function PlanScreen() {
  const router = useRouter()
  const { message, show } = useToast()

  const initial = useMemo(() => presetRange('this'), [])
  const [phase, setPhase] = useState<Phase>('setup')
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [preset, setPreset] = useState<PresetValue>('this')
  const [slots, setSlots] = useState<Set<MealSlot>>(new Set(DEFAULT_SLOTS))
  const [target, setTarget] = useState<number | null>(null)
  const [days, setDays] = useState<PlanDay[]>([])
  const [editing, setEditing] = useState<{ date: string; slot: MealSlot } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const jobRef = useRef<ReturnType<typeof startDeadline> | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 조건을 고르는 동안 모델을 깨워 둔다 — 콜드 스타트 147초를 사용자 대기시간
  // 밖으로 밀어낸다(`warmUpModel` 주석의 실측). 실패해도 아무 일도 일어나지 않는다.
  useEffect(warmUpModel, [])

  useEffect(
    () => () => {
      jobRef.current?.dispose()
      if (leaveTimer.current) clearTimeout(leaveTimer.current)
    },
    [],
  )

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const t = await fetchTarget(todayIso())
        // 체중이 없어 계산이 불가능하면 **숫자를 지어내지 않는다** — 프로필로 안내한다.
        if (alive) setTarget(t.incomplete ? null : t.target)
      } catch {
        // 목표 줄만 숨긴다 — 계획표 자체는 목표 없이도 만들 수 있다.
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const ordered = useMemo(() => orderSlots(slots), [slots])
  const dates = useMemo(() => eachDate(from, to), [from, to])

  function applyRange(nextFrom: string, nextTo: string, nextPreset: PresetValue) {
    const r = clampPlanRange(nextFrom, nextTo)
    setFrom(r.from)
    setTo(r.to)
    setPreset(nextPreset)
    if (r.clamped) show(PLAN_CLAMP_MESSAGE)
  }

  function onPreset(p: PlanPreset) {
    const r = presetRange(p)
    applyRange(r.from, r.to, p)
  }

  function toggleSlot(slot: MealSlot) {
    setSlots((prev) => {
      const next = new Set(prev)
      if (next.has(slot)) next.delete(slot)
      else next.add(slot)
      return next
    })
  }

  async function generate() {
    if (ordered.length === 0) return
    setPhase('busy')
    setError(null)
    jobRef.current?.dispose()
    const job = startDeadline()
    jobRef.current = job
    const box: { value: string | null } = { value: null }

    try {
      const data = await requestPlanDraft(
        { startDate: from, endDate: to, slots: ordered },
        {
          signal: job.signal,
          onMessage: (m) => {
            box.value = m
          },
        },
      )
      // **서버가 쓴 구간이 진짜다** — 클램프했으면 응답의 날짜로 화면을 맞춘다.
      setFrom(data.startDate)
      setTo(data.endDate)
      setDays(data.days)
      setTarget((prev) => data.targetCalories ?? prev)
      setPhase('draft')
      if (box.value) show(box.value)
      else if (data.clamped) show(PLAN_CLAMP_MESSAGE)
    } catch (e) {
      setPhase('setup')
      if (isAbort(e)) {
        if (job.timedOut()) setError(TIMEOUT_MESSAGE)
        return
      }
      setError(errorMessage(e))
    } finally {
      job.dispose()
    }
  }

  async function save() {
    setSaving(true)
    setError(null)
    const box: { value: string | null } = { value: null }
    try {
      const data = await savePlansBulk(toBulkInput({ from, to }, ordered, days), {
        onMessage: (m) => {
          box.value = m
        },
      })
      show(box.value ?? `계획표 ${data.saved}칸을 달력에 저장했어요`)
      if (leaveTimer.current) clearTimeout(leaveTimer.current)
      leaveTimer.current = setTimeout(() => router.push('/calendar'), LEAVE_DELAY_MS)
    } catch (e) {
      // **초안은 화면에 그대로 남긴다** — 여기서 날리면 30초짜리 생성을 다시 돌아야 한다.
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  function applyCell(next: RecommendPlanCellDto) {
    if (!editing) return
    setDays((prev) => setPlanCell(prev, editing.date, editing.slot, next))
    setEditing(null)
  }

  function clearCell() {
    if (!editing) return
    setDays((prev) => setPlanCell(prev, editing.date, editing.slot, null))
    setEditing(null)
  }

  const avg = planAverageCalories(days)

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface px-1.5">
        <button
          type="button"
          onClick={() => goBackOr(router, '/recommend')}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">식단 계획표</h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        {error ? (
          <div className="pt-2">
            <ErrorBlock message={error} />
          </div>
        ) : null}

        {phase === 'setup' ? (
          <>
            <PlanRangeCard
              from={from}
              to={to}
              slots={slots}
              preset={preset}
              target={target}
              onPreset={onPreset}
              onFrom={(v) => {
                if (isDateInput(v)) applyRange(v, to, 'custom')
              }}
              onTo={(v) => {
                if (isDateInput(v)) applyRange(from, v, 'custom')
              }}
              onToggleSlot={toggleSlot}
            />
            <Btn
              onClick={() => void generate()}
              disabled={ordered.length === 0}
              className="mt-4 w-full text-[16px]"
              style={{ height: 54 }}
            >
              계획표 만들기
            </Btn>
            <p className="mt-2.5 text-center text-xs leading-relaxed text-ink3 break-keep">
              기간과 끼니를 정하면 AI가 그 칸을 한 번에 채웁니다. 만든 뒤에도 칸마다 바꿀 수 있어요.
            </p>
          </>
        ) : null}

        {phase === 'busy' ? (
          <GeneratingBlock
            label="기간에 맞는 식단을 짜는 중이에요"
            onCancel={() => jobRef.current?.cancel()}
          />
        ) : null}

        {phase === 'draft' ? (
          <>
            <div className="mb-1 mt-3 flex min-w-0 items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] text-ink2">
                {planRangeLabel(from, to, ordered)}
              </span>
              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="relative -my-1 flex-none px-1 py-1 text-[13px] font-medium text-accent before:absolute before:-inset-x-2 before:-inset-y-[9px] before:content-['']"
              >
                조건 변경
              </button>
            </div>

            <Card flat>
              <div className="flex min-w-0 items-baseline justify-between gap-2 text-[13px]">
                <span className="min-w-0 truncate text-ink2">
                  하루 평균{' '}
                  <b className="text-ink tabular-nums">{avg === null ? '—' : fmtNum(avg)}</b> kcal
                </span>
                <span className="min-w-0 flex-none truncate text-ink3">
                  목표{' '}
                  <b className="text-ink2 tabular-nums">{target === null ? '—' : fmtNum(target)}</b>{' '}
                  kcal
                </span>
              </div>
            </Card>

            <PlanTable
              dates={dates}
              slots={ordered}
              days={days}
              today={todayIso()}
              onCell={(date, slot) => setEditing({ date, slot })}
            />

            <p className="mt-2.5 text-xs leading-relaxed text-ink3 break-keep">
              셀을 누르면 레시피 교체 · 비우기. 비운 칸은 달력에서도 지워집니다.
            </p>

            <BtnRow>
              <Btn onClick={() => void save()} disabled={saving}>
                {saving ? '저장하는 중…' : '달력에 저장'}
              </Btn>
              <Btn variant="ghost" onClick={() => void generate()} disabled={saving}>
                다시 생성
              </Btn>
            </BtnRow>
          </>
        ) : null}
      </div>

      {editing ? (
        <PlanCellSheet
          date={editing.date}
          slot={editing.slot}
          cell={planCellOf(days, editing.date, editing.slot)}
          onApply={applyCell}
          onClear={clearCell}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <Toast message={message} />
    </>
  )
}
