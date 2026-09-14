'use client'

/**
 * 일 상세 — 끼니별 **계획 vs 기록** 두 줄 (데모 S10).
 *
 * **한 줄에 두 동작이 있으면 작은 쪽을 먼저 가로챈다**: 체크박스 = 먹음 토글,
 * 나머지 = 수정 시트. 이벤트를 줄 단위로만 받으면 체크하려다 수정 화면이 열린다
 * (데모 v18 에서 실제로 그랬다). 그래서 `Check` 가 클릭을 직접 받고 전파를 멈추며,
 * 보이는 크기(24px)는 두고 히트영역만 44px 로 넓힌다.
 *
 * ── 🔴 어포던스를 결과에 맞춘다 (2026-09-14 사용자 요청) ────────────────────
 * 원래는 **모든 기록 줄에 체크박스**가 있었는데, 그 의미가 줄마다 달랐다:
 *
 * | 줄 | 체크 해제의 뜻 | 되돌릴 수 있나 |
 * |---|---|---|
 * | 계획에서 나온 줄 | 먹음 취소 — **계획이 남는다** | ✅ 다시 체크하면 끝 |
 * | 계획 없는 기록(사진·직접입력) | **기록 삭제** | ❌ 사진·항목·영양값이 사라진다 |
 *
 * 체크박스는 **되돌릴 수 있는 토글**을 약속하는 모양이다. 아래쪽 줄에서 그 약속은
 * 거짓이었고 실제로 사용자가 사진 기록을 잃었다. 확인을 한 단계 덧대는 것만으로는
 * **모양과 결과의 불일치가 남는다** — 그래서 모양 자체를 바꾼다:
 *
 *   계획 있는 줄   → 체크박스(좌) 그대로. 토글이 맞다.
 *   계획 없는 기록 → 체크박스 **없음**. 지우려면 **우측 `✕`**(두 번 눌러야 실행).
 *
 * 계획이 없는 기록은 **존재 자체가 "먹었다"** 라서 켜고 끌 것이 애초에 없다.
 *
 * `✕` 는 클릭 영역 **바깥의 형제**다. 줄 전체를 버튼으로 감싸고 안에서 전파를 멈추는
 * 구조보다 안전하다 — 새어 나갈 길 자체가 없다(`ShoppingItemRow` 와 같은 판단).
 */
import Check from '@/components/common/Check'
import CalorieText from '@/components/common/CalorieText'
import ConfirmButton from '@/components/common/ConfirmButton'
import type { SlotGroup, SlotRow } from '@/components/common/dayRows'

/**
 * 줄 끝 글자 버튼 — `추가` 와 `삭제` 가 **같은 모양**이다(사용자 요청 2026-09-14).
 *
 * 전에는 `삭제` 가 테두리 두른 `✕` 상자였는데, 같은 열에서 `추가` 는 글자 버튼이라
 * 둘이 다른 종류의 물건처럼 보였다. 한 열에 있는 같은 급의 동작은 같은 모양이어야 한다.
 *
 * ⚠️ **보이는 크기는 30px 인데 누르는 크기는 44px 다.** 글자 버튼을 44px 로 키우면 줄이
 * 그만큼 두꺼워져 하루가 한 화면에 안 들어온다 — 그래서 `::before` 로 히트영역만 넓힌다
 * (`Segmented` · 공유 링크들과 같은 방법). **세로로만** 넓히는 이유: 이 버튼은 카드
 * 오른쪽 끝에 붙어 있어 좌우로 넓히면 카드 밖으로 새거나 옆 요소의 탭을 가로챈다.
 */
const ACTION_CLASS =
  "relative min-h-[30px] flex-none px-1 text-[13px] font-medium text-accent " +
  "before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 before:content-['']"

export default function DayDetail({
  groups,
  pendingKey,
  onToggle,
  onDelete,
  onOpenRow,
  onAddToSlot,
}: {
  groups: SlotGroup[]
  pendingKey: string | null
  /** 계획이 **있는** 줄의 먹음 토글. 계획 없는 기록은 토글할 것이 없다. */
  onToggle: (row: SlotRow) => void
  /** 계획 **없는** 기록의 삭제(`✕`). `ConfirmButton` 이 두 번 묻고 나서 부른다. */
  onDelete: (row: SlotRow) => void
  onOpenRow: (row: SlotRow) => void
  onAddToSlot: (slot: SlotGroup['slot']) => void
}) {
  return (
    <div className="min-w-0 rounded-[14px] border border-line bg-surface px-3.5">
      {groups.map((g) => (
        <div
          key={g.slot}
          className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-2.5 border-b border-line py-2.5 last:border-b-0"
        >
          {/* 끼니 이름은 그 끼니 **줄 전체의 세로 가운데**에 둔다(사용자 요청 2026-09-14).
              전에는 `pt-1` 로 위에 붙여 뒀는데, 한 끼니가 계획+기록 두 줄이거나 기록이
              여러 건이면 라벨만 위로 떠서 어느 줄까지가 그 끼니인지 읽기 어려웠다. */}
          <div className="text-xs text-ink3">{g.label}</div>
          <div className="min-w-0">
            {g.rows.length === 0 ? (
              <div className="flex min-h-[30px] items-center gap-2">
                <span className="text-ink3">없음</span>
                <button type="button" onClick={() => onAddToSlot(g.slot)} className={`ml-auto ${ACTION_CLASS}`}>
                  추가
                </button>
              </div>
            ) : (
              g.rows.map((row) => (
                <div key={row.key} className="min-w-0">
                  {row.plan ? (
                    <div className="flex min-h-[30px] min-w-0 items-center gap-2">
                      <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">
                        계획
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink2">
                        {row.plan.customName?.trim() || (row.plan.recipeId ? '레시피' : '계획')}
                      </span>
                    </div>
                  ) : null}
                  {/* 삭제 버튼을 클릭 영역 **밖**에 두려고 한 겹 감싼다 — 안에 두면 지우려다
                      수정 시트가 열린다(이 파일 머리말의 그 실패를 되풀이하는 셈).

                      ── 🔴 줄 높이가 44px 여야 하는 이유 (2026-09-14 실측) ──────────────
                      전에는 30px 이었다. 그런데 `삭제` 의 히트영역은 44px 라, 한 끼니에 기록이
                      둘 이상이면 **위아래 줄의 히트영역이 14px 겹쳤다.** 겹친 자리는 DOM 에서
                      뒤에 오는 줄이 가져간다 — 즉 **위 줄의 삭제를 노려도 아래 줄이 지워진다**
                      (헤드리스에서 좌표로 눌러 확인: 줄1 히트 하단 -2px → 줄2 삭제가 잡혔다).
                      되돌릴 수 없는 동작에서 이건 그냥 둘 수 없는 종류다.

                      줄 높이를 히트영역과 같은 44px 로 맞추면 겹침이 0 이 되고, 사용자가 말한
                      "값 간격이 좁다"도 함께 풀린다. 설계안의 리스트 행 권장(56px)보다는 작다. */}
                  <div className="flex min-h-11 min-w-0 items-center gap-1">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenRow(row)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onOpenRow(row)
                      }
                    }}
                    aria-label={`${row.name} ${row.eaten ? '기록' : '계획'} 수정`}
                    className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2"
                  >
                    {/* 계획이 있을 때만 토글이다. 없으면 켜고 끌 것이 없다(머리말 표). */}
                    {row.plan ? (
                      <Check
                        inRow
                        checked={row.eaten}
                        disabled={pendingKey === row.key}
                        onToggle={() => onToggle(row)}
                        label={`${row.name} 먹음 여부`}
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{row.name}</span>
                    <CalorieText calories={row.calories} eaten={row.eaten} />
                  </div>
                  {/* 계획이 없는 기록에만 붙는다. 계획이 있는 줄은 체크를 풀면 되므로
                      지우는 길이 따로 필요 없다(계획까지 지우는 것은 수정 시트의 몫). */}
                  {row.plan ? null : (
                    <ConfirmButton
                      label="삭제"
                      // 평소 라벨이 이미 `삭제` 라서, 무장 상태는 **다른 말**이어야 한다
                      // (장보기 행은 `✕` → `삭제` 였다). 글자가 늘어나면서 버튼이 함께
                      // 넓어지는 것도 "상태가 바뀌었다"는 신호가 된다.
                      confirmLabel="정말 삭제"
                      resetKey={row.key}
                      disabled={pendingKey === row.key}
                      ariaLabel={`${row.name} 기록 지우기`}
                      onConfirm={() => onDelete(row)}
                      className={ACTION_CLASS}
                    />
                  )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
