/**
 * 조리 단계 줄의 **값·판정 규칙** — 순수 함수만 둔다(task-020 · reviewer M2·L6).
 *
 * 화면(`StepRows.tsx`)에서 갈라 낸 이유는 선례(`ingredientNutrition.ts`↔`IngredientRows.tsx`)와
 * 같고, 여기에 하나가 더 있다: 이 작업의 **최대 위험**(가이드 §6 — *"엉뚱한 줄이 조용히
 * 움직인다"*)이 걸린 판정이 컴포넌트에 인라인으로 있으면 **회귀를 잡을 방법이 없다.**
 * 순서 변경은 삭제보다 나쁘다 — 확인 창이 없어서 틀려도 "내가 누른 결과"처럼 보인다.
 * 그래서 이동 산술·손잡이 갈래·꺼짐 경계·포커스 복구 대상을 전부 이 파일에 두고 테스트로 못박는다
 * (`__tests__/stepOrder.test.ts`).
 *
 * 이 파일은 브라우저에서 돈다 — React 를 import 하지 않는다.
 */

export type StepRow = { id: string; text: string }

let seq = 0
const nextId = (): string => {
  seq += 1
  return `step-${seq}`
}

export const emptyStep = (): StepRow => ({ id: nextId(), text: '' })

/** 저장된 단계 문장 → 화면 줄. 되돌리는 짝은 `stepTexts` 다. */
export function stepRowsFrom(texts: string[]): StepRow[] {
  return texts.map((text) => ({ id: nextId(), text }))
}

/** 화면 줄 → 제출 페이로드(`string[]`). **저장 계약은 바뀌지 않는다.** */
export function stepTexts(rows: StepRow[]): string[] {
  return rows.map((row) => row.text)
}

export function indexOfRow(rows: StepRow[], id: string | null): number {
  if (id === null) return -1
  for (let i = 0; i < rows.length; i += 1) if (rows[i].id === id) return i
  return -1
}

/**
 * 끼워 넣기 — **맞바꾸기가 아니다.** 먼저 빼고 나서 넣는다(순서를 뒤집으면 아래로 옮길 때
 * 한 칸 어긋난다). 7번을 들고 1번 자리를 누르면 **7번이 1번으로 들어가고 나머지가 한 칸씩
 * 내려간다** — 누르지도 않은 1번이 7번 자리로 날아가면 틀린 구현이다.
 */
export function movedRows(rows: StepRow[], id: string, to: number): StepRow[] {
  const arr = rows.slice()
  const from = indexOfRow(arr, id)
  if (from < 0) return arr
  const [row] = arr.splice(from, 1)
  const at = to < 0 ? 0 : to > arr.length ? arr.length : to
  arr.splice(at, 0, row)
  return arr
}

/**
 * 들 수 있는가. **단계가 1개면 옮길 자리가 0개다** — 그때 들리면 안내문이 "옮길 자리의
 * 번호를 누르세요"라고 있지 않은 선택지를 가리킨다(§0-2 ②, 새 문구를 만들지 않는 해법).
 */
export function canLiftRows(rows: StepRow[]): boolean {
  return rows.length >= 2
}

/** 들림은 **저장된 플래그가 아니라 배열에서 파생되는 값**이다 — 그 줄이 지워지면 함께 사라진다. */
export function liftedOf(rows: StepRow[], liftedId: string | null): string | null {
  if (!canLiftRows(rows)) return null
  return indexOfRow(rows, liftedId) < 0 ? null : liftedId
}

/**
 * 손잡이 한 개가 갈라지는 네 갈래 — 화면의 색·`aria-label`·누름 동작이 **모두 이 값 하나**를
 * 따른다. 갈래를 컴포넌트에서 세 번 따로 계산하면(색 / 라벨 / 핸들러) 한 곳만 고쳐도
 * 조용히 갈라지므로 여기 한 번만 판정한다.
 *
 * - `disabled` — 단계가 1개(옮길 자리 0개) 또는 범위 밖 인덱스
 * - `lift`     — 아무것도 안 들려 있다 → 누르면 그 줄이 들린다
 * - `lifted`   — 이 줄이 들린 줄이다 → 누르면 내려놓는다
 * - `target`   — 다른 줄이 들려 있다 → 이 손잡이는 **「여기로 옮기기」**(W-2)
 *
 * `liftedId` 는 **그대로 믿지 않는다** — `liftedOf` 를 지나 배열에서 파생시킨다(지워진 줄의
 * id 가 남아 있어도 `lift` 로 돌아온다).
 */
export type HandleKind = 'disabled' | 'lift' | 'lifted' | 'target'

export function handleKindOf(
  rows: StepRow[],
  liftedId: string | null,
  i: number,
): HandleKind {
  if (!canLiftRows(rows) || i < 0 || i >= rows.length) return 'disabled'
  const lifted = liftedOf(rows, liftedId)
  if (lifted === null) return 'lift'
  return rows[i].id === lifted ? 'lifted' : 'target'
}

/**
 * `↑`·`↓` 로 **한 칸** 옮길 수 있는가 — 꺼짐 경계를 적어 두는 **단 한 곳**이다(reviewer L9).
 *
 * 화면의 `disabled` · 꺼짐 색 · `nudge` 의 범위 가드 · 이동 뒤 포커스 복구가 **모두 이 함수
 * 하나**를 본다. 경계를 양쪽에 따로 적으면 **JSX 쪽만 고쳐도 단위 테스트가 못 잡고**, 그때
 * 포커스 복구가 꺼진 버튼으로 가서 포커스가 `body` 로 떨어진다(§7 요구가 조용히 깨진다).
 *
 * 범위 밖 인덱스는 거짓이다. 단계가 1개면 **양 방향 모두** 거짓이다(`i > 0` 과
 * `i < rows.length - 1` 이 동시에 거짓) — `canLiftRows` 를 다시 묻지 않아도 답이 같다.
 */
export type NudgeDir = 'up' | 'down'

export function canNudge(rows: StepRow[], i: number, dir: NudgeDir): boolean {
  if (i < 0 || i >= rows.length) return false
  return dir === 'up' ? i > 0 : i < rows.length - 1
}

/**
 * 이동 **직후** 포커스를 되돌릴 자리. `↑`·`↓` 는 들린 줄에서만 렌더되고 그 줄이 DOM 에서
 * 옮겨지므로 눌렀던 버튼이 언마운트돼 **포커스가 `body` 로 떨어진다** → 키보드로 `↑` 를
 * 연타할 수 없다(§7 요구).
 *
 * 되돌릴 곳은 **원래 누른 방향 버튼**이고, 그 버튼이 꺼졌으면(맨 위에서 `↑` · 맨 끝에서 `↓` ·
 * 단계가 1개라 `↑↓` 가 아예 렌더되지 않을 때) **그 줄의 손잡이**다 — 꺼진 버튼에 `focus()` 를
 * 걸면 아무 일도 안 일어나 포커스가 또 날아간다.
 *
 * 꺼짐은 화면과 **같은 `canNudge`** 에 묻는다 — 조건식을 여기 다시 적지 않는다.
 * 그 줄이 사라졌으면 되돌릴 데가 없으므로 `null` 이다.
 */
export type FocusPart = 'up' | 'down' | 'handle'
export type FocusTarget = { id: string; part: FocusPart }

export function focusTargetAfterMove(
  rows: StepRow[],
  id: string,
  want: NudgeDir,
): FocusTarget | null {
  const i = indexOfRow(rows, id)
  if (i < 0) return null
  return { id, part: canNudge(rows, i, want) ? want : 'handle' }
}

export const MSG_IDLE = '이동할 단계의 번호를 누르세요.'
export const msgLift = (pos: number): string =>
  `${pos}단계를 들었습니다. 위로·아래로 또는 옮길 자리의 번호를 누르세요.`
export const msgMove = (from: number, to: number): string =>
  `${from}단계가 ${to}단계로 ${to < from ? '올라갔습니다.' : '내려갔습니다.'}`
export const msgDrop = (pos: number): string => `이동을 마쳤습니다. 지금 ${pos}단계입니다.`
