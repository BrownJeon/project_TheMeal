'use client'

/**
 * 조리 단계 줄 — **이동 모드**(task-020 · 승인 데모 `docs/demo/task-020-step-reorder-v1.html` v1).
 *
 * 번호와 손잡이를 **한 버튼 32px** 에 합쳤다. 번호를 버리면 AI 편집(task-019)의 연산이
 * `targetOrder` 로 단계를 가리키는데 화면에 그 번호가 없어 **제안의 "2단계"가 어느 줄인지
 * 사용자가 못 찾는다**(가이드 §11).
 *
 * 조작(W-2): 손잡이 탭 → 그 줄이 들린다 → `↑`·`↓` 로 한 칸씩, **또는 다른 줄의 번호를 탭하면
 * 그 자리로** 간다. 이동 모드 종료는 **둘뿐**이다 — 들린 손잡이 재탭 · 줄 목록 밖 탭.
 * 다른 줄의 손잡이는 이미 「여기로 옮기기」라서 누르면 종료가 아니라 **이동**한다.
 *
 * 저장은 바꾸지 않는다 — 배열 순서만 바뀐 채 기존 수정 요청에 실리고, 서버
 * `parseSteps`(`src/lib/recipes/dto.ts`)가 **배열 순서로 번호를 다시 매긴다.**
 *
 * ── 🔴 `key={row.id}` 를 `key={i}` 로 되돌리지 마라 ─────────────────────────
 * `key={i}` 는 DOM 을 **자리로** 재사용한다. 줄이 움직여도 입력칸은 제자리에 남고 글자만
 * 옆칸으로 옮겨가므로, 포커스가 든 채 `↑` 를 누르면 **커서가 있는 그 칸의 글자가 다른 단계
 * 문장으로 바뀌고, 이어 타이핑하면 엉뚱한 줄을 고친다.** 그래서 줄마다 고정 id 를 둔다.
 * id 는 **React key 전용**이고 DOM(`aria-label`·표시 번호)에는 자리 번호만 나간다.
 *
 * ── 🔴 히트영역을 `::before` 로 넓히지 마라 — 44px 은 요소 자신의 높이다 ────
 * 행 46 · 버튼 44 · 행 간격 8 이라 **이웃 버튼과의 실제 거리가 10px 뿐**이다. 이 코드베이스의
 * 관용 확장(`Check.inRow` 의 `before:-inset-2.5`, 사방 10px)을 여기 쓰면 위아래로 정확히
 * 겹쳐서 DOM 상 뒤 요소가 hit-test 를 이긴다. 순서 변경은 삭제보다 나쁘다 — **확인 창이 없어
 * 엉뚱한 줄이 조용히 움직이고, 눈으로는 "내가 누른 결과"처럼 보인다.**
 * (`IngredientRows.tsx:23-28` 과 같은 결함, 달력에서 실제로 났다. 데모 §5 가 `elementFromPoint`
 *  로 겹침 0 · 최소 수직 간격 10.0px 를 실측했다.)
 */
import { useEffect, useRef, useState } from 'react'
import {
  MSG_IDLE,
  canLiftRows,
  canNudge,
  emptyStep,
  focusTargetAfterMove,
  handleKindOf,
  indexOfRow,
  liftedOf,
  movedRows,
  msgDrop,
  msgLift,
  msgMove,
  type StepRow,
} from './stepOrder'

// 값·판정 규칙은 `stepOrder.ts` 한 곳에 있다(reviewer M2·L6). 기존 import 경로(`./StepRows`)를
// 쓰던 호출부(`RecipeFormSheet`)를 위해 여기서 다시 내보낸다 — 진실은 여전히 한 곳이다.
export type { StepRow }
export { emptyStep, stepRowsFrom, stepTexts } from './stepOrder'

/**
 * 잡는 느낌의 표식 — 3×2 점. `currentColor` 라 상태색을 그대로 따라간다.
 * 인라인 `style` 은 **여기서만** 쓴다: 폭·레이아웃이 아니라 칠하기 값이고, 임의값 유틸리티로
 * 쓰면 `radial-gradient(...)` 의 콤마 때문에 클래스가 깨진다.
 */
const GRIP_STYLE = {
  backgroundImage: 'radial-gradient(currentColor 40%, transparent 46%)',
  backgroundSize: '3.7px 2.7px',
} as const

const HD_BASE =
  'flex h-11 w-8 flex-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[9px]'
const MV_BASE = 'grid h-11 w-9 flex-none place-items-center rounded-[10px] text-[17px] leading-none'
/** 꺼진 버튼은 `opacity` 로 흐리게 하지 않는다 — 명암비가 무너진다. 이 조합이 4.60:1 이다. */
const MV_OFF = 'border border-transparent bg-surface2 text-ink3'
const LIVE_BASE =
  'mt-0.5 mb-1 min-w-0 rounded-[9px] px-2.5 py-2 text-[12px] tabular-nums [word-break:keep-all]'

export default function StepRows({
  rows,
  onRows,
}: {
  rows: StepRow[]
  onRows: (next: StepRow[]) => void
}) {
  /**
   * 들린 줄은 **폼의 값이 아니다.** 부모(`RecipeFormSheet`)는 시트를 닫을 때 자식을
   * 언마운트하므로(`if (!target) return null`), 여기 두면 "다른 레시피를 열었는데 3번 줄이
   * 들린 채로 열린다"가 **공짜로** 막힌다 — 부모의 리셋 목록에 한 줄 더 적지 않아도 된다.
   */
  const [liftedId, setLiftedId] = useState<string | null>(null)
  const [liveMsg, setLiveMsg] = useState<string>(MSG_IDLE)
  const listRef = useRef<HTMLDivElement>(null)
  /** 이동 직후 포커스를 되돌릴 자리. 렌더 뒤에 한 번 쓰고 비운다. */
  const pendingFocus = useRef<{ id: string; want: 'up' | 'down' } | null>(null)

  const lifted = liftedOf(rows, liftedId)
  const canLift = canLiftRows(rows)

  /**
   * 이동 뒤 포커스 복구. `↑`·`↓` 는 **들린 줄에서만** 렌더되고 그 줄이 DOM 에서 옮겨지므로
   * 눌렀던 버튼이 포커스를 잃는다 → 키보드로 `↑` 를 연타할 수 없다(§7 요구).
   * 그 버튼이 꺼졌으면(맨 위·맨 끝 도달) **그 줄의 손잡이로** 보낸다 — 꺼진 버튼에 포커스를
   * 두면 또 날아간다.
   */
  useEffect(() => {
    const want = pendingFocus.current
    if (!want) return
    pendingFocus.current = null
    const root = listRef.current
    if (!root) return
    // 어디로 돌아갈지는 `stepOrder.ts` 가 판정한다. 꺼진 버튼으로 보내면 포커스가 또 날아가므로
    // **꺼짐 경계를 두 곳에 적지 않는다** — `focusTargetAfterMove` 와 아래 `↑↓` 의 `disabled`·
    // 꺼짐 색·`nudge` 범위 가드가 전부 `canNudge` 하나를 본다(reviewer M2·L9).
    const target = focusTargetAfterMove(rows, want.id, want.want)
    if (!target) return
    root
      .querySelector<HTMLButtonElement>(`[data-step-focus="${target.id}:${target.part}"]`)
      ?.focus()
  })

  /**
   * 목록 밖 탭 → 내려놓기(§4-1 ④). `click` 이 아니라 `pointerdown` 이고 `preventDefault`
   * 하지 않는다 — 다른 입력칸으로 가려는 포커스를 막으면 안 된다. 들린 동안에만 달고
   * 내려놓기·언마운트에서 해제한다.
   *
   * **`capture` 단계로 받는다**(reviewer L1). 버블로 받으면 목록 밖 어딘가가
   * `stopPropagation` 하는 순간 **내려놓기가 조용히 안 된다** — 들린 채로 남은 상태에서
   * 나중에 어떤 번호를 "그 줄을 들려고" 누르면 그 줄이 들리는 게 아니라 **아까 들린 줄이
   * 거기로 옮겨진다**(§6 이 경고한 "엉뚱한 줄이 조용히 움직인다"에 다른 경로로 도달한다).
   * 지금 폼 시트 경로에 그런 상위는 0건이지만, 막는 쪽이 공짜다.
   * 해제할 때도 **같은 `capture` 값**을 줘야 한다 — 다르면 리스너가 남는다.
   */
  useEffect(() => {
    if (lifted === null) return
    const onDown = (e: PointerEvent) => {
      const root = listRef.current
      if (!root || (e.target instanceof Node && root.contains(e.target))) return
      setLiftedId(null)
      setLiveMsg(msgDrop(indexOfRow(rows, lifted) + 1))
    }
    document.addEventListener('pointerdown', onDown, { capture: true })
    return () => document.removeEventListener('pointerdown', onDown, { capture: true })
  }, [lifted, rows])

  const patch = (id: string, text: string) =>
    onRows(rows.map((row) => (row.id === id ? { ...row, text } : row)))

  /**
   * 손잡이 한 곳에서 갈라진다 — 들기 · 내려놓기 · 「여기로 옮기기」(W-2) · 꺼짐.
   * 갈래 판정은 `handleKindOf` **하나**에만 있고, 색·`aria-label`·이 핸들러가 같은 값을 쓴다.
   */
  const onHandle = (row: StepRow, i: number) => {
    switch (handleKindOf(rows, liftedId, i)) {
      case 'disabled':
        return
      case 'lift':
        setLiftedId(row.id)
        setLiveMsg(msgLift(i + 1))
        return
      case 'lifted':
        setLiftedId(null)
        setLiveMsg(msgDrop(i + 1))
        return
      case 'target': {
        if (lifted === null) return
        const from = indexOfRow(rows, lifted)
        if (from < 0 || from === i) return
        const next = movedRows(rows, lifted, i)
        onRows(next)
        setLiveMsg(msgMove(from + 1, indexOfRow(next, lifted) + 1))
        return
      }
    }
  }

  const nudge = (id: string, dir: -1 | 1) => {
    const from = indexOfRow(rows, id)
    const want = dir === -1 ? 'up' : 'down'
    // 범위 밖·모르는 id·맨 위에서 `↑`·맨 끝에서 `↓` 를 **버튼의 `disabled` 와 같은 판정**으로
    // 막는다(reviewer L9) — 버튼이 꺼져 있어도 핸들러는 직접 불릴 수 있다.
    if (!canNudge(rows, from, want)) return
    const to = from + dir
    onRows(movedRows(rows, id, to))
    setLiveMsg(msgMove(from + 1, to + 1))
    pendingFocus.current = { id, want }
  }

  const remove = (id: string) => {
    const rest = rows.filter((row) => row.id !== id)
    const next = rest.length ? rest : [emptyStep()]
    onRows(next)
    // 지운 줄이 들려 있었거나 남은 줄이 1개면 들림을 유지할 근거가 없다.
    const keep = lifted !== null && lifted !== id && canLiftRows(next) ? lifted : null
    setLiftedId(keep)
    setLiveMsg(keep === null ? MSG_IDLE : msgLift(indexOfRow(next, keep) + 1))
  }

  const add = () => {
    const next = [...rows, emptyStep()]
    onRows(next)
    setLiveMsg(lifted === null ? MSG_IDLE : msgLift(indexOfRow(next, lifted) + 1))
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* 🔴 단계가 1개면 **이 줄을 렌더하지 않는다.** 그때 손잡이는 꺼져 있으므로(옮길 자리가
          0개다) 이 안내는 **꺼진 버튼을 누르라고 말하는 것**이 된다 — §0-2 ② 가 없애려던
          결함과 같은 종류다. 새 문구를 만드는 게 아니라 **덜 보여 주는** 해법이다.
          `{… : null}` 로 자리를 비워 두는 것이 중요하다 — 형제 index 가 어긋나면 아래
          `role="status"` 가 다른 fiber 에 붙어 **노드가 교체된다**(§8). */}
      {canLift ? (
        <p className="text-[11.5px] text-ink3 [word-break:keep-all]">
          번호를 누르면 그 단계를 들어 위·아래로 옮깁니다.
        </p>
      ) : null}
      {/* 🔴 이 줄은 **항상** 같은 자리에 같은 노드로 렌더한다(§8). 조건부로 넣다 빼면
          노드가 교체돼 스크린리더가 변화를 못 읽고, 그러면 화면만 바뀐 것과 같아진다 —
          자식도 텍스트 하나뿐이어야 한다. `className` 토글은 노드를 바꾸지 않아 안전하다.
          n=1 에서는 **글자를 빈 문자열로** 둔다(할 일이 없으면 읽을 것도 없다). 노드를 지우거나
          `display:none` 으로 숨기면 live region 이 a11y 트리에서 빠져, 단계가 다시 2개가 된
          **그 순간의 안내를 못 읽는다.** 칠하기도 같이 비운다 — 글자 없는 회색 상자만 남으면
          "덜 보여 주는" 것이 아니다. */}
      <p
        role="status"
        aria-live="polite"
        className={
          canLift
            ? `${LIVE_BASE} ${lifted === null ? 'bg-surface2 text-ink2' : 'bg-accent-soft text-ink'}`
            : 'min-w-0'
        }
      >
        {canLift ? liveMsg : ''}
      </p>
      <div ref={listRef} className="flex min-w-0 flex-col gap-2">
        <div role="group" aria-label="조리 단계" className="flex min-w-0 flex-col gap-2">
          {rows.map((row, i) => {
            const pos = i + 1
            // 색·라벨·누름 동작이 **같은 판정 하나**를 본다(reviewer M2).
            const kind = handleKindOf(rows, liftedId, i)
            const on = kind === 'lifted'
            const isTarget = kind === 'target'
            // `↑↓` 의 꺼짐도 판정 하나를 본다 — `disabled` 와 색이 갈라지지 않는다(reviewer L9).
            const upOff = !canNudge(rows, i, 'up')
            const downOff = !canNudge(rows, i, 'down')
            const label = on
              ? `조리 ${pos}단계 이동 중 — 눌러서 이동 끝내기`
              : isTarget
                ? `조리 ${pos}단계 자리로 옮기기`
                : `조리 ${pos}단계 순서 이동`
            // 글자를 accent·배경을 accent-soft 로 뒤집지 마라 — 라이트에서 4.08:1 로 AA
            // 미달이다(이 조합이 4.80:1). 목표 상태의 색 의미는 점선 테두리가 진다.
            const hdTone = on
              ? 'border border-accent bg-accent text-on-accent'
              : isTarget
                ? 'border-[1.5px] border-dashed border-accent bg-accent-soft text-ink'
                : kind === 'lift'
                  ? 'border border-line bg-surface2 text-ink2'
                  : MV_OFF
            return (
              <div
                key={row.id}
                className={`min-w-0 rounded-xl ${on ? 'bg-accent-soft shadow-md' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={kind === 'disabled'}
                    onClick={() => onHandle(row, i)}
                    // 목표 버튼에는 `aria-pressed` 를 붙이지 않는다 — 토글이 아니라 한 번
                    // 쓰는 동작이다.
                    {...(isTarget ? {} : { 'aria-pressed': on })}
                    aria-label={label}
                    data-step-focus={`${row.id}:handle`}
                    className={`${HD_BASE} ${hdTone}`}
                  >
                    {isTarget ? (
                      <>
                        <span className="text-[11px] font-bold leading-none tracking-[-0.03em]">
                          여기
                        </span>
                        <span className="text-[11.5px] font-medium leading-none tabular-nums">
                          {pos}
                        </span>
                      </>
                    ) : (
                      <>
                        {/* `tabular-nums` 를 빼지 마라 — 2자리(10~50)에서 번호가 흔들린다 */}
                        <span className="text-[13px] font-semibold leading-none tabular-nums">
                          {pos}
                        </span>
                        <span
                          aria-hidden="true"
                          className="block h-[5px] w-[11px]"
                          style={GRIP_STYLE}
                        />
                      </>
                    )}
                  </button>
                  <input
                    value={row.text}
                    // 다듬기(`trim`·`filter`)는 **제출할 때만** 한다 — 값이 입력과 달라지면
                    // 캐럿이 끝으로 튄다.
                    onChange={(e) => patch(row.id, e.target.value)}
                    placeholder={i === 0 ? '두부를 도톰하게 썰어 데친다' : '다음 단계'}
                    aria-label={`조리 ${pos}단계`}
                    className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent"
                  />
                  {on ? (
                    // 맨 위 `↑` · 맨 아래 `↓` 는 **사라지지 않고 꺼진다.** 사라지면 버튼 자리가
                    // 줄마다 달라져, 연타하던 손가락이 ✕ 를 누른다.
                    <div className="flex flex-none gap-0.5">
                      <button
                        type="button"
                        disabled={upOff}
                        onClick={() => nudge(row.id, -1)}
                        aria-label={`조리 ${pos}단계를 위로`}
                        data-step-focus={`${row.id}:up`}
                        className={`${MV_BASE} ${
                          upOff ? MV_OFF : 'border border-line bg-surface text-ink2'
                        }`}
                      >
                        <span aria-hidden="true">↑</span>
                      </button>
                      <button
                        type="button"
                        disabled={downOff}
                        onClick={() => nudge(row.id, 1)}
                        aria-label={`조리 ${pos}단계를 아래로`}
                        data-step-focus={`${row.id}:down`}
                        className={`${MV_BASE} ${
                          downOff ? MV_OFF : 'border border-line bg-surface text-ink2'
                        }`}
                      >
                        <span aria-hidden="true">↓</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => remove(row.id)}
                      aria-label={`조리 ${pos}단계 삭제`}
                      className="grid h-11 w-9 flex-none place-items-center rounded-lg text-ink3"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <button
          type="button"
          onClick={add}
          className="self-start py-1.5 text-[13px] font-medium text-accent"
        >
          + 단계 추가
        </button>
      </div>
    </div>
  )
}
