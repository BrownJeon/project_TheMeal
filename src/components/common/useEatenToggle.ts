'use client'

/**
 * 줄의 **먹음 토글** — 홈과 달력이 함께 쓴다.
 *
 * ── 왜 훅으로 뺐나 ──────────────────────────────────────────────────────────
 * 두 화면이 같은 동작을 각자 구현하고 있었고 **그중 하나가 되돌릴 수 없는 삭제**였다.
 * `mealActions.ts` 머리말이 경고한 그대로다 — *"두 화면이 각자 부르면 한쪽만 고쳤을 때
 * 조용히 어긋난다."*
 *
 * ── 🔴 고친 결함 (2026-09-13 사용자 보고) ───────────────────────────────────
 * *"달력의 식단기록을 사진으로 추가한 후에 체크를 해제하면 식단내역이 사라진다"*
 *
 * 재현했다: `PATCH /api/meals/:id {eaten:false}` → **DB 행 삭제**, 그날 기록 0건.
 * 설계상 의도된 동작이긴 하다(§7-5 *"끄면 계획만 남는다"*) — 계획에서 나온 줄은 계획이
 * 남으니 되돌릴 수 있다. 그런데 **사진·직접입력처럼 계획이 없는 기록은 돌아갈 곳이 없어
 * 그대로 사라진다.** 사진 한 장, AI 가 읽은 항목, 사용자가 고친 영양값이 한 번의 탭으로
 * 날아가고 되돌릴 방법이 없다.
 *
 * **같은 삭제가 다른 자리에서는 이미 막혀 있었다** — 수정 시트의 `삭제` 는 `ConfirmButton`
 * 으로 두 번 묻는다(*"삭제는 한 번 더 눌러야 실행됩니다"*). 즉 규칙이 없던 게 아니라
 * **체크박스만 규칙 밖에 있었다**: 설계안 §7-5·§11 *"되돌릴 수 없는 동작은 두 번 묻는다"*.
 *
 * 그래서 **되돌릴 수 없는 토글만** 한 단계를 더 둔다:
 *   - 계획이 있는 줄 → 지금처럼 **즉시** 토글(계획이 남아 되돌릴 수 있다)
 *   - 계획이 없는 줄을 끌 때 → 첫 탭은 **경고만**, 4초 안에 다시 눌러야 실행
 *
 * 첫 탭에서 아무것도 보내지 않으므로 **체크 표시가 그대로 남는다**(서버 값으로 그린다) —
 * "눌렀는데 안 꺼졌네"가 곧 경고로 읽힌다.
 *
 * ── ⚠️ 지금 이 가드는 **화면에서 도달하지 않는다** (2026-09-14) ──────────────
 * 사용자 지적이 한 걸음 더 나갔다 — *"삭제 용도라면 체크박스가 아니라 우측 `✕` 여야 한다."*
 * 맞는 말이다. 확인을 덧대도 **모양과 결과의 불일치는 남는다.** 그래서 달력·홈 모두
 * 계획이 없는 줄에는 **체크박스를 아예 그리지 않는다**(달력은 `✕`, 홈은 읽기 전용 `✓`).
 *
 * **그래도 가드를 지우지 않는다.** 지우면 앞으로 누군가 계획 없는 줄을 이 훅에 넘기는
 * 순간 되돌릴 수 없는 삭제가 **말없이** 일어난다. 되돌릴 수 없는 동작에 겹겹의 방어는
 * 싸다 — 남겨 두고 `__tests__/useEatenToggle.test.ts` 가 계속 고정한다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { setRowEaten } from './mealActions'
import { errorMessage } from './api'
import type { DaySummaryDto } from '@/types/api'
import type { SlotRow } from './dayRows'

/** `ConfirmButton.ARM_MS` 와 같은 값 — 두 확인 수단이 다른 속도로 풀리면 혼란스럽다. */
const ARM_MS = 4000

/** 이 토글이 **기록을 지우는가**. 계획이 없으면 끄기는 곧 삭제다. */
export const isDestructiveToggle = (row: SlotRow): boolean => row.eaten && !row.plan

/**
 * 이 탭에 **무엇을 할지**. 훅에서 떼어낸 이유는 하나다 — 이 판단이 틀리면 사용자가 데이터를
 * 잃는데, React 상태 안에 있으면 테스트로 고정할 수 없다(이 코드베이스의 테스트는 전부
 * 순수 함수다). `__tests__/useEatenToggle.test.ts` 가 네 경우를 고정한다.
 */
export type ToggleDecision =
  /** 아직 보내지 않는다. 경고만 하고 다음 탭을 기다린다. */
  | { kind: 'arm'; message: string }
  /** 실행한다. */
  | { kind: 'run' }

export function decideToggle(row: SlotRow, armedKey: string | null): ToggleDecision {
  if (!isDestructiveToggle(row)) return { kind: 'run' }
  if (armedKey === row.key) return { kind: 'run' }
  return {
    kind: 'arm',
    // 무엇이 사라지는지 말한다 — "해제"가 아니라 **삭제**라는 것을 알아야 판단할 수 있다.
    message: `'${row.name}' 은 계획이 없어 끄면 기록이 지워집니다 — 지우려면 한 번 더 누르세요`,
  }
}

export function useEatenToggle({
  onDay,
  onReload,
  show,
}: {
  /** 변경 응답에 실려 온 그날 요약 — 화면은 이걸 그대로 그린다. */
  onDay: (day: DaySummaryDto) => void
  /** 요약을 못 받았을 때(삭제 등) 다시 불러오는 경로. */
  onReload: () => Promise<void> | void
  show: (message: string) => void
}) {
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [armedKey, setArmedKey] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const disarm = useCallback(() => {
    setArmedKey(null)
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const toggle = useCallback(
    async (row: SlotRow) => {
      // 되돌릴 수 없는 끄기는 **두 번 묻는다**. 첫 탭에서는 서버를 부르지 않는다.
      const decision = decideToggle(row, armedKey)
      if (decision.kind === 'arm') {
        setArmedKey(row.key)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setArmedKey(null), ARM_MS)
        show(decision.message)
        return
      }
      disarm()

      setPendingKey(row.key)
      try {
        const next = await setRowEaten(row, !row.eaten)
        if (next) onDay(next)
        else await onReload()
        show(
          row.eaten
            ? row.plan
              ? `'${row.name}' 기록을 해제했어요 · 계획만 남습니다`
              : `'${row.name}' 기록을 지웠습니다`
            : `'${row.name}' 먹은 것으로 기록했어요`,
        )
      } catch (e) {
        show(errorMessage(e))
      } finally {
        setPendingKey(null)
      }
    },
    [armedKey, disarm, onDay, onReload, show],
  )

  return { toggle, pendingKey, armedKey, disarm }
}
