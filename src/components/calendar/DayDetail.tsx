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
import { Badge } from '@/components/common/ui'
import type { SlotGroup, SlotRow } from '@/components/common/dayRows'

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
                <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">기록</span>
                <span className="text-ink3">없음</span>
                <button
                  type="button"
                  onClick={() => onAddToSlot(g.slot)}
                  className="ml-auto min-h-[30px] flex-none px-1 text-[13px] font-medium text-accent"
                >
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
                  {/* `✕` 를 클릭 영역 **밖**에 두려고 한 겹 감싼다 — 안에 두면 지우려다
                      수정 시트가 열린다(이 파일 머리말의 그 실패를 `✕` 로 되풀이하는 셈). */}
                  <div className="flex min-h-[30px] min-w-0 items-center gap-1">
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
                    className="flex min-h-[30px] min-w-0 flex-1 cursor-pointer items-center gap-2"
                  >
                    <span className="w-[30px] flex-none text-[10.5px] tracking-wider text-ink3">
                      기록
                    </span>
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
                    {row.sourceLabel ? (
                      <span className="flex-none">
                        <Badge>{row.sourceLabel}</Badge>
                      </span>
                    ) : null}
                    <CalorieText calories={row.calories} eaten={row.eaten} />
                    <span aria-hidden="true" className="flex-none text-ink3">
                      ›
                    </span>
                  </div>
                  {/* 계획이 없는 기록에만 붙는다. 계획이 있는 줄은 체크를 풀면 되므로
                      지우는 길이 따로 필요 없다(계획까지 지우는 것은 수정 시트의 몫). */}
                  {row.plan ? null : (
                    <ConfirmButton
                      label="✕"
                      // 장보기 행과 같은 문구다 — 같은 동작에 다른 말을 쓰지 않는다.
                      confirmLabel="삭제"
                      resetKey={row.key}
                      disabled={pendingKey === row.key}
                      ariaLabel={`${row.name} 기록 지우기`}
                      onConfirm={() => onDelete(row)}
                      // 경계선을 넣으면서 **보이는 크기와 누르는 크기를 나눈다**(사용자 요청
                      // 2026-09-14). 44px 짜리 상자에 테두리를 두르면 32×44 세로 막대가 돼
                      // 버튼이 아니라 칸처럼 보인다. 그래서 테두리는 **32×32 정사각**에 두고,
                      // 히트영역만 `::before` 로 44px 까지 넓힌다(`Segmented` 와 같은 방법).
                      //
                      // ⚠️ **세로로만** 넓힌다(`inset-x-0`) — 이 버튼은 카드 오른쪽 끝에 붙어
                      //    있어서 좌우로 넓히면 카드 밖으로 새거나 옆 칸을 가로챈다.
                      //
                      // 폭을 `w-8` 로 **고정하지 않는다**: 무장하면 라벨이 `✕`(1글자)에서
                      // `삭제`(2글자)로 바뀌는데, 실측에서 글자폭 30px / 상자 안쪽 30px 로
                      // **정확히 딱 맞았다.** 기기 폰트가 조금만 넓으면 테두리 밖으로 삐져나온다
                      // (테두리가 없을 때는 티가 안 나던 것이 이제 눈에 보인다).
                      // `min-w-8` 로 평소 32px 정사각을 지키고, 무장했을 때만 몇 px 늘어난다 —
                      // 그 미세한 변화가 "상태가 바뀌었다"는 신호도 된다.
                      className="relative grid h-8 min-w-8 flex-none place-items-center rounded-lg border border-line px-1 text-[13px] text-ink3 before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 before:content-['']"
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
