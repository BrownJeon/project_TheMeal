---
task_id: task-020
title: "조리 단계 순서 변경 — 이동 모드(손잡이 탭 → 위로·아래로)"
status: done
roles_involved: [leader, judge, designer, developer, reviewer, qa]
related_tasks:
  - task-019-recipe-ai-edit
  - task-014-recipe-media-and-ingredient-nutrition
  - task-005-phase2-recipes
  - task-001-design-and-demo
tags:
  - type/task
  - domain/recipes
  - domain/ui
  - domain/a11y
aliases:
  - 순서변경
  - 이동모드
  - step-reorder
created: 2026-10-31
updated: 2026-11-13
base_ref: 4c90509c2b828809633fb9c5302dbdf44e2b173d
risk_level: "R1"
demo_gate:
  required: true
  level: "delta"
  status: "approved"
  version: 1
  repo_path: "docs/demo/task-020-step-reorder-v1.html"
  artifact_url: "https://claude.ai/artifact/KK2Cd5xGgCcp2n8jyW5bnn"
  content_sha256: "6312fb1de3630039f5cc1d0dc3cf50d69a02398ca3aa70e5d27ab64f8eeee575"
  decided_by: "judge"
  rule_id: "JV-ui_change"
  approved_by: "user"
  approved_at: "2026-10-31T08:17:26+09:00"
  approval_quote: "W-2 로 승인"
  waived_by: ""
  waived_at: ""
  waiver_quote: ""
  active: true
---

# task-020 — 조리 단계 순서 변경 (이동 모드)

사용자 지시(2026-10-31): *"그럼 레시피 순서변경을 하고싶으면 어떻게해? 드래그인드랍같은
방식으로 변경하는 방법이 가능해?"* → 조사 결과를 보고한 뒤 **"이동 모드로 열기"** 로 결정.

## 0. 확정 결정 — 데모 v1 승인 (2026-10-31 08:17)

사용자 원문: **"W-2 로 승인"**
(질문: *"데모 v1 을 W-2 · 결정② 없음으로 승인할까요?"* → 그 제안 전체를 승인한 것으로 읽는다)

| 결정 | 확정 | 뜻 |
|---|---|---|
| **① 조작 방식** | **W-2** | ↑↓ **와 함께**, 들린 상태에서 **다른 행의 번호를 탭하면 그 자리로** 간다. ↑↓ 를 빼지 않는다 |
| **② 「맨 위로·맨 끝으로」 한 줄** | **두지 않는다** | 들린 행은 한 줄(46px)을 유지한다. 데모의 `scrow`·`sc-btn`·`act('top'/'bottom')` 은 **구현하지 않는다** |

승인 정본: `docs/demo/task-020-step-reorder-v1.html`
(`sha256 6312fb1de363…` · Artifact `https://claude.ai/artifact/KK2Cd5xGgCcp2n8jyW5bnn`)

**W-2 를 고른 결과로 따라오는 것 두 가지** — 데모에서 실측돼 사용자가 보고 고른 비용이다:

1. **§4-1 ④ 는 W-2 에서 성립하지 않는다.** 이동 모드 종료 경로는 **둘뿐**이다 —
   ⓐ 들린 행의 손잡이를 다시 탭 · ⓑ 시트의 빈 곳 탭. **다른 행의 손잡이는 「여기로 옮기기」**
   이므로 누르면 종료가 아니라 **이동**한다. 들린 행을 바꾸려면 2탭이다.
2. **들린 동안 다른 모든 번호가 「여기」 목표 버튼으로 바뀐다**(9단계면 8개). 데모와 같은
   모양·레이블(`조리 N단계 자리로 옮기기`)을 쓴다.

**목표 탭은 「끼워 넣기」다 — 「맞바꾸기」가 아니다.** 7번을 들고 1번을 누르면 7번이 1번
자리로 들어가고 나머지가 한 칸씩 내려간다(데모 `moved()` 와 같다). 맞바꾸기로 구현하면
**누르지도 않은 1번 줄이 7번 자리로 날아간다.**

### 0-2. 데모와 다르게 가는 2건 — Leader 판정 (재승인 받지 않는다)

designer 가 구현 가이드에서 보고한 2건이다. **둘 다 승인 범위를 넓히지 않는다**고 판정했다.

**① 이동 뒤 포커스 복구 — 넣는다(데모에 없던 동작).**
데모는 `innerHTML` 재생성이라 포커스를 다룰 필요가 없었다. React 는 ↑↓ 를 들린 줄에만
그리므로 **움직인 자리에서 버튼이 새로 마운트돼 포커스가 `body` 로 떨어진다** →
키보드로 ↑ 를 연타할 수 없다. 이것은 **추가 기능이 아니라 §7 의 요구("버튼이라 Tab·Enter·
Space 로 그대로 동작한다")를 지키는 데 필요한 일**이다. **시각 변화 0** 이다.

**② 단계가 1개일 때 — 손잡이를 `disabled` 로 둔다(데모와 보이는 모양이 다른 유일한 상태).**
데모는 n=1 에서도 들리고 ↑↓ 둘 다 꺼지는데, 그때 안내문이 *"위로·아래로 **또는 옮길
자리의 번호를** 누르세요"* 다 — **목표가 0개인데 목표를 누르라고 한다.**
판정 근거 셋:

1. **n=1 에는 옮길 자리가 없다.** 들 수 없게 하는 것이 사실에 맞다
2. 대안(새 안내문 하나 추가)은 **문구를 늘리는데**, 이 해법은 **새 문구가 0개**다
3. 데모 자신의 규칙 *"꺼진 채 보인다 — 숨기지 않는다"* 를 그대로 적용한 것이다

그리고 결정적으로 — **데모는 9단계로 시작하고 1단계로 줄이는 수단이 없다.
즉 사용자는 n=1 화면을 본 적이 없다.** 승인된 것은 사용자가 본 화면이므로, 이 상태는
재승인 사안이 아니라 **Leader 가 정할 빈칸**이다. (문구를 하나 더 만드는 쪽이 낫다는
판단이 나오면 그때는 v2 재승인으로 간다.)

> **🔧 2026-10-31 08:5x 보정 — 위 ② 는 반만 고친 결정이었다 (reviewer L4).**
> 손잡이를 끄면서 **안내 문구 두 줄을 그대로 뒀다.** n=1 화면은 지금
> `.hint` *"번호를 누르면 그 단계를 들어 위·아래로 옮깁니다"* 와
> `role="status"` *"이동할 단계의 번호를 누르세요."* 로 **꺼진 버튼을 누르라고 말한다** —
> ② 가 없애려던 "없는 선택지를 가리키는 문구"와 **똑같은 결함을 두 곳에 남긴 것**이다.
> 내 판정이 만든 결함이고, reviewer 가 "구현은 사양대로다"라고 정확히 지적했다.
>
> **보정: n=1 에서는 그 두 줄을 비운다.** 새 문구를 만들지 않는다는 ② 의 조건은
> 그대로다 — **더 보여 주는 게 아니라 덜 보여 주는 것**이기 때문이다.
> - `.hint` 는 **렌더하지 않는다**
> - `role="status"` 노드는 **그대로 두고 글자를 빈 문자열로** 한다(노드를 갈아끼우면
>   스크린리더가 변화를 못 읽는다 — §7 규칙 유지). 할 일이 없을 때 읽을 것도 없다
>
> n≥2 로 돌아오면 두 줄이 그대로 살아난다(파생값이므로 자동이다).

**③ 들림 종료 경계 — 「조리 단계 목록 밖을 누르면 내려놓는다」가 맞다 (developer 보고 수용).**
데모 코드는 `if (!e.target.closest('input, button')) clearLift()` 이고, 가이드 §10 과 구현은
**목록 루트 밖이면 내려놓는다**다. 데모 패널의 다른 칸은 **읽기 전용 `div`** 라 두 규칙의
결과가 **데모에서는 완전히 같았다** — 즉 사용자가 차이를 본 적이 없다(n=1 과 같은 빈칸이다).
실제 시트에는 진짜 `<input>`(레시피 이름·재료·영양)이 있어 여기서 갈린다.

**구현 쪽(목록 루트)이 맞다.** 근거는 W-2 다 — 들린 동안 **다른 모든 번호가 「여기」 목표로
바뀌어 있다.** 레시피 이름을 고치는 동안 들림이 **살아 있으면**, 나중에 조리 단계로 돌아와
어떤 번호를 "그 줄을 들려고" 눌렀을 때 **그 줄이 들리는 게 아니라 아까 들린 줄이 거기로
옮겨진다.** §6 이 경고한 것과 같은 결과(**엉뚱한 줄이 조용히 움직인다**)에 다른 경로로
도달하는 것이다. 이동 중 다른 칸으로 가면 이동은 끝난 것으로 본다.

### 0-3. 🔴 `key={i}` 는 순서 변경과 같이 쓸 수 없다 (designer 가 찾은 가장 중요한 한 건)

[확실] 지금 코드는 `steps: string[]` + [`RecipeFormSheet.tsx:790`](../../../src/components/recipes/RecipeFormSheet.tsx) `key={i}` 다.
`key={i}` 는 DOM 을 **자리로** 재사용하므로 줄이 움직여도 **입력칸은 제자리에 남고 글자만
옆칸으로 옮겨간다.** 포커스가 든 채 ↑ 를 누르면 **커서가 있는 그 칸의 글자가 다른 단계
문장으로 바뀌고, 이어 타이핑하면 엉뚱한 줄을 고친다** — §6 이 경고한 것과 같은 종류다
(눈에 보이지 않고, 확인 창도 없다).

→ `{ id, text }[]` + `key={row.id}` 로 바꾼다. **스키마·API 변경은 여전히 0**:
[확실] 바뀌는 곳은 `RecipeFormSheet` 네 줄뿐이고(`:136` `useState` · `:232` 초기화 ·
`:253` 기존 레시피 적재 · `:583` 제출), 제출 페이로드는 `string[]` 그대로 나간다.
`stepIds` 를 **별도 배열로 나란히 두는 안은 기각**했다(두 배열을 같이 움직이는 구조는
한쪽을 빠뜨리는 순간 조용히 갈라진다).

> **🔧 가이드 §3 ↔ §9 모순 정정 (reviewer L3).** 가이드 §3 은 *"id 는 DOM 에 내보내지
> 않는다"* 이고 §9(포커스 복구)는 DOM 고리를 요구한다. developer 는 §9 를 따라
> `data-step-focus="step-12:up"` 을 달았다. **§3 의 뜻을 아래로 확정한다:**
>
> - **금지**: 사용자·스크린리더가 **지각하는 것**에 id 를 쓰는 것(표시 번호·`aria-label`·
>   보이는 글자는 전부 `i+1`), 그리고 **제출 페이로드**에 id 를 싣는 것
> - **허용**: 포커스를 되찾기 위한 `data-*` 고리. 읽히지도, 보이지도, 전송되지도 않는다
>
> 실측 확인: 페이로드는 `stepTexts()` 를 거친 `string[]`(`RecipeFormSheet.tsx:585`),
> SSR 대상이 아니라 하이드레이션 불일치도 없다. **코드 변경 불필요** — 사양 문구만 정정한다.

## 1. 지금은 순서를 바꿀 방법이 아예 없다 (실측)

[확실] [`RecipeFormSheet.tsx:789-823`](../../../src/components/recipes/RecipeFormSheet.tsx) 의
조리 단계 블록은 **번호 + 입력칸 + ✕ 삭제** 행과 **`+ 단계 추가`** 버튼뿐이다.
순서를 바꾸려면 **문장을 지우고 다시 타이핑**해야 한다.

```
번호 w-4(16) · gap-1.5(6) · input flex-1 min-w-0 h-[46px] px-3 · gap-1.5(6) · ✕ h-11 w-9(36)
컨테이너: flex flex-col gap-2 (행 간격 8px)
```

[확실] 앱 전체에 드래그 코드 **0건**, `package.json` 에 드래그 라이브러리 **없음**(React 19.2.8).
[확실] 다른 화면에도 순서 변경 UI 가 없다 — 이 앱의 **첫 순서 변경 UI** 다.

## 2. 저장 쪽은 손대지 않는다 — 이미 받을 준비가 돼 있다

[확실] [`schema.prisma:183`](../../../prisma/schema.prisma) `steps Json?` — 조리 단계는
**JSON 배열 한 칸**이고 별도 테이블·`order` 컬럼이 없다. 저장할 때
[`dto.ts:395`](../../../src/lib/recipes/dto.ts) `parseSteps` 가 **배열 순서로 번호를 다시 매긴다**:

> *"`order` 는 배열 순서로 다시 매긴다 — 클라이언트가 보낸 번호를 믿으면 중복(1,1,2)이나
> 구멍(1,3)이 그대로 저장되고 상세 화면의 번호가 어긋난다."*

→ **스키마 변경 0 · API 변경 0 · 새 필드 0.** 배열 순서만 바꿔 **기존 수정 요청 경로**로
보내면 끝이다. **비용이 전부 화면 한 곳에 있다.**

- 상한은 그대로: `STEPS_MAX_COUNT = 50` · `STEP_TEXT_MAX = 500`([`dto.ts:47`](../../../src/lib/recipes/dto.ts)).
  **50단계까지 들어갈 수 있다** — 조작 횟수 설계에 이 숫자를 쓴다(§4-3).

## 3. 왜 드래그가 아닌가 — 1차 범위에서 제외한 근거

사용자가 먼저 물은 방식이다. **가능하지만 "드래그만"은 불가**하고, 그래서 **순서가 거꾸로다.**

| # | 쟁점 | 내용 |
|---|---|---|
| ① | 터치에서 HTML5 드래그가 안 뜬다 | `dragstart`/`drop` 은 모바일에서 발생하지 않는다 → Pointer Events 직접 구현 또는 `@dnd-kit` 도입(**`/신규도입` ADP 절차 대상**) |
| ② | **스크롤과 싸운다** | 드래그를 잡으려면 `touch-action:none` 이 필요한데, 시트가 [`Sheet.tsx:74`](../../../src/components/common/Sheet.tsx) `max-h-[88dvh] overflow-y-auto` 다. 행 전체에 걸면 **목록 위에서 시트 스크롤이 죽는다.** 전용 손잡이에만 걸고 **드래그 중 가장자리 자동 스크롤을 직접 짜야 한다** — 프로젝트 규칙 *"화면당 세로 스크롤 1곳"* 이 여기서 정확히 위험 지점이 된다 |
| ③ | **WCAG 2.5.7(끌기 동작, AA)** | 끌지 않고 할 수 있는 방법이 **필수**다. → **버튼식을 어차피 만들어야 한다.** [[task-018-contrast-tokens-app-wide]] 로 AA 명암비를 전역 반영한 직후에 AA 를 깨는 건 앞뒤가 안 맞는다 |
| ④ | 순서 | 드래그를 먼저 만들면 **다 만들고도 버튼을 또 만든다.** 버튼을 먼저 만들면 **같은 손잡이에 드래그를 얹기만 하면 되고, 그 버튼이 그대로 ③의 대안이 된다** |

> **폭 계산만은 드래그 편이었다**(아래 §5). 그래서 "드래그는 나쁘다"가 아니라
> **"드래그는 2차, 버튼이 1차"** 다. 드래그는 범위 밖이지만 **설계가 그것을 막지 않아야 한다**(§9).

## 4. 화면 사양 — 이동 모드

### 4-1. 흐름

```
① 행의 손잡이를 탭 → 그 행이 "이동 중"으로 들린다(강조)
② 그 행에 ↑ 위로 · ↓ 아래로 가 나타난다 (다른 행은 그대로)
③ 누를 때마다 한 칸씩 움직이고 번호가 즉시 다시 매겨진다
④ 손잡이를 다시 탭 / 다른 행의 손잡이 탭 / 시트의 빈 곳 탭 → 이동 모드 종료
```

- **이동 모드는 한 번에 한 행**이다. 두 행이 동시에 들리면 "무엇을 어디로"가 사라진다.
- **이동 중에는 그 행의 ✕ 삭제를 숨긴다** — ↑↓ 자리를 내주는 것이 1차 이유지만,
  이동하려고 연타하는 자리에 삭제가 남아 있는 것이 더 나쁘다.
- **맨 위 행의 ↑, 맨 아래 행의 ↓ 는 `disabled`** 로 두고 숨기지 않는다. 사라지면
  버튼 위치가 행마다 달라져 연타 중에 ↓ 를 누르던 손가락이 ✕ 를 누른다.
- 입력 중(포커스)에 손잡이를 탭해도 **입력값을 잃지 않는다**(상태는 `steps` 배열 하나뿐이라
  자연히 보장되지만, 데모에서 눌러 확인할 항목이다).

### 4-2. 번호는 유지한다 (손잡이로 갈아끼우지 않는다)

번호를 손잡이로 대체하면 폭이 가장 싸지만(§5), **번호는 버릴 수 없다**:

- [[task-019-recipe-ai-edit]] 의 AI 편집 연산이 `targetOrder` 로 단계를 가리킨다
  (`step.remove`/`step.update` 모두). 화면에 번호가 없으면 **AI 제안의 "2단계"가 어느 줄인지
  사용자가 못 찾는다.**
- 사용자도 말로 "3번을 맨 끝으로"라고 적는다 — 그 번호가 화면에 있어야 한다.

→ **번호와 손잡이를 한 버튼에 합친다.** 32px 폭 안에 번호 + 잡는 느낌의 표식을 함께 둔다
(구체적 형태는 designer 몫). 번호만 있던 자리가 **+16px** 넓어지는 것이 이 작업의 유일한 상시 폭 비용이다.

### 4-3. ↑↓ 연타 문제 — 50단계 상한을 설계에 쓴다

7번을 1번으로 옮기면 ↑ 를 **6번** 눌러야 한다. 상한이 50이므로 최악은 **49번**이다.
designer 는 데모에서 **두 안을 같이 만들어 비교한다**:

> **🔧 2026-10-31 기준 교정 (designer 보고 ①).** 처음 이 표에 적은 *"W-1 6탭 / W-2 2탭"* 은
> **세는 기준이 달랐다** — 6 은 ↑ 누름만이고 2 는 들기+목표 탭이다. 앞으로는 **들기를 포함한
> 한 기준**으로만 적는다: **W-1 7탭 · W-2 2탭**(데모 실집계와 일치). 아래 표는 교정본이다.

| 안 | 조작 | 7→1 (들기 포함) | 50→1 | 들린 행 교체 | 비고 |
|---|---|---|---|---|---|
| **W-1 ↑↓ 반복** | 한 칸씩 | **7탭** | 50탭 | **1탭** | 한 요소에 뜻이 하나다 — 오해할 자리가 없다 |
| **W-2 ↑↓ + 목표 탭** | 들린 상태에서 **다른 행의 번호를 탭하면 그 자리로 간다** | **2탭** | **2탭** | 2탭 | 단일 포인터라 ③을 지킨다. 긴 목록에서 탭 비용이 안 늘어난다 |

**W-2 의 숨은 비용 두 가지 (데모에서 실측돼 드러났다 — designer 보고 ②)**

1. **들린 행을 바꾸려면 2탭이다.** W-1 은 다른 손잡이를 바로 누르면 그 행으로 넘어가는데,
   W-2 에서 다른 손잡이는 이미 「여기로 옮기기」라서 **바로 누르면 옮겨져 버린다**.
   → **§4-1 ④ 의 "다른 행의 손잡이 탭 → 이동 모드 종료"는 W-2 에서 성립하지 않는다.**
   W-2 의 종료 경로는 둘(손잡이 다시 탭 · 시트 빈 곳 탭)뿐이다. **W-1 에서는 사양대로** 된다.
   사양을 고치지 않고 **옵션별 차이로 남긴다** — 어느 안을 고르느냐에 딸린 결과이기 때문이다.
2. **들리면 다른 8개 번호가 전부 「여기」 점선 상자로 바뀐다.** 한 요소에 뜻이 둘
   (*번호* / *여기로*)이고, 그 시각 부하는 **짧은 목록에서도 매번 치른다**.

Leader 권고는 여전히 **W-2 를 기본, ↑↓ 도 함께 남김**이다 — 근거는 탭 비용 자체가 아니라
**13단계만 넘어도 W-1 은 ↑ 12번인데 W-2 는 그때까지 2탭을 유지한다**는 점이다.
다만 위 두 비용은 데모를 눌러 보면 바로 드러나므로 **사용자가 정한다.**

## 5. 폭 예산 — 360 / 390 / 412 세 폭

시트 패딩 `px-4` → 360px 에서 행 가용 **328px**. 본문 **14px**([`globals.css:146`](../../../src/app/globals.css)).

| 상태 | 고정폭 합 | 입력칸(360px) | 보이는 글자 |
|---|---|---|---|
| 현재 | 64 | **264px** | 약 17자 |
| ↑↓ **상시 노출**(기각) | 134 | **194px** | 약 12자 — *"중불에서 3분간 볶다가 간장을 넣는다"*(20자)가 밀린다 |
| **이동 모드 — 평상 행** | 80 (손잡이32+6+6+✕36) | **248px** | 약 16자 |
| **이동 모드 — 들린 행** | 118 (손잡이32+6+6+↑36+2+↓36, ✕ 숨김) | **210px** | 약 14자 |

→ **상시 비용은 입력칸 16px**(264→248)이고, 좁아지는 210px 는 **한 행에만, 이동하는 동안만**이다.
이것이 "↑↓ 상시 노출"을 기각한 이유다.

**390·412 폭은 designer 가 실측한다** — 세 폭 모두 프레임 이탈 0 이어야 한다.

## 6. 🔴 히트영역 — 과거 결함을 그대로 되밟을 자리다

[확실] [`IngredientRows.tsx:23-28`](../../../src/components/recipes/IngredientRows.tsx) 에
이 코드베이스가 이미 당한 결함이 적혀 있다:

> 행 높이 46 · 누르는 요소 44 · 행 간격 8 → **이웃 버튼과의 실제 거리가 10px 뿐**이다.
> 관용 확장(`Check.inRow` 의 `before:-inset-2.5`, 사방 10px)을 쓰면 위아래로 정확히 겹쳐
> **DOM 상 뒤에 오는 요소가 hit-test 를 이긴다 — 위 줄의 ✕ 아래쪽을 눌렀는데 아래 줄이
> 지워진다.** 달력에서 실제로 났던 결함이고 **눈으로는 절대 안 보인다.**

**조리 단계 행은 기하 구조가 똑같다**(`h-[46px]` · `gap-2`). 그래서:

- **44px 은 요소 자신의 높이로 만든다.** 손잡이·↑·↓ 에 `::before`·`-inset-*` 확장 **금지**.
- 순서 변경은 삭제보다 나쁘다 — **확인 창이 없다.** 잘못 눌리면 *엉뚱한 줄이 조용히 움직인다*.
  ↑↓ 가 위아래로 겹치면 **↓ 를 눌렀는데 아랫줄이 올라오는** 모양이 되고, 눈으로는 그게
  "내가 누른 결과"처럼 보인다.
- QA 는 **인접 행 버튼의 수직 겹침 0** 을 `elementFromPoint` 로 실측한다(눈으로 안 보인다).

## 7. 접근성 (버튼식이 ③의 대안이므로 여기서 끝내야 한다)

- **단일 포인터만으로 완결** — 경로 제스처 없음(2.5.1) · 끌기 없음(2.5.7)
- 손잡이에 `aria-label`(예: `조리 3단계 순서 이동`) · 들린 상태는 `aria-pressed`
- **이동 결과를 소리로 알린다** — `role="status"`(`aria-live="polite"`)에
  *"3단계가 2단계로 올라갔습니다"*. 화면만 바뀌면 스크린리더 사용자는 **아무 일도 안 일어난 것**이다
- 터치 타겟 44px(§6의 방식으로)
- 명암비는 [[task-018-contrast-tokens-app-wide]] 가 반영한 **현재 토큰 값**을 쓴다
  (`--ink2 #434942` · `--ink3 #656e65` · `--warn #8f630d`, 다크 `--ink3 #8e968d`).
  **`globals.css` 를 고치지 않는다**

## 8. 데모 합격 조건 (designer)

`docs/demo/task-020-step-reorder-v1.html` — 기준 데모와 같은 톤, **흉내가 아니라 실제로 동작**해야 한다.

1. **W-1 · W-2 두 안을 같은 데모 안에서 전환**해 비교할 수 있다
2. 단계 **8개 이상**으로 시작한다(6개로는 ↑↓ 연타 비용이 안 보인다)
3. 7번을 1번으로 옮기는 **탭 횟수를 두 안에 대해 화면에 표시**한다
4. 번호가 **움직인 직후 다시 매겨진다**(§2의 서버 규칙과 같은 결과)
5. 맨 위 ↑ · 맨 아래 ↓ 가 **disabled 로 남아 있다**(사라지지 않는다)
6. 이동 중 그 행의 **✕ 가 숨는다**
7. 입력칸에 글자를 넣은 뒤 이동해도 **글자가 그대로 따라간다**
8. `role="status"` 안내 문장이 **실제로 바뀐다**
9. **360 · 390 · 412 세 폭**에서 프레임 이탈 0 · 44px 미달 0 · 세로 스크롤 1곳
10. **인접 행 버튼 수직 겹침 0** 을 데모 안에서 측정해 보여 준다(§6)
11. 드래그를 **얹을 수 있는 자리**(손잡이 하나)가 설계에 남아 있음을 한 줄로 밝힌다
12. 50단계에 가까운 긴 목록에서 **어느 안이 먼저 무너지는지** 한 줄 평가

## 9. 범위 밖 (하지 않는다)

- **드래그앤드롭 구현 · 라이브러리 도입** — 2차. 하려면 `/신규도입`(ADP) 부터
- **AI 편집(task-019) 쪽 변경** — `step.move` 추가는 task-019 의 **결정 ④** 사안이다.
  여기서 건드리면 승인 대기 중인 데모 v2 가 어긋난다
- 재료 줄 순서 변경 — 재료는 순서에 의미가 약하다. 요청에 없다
- 상세 화면(읽기 전용) 변경 — 순서 변경은 **수정 시트** 안의 일이다
- **`globals.css` · `docs/design-spec.md` · `board.md` · `ACTIVE.md` · 기준 데모 ·
  task-018·task-019 의 모든 파일** — 다른 세션이 쓰고 있다. NFS 에 잠금이 없어 **조용히 덮어쓴다**

## 10. 관련 과거 이력 요약

- [[task-019-recipe-ai-edit]] — 같은 레시피 도메인, **승인 대기 중**. 연산이 `targetOrder` 로
  단계를 가리키므로 **번호 유지**가 이 task 의 제약이 된다(§4-2). 데모·사양 파일을 건드리지 않는다
- [[task-014-recipe-media-and-ingredient-nutrition]] — `IngredientRows` 의 폭 예산·히트영역
  결론이 여기 그대로 적용된다(§5·§6)
- [[task-018-contrast-tokens-app-wide]] — AA 명암비 전역 반영 **배포 완료**. 토큰 값을
  그대로 쓰고 `globals.css` 를 고치지 않는다
- `/이슈기록 관련 화면 데모 접근성 모바일` → **승인된 교훈 0건**(2026-10-31 실행). 인용할 ID 없음

## 판단 기록 (judge)

<!-- judge intake 결과를 Leader 가 기록 -->
- [2026-10-31 07:35] intake engine=jev → task_type=feature · risk=R1 · developer_model=sonnet · next=demo_first · demo=delta/designer(JV-ui_change) · actions=prepare_demo,request_demo_approval,assign_developer | overrides=- | fallback=- | tokens=1386

#### Leader 해석 — 한 건은 따르지 않는다(override), 한 건은 사용자 결정으로 올린다

**① 🔴 `developer_model=sonnet` 은 따르지 않는다 — `override: 프로젝트 범위 밖 판정`.**

[확실] 워크스페이스 `CLAUDE.md` 의 모델 배정 절은 judge 가 developer 모델을 정하는 것을
**`TheKaiwa 예외 (2026-10-03, ADP-001 D-10)`** 로 한정하고 *"다른 프로젝트는 위 표 그대로"*
라고 못박는다. TheMeal 은 그 표에서 **developer = Opus** 다. 또
`jev-judge/config.json` 의 `project_overrides` 에 **TheMeal 항목이 없다**(TheKaiwa·TheAdmin 뿐).
즉 **아무 결정도 TheMeal 의 모델 선택을 judge 에게 넘기지 않았다.**

→ **이 task 의 developer 는 Opus** 로 호출한다. (판정 자체가 틀렸다는 뜻은 아니다 —
complexity 1.03 은 이 작업 성격에 맞는 값이다. 다만 **모델 배정 권한을 옮기는 것은
사용자 결정**이고 그 결정이 없다.)

**② `complexityOpusAt` 기본값이 미승인 프로젝트에 적용되고 있다 — 사용자 결정으로 올린다.**

judge 가 짚은 원인이 맞다: `jev-judge/spec.mjs:14` 의 기본값 `complexityOpusAt: 1.5` 가
**`project_overrides` 가 없는 모든 jev 프로젝트에 적용된다.** 지금까지 가려져 있던 이유는
[[task-018-contrast-tokens-app-wide]]·[[task-019-recipe-ai-edit]] 접수에서 Jev 가
`fallback: budget_window_closed` 로 안 돌았고, **규칙 폴백의 기본값이 opus**(`MD-judge-failed-opus`)
였기 때문이다. **예산 창이 2026-10-30 부터 90일로 갱신되면서**(README D-11) Jev 가
실제로 돌기 시작했고(이번 호출 `engine=jev` · `fallback` 없음), 그러자 **TheMeal 이
결정 없이 sonnet 을 받았다.** 같은 일이 VoiceVault·TheThinker·TheRoute 등
jev 허용 프로젝트 전부에서 **낮은 복잡도 task 마다** 일어난다.

→ 조치는 셋 중 하나다: (ⓐ) 기본값을 "오버라이드 없는 프로젝트는 표 그대로"로 바꾼다 ·
(ⓑ) 프로젝트별로 `project_overrides` 를 명시한다 · (ⓒ) D-10 을 전 프로젝트로 확장한다.
**`/이슈기록` 등재 후보**(도메인 judge)이며 **ⓐ 가 Leader 권고**다 — 기본값이 결정을
앞지르지 않는 방향이기 때문이다. 이 task 는 ①로 비켜 가므로 **진행을 막지 않는다.**

**③ `roles` 의 `prompt-engineer?` 는 해당 없음.** 이 task 에 LLM 호출이 없다(TheMeal 팀에
prompt-engineer 역할 자체가 없다). designer → developer → reviewer → qa 로 간다.

**④ 데모 `delta` 수용.** `ui_change=behavior_change`(0.77)에서 나온 값이고
[§8 데모 합격 조건](#8-데모-합격-조건-designer) 12개를 그대로 요구한다 —
`delta` 가 요구 수준을 낮추는 근거로 쓰이지 않는다. `DM-kw-risky-cta` 가 같이 걸린 것은
요약의 "삭제"·"지우고" 때문으로 보이며, **이동 중 ✕ 를 숨기는 사양(§4-1)이 이미 그 지적에 답한다.**

**⑤ `risk=R1` 수용.** [[task-019-recipe-ai-edit]] 때처럼 부정문 키워드 오탐이 나지 않았다
(이번에는 요약에서 그 단어들을 아예 쓰지 않았다 — 그게 효과가 있었다).
R1 은 이 작업 성격에 맞다: 쓰기 경로 신규 0 · 저장 계약 변경 0 · 화면 한 곳.

- [2026-10-31 08:32] codex_gate/C1 engine=jev → codex_required=false · mode=- · focus=- · budget_rule=CX-limit-unknown-hold · codex_switch=on | overrides=- | fallback=- | tokens=933
- [2026-10-31 08:54] codex_gate/C2 engine=jev → codex_required=false(**wanted_before_budget=true**, budget=CX-limit-unknown-hold, mode=-, focus=-) · codex_switch=on · reviewer_doubt=0.91 | overrides=CX-limit-unknown-hold(field=codex_required) | fallback=- | tokens=988

#### Leader 판정 — C2 는 "불필요"가 아니라 "보류"다. 그래도 Codex 를 부르지 않는다

**C1 과 뜻이 다르다.** C1 은 `wanted_before_budget=false`(진짜 개입 대상이 아니다)였는데
**C2 는 `wanted=true` 인데 `CX-limit-unknown-hold` 로 막혔다.** 원인은 입력에
`remaining_limit_pct` 가 없고 `codex-review.sh limit` 이
`null · reason: stale · observed_at 2026-09-27` 이라는 것 — **C1 때 내가 올린 그 항목이
여기서 실제로 판정을 막았다.** `reviewer_doubt` 도 0.91 로 높다.

규약상 `codex_required=false` 이므로 호출 의무는 없고, *"`false` 인데 필요하다고 보면
사용자에게 묻는다"* 가 규칙이다. **나는 필요하다고 보지 않는다:**

1. 변경이 작고 **서버·저장 계약·스키마·전역 스타일에 닿지 않는다**(클라이언트 UI 4파일)
2. reviewer 가 **변이 시험 8종 · 실브라우저 3폭(n=50 포함) · 리스너 누수 · 승인 증적
   해시 대조**까지 했다 — 읽기 전용 정적 검토가 더할 것이 적다
3. **남은 실제 위험은 아무도 못 본 곳**이다: 인증된 실제 시트 · Android WebView 실터치 ·
   라이트 모드 · 한글 IME · 저장 왕복. **Codex 는 그중 하나도 못 보고 QA 가 본다**

`reviewer_doubt 0.91` 은 내가 `reviewer_summary` 에 **남은 우려 4건을 정직하게 적은 것**에
반응한 수치이고, 그 4건 중 3건은 2차 반영으로 닫혔다. 한도 값을 억지로 만들어 재실행하는
것은 순환이라 하지 않았다 — 갱신은 [[CAN-0023]] 과 함께 별도 항목으로 올린다.

#### 🔧 Leader 지시 정정 — 파일 이름 `stepRows.ts` → `stepOrder.ts` (developer 보고 수용)

내가 2차 지시에서 `stepRows.ts` 라고 쓴 것이 **틀렸다.** 같은 폴더의 `StepRows.tsx` 와
**대소문자만 다르다.** 이 맥의 NFS·미러가 **둘 다 대소문자를 구분하지 않아**
`RecipeFormSheet.tsx:39` 의 `from './StepRows'` 가 `stepRows.ts` 에 걸려 `typecheck` 가
exit 2 로 죽었다(`TS1192` + `TS1149 … differs only in casing`).

**운영 리눅스(ext4)는 대소문자를 구분하므로 거기선 통과하고 맥에서만 깨진다** — 가장
찾기 어려운 모양이다. developer 가 `stepOrder.ts` 로 바꾼 것이 맞다(선례
`ingredientNutrition.ts`↔`IngredientRows.tsx` 도 대소문자만 다르지 않다).
**규칙으로 남긴다: 같은 폴더에 대소문자만 다른 파일 이름을 두지 않는다.**

## Designer 기록

- [08:07] 데모 v1 작성 → `docs/demo/task-020-step-reorder-v1.html` · `check.mjs lint --expect task-020-v1` → **DEMO_LINT_PASSED**. 토큰 스냅샷 `src/app/globals.css@sha256:dae8dd78f1e2`(task-018 반영본). `src/**` 수정 0건.
- [08:07] 디자인 스킬: page-layout-designer · ui-component-builder · ui-design-reviewer · ui-accessibility-reviewer / 자체 점검 P0 0·P1 0·P2 2, a11y Critical 0·Major 0·Minor 1. (P2: W-2 에서 「여기」 상자 8개 동시 노출의 시각 부하 · 기준 데모 `.chip.accent` 의 accent/accent-soft 4.08:1 — 둘 다 범위 밖 보고. Minor: 「현재」 비교 프레임의 입력칸 9개가 포커스를 받는다 — 현재 화면을 그대로 보이는 것이 §1 의 목적이라 유지)
- [08:07] 설계 판단: 번호+손잡이를 **32px 한 버튼**(번호 13px + 3×2 점). 들린 행은 `accent` 채움 + `on-accent` 글자 — 글자를 accent, 배경을 accent-soft 로 두면 라이트 **4.08:1 로 AA 미달**이라 뒤집었다(4.80:1). 꺼진 ↑↓ 는 `opacity` 가 아니라 `ink3/surface2`(4.60:1)로 끈다. **`::before` 확장 0건** — 44px 은 요소 자신의 높이다(§6).
- [08:07] 실측(브라우저 실행, 360·390·412 × W-1·W-2 × 결정②on/off × 들린행 4종 = **48조합**): 프레임 이탈 0 · 44px 미달 0 · 세로 스크롤 프레임당 1곳 · 손잡이 글자 넘침 0 · **수직 겹침 0** · `elementFromPoint` 자기 점유 100% · 인접 틈새 집힘 0 · **최소 수직 간격 10.0px**(결정② 켜면 9.0px). 입력칸 폭은 §5 예산과 정확히 일치(360: 264/248/210 · 390: 294/278/240 · 412: 316/300/262).
- [08:07] 지문 검사 **12조합(상태 6 × 안 2) 전수 PASS** — 손으로 적은 기대값과 대조. task-019 의 "수치는 맞는데 DOM 에 요소가 없다" 재발 방지로 **측정보다 먼저** 돌렸고, 실제로 이 순서가 결함 3건(측정기 2건·구조 1건)을 잡았다: ① `elementFromPoint` 가 시트에 잘린 줄에서 거짓 실패 ② 멀리 떨어진 버튼 쌍까지 틈새 검사에 넣어 거짓 실패 ③ **`<div class="wrap">` 미닫힘**(브라우저가 자동 보정해 눈에 안 보였다).
- [08:07] 시연 실집계(사용자 탭과 같은 처리기 호출): **W-1 7탭 · W-2 2탭**, 둘 다 7번이 1번으로. 50단계: 한 화면 용량 14줄 → W-1 50탭 / W-2 2탭+들린 채 스크롤.
- [08:07] Leader 보고 항목: ① §4-3 「6탭/2탭」은 **세는 기준이 다르다**(같은 기준이면 7 대 2) ② §4-1 ④ 「다른 행 손잡이 탭 → 종료」는 **W-2 에서 성립하지 않는다**(그 손잡이가 이미 「여기로」다) ③ 결정 ②(들린 행 아래 「맨 위로·맨 끝으로」 한 줄)는 **범위 밖 추가 제안** — 기본 off ④ `+ 단계 추가` 가 현재 앱에서 44px 미달. **사양은 고치지 않았다.**

- [08:27] 구현 가이드 작성 → 아래 「구현 가이드 (developer 인계)」. 승인 데모 v1(`sha256 6312fb1d…`) 기준 · W-2 · 결정② 없음. 컴포넌트는 `StepRows.tsx` 로 분리(근거 §2), 상태는 `steps: {id,text}[]`(근거 §3 — `key={i}` 는 순서 변경과 같이 쓸 수 없다). `src/**` 수정 0건.

### 구현 가이드 (developer 인계) — 2026-10-31

**승인 데모: `docs/demo/task-020-step-reorder-v1.html` (v1 · `sha256 6312fb1de363…` · "W-2 로 승인" 08:17).**
구현이 이 파일과 다르게 보이거나 다르게 동작하면 **데모가 맞다.** 데모는 더 고치지 않는다.
확정 결정은 §0 그대로다 — **W-2(↑↓ + 목표 번호 탭) · 「맨 위로·맨 끝으로」 줄 없음.**

적용할 토큰 **이름**(값을 쓰지 않는다 · `globals.css` 수정 0):
`bg-surface` · `bg-surface2` · `bg-accent` · `bg-accent-soft` · `text-ink` · `text-ink2` · `text-ink3` ·
`text-on-accent` · `border-line` · `border-accent` · `border-transparent`.

#### 1. 레이아웃 설계 (한 줄)

바뀌는 영역은 **레시피 수정 시트의 「조리 단계」 Field 안쪽 하나**다. 위계는
`안내 한 줄 → role=status 한 줄 → 줄 목록 → + 단계 추가` 이고, 줄은 `[번호+손잡이 32] [입력 flex-1] [✕ 36 또는 ↑36·↓36]`
한 패턴만 쓴다. 시트·탭·다른 화면은 건드리지 않는다.

#### 2. 컴포넌트 경계 — `StepRows.tsx` 로 뽑는다 (결정·근거)

**`src/components/recipes/StepRows.tsx` 신규.** `RecipeFormSheet.tsx:789-823` 블록을 옮긴다.
근거 셋(과분리인지 검토한 결과 분리가 맞다):

1. **`IngredientRows.tsx` 선례와 같은 자리·같은 프롭 모양**(`rows`/`onRows`)이다. 같은 시트의 바로 위 Field 가
   이미 분리돼 있는데 그 아래만 인라인으로 두면 두 줄 UI 의 폭·히트영역 규칙이 두 곳에 갈라져 적힌다.
2. **들린 행 상태(`lifted`)는 폼의 값이 아니다.** `RecipeFormSheet` 는 이미 useState 20여 개와
   "열 때마다 되채우는" 리셋 효과(`:214`)를 들고 있다. 거기에 전이 상태를 더하면 **리셋 목록에 한 줄
   더 적어야 하고, 그 줄을 빠뜨리면 다른 레시피를 열었을 때 3번 줄이 들린 채로 열린다.**
   `RecipeFormSheet` 는 `:266` 에서 `if (!target) return null` 이라 **시트를 닫으면 자식이 언마운트**되므로,
   `lifted` 를 자식이 들면 리셋이 **공짜로** 맞는다.
3. 줄 하나에 붙는 것이 늘어난다(손잡이·↑·↓·✕·`role=status`·포커스 복구). 인라인으로 두면 888행 파일이
   960행을 넘고, 이 작업의 위험이 전부 그 안에 섞인다.

> 상태가 `steps: string[]` 하나뿐이라 단순하다는 지적은 맞다 — 그래서 **파일만 나누고 상태는 그대로 부모가 든다.**
> `lifted` 만 자식 것이다.

#### 3. 상태 — `steps` 를 `{ id, text }[]` 로 바꾼다 (저장 계약은 그대로)

지금은 `useState<string[]>` + `key={i}` 다(`:136`, `:789`). **순서 변경과 같이 쓰면 안 되는 조합이다.**

- `key={i}` 는 DOM 을 **자리로** 재사용한다. 줄이 움직이면 **입력칸은 제자리에 남고 글자만 옆칸으로 옮겨간다.**
  소프트 키보드가 올라온 채 ↑ 를 누르면 **포커스가 남은 그 입력칸의 글자가 다른 단계 문장으로 바뀐다** —
  §6 이 경고한 "눈에 안 보이는 엉뚱한 줄" 과 같은 종류다.
- 그래서 **줄마다 고정 id** 를 두고 `key={row.id}` 로 그린다. 움직이면 React 가 DOM 노드를 옮기므로
  글자·캐럿·포커스가 그 줄에 붙어 따라간다(데모 조건 7).

```
export type StepRow = { id: string; text: string }
export function emptyStep(): StepRow            // id 는 모듈 카운터 또는 randomUUID
export function stepRowsFrom(texts: string[]): StepRow[]
export function stepTexts(rows: StepRow[]): string[]
```

- **id 는 DOM 에 내보내지 않는다** — React `key` 전용. `aria-label`·`id` 속성은 전부 **자리 번호(`i + 1`)** 를 쓴다
  (그래야 움직인 직후 번호가 바로 맞는다). id 가 DOM 에 안 나가므로 SSR 하이드레이션 불일치도 없다.
- ❌ **`steps: string[]` 를 두고 `stepIds: string[]` 를 나란히 두지 마라.** 두 배열을 같이 움직여야 하는
  구조는 한쪽을 빠뜨리는 순간 조용히 갈라진다(이 프로젝트의 파생상태 원칙 그대로다).
- `lifted: string | null`(자식 `useState`). **렌더에서 유효성을 검사한다** — `rows` 에 그 id 가 없으면
  `null` 로 취급한다. 저장된 플래그가 아니라 배열에서 파생되는 값으로 둔다.

`RecipeFormSheet.tsx` 수정은 네 줄 + 블록 교체뿐이다:

| 위치 | 지금 | 바꿀 것 |
|---|---|---|
| `:136` | `useState<string[]>([''])` | `useState<StepRow[]>([emptyStep()])` |
| `:232` | `setSteps([''])` | `setSteps([emptyStep()])` |
| `:253` | `setSteps(r.steps.length ? r.steps.map(s => s.text) : [''])` | `setSteps(stepRowsFrom(r.steps.length ? r.steps.map(s => s.text) : ['']))` |
| `:583` | `steps: steps.map(t => t.trim())…` | `steps: stepTexts(steps).map(t => t.trim())…` **(이하 그대로)** |
| `:788-823` | 인라인 블록 | `<StepRows rows={steps} onRows={setSteps} />` |

#### 4. 마크업·클래스 대응표 (데모 → Tailwind v4)

데모 class 는 왼쪽, 실제로 쓸 유틸리티는 오른쪽이다. **색은 토큰 이름만** 쓴다.

| 데모 | Tailwind v4 | 비고 |
|---|---|---|
| `.stlist` | `flex min-w-0 flex-col gap-2` | 지금 코드와 같다(행 간격 8) |
| `.stitem` | `min-w-0 rounded-xl` | 줄 하나를 감싸는 div(들림 배경을 받을 자리) |
| `.stitem.on` | `bg-accent-soft shadow-md` | 데모 `--lift-sh` 에 가장 가까운 기본 그림자. **새 토큰을 만들지 않는다** |
| `.strow` | `flex min-w-0 items-center gap-1.5` | 지금 코드와 같다(gap 6) |
| `.hd` | `flex h-11 w-8 flex-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[9px] border border-line bg-surface2 text-ink2` | **32×44**. `h-11`=44 · `w-8`=32 · `gap-0.5`=2 |
| `.hd .nm` | `text-[13px] font-semibold leading-none tabular-nums` | `tabular-nums` 를 빼지 마라 — 2자리(10~50)에서 번호가 흔들린다 |
| `.hd .gp` | `block h-[5px] w-[11px]` + `style={{ backgroundImage:'radial-gradient(currentColor 40%, transparent 46%)', backgroundSize:'3.7px 2.7px' }}` | 3×2 점. `currentColor` 라 상태색을 따라간다. **인라인 style 은 여기서만 허용** — 폭·레이아웃이 아니라 칠하기 값이고, 임의값 유틸리티로 쓰면 콤마 때문에 깨진다. `aria-hidden` |
| `.hd.on` | `border-accent bg-accent text-on-accent` | 글자를 accent·배경을 accent-soft 로 뒤집지 마라 — 라이트에서 **4.08:1 로 AA 미달**이다(이 조합은 4.80:1) |
| `.hd.tg` (W-2 목표) | `border-[1.5px] border-dashed border-accent bg-accent-soft text-ink` | `box-sizing:border-box` 라 1.5px 로 굵어져도 **32×44 가 안 변한다**. 글자는 `text-ink`(13.45:1), 색 의미는 점선이 진다 |
| `.hd.tg .lb` / `.nm` | `text-[11px] font-bold leading-none tracking-[-0.03em]` / `text-[11.5px] font-medium` | 「여기」 + 번호 두 줄 |
| `.sti` | `h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-accent` | **지금 코드 그대로** |
| `.mvg` | `flex flex-none gap-0.5` | ↑↓ 묶음, 사이 2px |
| `.mv` | `grid h-11 w-9 flex-none place-items-center rounded-[10px] border border-line bg-surface text-[17px] leading-none text-ink2` | **36×44** |
| `.mv.off` | `border-transparent bg-surface2 text-ink3` + `disabled` | **`opacity` 로 끄지 마라** — 명암비가 무너진다. 이 조합이 4.60:1 |
| `.del` | `grid h-11 w-9 flex-none place-items-center rounded-lg text-ink3` | **지금 코드 그대로**(들린 줄에서는 렌더하지 않는다) |
| `.live` | `rounded-[9px] bg-surface2 px-2.5 py-2 text-[12px] tabular-nums text-ink2 [word-break:keep-all]` | `role="status" aria-live="polite"` |
| `.live.act` | `bg-accent-soft text-ink` | 들린 동안 |
| `.hint` | `text-[11.5px] text-ink3 [word-break:keep-all]` | 「번호를 누르면 그 단계를 들어 위·아래로 옮깁니다.」 |
| `.addst` | **지금 코드 그대로** (`self-start py-1.5 text-[13px] font-medium text-accent`) | 아래 §9 ④ 참조 — 데모는 44px 이지만 **이번 범위가 아니다** |

줄 구성(데모 `itemHTML`):

```
<div key={row.id} class=".stitem(.on)">
  <div class=".strow">
    {손잡이 .hd}  {입력 .sti}  {들렸으면 .mvg(↑↓) · 아니면 .del(✕)}
  </div>
</div>
```

목록 컨테이너에는 `role="group" aria-label="조리 단계"` 를 준다.
데모는 `aria-labelledby="lb-steps"` 였지만 공용 `Field`(`common/ui.tsx:111`)가 label 에 id 를 주지 않는다 —
**`ui.tsx` 를 고치지 않기 위해** 같은 결과의 `aria-label` 로 쓴다(화면 변화 0).

#### 5. 🔴 히트영역 — 44px 은 요소 자신의 높이다

손잡이·↑·↓·✕ 에 **`::before`·음수 inset(`-inset-*`)·`before:-inset-2.5` 확장 금지.** 전부 `h-11` 로 만든다.

이유: 행 46 · 버튼 44 · 행 간격 8 → **이웃 버튼과 실제 거리가 10px 뿐이다**(`IngredientRows.tsx:23-28`).
사방 10px 관용 확장을 걸면 위아래가 정확히 겹치고 **DOM 상 뒤에 오는 요소가 hit-test 를 이긴다.**
순서 변경은 삭제보다 나쁘다 — **확인 창이 없어서 엉뚱한 줄이 조용히 움직인다.**

`StepRows.tsx` 머리에 **이 문장을 주석으로 남긴다**(관용 확장을 습관으로 다시 넣지 못하게):

```
/**
 * 🔴 히트영역을 ::before 로 넓히지 마라 — 44px 은 요소 자신의 높이다.
 * 행 46 · 버튼 44 · 행 간격 8 이라 이웃 버튼과의 실제 거리가 10px 뿐이다. 이 코드베이스의
 * 관용 확장(`Check.inRow` 의 `before:-inset-2.5`, 사방 10px)을 여기 쓰면 위아래로 정확히
 * 겹쳐서 DOM 상 뒤 요소가 hit-test 를 이긴다. 순서 변경은 삭제보다 나쁘다 — 확인 창이 없어
 * 엉뚱한 줄이 조용히 움직이고, 눈으로는 "내가 누른 결과"처럼 보인다.
 * (IngredientRows.tsx:23-28 과 같은 결함, 달력에서 실제로 났다. 데모 §5 가 elementFromPoint 로
 *  겹침 0·최소 수직 간격 10.0px 를 실측했다.)
 */
```

#### 6. 고정폭 숫자 (세 폭에서 이 값이 지켜져야 한다)

| 항목 | 값 |
|---|---|
| 평상 행 고정폭 합 | **80** = 손잡이 32 + gap 6 + gap 6 + ✕ 36 |
| 들린 행 고정폭 합 | **118** = 손잡이 32 + gap 6 + gap 6 + ↑ 36 + gap 2 + ↓ 36 (**✕ 숨김**) |
| 행 간격 | **8** (`gap-2`) |
| 행 높이 | **46** (`.sti` = `h-[46px]`) |
| 누르는 요소 높이 | **44** (`h-11`) |
| 입력칸 결과폭 | 360: 264(현재)/248(평상)/210(들림) · 390: 294/278/240 · 412: 316/300/262 |

줄어드는 칸은 **입력칸 하나**다 — 나머지는 전부 `flex-none`, 입력칸에 `min-w-0`.

#### 7. 문구 정본 (데모 문자열을 **그대로** 쓴다)

`aria-label` — 손잡이 세 상태:

| 상태 | 문구 |
|---|---|
| 평상 | `조리 {n}단계 순서 이동` |
| 들림 | `조리 {n}단계 이동 중 — 눌러서 이동 끝내기` |
| W-2 목표 | `조리 {n}단계 자리로 옮기기` |

- 들림·평상 손잡이에는 `aria-pressed={lifted}`. **목표 버튼에는 `aria-pressed` 를 붙이지 않는다**(토글이 아니다).
- ↑ `조리 {n}단계를 위로` · ↓ `조리 {n}단계를 아래로` — 보이는 글자는 `↑`/`↓` 를 `aria-hidden` 으로.
- 입력 `조리 {n}단계` · 삭제 `조리 {n}단계 삭제`(지금과 같다).

`role="status"` 문장 4종:

```
idle        이동할 단계의 번호를 누르세요.
lift(W-2)   {n}단계를 들었습니다. 위로·아래로 또는 옮길 자리의 번호를 누르세요.
move        {from}단계가 {to}단계로 올라갔습니다.     // to < from
            {from}단계가 {to}단계로 내려갔습니다.     // to > from
drop        이동을 마쳤습니다. 지금 {n}단계입니다.
```

안내 한 줄(`.hint`): `번호를 누르면 그 단계를 들어 위·아래로 옮깁니다.`

#### 8. `role="status"` — 노드를 갈아끼우지 않는다

목록은 전량 다시 그려도 이 줄은 **같은 노드에서 글자만 바뀌어야 한다.** 노드가 교체되면 스크린리더가
변화를 못 읽고, 화면만 바뀐 것과 같아진다. React 에서 보장하는 방법:

- **목록 밖**, Field 안의 **고정된 자리**에 **항상** 렌더한다. `{msg ? <p…/> : null}` 금지(언마운트 → 재마운트).
- `key` 를 주지 않거나 상수로 둔다. 조건에 따라 **형제 순서가 바뀌지 않게** 한다(앞의 `.hint` 도 항상 렌더).
- 자식은 **텍스트 하나**(`{liveMsg}`)만. 안에 조건부 엘리먼트를 넣으면 텍스트 노드가 재생성된다.
- `className` 토글(`.live.act`)은 안전하다 — 속성 변경은 노드를 바꾸지 않는다.
- `liveMsg` 는 `useState<string>`(기본값 idle)로 들고, **이동과 같은 핸들러에서 같이 set** 한다.
  `lifted` 만으로 파생할 수 없다 — "7단계가 6단계로" 는 그 순간의 from/to 를 알아야 한다.

#### 9. 입력 포커스·캐럿

- 입력은 **controlled** 로 유지하고 `onChange` 에서 그 줄의 `text` 만 고친다. **`trim()`·`filter(Boolean)` 을
  onChange 에서 하지 마라** — 값이 입력과 달라지면 캐럿이 끝으로 튄다. 다듬기는 지금처럼 **제출 때만**(`:583`).
- `key={row.id}` 이므로 줄이 움직여도 입력 노드가 같이 옮겨간다 → 글자·캐럿이 그 줄에 붙어 간다.
  **`key={i}`·`key={text}` 로 돌아가지 마라.**
- **이동 뒤 포커스를 눌렀던 버튼에 되돌린다.** 데모는 `innerHTML` 재생성이라 포커스를 다루지 않았는데,
  React 에서도 ↑↓ 는 들린 줄에서만 렌더되므로 **움직인 자리에서 버튼이 새로 마운트돼 포커스가 body 로 떨어진다.**
  그러면 키보드 사용자가 ↑ 를 연타할 수 없다. → 핸들러에서 `pendingFocus.current = { id, want: 'up' | 'down' }`
  를 남기고, 렌더 뒤 `useEffect` 에서 `data-step-focus="{id}:{want}"` 를 찾아 `focus()` 한다.
  **그 버튼이 꺼졌으면(맨 위·맨 끝 도달) 그 줄의 손잡이로** 보낸다(꺼진 버튼에 포커스를 두면 또 날아간다).
  시각 변화 0 이고 데모 범위를 넓히지 않는다 — **a11y 상 필요한 추가**다(§13 ①로 보고).

#### 10. 조작 — 이동 모드 (W-2)

```
손잡이 탭
  · 그 줄이 들린 줄이면        → 내려놓기(drop)  + msgDrop
  · 다른 줄이 들려 있으면      → 「여기로 옮기기」(drop-to)   ← W-2 핵심
  · 아무것도 안 들려 있으면    → 들기(lift) + msgLift
↑ / ↓          한 칸 이동 + msgMove        (맨 위 ↑ · 맨 아래 ↓ 는 disabled 로 남는다)
시트 빈 곳 탭   → 내려놓기 + msgDrop
```

- **이동은 「끼워 넣기」다 — 맞바꾸기가 아니다.** 순수 함수 하나로 두고 **먼저 빼고 나서 넣는다**:
  `const it = arr.splice(from,1)[0]; arr.splice(clamp(to,0,arr.length),0,it)`.
  순서를 뒤집으면 아래로 옮길 때 한 칸 어긋난다. 7번을 들고 1번을 누르면 **7번이 1번 자리로 들어가고
  나머지가 한 칸씩 내려간다**(누르지도 않은 1번이 7번 자리로 날아가면 틀린 구현이다).
- `to` 는 **그 목표 줄의 현재 인덱스**를 그대로 쓴다(들린 줄을 포함해 센 값). 위 splice 순서면 그대로 맞다.
- **한 번에 한 줄만 들린다.** `lifted` 는 하나뿐이다.
- 들린 줄은 **✕ 를 렌더하지 않는다**(숨기는 게 아니라 ↑↓ 로 교체).
- 맨 위 ↑ · 맨 아래 ↓ 는 **사라지지 않고 꺼진다**(`disabled` + `.mv.off`). 사라지면 버튼 자리가 줄마다 달라져
  연타하던 손가락이 ✕ 를 누른다.
- **시트 빈 곳 탭**: `lifted != null` 인 동안만 `document` 에 `pointerdown` 리스너를 달고, 목록 루트
  (`listRef.current.contains(e.target)`)가 아니면 내려놓는다. 언마운트·내려놓기에서 반드시 해제한다.
  `click` 이 아니라 `pointerdown` 이고 `preventDefault` 하지 않는다(입력 포커스를 막으면 안 된다).
  `Sheet.tsx`·`RecipeFormSheet` 에 핸들러를 추가하지 않는다 — 결합을 늘릴 필요가 없다.
- **단계가 1개면 손잡이를 `disabled`** 로 두고 `.mv.off` 와 같은 색(`border-transparent bg-surface2 text-ink3`)을 쓴다.
  옮길 자리가 없는데 들리면 lift 안내문이 "옮길 자리의 번호를 누르세요"라고 **거짓말을 한다**(§13 ②로 보고).
  2개 이상이면 평상 그대로다.

#### 11. 번호를 유지하는 이유 (손잡이로 갈아끼우지 않는다)

[[task-019-recipe-ai-edit]] 의 AI 편집 연산이 `targetOrder` 로 단계를 가리킨다 — 화면에 번호가 없으면
AI 제안의 "2단계"가 어느 줄인지 사용자가 못 찾는다(§4-2). 그래서 번호와 손잡이를 **한 버튼 32px** 에 합쳤다.

#### 12. 저장 경로 — 바꾸지 않는다

배열 순서만 바뀐 채 **기존 수정 요청** 그대로 나간다(`:583` 의 `trim → filter → {order:i+1,text}`).
서버 `parseSteps`(`src/lib/recipes/dto.ts:395`)가 **배열 순서로 번호를 다시 매긴다.**
→ **스키마 변경 0 · API 변경 0 · 새 필드 0 · 마이그레이션 0.** 상한도 그대로(`STEPS_MAX_COUNT=50` · `STEP_TEXT_MAX=500`).

#### 13. 데모와 다른 점 / 구현하지 않을 것

**데모와 다르게 가는 2건 — Leader 보고 항목이다**(사양을 고치지 않았다):

1. **이동 뒤 포커스 복구**(§9) — 데모에 없다. 데모는 `innerHTML` 재생성이라 포커스를 다루지 않았다.
   화면 변화 0, 키보드 연타를 위해 필요하다.
2. **단계 1개일 때 손잡이 `disabled`**(§10) — 데모는 1개에서도 들린다(↑↓ 둘 다 꺼진 채). 그 상태의 안내문이
   있지 않은 선택지를 가리키므로 꺼 두는 쪽을 택했다. 새 문구를 만들지 않는 유일한 방법이다.

**구현하지 않는다:**

- 결정② 「맨 위로·맨 끝으로」 — 데모의 `.scrow`·`.sc-btn`·`act('top'|'bottom')` 은 **대상이 아니다**
- 데모의 **W-1/W-2 전환**(검토용 비교 장치) — 구현 모드는 **W-2 하나**다
- 드래그앤드롭·드래그 라이브러리 — 2차(`/신규도입` ADP 선행). 손잡이 하나에 얹을 자리만 남긴다
- 재료 줄 순서 변경 · 레시피 **상세(읽기 전용)** 화면
- `+ 단계 추가` 의 44px 미달 — **범위 밖 보고 건.** 지금 클래스(`py-1.5`)를 그대로 둔다.
  데모는 44px 이라 **여기만 데모와 다르게 보인다** — QA 는 이것을 결함으로 올리지 않는다
- 기준 데모 `.chip.accent` 명암비(task-018 후속) · `globals.css` · `docs/design-spec.md` · task-018·019 의 파일

#### 14. 생성·수정 파일

| 파일 | 작업 |
|---|---|
| `src/components/recipes/StepRows.tsx` | **신규** — `StepRow`·`emptyStep`·`stepRowsFrom`·`stepTexts` + 기본 내보내기 |
| `src/components/recipes/RecipeFormSheet.tsx` | §3 표의 네 줄 + `:788-823` 블록 교체 |

그 외 **0건**(prisma·API·`globals.css`·`ui.tsx`·`Sheet.tsx` 모두 손대지 않는다).

#### 15. 구현 순서

1. `StepRows.tsx` 골격 + `StepRow` 타입·헬퍼 3개 + 🔴 머리 주석(§5)
2. 순수 함수 `movedRows(rows, id, to)` — **먼저 빼고 나서 넣기**(§10)
3. 평상 줄 렌더(손잡이·입력·✕) → `RecipeFormSheet` 네 줄 교체 → `npm run build` 로 타입 확인
4. `lifted` + 들린 줄(↑↓·✕ 제거·`.stitem.on`) + 맨 위·맨 끝 `disabled`
5. `role="status"` 한 줄 + 문구 4종(§7·§8)
6. W-2 목표 손잡이(`.hd.tg`)와 `drop-to`
7. 시트 빈 곳 탭 종료(`pointerdown`) · 단계 1개 `disabled`
8. 포커스 복구(§9)
9. 360·390·412 자체 확인 → QA 인계

#### 16. QA 가 실행할 체크리스트 초안

**측정 방법은 데모의 것을 그대로 재사용한다** — `docs/demo/task-020-step-reorder-v1.html` 의
`hitProbe()`·`insideScroller()`(1061~1160행)와 `diag()`(1163행~)를 복사해 쓴다.
🔴 **거짓 실패를 막는 필터 셋을 반드시 같이 가져간다**(1차 측정에서 실제로 셋 다 거짓 실패를 냈다):

1. **창 안쪽만** — `r.top >= 2 && r.bottom <= innerHeight - 2`. 화면 밖이면 `elementFromPoint` 가 전부 `null` 이라
   "겹침 있음"처럼 보인다. 버튼이 4개 미만 걸리면 **측정하지 않았다**고 적는다
2. **스크롤 영역 안쪽만**(`insideScroller`) — 시트에 잘린 마지막 줄은 버튼 아래쪽이 패널 밖이라 패널 밖 요소가 집힌다
3. **인접 쌍만**(가로로 겹치고 `gap <= 16px`) — 멀리 떨어진 쌍을 넣으면 그 사이의 다른 버튼이 집혀 거짓 실패

| # | 항목 | 통과 기준 |
|---|---|---|
| 1 | 지문 — 평상(들린 줄 없음) | 손잡이 9 · ↑0 · ↓0 · 꺼짐 0 · ✕9 · 여기 0 · `role=status` = idle |
| 2 | 지문 — 1행 들림 | 손잡이 9 · ↑1 · ↓1 · **꺼짐 1** · ✕8 · **여기 8** · 들린 줄 1번 |
| 3 | 지문 — 중간행(4번) 들림 | ↑1 · ↓1 · 꺼짐 **0** · ✕8 · 여기 8 · 들린 줄 4번 |
| 4 | 지문 — 마지막행(9번) 들림 | ↑1 · ↓1 · **꺼짐 1** · ✕8 · 여기 8 · 들린 줄 9번 |
| 5 | 지문 — 이동 직후(7→6) | 들린 줄 **6번** · 그 줄 번호 표시 **6** · `role=status` = `7단계가 6단계로 올라갔습니다.` |
| 6 | 지문 — 글자 넣고 이동 | 입력한 글자가 **들린 줄에 그대로** · 번호만 다시 매겨짐 |
| 7 | 경계 — 단계 **2개** | 1행 들림: ↑ 꺼짐·↓ 켜짐·여기 **1** / 2행 들림: ↑ 켜짐·↓ 꺼짐 |
| 8 | 경계 — 단계 **1개** | 손잡이 `disabled` · 들리지 않음 · ✕ 1 · `role=status` = idle |
| 9 | 히트영역 | 자기 점유 **100%** · 수직 겹침 **0** · 틈새 가운데에서 집히는 버튼 **0** · 절대위치 `::before` **0** · 최소 수직 간격 **10.0px** |
| 10 | 3폭(360·390·412) | 프레임 이탈 **0** · 44px 미달 **0**(`+ 단계 추가` 제외 — §13) · 세로 스크롤 **1곳** · 손잡이 번호 넘침 0(2자리 포함) |
| 11 | 입력칸 폭 | 360: 248(평상)/210(들림) · 390: 278/240 · 412: 300/262 |
| 12 | 끼워 넣기 | 7번을 들고 1번 「여기」 탭 → 7번이 **1번**, 나머지 한 칸씩 **내려감**(1번이 7번 자리로 날아가면 **FAIL**) |
| 13 | 글자 따라감 | 7번에 글자 입력 → ↑ 3번 → 글자가 **그 줄과 함께** 4번 자리에 · 다른 줄 글자 바뀜 0 |
| 14 | `role=status` | 같은 노드(`role`·`aria-live` 유지)에서 **글자만** 바뀜 · 목록 **밖**에 있음 · 4종 문장이 실제로 전환 |
| 15 | 포커스 | ↑ 연타 시 포커스가 **움직인 줄의 ↑** 에 남는다 · 맨 위 도달 시 그 줄 **손잡이**로 · body 로 떨어짐 **0** |
| 16 | 종료 경로 | 들린 손잡이 재탭 · 시트 빈 곳 탭 **두 가지뿐** · **다른 줄 손잡이는 「여기로 옮기기」**(종료 아님) |
| 17 | 저장 | 순서만 바꿔 저장 → 상세 화면 번호가 **1,2,3…** 으로 연속(중복·구멍 0) · 글자 유실 0 |
| 18 | 다크 | 라이트·다크 둘 다에서 들린 줄 글자가 읽힌다(`accent`/`on-accent`) · 꺼진 ↑↓ 가 보인다 |

구현 중 사양과 다르게 가야 한다고 보이면 **고치지 말고 Leader 에게 보고**한다.
## Developer 기록

- [08:40] 구현 완료. 승인 데모 v1(`sha256 6312fb1d…` — **대조 후에도 그대로**, 수정 0) 기준 · W-2 · 결정② 없음.
  파일 2개: `src/components/recipes/StepRows.tsx` **신규 360줄** · `RecipeFormSheet.tsx` **+9/−40**(네 줄 교체 + 블록 → `<StepRows>`).
  `prisma/**` · `src/lib/**` · API 라우트 · `globals.css` · `ui.tsx` · `Sheet.tsx` **수정 0건**(실측 `git status`).
- [08:40] 🔴 `steps` 를 `{id,text}[]` 로 바꿨다(§0-3). `key={row.id}` 이고 **id 는 DOM 에 안 나간다** —
  `aria-label`·표시 번호는 전부 자리 번호(`i+1`)다. `stepIds` 별도 배열 안은 쓰지 않았다.
  제출 페이로드는 `stepTexts(steps)` 를 지나 **`string[]` 그대로**이고 서버 `parseSteps` 가 번호를 다시 매긴다.
- [08:40] 🔴 히트영역: `::before`·음수 inset **0건**(측정으로 확인 — 아래 ⑨-a). 44px 은 전부 요소 자신의 높이(`h-11`).
  가이드 §5 가 적어 준 경고 문장을 `StepRows.tsx` 머리 주석에 그대로 넣었다.
- [08:40] §0-2 의 2건 둘 다 넣었다 — ① 이동 뒤 포커스 복구(`pendingFocus` + `data-step-focus="{id}:{up|down}"`,
  꺼진 버튼이면 그 줄 손잡이로) ② `rows.length < 2` 면 손잡이 `disabled`(`canLiftRows`).
  들림은 **저장 플래그가 아니라 파생값**이다(`liftedOf(rows, liftedId)` — 줄이 지워지거나 1개로 줄면 자동 해제).
- [08:40] 검증 ①: `npm run lint` **exit 0**(경고 38건 전부 기존 — 내 두 파일에 신규 0건, RecipeFormSheet `:218` 경고는
  건드리지 않은 리셋 효과) · `npm run typecheck` **exit 0 무출력** · `npm run build` **exit 0**(`error TS`·`Failed` 0건).
- [08:40] 검증 ②: 단위 테스트 신규 `__tests__/stepRows.test.ts` **13/13 PASS** —
  `movedRows` 끼워넣기(맞바꾸기면 FAIL 되는 단정 포함)·경계 `to<0`·`to>len`·모르는 id·원본 불변 ·
  `stepRowsFrom↔stepTexts` 왕복 · n=1·n=2 · `canLiftRows`·`liftedOf` · 안내 문장 4종 글자 대조.
  전체 `npm test` 800건 중 **22건 실패는 전부 환경 탓**이고 내 변경과 무관하다(`src/lib/analysis`·`share`·`inventory`·
  `lib/recipes` — ⓐ macOS `TMPDIR` 가 `/var/folders`↔`/private/var/folders` 심볼릭이라 `DATA_ROOT` 접두 검사가 거부 15건
  ⓑ `.env` 의 리눅스 `DATA_ROOT` `/home/brownjeon` 가 이 맥에 없어 `mkdir ENOENT` 7건). `src/components/recipes` 실패 **0건**.
- [08:40] 검증 ③ HTTP: `next start -p 3019`(**포트 3009·pm2 쓰기 명령 미사용**) → `Ready in 119ms` ·
  `/login` **200** · `/recipes` **307**(미들웨어 가드 정상). **시트까지는 못 갔다** — 구글 OAuth 세션이 없고
  세션 토큰을 임의로 발급하지 않았다. 끝나고 서버 종료·포트 3019 해제 확인.
- [08:40] 검증 ④ 데모 대조(§16): 인증 없이 시트에 못 가므로 **StepRows 를 jsdom 에 마운트해 DOM 지문을 실측**했다
  (일회용 스크립트 `~/.node-local/themeal/t020-probe.mts` — 저장소 밖, `jsdom` 은 미러에 `--no-save`).
  **33/33 PASS**: ①평상 n=9(손잡이9·↑0·↓0·꺼짐0·✕9·여기0·idle) ②1행 들림(↑1·↓1·꺼짐1·✕8·여기8) ③4행(꺼짐0)
  ④9행(꺼짐1) ⑤7→6 이동 후 번호 재매김 `1..9`·안내문 ⑦n=2 양끝 ⑧n=1 손잡이 disabled·들리지 않음·idle
  ⑨-a **관용 확장 0건**·32×44·36×44·gap 2·입력 46·gap-2·버튼 전부 `flex-none` ⑫**끼워 넣기 실측**
  (7번 들고 「여기1」 → `7,1,2,3,4,5,6,8,9` — 맞바꾸기면 여기서 FAIL) ⑬글자 따라감(다른 줄 글자 변화 0)
  ⑭`role=status` **같은 노드·목록 밖·자식 텍스트 1개**·글자만 교체 ⑮포커스가 움직인 줄의 ↑ 에 남음 ⑯목록 밖 탭 종료 ⑱accent/on-accent.
- [08:40] 🔎 **트러블슈팅(재발 가능)** — 이 맥에는 미러 `~/.node-local/themeal/node_modules` 가 아예 없었다(lint·build 전부 불가).
  원인은 `package.json` 의 `@workspace/{auth-oauth,mail}` 이 **리눅스 절대경로 `file:/home/brownjeon/NFS/...`** 를 가리켜
  `npm install` 이 ENOENT 로 죽는 것. 해법(저장소 **무수정**): 미러의 package.json 사본에서 그 두 줄만 빼고 `npm install` →
  `/Volumes/homes/brownjeon/project/shared/{auth-oauth,mail}` 를 `node_modules/@workspace/` 로 **rsync 복사**
  (`.npmrc install-links=true` 와 같은 모양이고, 두 패키지는 `peerDependencies` 뿐이라 추가 설치가 없다) → package.json 복원 → `prisma generate`.
  `npm install` 을 다시 돌리면 `@workspace/*` 가 extraneous 로 **지워지므로 매번 다시 복사**해야 한다.
- [08:40] 🔎 jsdom 하네스에서 **실제로 틀린 측정 1건을 잡았다** — `root.render(<Harness n={2}/>)` 는 같은 컴포넌트
  타입이라 React 가 인스턴스를 재사용하고 `useState` 초기화가 다시 돌지 않는다 → 9줄 상태가 그대로 남아
  "n=2 인데 안 들린다"는 **거짓 실패**가 났다. `key` 를 바꿔 새 인스턴스로 마운트해야 한다.
  (designer 가 "측정보다 지문 검사를 먼저"로 결함 3건을 잡은 것과 같은 종류다.)
- [08:40] Leader 보고: **사양·데모와 다르게 간 곳은 §0-2 의 2건 외에 없다.** 범위를 넘을 뻔한 자리 2곳은
  대리 결정하지 않고 보고했다(① 목록 밖 탭의 경계를 안내문 줄 **밖**으로 둬 데모의 "빈 곳 탭"과 맞췄고
  `+ 단계 추가` 는 데모처럼 들림을 유지한다 ② `+ 단계 추가` 44px 미달은 §13 대로 **그대로 뒀다**).
  `20-Log` 는 Leader 지시(쓰기 범위)에 따라 **쓰지 않았다.**

### 2차 반영 — reviewer PASS 후속 4건 (2026-10-31)

- [09:35] Leader 지시 4건 반영. **파일 4개**: `stepOrder.ts` **신규 127줄** · `StepRows.tsx` 360→**348줄**
  (순수 함수 61줄이 빠지고 ①②의 WHY 주석이 들어왔다) · `__tests__/stepRows.test.ts` → **`stepOrder.test.ts`**
  로 이름 바꾸며 142→**243줄**(테스트 13→**23건**) · `RecipeFormSheet.tsx` **수정 0건**(아래 ③ 재수출).
  `prisma/**` · `src/lib/**` · `src/app/**` · `globals.css` · 데모 파일 **수정 0건**(실측 `git status`).
  커밋·push·배포·`pm2` 쓰기 명령·포트 3009 점유 **0건**.

- [09:35] 🔴 **④ 를 먼저 확인했다(지시 순서대로).** 미러 루트에 developer 가 만든 파일 **0건** —
  `~/.node-local/themeal` 최상위와 저장소 루트를 `comm` 으로 대조해 차이가 `node_modules`·`.next`
  **둘뿐**임을 확인했고(둘 다 설치·빌드 산출물), `*.mts` **0건**이다. reviewer 가 옮긴 probe 는
  스크래치패드에 그대로 둔다. **영구 조치**: 이번 하네스는 전부 스크래치패드
  (`…/scratchpad/dh/`)에서 돌렸다 — 미러 루트에 `.mts`·`.ts` 를 **새로 두지 않았다.**
  끝나고 다시 대조해 **0건**을 재확인했다(마지막 증빙).

- [09:35] 🔴 **③ 에서 사양대로 할 수 없는 것 1건 — 파일 이름을 바꿨다(Leader 확인 요청).**
  지시는 `src/components/recipes/stepRows.ts` 인데, 같은 폴더의 `StepRows.tsx` 와 **대소문자만
  다르다.** 이 맥의 NFS·미러 **둘 다 대소문자를 구분하지 않아**(`[ -e ./STEPROWS.ts ]` 로 실측)
  `RecipeFormSheet.tsx:39` 의 `from './StepRows'` 가 **`.ts` 를 먼저 찾다가 `stepRows.ts` 에
  걸린다.** 실제로 `typecheck` 가 **exit 2** 로 죽었다:
  ```
  TS1192: Module '…/stepRows' has no default export.
  TS1149: File name '…/StepRows.ts' differs from already included file name
          '…/stepRows.ts' only in casing.
  ```
  운영 리눅스(ext4)는 대소문자를 구분하므로 **거기서는 통과하고 맥에서만 깨진다** — 가장 나쁜 모양이다.
  → **`stepOrder.ts`** 로 지었다(테스트도 `stepOrder.test.ts`). 선례 `ingredientNutrition.ts`↔
  `IngredientRows.tsx` 도 대소문자만 다르지 않다. **이름 말고 바뀐 것은 없다.** 다른 이름을
  원하시면 알려 주세요.

- [09:35] **③ 뽑은 것**: 기존 순수 함수 전부(`movedRows`·`stepRowsFrom`·`stepTexts`·`canLiftRows`·
  `liftedOf`·`indexOfRow`·`emptyStep`·안내문 4종 — L6 동시 해소) + **신규 2개**.
  `StepRows.tsx` 는 선례(`IngredientRows.tsx`)대로 `emptyStep`·`stepRowsFrom`·`stepTexts` 를
  **재수출**해서 `RecipeFormSheet.tsx` 를 **한 줄도 안 고쳤다.**
  - `handleKindOf(rows, liftedId, i)` → `'disabled' | 'lift' | 'lifted' | 'target'`.
    화면의 **색·`aria-label`·누름 동작이 이제 같은 값 하나**를 본다(전에는 세 번 따로 계산했다).
    `liftedId` 를 그대로 믿지 않고 `liftedOf` 를 지나 **배열에서 파생**시킨다.
  - `focusTargetAfterMove(rows, id, want)` → `{id, part:'up'|'down'|'handle'} | null`.
    꺼짐 조건을 화면의 `disabled`(`i===0` / `i===rows.length-1`)와 **같은 식**으로 둬서 두 곳에
    따로 적지 않는다. 줄이 사라졌으면 `null`. 효과의 DOM `disabled` 검사를 이 함수로 대체했다 —
    **판정식이 같아 동작은 그대로**다.

- [09:35] **① n=1 안내 문구 — 덜 보여 준다(새 문구 0개).** `canLift` 에서 파생시켰다.
  `.hint` 는 `{canLift ? <p/> : null}` 로 **자리를 비워 둔다** — `&&` 나 조건부 제거로 형제
  index 가 어긋나면 `role="status"` 가 다른 fiber 에 붙어 **노드가 교체된다**(§8).
  `role="status"` 는 **노드를 그대로 두고** 글자를 `''` 로 한다. 칠하기(`px-2.5 py-2 bg-*`)도 같이
  비웠다 — 글자 없는 회색 상자만 남으면 "덜 보여 주는 것"이 아니다(높이 34→**0px** 실측).
  🔎 **`display:none`·언마운트를 쓰지 않은 이유**: live region 이 a11y 트리에서 빠지면 단계가
  다시 2개가 된 **그 순간의 안내를 못 읽는다.**

- [09:35] **② `{capture:true}`.** 해제에도 같은 `capture` 를 줬다(다르면 리스너가 남는다).
  **대조군으로 시험이 의미 있는지 먼저 확인했다** — 목록 밖 상위(`#panel`)에 버블
  `stopPropagation` 을 심고 같은 조건에서 세어 보니 **버블(예전 방식) 0회 · capture(지금) 1회**.
  즉 예전 구현이었으면 그 상황에서 **종료가 조용히 사라졌다.**

- [09:35] 검증 ①(지시 순서 2번): `npm run lint` **exit 0**(0 error · **38 warning — 전부 기존**,
  내 파일 신규 0건. reviewer 가 센 39건은 probe 1건이 섞인 값이라 치운 지금이 38 이 맞다) ·
  `npm run typecheck` **exit 0 무출력** · `npm run build` **exit 0**(`/tmp/t020b-build.log`,
  `자르지 않았다` · `✓ Compiled successfully` · `error TS`·`Failed` 0건).

- [09:35] 검증 ②(지시 3번): `__tests__` 전체 **127/127 PASS**(`stepOrder.test.ts` **23/23** =
  기존 13 + 신규 10, 기존 13건 **그대로 통과**). 갈래 판정은 지시대로 **n=1·n=2·첫줄·끝줄·
  들린줄 자신**을 전부 덮었고 범위 밖 인덱스·지워진 id 도 넣었다.
  전체 `npm test` **810건 중 788 pass / 22 fail** — 실패 22건은 developer 1차·reviewer 와 **같은
  값**이고 전부 환경 탓(`DATA_ROOT` 맥 심볼릭·리눅스 경로 ENOENT)이다. **신규 실패 0건**
  (800→810 은 내가 더한 10건).

- [09:35] 검증 ③(지시 4번) — 하네스는 **스크래치패드에서만** 돌렸다(reviewer 하네스를
  `…/scratchpad/dh/` 로 복사, 실제 `StepRows.tsx` 를 esbuild 번들 + 실제 `globals.css` 를 Tailwind 컴파일):
  - **① n=1**: `.hint` **0개** · `role="status"` 노드 **있음**·글자 `""`·높이 **0px** · 손잡이 `disabled`.
    `+ 단계 추가` → n=2 로 **두 줄이 자동으로 살아났고**(hint 1개 · idle 문장 복귀),
    ✕ 로 2→1 로 되돌리면 다시 사라진다. **두 전이 모두 `role="status"` 가 같은 DOM 노드였다**
    (`after === 저장해 둔 참조` → `true`) — ①의 핵심 조건이다.
  - **② 목록 밖 탭 종료**: 평상 경로 종료 ✓ · `#panel` 이 버블을 막아도 종료 ✓ ·
    **목록 안 탭은 들림 유지** ✓ · 리스너 등록/해제 **균형**(`add 5 / remove 5 / live 0`).
    **실제 마우스 클릭**으로도 손잡이 들기 → 목록 밖(레시피 이름칸) 클릭 → 해제까지 확인.
  - **③ 재배선 확인**: 「여기 1」 탭 → `7번,1번,2번,…` (**끼워 넣기** — 맞바꾸기면 여기서 틀린다) ·
    목표 8개에 `aria-pressed` **없음**(들린 줄 1개만 있음) · 내려놓기 ✓ ·
    포커스는 ↑ 1회 뒤 그 줄 **↑ 에 남고**(연타 가능), 맨 위에 닿아 ↑ 가 꺼지면 **그 줄 손잡이로**,
    거기서 ↓ 를 누르면 다시 **↓ 에** 남는다.

- [09:35] 🔎 **못 한 것 / 미검증**(정직하게): ⓐ **목록 밖 탭 뒤 포커스가 그 입력칸으로 가는지는
  확인하지 못했다.** 내 클릭 도구는 **들림이 없고 리스너가 0개인 대조군에서도** 포커스가 `body`
  에 남아, 이 환경의 도구 한계다 — **내 변경 때문이 아님은 그 대조군으로 확인**했다(capture 는
  `preventDefault` 를 하지 않는다). reviewer 는 자기 하네스에서 "제목칸으로 감"을 봤다.
  ⓑ 실제 시트·인증·저장 왕복 · 안드로이드 WebView·실터치 · 한글 IME · 라이트/다크 명암비
  실계산은 여전히 **QA 몫**이다. ⓒ reviewer 의 `high_risk_areas` 10항목 중 **1번(`role=status`
  선택자 범위)은 이번 변경으로 더 중요해졌다** — n=1 에서 이 노드의 글자가 `''` 라, 범위를
  「조리 단계」 Field 로 좁히지 않으면 **다른 `role="status"` 를 읽고 "안 비었다"고 오판한다.**

- [09:35] 🔎 **트러블슈팅(재발 가능)** — **맥에서는 같은 폴더에 대소문자만 다른 파일 두 개를
  두지 마라.** NFS·미러 둘 다 대소문자 무시라 `import './Foo'` 가 `foo.ts` 에 걸려 `typecheck`
  가 exit 2 로 죽는데, **운영 리눅스에서는 멀쩡해서** 원인이 안 보인다. 새 모듈을 가를 때는
  `ingredientNutrition.ts`↔`IngredientRows.tsx` 처럼 **이름 자체를 다르게** 짓는다.

- [09:35] Leader 보고: 지시 4건 **전부 반영**. **사양과 다르게 간 곳은 ③ 의 파일 이름 1건뿐**이고
  위에 근거와 함께 적었다 — 내용·동작은 지시 그대로다. 반영하지 않기로 한 L2·L3·L5·L7 과
  `+ 단계 추가` 44px 은 **손대지 않았다**(실측: `data-step-focus` 그대로, `globals.css` 0건).
  `20-Log` 는 Leader 쓰기 범위라 **쓰지 않았다.**

### 3차 — L9 꺼짐 경계 추출 (`canNudge`) · 2026-10-31 10:08

- [09:58] **지시받은 것은 L9 하나뿐**이라 그것만 했다. L2·L3·L5·L8·L10·`+ 단계 추가` 는 **손대지
  않았다**(`RecipeFormSheet.tsx`·`globals.css`·`prisma`·`src/lib`·데모 파일 변경 0건 — `git status`
  로 확인). reviewer 지적이 맞다: `handleKindOf` 로 손잡이 갈래만 한 곳이 됐고 **↑↓ 의 꺼짐
  경계는 5곳에 직접 적혀 있었다**(`disabled` 2 · 꺼짐 색 2 · `nudge` 범위 1) + 순수 함수 1
  (`focusTargetAfterMove`). 주석이 "두 곳에 따로 적지 않는다"고 말하면서 **실제로는 수작업
  동기**였던 것이 중복보다 나쁘다 — 다음 사람이 그 문장을 믿는다.
- [10:01] **`canNudge(rows, i, dir)` 를 `stepOrder.ts` 에 두고 6곳 전부가 그것을 보게 했다.**
  `dir` 은 `'up' | 'down'`(`NudgeDir`). 구현은 세 줄 — 범위 밖이면 거짓, `up` 은 `i > 0`,
  `down` 은 `i < rows.length - 1`. **n=1 은 `canLiftRows` 를 다시 묻지 않아도 양 방향 거짓**이라
  `focusTargetAfterMove` 의 `if (!canLiftRows(rows)) return {part:'handle'}` 조기 반환을 **지웠다**
  (답이 같은 두 번째 경로를 남기면 그게 다시 갈라진다). 기존 테스트 24~26 이 그대로 통과하는
  것이 그 등식의 증거다.
- [10:02] **동작 변경 0** — 같은 동작을 한 곳에서 꺼내 쓰게 만든 리팩터링이다. 등가 근거:
  `rows.map` 안에서 `i ∈ [0, n-1]` 이므로 범위 가드가 발동하지 않아 `!canNudge(rows,i,'up')`
  ≡ `i === 0`, `!canNudge(rows,i,'down')` ≡ `i === total - 1` 이다. `nudge` 의 옛 가드
  `from < 0 || to < 0 || to > total - 1`(`to = from + dir`)도 세 갈래가 1:1 대응한다 —
  `from < 0` → 범위 가드, `dir=-1` 의 `to < 0` ⟺ `from === 0`, `dir=+1` 의 `to > total-1`
  ⟺ `from ≥ total-1`. 도달 가능한 입력에서 완전히 같고, 도달 불가한 `from ≥ n` 에서만 더
  막힌다(`indexOfRow` 가 그런 값을 돌려주지 않는다).
- [10:03] **JSX 구조·클래스·문구는 그대로다.** 바꾼 것은 `disabled` 의 식과 꺼짐 색 삼항의 조건
  두 쌍뿐이고, `MV_OFF`·`aria-label`·`data-step-focus`·버튼 순서·「여기 N」 표기는 건드리지
  않았다. 쓰지 않게 된 `const total = rows.length` 는 지웠다(남기면 lint 경고).
  `placeholder={i === 0 ? ...}`(`:297`)의 `i === 0` 은 **첫 줄 예시 문장**이라 이동 경계와 무관해
  그대로 뒀다 — `i === 0` 을 grep 하면 이 한 줄이 남는다.
- [10:04] **주석을 사실에 맞게 고쳤다.** `StepRows.tsx:104-106` 은 이제 이렇게 적혀 있다:
  *"어디로 돌아갈지는 `stepOrder.ts` 가 판정한다. 꺼진 버튼으로 보내면 포커스가 또 날아가므로
  **꺼짐 경계를 두 곳에 적지 않는다** — `focusTargetAfterMove` 와 아래 `↑↓` 의 `disabled`·꺼짐
  색·`nudge` 범위 가드가 전부 `canNudge` 하나를 본다(reviewer M2·L9)."* — 과장 없이 **무엇이
  단일 출처인지 열거**하는 문장으로 바꿨다. `stepOrder.ts` 쪽에서도 옛 문장
  *"꺼짐 조건은 화면의 `disabled` 와 같은 식이어야 한다(`i === 0` / `i === rows.length - 1`)"* 를
  **지웠다** — 조건식을 산문으로 베껴 두는 것이 바로 세 번째 사본이었다.
- [10:06] **변이 시험 8건 — 전부 예상대로.** 변이 사본은 스크래치패드에만 만들어 돌렸다
  (미러 루트에 `.ts`·`.mts` 0건, 작업 후 미러 루트 목록이 작업 전과 **동일**함을 확인).

  | 변이 | 예상 | 결과 | 깨진 테스트 | 해석 |
  |---|---|---|---|---|
  | M0 대조군(변이 없음) | PASS | **PASS** 28/28 | — | 하네스가 정상이다 |
  | M1 `i > 0` → `i !== 0` | PASS | **PASS** 28/28 | — | **동치 변이**다. 범위 가드가 `i < 0` 을 이미 걸러서 두 식이 같다 — 통과가 정답이다 |
  | M2 `i < rows.length - 1` → `i < rows.length` | FAIL | **FAIL** 22/28 | canNudge 3건 + focusTargetAfterMove 3건 | 끝줄 `↓` 가 살아난다 = 경계 어긋남을 잡는다 |
  | M3 up/down 분기 뒤바꿈 | FAIL | **FAIL** 24/28 | canNudge 2건 + focus 2건 | 방향 뒤바꿈을 잡는다 |
  | M4 `rows.length === 1` 이면 항상 true | FAIL | **FAIL** 26/28 | `canNudge — n=1`, `focus — n=1 은 손잡이` | n=1 에서 항상 true 를 잡는다 |
  | M5 범위 가드 삭제 | FAIL | **FAIL** 27/28 | `canNudge — 범위 밖 인덱스` | 범위 밖이 `target`/`down` 으로 새는 것을 잡는다 |
  | M6 `i > 0` → `i >= 0` | FAIL | **FAIL** 22/28 | canNudge 3건 + focus 3건 | 첫줄 `↑` 가 살아나는 반대쪽 경계도 잡는다 |
  | M7 `focusTargetAfterMove` 가 경계를 **다시 직접** 적음(`i === rows.length`) | FAIL | **FAIL** 24/28 | focus 3건 + **단일 출처 등식 1건** | 다시 갈라지는 것 자체를 잡는다 |

  **M7 이 이번 라운드의 핵심이다.** 새로 넣은 `canNudge ↔ focusTargetAfterMove` 등식 테스트는
  **`canNudge` 내부 변이(M2·M3·M6)에서는 통과한다** — 양쪽이 같이 움직이기 때문이다. 그 변이를
  잡는 건 `canNudge` 직접 테스트 쪽이고, 등식 테스트가 잡는 것은 **경계가 다시 두 곳이 되는
  경우**다. 둘을 같이 둬야 L9 가 닫힌다(한쪽만으로는 못 잡는 변이가 각각 있다).
- [10:07] **테스트 23 → 28**(+5, 기존 23건 전부 그대로 통과). 추가: 첫줄/끝줄 양 방향 · n=1 ·
  n=2 · 범위 밖 인덱스(`-1·-5·3·99`) · 단일 출처 등식(n=1·2·4 × 양 방향 전수).
- [10:08] **증빙** — `npm run lint` exit 0(경고 38, 2차와 같은 수 · 오류 0) · `npm run typecheck`
  exit 0 · `npm run build` exit 0(출력 자르지 않음, `/tmp/t020d-build.log`) ·
  `stepOrder.test.ts` 28/28 · `src/components` 전체 **361/361 pass, fail 0** ·
  작업 후 미러 루트 목록 = 작업 전과 **완전 동일**(내가 만든 파일 0건).
  전체 `npm test` 는 지시대로 돌리지 않았다(공용 NAS DB). 커밋·push 하지 않았다.
- [10:08] **남은 중복 — 숨기지 않고 적는다.** ① `nudge` 는 아직 `-1 | 1` 로 불리고(`onClick`
  두 곳) 안에서 `'up'|'down'` 으로 옮긴다 — **방향이 두 표현으로 산다.** 이동 산술(`from + dir`)과
  꺼짐 판정이 같은 `dir` 에서 나오므로 지금은 어긋날 수 없지만, 완전히 없애려면 `nudge` 가
  `'up'|'down'` 을 받아 안에서 `delta` 를 정해야 한다 — `onClick` 인자를 바꾸는 일이라 **범위를
  넓히지 말라는 지시에 따라 하지 않았다**(판단은 Leader 몫). ② `MV_OFF` 클래스 문자열은 꺼진
  `↑↓` 와 꺼진 손잡이가 함께 쓴다 — 상수 하나를 공유하는 것이라 중복이 아니다. ③ `liveMsg` 가
  증분 상태인 L10 은 지시 범위 밖이라 그대로다.

## Reviewer 기록

- [2026-10-31 09:20] **REV-020 — 판정 `PASS`** (Critical 0 · High 0 · Medium 2 · Low 7). 구현은 승인 데모 v1 의 W-2·결정② 없음을 그대로 따른다. 코드 수정 0건, 커밋·push·배포·DB 쓰기(내 쪽) 0건. 쓴 파일은 이 절뿐이다(`20-Log` 는 Leader 몫 — 범위 밖이라 쓰지 않았다).
- **의도 검증(§3) — 전부 충족.** ① 끼워 넣기(맞바꾸기 아님): 코드(`movedRows` 먼저 빼고 넣기) + 단위 테스트 + **실브라우저**에서 들린 줄(index 6) → 「여기 1」 → `[8,1,2,3,4,5,6,7,9]` 확인 ② 종료 경로 둘(들린 손잡이 재탭 · 목록 밖 `pointerdown`)이고 다른 줄 손잡이는 「여기로 옮기기」(`aria-label` 실측) ③ 번호는 `i+1` 파생, 저장 플래그 아님(`liftedOf` 도 배열에서 파생) ④ `role="status"` 는 목록 밖 고정 자리의 같은 노드·자식 텍스트 1개 ⑤ 결정②(`scrow`/`top`/`bottom`)·드래그·`touch-action`·`pointermove`·`dnd-kit` **0건**(grep).
- **데모 대조(§7 분류)**: material 0 · defect 0. implementation 4건(`shadow-md` 근사 · 그립 점 `opacity:.95` 생략 · ✕ 글자 크기가 기존 코드 그대로 · 목록 안 빈 틈 탭이 데모는 해제/구현은 유지). Leader 판정 3건(§0-2 ①②③)은 **세 건 모두 구현돼 있고** ③ 은 실브라우저로 확인(제목 입력칸 탭 → 들림 해제 + 포커스가 제목칸으로 감, `preventDefault` 없음). `check.mjs check` → `DEMO_GATE_PASSED`(approved v1, hash verified). `evidence.jsonl` task-020 줄 1건(approve) — `quote_sha256` 이 `prompts.jsonl` 08:16:55 의 사용자 원문 "W-2 로 승인" 과 일치, waive 없음. 에이전트가 `approve`·`waive` 를 대신 실행한 흔적은 못 찾았다.
- **재실행 증빙**: lint **exit 0**(0 error · 39 warning = 저장소 38 + 미러의 probe 파일 1, StepRows 0) · 신규 테스트 **13/13 PASS** · typecheck/build 는 아래 **M1** 참조(probe 가 있는 동안 exit 2 / exit 1, 치운 뒤 **exit 0 / exit 0**, `/tmp/t020-rv-build.log`) · 전체 스위트 800건 중 778 pass / **22 fail = developer 와 같은 값**.
  22건 판단: ENOENT `mkdir '/home/brownjeon'` 7건 + `DATA_ROOT 밖 경로 접근`(macOS `/var`→`/private/var` 심볼릭) 15건. 실패는 전부 `src/lib/{analysis,share,inventory,recipes}` 이고 `src/components/recipes` 실패 0건, `src/lib` 어디도 변경 파일을 import 하지 않는다(주석 언급 2곳뿐). **[확실]** 변경 파일과 무관 · **[가능성 높음]** 환경 탓. 변경 전 기준선은 못 돌렸다(`git stash` 금지) — 구조로 판단한 것이다.
  ⚠ 내가 전체 스위트를 한 번 돌렸는데(developer 도 동일), 이 스위트의 일부(`inventory`·`meals`·`recipes`·`share` 등)는 Prisma 로 **공용 NAS DB** 를 쓴다. 테스트가 자기 행을 정리하는지는 확인하지 않았다.
- **변이 시험(테스트가 회귀를 잡는가)** — 복사본(스크래치패드)에서 `movedRows` 등을 망가뜨려 같은 테스트를 돌렸다: 맞바꾸기 **5 FAIL** · 빼기/넣기 순서 뒤집기 **3 FAIL** · `canLiftRows >= 1` **2 FAIL** · `liftedOf` 가드 제거 **1 FAIL** · 상수 id **3 FAIL** · 입력 배열 변형 **3 FAIL** · 한 칸 어긋남 **3 FAIL**. 살아남은 변이 1건(`to > arr.length` 클램프 제거)은 **동치 변이**다(`Array.splice` 가 스스로 클램프) — 그 분기는 사실상 불필요하지만 무해.
- **실브라우저 실측**(저장소 밖 하네스: 실제 `StepRows.tsx` 를 esbuild 로 번들 + 실제 `globals.css` 를 Tailwind 로 컴파일, 실제 클릭·키 입력. 시트·인증 없음):
  - 412·n=9 / 390·n=9 / 360·n=50, 평상·들림 모두: **자기 점유 100%**(버튼마다 중앙+네 변 가운데 5점) · 틈새 중앙에서 버튼 집힘 **0** · 인접 최소 수직 간격 **10px** · 절대위치 의사요소 **0** · 높이 ≥44 · 가로 오버플로 **0** · 2자리 번호(50) 넘침 **0**.
  - 입력칸 폭 412: **300/262** · 390: **278/240** · 360: **248/210**(가이드 §6 표와 일치). 줄 래퍼 높이 **46** · 피치 **54**(들림 때도 변동 0 → `bg-accent-soft` 래퍼가 행을 밀지 않는다).
  - 리스너: `document` `pointerdown` 등록/해제 **균형**(동시 1개, 들림 해제 시 0). 들린 채 타이핑 → 변경마다 1회 재등록, **누수 없음 · 포커스·글자·들림 유지**.
  - 포커스: ↓ 뒤 "8단계를 아래로" 유지 · **키보드 Enter×3 으로 ↑ → 맨 위 도달 시 그 줄 손잡이로** 이동 · 「여기」클릭 이동 뒤에도 포커스가 body 로 안 떨어짐.
- **이슈**

| # | 심각도 | 위치 | 내용 |
|---|---|---|---|
| M1 | P2 / MEDIUM | 미러 `~/.node-local/themeal/t020-probe.mts` (저장소 밖) | developer 의 일회용 probe 가 미러 루트에 남아 있으면 **미러의 `typecheck`(exit 2)·`build`(exit 1, "Failed to type check")가 깨진다** — `TS7016: jsdom` 선언 파일 없음, `tsconfig` include 가 `**/*.mts` 를 잡는다. developer 보고의 "typecheck·build exit 0"은 probe 생성 전 값으로 보인다(**추측**). 저장소·배포(origin ref 로 릴리스 빌드)에는 영향 없음 **[확실: git status 에 없음]**. QA 가 미러에서 빌드하면 그대로 막힌다 → **내가 probe 를 스크래치패드로 옮겼다**(아래 경로). 영구 조치는 Developer/Leader: 미러 루트에서 제거. |
| M2 | P2 / MEDIUM | `StepRows.tsx:176-193`(`onHandle`) · `:160-170` · `:139-153` | **컴포넌트 수준 회귀 테스트가 저장소에 0건**이다. 단위 13건은 순수 함수뿐이고, 이 작업의 최대 위험(§6 "엉뚱한 줄이 조용히 움직인다")이 걸린 **손잡이 3갈래 분기·목록 밖 종료·포커스 복구**는 컴포넌트에 인라인이라 닿지 않는다. 33건 jsdom 지문은 일회용이라 재현 불가(`jsdom` 이 devDependency 아님). 프로젝트에 컴포넌트 테스트 인프라가 없어 **관례상 허용** — 차단 아님. 권고(선택): 분기 판정만 순수 함수(`handleAction(rows, lifted, i)` → lift/drop/move/none)로 뽑아 테스트. |
| L1 | P3 | `StepRows.tsx:168` | `pointerdown` 리스너가 **bubble 단계**다. 목록 밖 어딘가가 `stopPropagation` 하면 종료가 안 된다. 현재 폼 시트 경로엔 0건(`Check.tsx` 는 click 용). `{ capture: true }` 가 견고하다. 지금 결함 아님. |
| L2 | P3 | 〃 | 시트 안 **목록 밖 영역에서 시작한 터치 스크롤**도 `pointerdown` 이라 들림이 풀린다(목록 위 스크롤은 안전). **비파괴**다 — 풀린 뒤 다음 탭은 「들기」이지 「이동」이 아니라서 줄이 조용히 움직이는 경로가 아니다. QA 시나리오 권고. |
| L3 | P3 | `StepRows.tsx:271,315,327` | `data-step-focus="step-12:up"` 으로 **내부 id 가 DOM 에 나간다.** 가이드 §3("id 는 DOM 에 내보내지 않는다")과 §9(`data-step-focus="{id}:…"`)가 **서로 모순**이라 developer 는 §9 를 따랐다. `aria-label`·표시 번호는 `i+1`, 페이로드는 `string[]`(`RecipeFormSheet.tsx:585` `stepTexts`) — **네트워크로 새지 않음**. 시트는 `target` null 이면 렌더 안 되므로 SSR 하이드레이션 불일치 없음. 사양 문서 정정 사안. |
| L4 | P3 | 사양(§0-2 ②) | n=1 에서 손잡이는 `disabled` 인데 `.hint`("번호를 누르면 그 단계를 들어…")와 idle 안내문("이동할 단계의 번호를 누르세요.")은 **그대로 눌러 보라고 한다** — §0-2 ② 가 없앤 "없는 선택지를 가리키는 문구"와 같은 종류다. 구현은 사양대로. Leader 가 정할 일. |
| L5 | P3 | designer 몫 | **360px 에서 들림 안내문이 2줄(34→52px)** 이 되어 목록이 18px 내려갔다 올라온다(들기·첫 이동 때). **승인 데모도 같은 값**(demo 실측 360: 34→52 · 390/412: 34→34)이라 결함 아님. |
| L6 | P3 | `StepRows.tsx:33-93` | 순수 함수가 `'use client'` `.tsx` 안에 있다. 가이드가 선례로 든 `ingredientNutrition.ts`↔`IngredientRows.tsx` 는 `.ts` 로 갈랐다. 테스트가 React import 를 끌고 간다 — 무해. |
| L7 | P3 | task-019 | `steps` 가 `string[]`→`StepRow[]` 로 바뀌었다. task-019 구현(AI 편집 `step.remove/update`)이 옛 모양을 가정하면 어긋난다(task-019 문서엔 아직 가정 없음). 조율만. |

- **관찰(결함 아님)**: ① 포커스 복구 effect(의존성 배열 없음 · `pendingFocus` ref 가드)는 타이핑 중 포커스를 **가로채지 않는다**(가드가 `null` — 실측) · 꺼진 버튼이면 손잡이로 가고 언마운트 중 참조 없음. 다만 이 Chromium 에서는 이동 뒤에도 포커스가 **원래 안 떨어졌다**(복구가 없어도 같은 결과일 수 있다 — 필요성은 불확실, 무해). ② 상태 소유: `Sheet` 가 `open` 고정으로 렌더되고 `RecipeFormSheet` 가 `target` null 이면 통째로 `return null`(`:266`) → 닫으면 `StepRows` 가 언마운트돼 `lifted`·`liveMsg` 가 자연 초기화됨을 **코드로 확인**(두 부모 `RecipesScreen`·`RecipeDetailScreen` 모두 닫을 때 `setSheet(null)`, `onMediaChanged` 는 `recipe` 만 바꾸고 `sheet` 는 안 바꿈). ③ id 생성은 `ingredientNutrition.ts:135` `nextId` 패턴과 일치(모듈 카운터). ④ 신규 토큰 0(`shadow-md` 는 Tailwind 기본 · `--lift-sh` 미생성) · `prisma`·`src/lib`·`src/app`·`src/types`·`package.json` 변경 **0건**(`git status` 실측). ⑤ `capacitor.config.ts`·`public/app-shell/index.html` 이 작업 트리에서 수정돼 있으나 **이 작업과 무관**(다른 세션).
- **미검증**: Android WebView·실터치 · **라이트 모드**(내 하네스는 다크만 봤다) · 한글 IME 조합 중 타이핑 · 실제 시트(인증 필요) · 저장 왕복 · 명암비 실계산.
- **QA 에 넘기는 `high_risk_areas`**
  1. **`role="status"` 선택자 범위** — 실제 시트에는 `role="status"` 가 둘 이상이다(재료 변경 경고 `div` `RecipeFormSheet.tsx` 재료 영역 "재료가 바뀌었습니다" 블록, Toast). `p[role=status]` 를 「조리 단계」 Field 안으로 한정하지 않으면 엉뚱한 노드를 읽는다.
  2. **실제 시트에서 목록 밖 탭** — 배경 탭·✕·Esc·저장 버튼·다른 입력칸을 들린 상태에서 눌렀을 때 들림 해제 + 원래 동작이 같이 되는지(`Sheet` 의 `onMouseDown` 과 `pointerdown` 이 둘 다 발화한다). 시트가 닫힐 때 `document.body.style.overflow` 가 풀리는지.
  3. **터치 스크롤 중 해제(L2)** — 50단계에서 들고 → 목록 위·**목록 밖**에서 스크롤 → 「여기」탭. 해제 뒤에 아무 줄도 안 움직이는지.
  4. **360px 18px 점프(L5)** — 들기/첫 이동/내려놓기 순간 목록이 점프할 때 연타 탭이 이웃 줄을 집지 않는지(`elementFromPoint` 를 점프 **직후** 위치에서).
  5. **라이트·다크 명암비** — 들린 손잡이(accent/on-accent), 「여기」(ink on accent-soft), 꺼진 ↑↓·n=1 손잡이(ink3/surface2). 나는 다크만 봤다.
  6. **한글 IME** — 들린 채 입력(조합 중 `rows` 변경 → 리스너 재등록)에서 글자 유실·캐럿 점프.
  7. **삭제 경로** — 들린 채 다른 줄 ✕(들림 유지·안내문 재계산) · 2→1 줄이 되면 자동 해제(손잡이 `disabled`) · 마지막 1줄 삭제 시 빈 줄 재생성.
  8. **저장 왕복** — 순서만 바꿔 저장 → 상세 번호 1,2,3…(중복·구멍 0), 다시 수정 시트를 열면 **아무 줄도 안 들려 있음**, 입력한 글자 유실 0.
  9. **`+ 단계 추가`** 는 44px 미달 그대로(가이드 §13 — 결함 아님). 51번째 줄 추가는 UI 상한이 없고 서버가 400(기존 동작).
  10. **미러 빌드**: probe(M1) 를 치운 상태에서 빌드해야 한다.
- **옮긴 파일(고지)**: `~/.node-local/themeal/t020-probe.mts` → `/private/tmp/claude-501/-Volumes-homes-brownjeon-project-TheMeal/0df05b74-0657-4ab4-bee9-6e5f750f1c73/scratchpad/t020-probe.mts.moved`. 되돌려 쓰려면 미러 루트에 복사하고 **쓴 뒤 다시 치울 것**. 내 하네스(번들·CSS·변이 복사본)도 같은 스크래치패드 `h/`·`mut/` 에 있고 저장소·미러 `src/` 는 건드리지 않았다. 띄운 서버(8765)는 종료했고 3009·3019 점유·`pm2` 쓰기 명령 0건.

```json
{
  "reviewId": "REV-020",
  "status": "PASS",
  "issues": [
    { "issue": "developer probe 가 미러 루트에 남아 미러 typecheck/build 를 깬다", "severity": "MEDIUM", "component": "~/.node-local/themeal/t020-probe.mts", "risk": "QA 가 미러에서 빌드하면 실패", "evidence": "probe 존재 시 typecheck exit 2 · build exit 1(TS7016 jsdom), 이동 후 exit 0/0", "recommendation": "미러 루트에서 영구 제거(스크래치패드로 옮겨 둠)" },
    { "issue": "컴포넌트 수준 회귀 테스트가 저장소에 없다", "severity": "MEDIUM", "component": "src/components/recipes/StepRows.tsx:160-193", "risk": "손잡이 3갈래·목록 밖 종료·포커스 복구가 회귀해도 못 잡는다", "evidence": "단위 13건은 순수 함수뿐, 33건 jsdom 지문은 저장소 밖 일회용", "recommendation": "분기 판정을 순수 함수로 추출해 테스트(선택)" },
    { "issue": "pointerdown 리스너가 bubble 단계", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:168", "risk": "상위가 stopPropagation 하면 종료 불가", "evidence": "현재 폼 시트 경로 stopPropagation 0건", "recommendation": "{ capture: true }" },
    { "issue": "목록 밖에서 시작한 터치 스크롤이 들림을 푼다", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:160-170", "risk": "긴 목록 조작 중 해제(비파괴)", "evidence": "코드 읽기, 해제 뒤 탭은 이동이 아니라 들기", "recommendation": "QA 시나리오로 확인" },
    { "issue": "내부 id 가 data-step-focus 로 DOM 에 나간다", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:271", "risk": "사양 §3 과 §9 가 모순", "evidence": "네트워크 페이로드는 string[] 확인", "recommendation": "사양 문서 정정" },
    { "issue": "n=1 에서 안내문이 disabled 손잡이를 누르라고 한다", "severity": "LOW", "component": "사양 §0-2 ②", "risk": "없는 선택지를 가리키는 문구", "evidence": "n=1 probe: 손잡이 disabled, idle 안내문 유지", "recommendation": "Leader 결정" },
    { "issue": "360px 에서 들림 안내문 2줄로 목록이 18px 점프", "severity": "LOW", "component": "designer", "risk": "점프 직후 탭 오조준", "evidence": "구현·승인 데모 동일(360: 34→52)", "recommendation": "designer 검토" },
    { "issue": "순수 함수가 use client tsx 안에 있다", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:33-93", "risk": "선례(.ts 분리)와 불일치", "evidence": "ingredientNutrition.ts↔IngredientRows.tsx", "recommendation": "무해, 선택" },
    { "issue": "steps 타입이 string[]→StepRow[] 로 바뀜", "severity": "LOW", "component": "task-019", "risk": "AI 편집 구현이 옛 모양을 가정하면 어긋남", "evidence": "RecipeFormSheet.tsx:138", "recommendation": "task-019 에 전달" }
  ],
  "summary": { "critical": 0, "high": 0, "medium": 2, "low": 7 },
  "high_risk_areas": ["role=status 선택자 범위", "실제 시트 목록 밖 탭(배경·✕·Esc·저장)", "터치 스크롤 중 해제", "360px 18px 점프", "라이트 모드 명암비", "한글 IME 조합", "삭제 경로(2→1 자동 해제)", "저장 왕복·재열기"]
}
```

- [2026-10-31 10:05] **REV-020 재검증(2차) — 판정 `PASS`** (Critical 0 · High 0 · Medium 0 · Low 3 신규). 1차에서 올린 **M1·M2·L1·L4·L6 5건이 4개 반영으로 전부 닫혔고** 회귀는 없다. developer 보고와 **다른 값은 나오지 않았다**. 코드 수정 0건 · 커밋/push/배포/`pm2` 쓰기 0건 · 쓴 파일은 이 절뿐이다. 하네스·변이 사본·임시 서버(8766)는 스크래치패드(`…/scratchpad/h2`·`mut2`)에서만 돌렸고 끝나고 서버를 종료했다(3009·3019·8766 점유 0).
- **재실행 증빙**: `npm run lint` exit **0**(0 error · 38 warning — `StepRows`·`stepOrder` 0건, `RecipeFormSheet:218` 은 HEAD `:214` 에 이미 있던 리셋 효과 경고) · `npm run typecheck` exit **0** 무출력 · `npm run build` exit **0**(`Compiled successfully`, `error TS`·`Failed` 0건, 자르지 않고 `rv2-build.log` 로 받았다) · `stepOrder.test.ts` **23/23 PASS** · `src/components` 전체 **356/356 PASS**. 전체 `npm test` 는 **다시 돌리지 않았다** — 이 스위트 일부가 공용 NAS DB 를 쓰고(1차에서 이미 두 번 돌았다), 변경 파일을 import 하는 테스트가 `stepOrder.test.ts` 하나뿐이라(grep) 22건이 달라질 경로가 없다. 필요하면 Leader 가 직접.
- **① n=1 — 닫힘.** n=1: `.hint` **0개** · `role="status"` 노드 **존재** · 글자 `""` · 높이 **0px** · `display:block`·`visibility:visible`·`hidden`/`aria-hidden` 없음 · 접근성 트리(`read_page`)에 빈 `status` 노드가 **그대로 있다** · 손잡이 `disabled` · 클래스 `min-w-0` 뿐(칠하기 없음). **왕복에서 같은 DOM 노드**(참조 비교 `true`)를 4번의 전이(1→2 · 2→1 · 1→2→3→2→1)와 삭제 경로(들린 채 상대 줄 삭제 → n=1 해제 · 마지막 줄 삭제 → 빈 줄 재생성 → 재추가)에서 확인했고, `#field-steps` 서브트리에 건 `MutationObserver` 에 status 추가/제거가 **0건**이다. n=2 복귀 때 hint 1개 · `이동할 단계의 번호를 누르세요.` · 높이 34 가 되살아난다. `display:none`·언마운트는 쓰지 않았다. *관찰(결함 아님)*: 0px 노드도 flex `gap-1.5` 를 한 번 차지해 n=1 에서 소제목→목록이 12px(6px 이면 충분)다 — 육안으로 안 보인다.
- **② capture — 닫힘, 대조군 재현 성공.** 진짜 `Sheet.tsx` + 진짜 `StepRows.tsx` 하네스에서 목록 밖 상위(`#trap`)에 네이티브 `stopPropagation` 을 걸고 제목칸에 `pointerdown`: **실제 파일** → document 버블 리스너 **0회** · capture **1회** · 들림 **해제**. **대조 사본**(`{capture:true}` 를 등록·해제 양쪽에서 뺀 것) → 버블 0 · capture 1 · **들림 유지**, 이어 「1번」 을 탭하자 3번 줄이 1번 자리로 갔다(`3번,1번,2번,…`) = 1차가 경고한 "엉뚱한 줄이 조용히 움직인다" 를 그대로 재현. **누수 0**: 리스너를 호출 횟수 세는 래퍼로 감싸 장부를 만들었고 등록·해제가 전부 `capture:true`, 해제 전부 `found`, 반복(들기·해제 5회 + 들린 채 타이핑 3회) 뒤 `add 10 / rm 10 / live 0`, 해제 후 body 탭 3회에도 호출 수 불변. **음성 대조**(해제만 capture 를 뺀 사본)에서는 `found=false` · 호출 0→3 으로 **장부가 실제 누수를 잡는다**. `Sheet`(412, 실제 마우스·키): **배경 탭**(우리 핸들러 1회 + 시트 닫힘 + `body.style.overflow` 복원 + 리스너 해제) · **✕ 탭** · **Esc** · **저장 탭**(click 전달 + 들림 해제) 전부 충돌 없음.
- **③ 추출 — 닫힘, 커버리지가 실제로 올랐다.** 기존 13건은 **1차 때 내가 떠 둔 사본과 본문이 바이트 단위로 같다**(13/13 identical, 변경·누락 0) + 신규 10건(`handleKindOf` 6 · `focusTargetAfterMove` 4). **변이 시험**(복사본, 1차와 같은 방식): `handleKindOf` 11개(들림↔목표 뒤집기 · 안 들렸을 때 target · `canLiftRows` 가드 제거 · 상한 off-by-one · 하한 제거 · `liftedOf` 건너뛰기(지워진 id 신뢰) · 임계 `>2`/`>=1` · 첫 줄 특수화 · disabled→lift · `liftedOf` 가드 제거)와 `focusTargetAfterMove` 13개(↑ 꺼짐 `i===1`/항상 거짓 · ↓ 꺼짐 `len`/`len-2`/항상 거짓 · 방향 뒤집기 · handle↔want 뒤집기 · 항상 handle 아님 · 항상 참 · 누락 id `null` 제거 · 엉뚱한 id 반환) + `movedRows` 맞바꾸기(5 FAIL) = **25개 전부 FAIL(killed)**. **생존 1개는 동치 변이**: `if (!canLiftRows(rows)) return {id,part:'handle'}` 삭제 — n=1 이면 `off` 가 이미 참이라 **죽은 코드**(무해, 주석이 이미 그렇게 적었다). *(내 도구 오류 1건 정정: 첫 시도에서 ↓ 꺼짐 변이가 "생존"으로 나왔으나 `rows.length - 1` 이 주석 `:103` 에도 있어 변이가 **주석 줄**에 걸린 무효 변이였다. 코드 줄 `:118` 에 다시 걸자 FAIL 2.)* **컴포넌트가 같은 값 하나를 본다**: `:145`(핸들러 `switch`) · `:228`(`kind`) → `:229-244`(`on`·`isTarget`·`aria-label`·색) · `:253`(`disabled`) 전부 `handleKindOf` 한 번의 결과다. 잔여는 아래 **L9**.
- **④ 미러 — 닫힘.** `ls -A` 로 미러 루트와 저장소 루트를 `comm` 대조: 미러에만 있는 것은 `.next`·`node_modules` **둘뿐**, `*.mts`·`t020*`·probe **0건**, 미러 루트 `.ts` 는 동기화 복사본(`next-env.d.ts`·`next.config.ts`·`capacitor.config.ts`)뿐. 미러 `src` == NFS `src`(`diff -rq` 무출력). `stepRows.ts` 잔존 **0건** · 폴더·`git ls-files` 대소문자 충돌 **0건**. `{capture:true}` 는 `:133`·`:134` 양쪽. `before:`/`-inset-` 은 **주석 `:23-25` 한 덩어리뿐**이고 `className` 사용 0 · `absolute|relative|after:` 0. `h-11` 은 `:63`·`:64`·`:328` 세 곳. 내가 돌린 typecheck·build 가 exit 0 이다.
- **회귀(하네스: 실제 `StepRows.tsx` esbuild 번들 + 실제 `globals.css` Tailwind + 실제 `Sheet.tsx`)** — 1차 통과 항목 전부 유지:

| 폭 · 상태 | 자기 점유 | 겹침 | 틈새 중앙 집힘 | 최소 수직 간격 | 입력칸 폭 | 가로 넘침 |
|---|---|---|---|---|---|---|
| 412 · n=9 평상 | 90/90 | 0 | 0/16 | 10px | 300 | 0 |
| 412 · n=9 들림(중간·첫·끝) | 95/95 ×3 | 0 | 0/16 | 10px | 300·262 | 0 |
| 390 · n=9 평상 / 들림 | 100% | 0 | 0 | 10px | 278 / 278·240 | 0 |
| 360 · n=50 평상 | 500/500 | 0 | 0/98 | 10px | 248 | 0 |
| 360 · n=50 들림 | 505/505 | 0 | 0/98 | 10px | 248·210 | 0 |

  모든 버튼 높이 ≥44. 2자리 번호(「여기 10」·「여기 50」) 안쪽 글자 폭 18/15 < 손잡이 32 → 넘침 0. **끼워 넣기**: 7번을 들고 「여기 1」 → `7,1,2,3,4,5,6,8,9`(맞바꾸기 아님), 들림이 따라가고 안내 `7단계가 1단계로 올라갔습니다.`, 목표 8개에 `aria-pressed` 없음(들린 줄 1개뿐), 입력칸 `aria-label` 이 자리 번호로 다시 매겨지고 글자는 줄을 따라간다. **종료 경로 둘**(손잡이 재탭 → `이동을 마쳤습니다. 지금 N단계입니다.` · 목록 밖 `pointerdown`). **키보드(실제 Enter)**: ↑ 연타 시 포커스가 그 줄 ↑ 에 남고, 맨 위에 닿아 ↑ 가 꺼지면 **그 줄 손잡이로**, ↓ 8회는 맨 끝에서 손잡이로. **결정②·드래그 0건**(`draggable|onDrag|setPointerCapture|맨 위로|맨 끝으로` grep 0). `key={row.id}`(`:247`). 제출 `stepTexts(steps)` → `string[]`(`RecipeFormSheet.tsx:585`), `RecipeFormSheet.tsx` diff **+9/−40**(`:39 :138 :234 :255 :585 :792` 여섯 곳뿐 — 사양 그대로).
- **⑥ 목록 밖 탭 뒤 포커스 — 여전히 "그 입력칸으로 간다".** 실제 마우스 클릭으로 들린 채 제목칸을 눌렀다 → `document.activeElement` = 제목칸 · 들림 해제 · 순서 불변. capture 핸들러가 `preventDefault` 를 하지 않는다는 뜻이다. developer 가 못 본 이유(도구 한계)는 내 하네스에서는 재현되지 않았다.
- **새 지적 3건(전부 LOW, 차단 아님)**

| # | 심각도 | 위치 | 내용 |
|---|---|---|---|
| L8 | P3 / LOW (문서) | `task-019-recipe-ai-edit.md:795` | task-019 의 "task-020 이 바꾼 전제" 표가 순수 함수 파일을 **`stepRows.ts`** 라고 적고 있다. 이름은 `stepOrder.ts` 로 바뀌었다(대소문자 충돌 때문). task-019 developer 가 이 표를 따라 `stepRows.ts` 를 만들면 **맥에서만 typecheck 가 죽는 같은 사고**가 되살아난다(task-020 `Developer 기록` 2차 · Leader 정정). → `stepOrder.ts` 로 한 글자 정정. 내 쓰기 범위 밖이라 **고치지 않았다**. |
| L9 | P3 / LOW | `StepRows.tsx:300·305·312·317·171` ↔ `stepOrder.ts:118` | `handleKindOf` 로 손잡이 갈래는 한 곳이 됐지만, **↑↓ 의 `disabled`·꺼짐 색(`MV_OFF`)·`nudge` 범위 검사에는 `i === 0` / `i === total - 1` 가 여전히 직접 적혀 있다**(5곳) — `focusTargetAfterMove` 의 `off` 와 같은 식을 **손으로 맞추는 중**이다. `:104-105` 주석 "두 곳에 따로 적지 않는다" 는 과장이다. 지금은 일치하고 순수 함수 쪽은 변이 시험으로 잠겨 있지만 **JSX 쪽을 고치면 테스트가 못 본다.** 권고(선택): `canNudge(rows, i, 'up'\|'down')` 를 `stepOrder.ts` 에 두고 `disabled`·색·`nudge`·`focusTargetAfterMove` 가 모두 그것을 보게. |
| L10 | P3 / LOW (잠재, 지금 도달 불가) | `StepRows.tsx:83` `liveMsg` | 들림은 **배열에서 파생**되는데 안내문(`liveMsg`)은 **증분 상태**라서, 들린 채 **부모가 줄을 통째로 교체**하면(들림은 풀리는데) **`2단계를 들었습니다…` 가 그대로 남는다** — 하네스 실측: 교체 전후 안내문 동일, `pressed` 1→0, 배너 색은 idle 로 돌아가 *중립색 배너가 "들었습니다"* 라고 말한다. 현재는 줄 교체 경로가 시트 열 때(`RecipeFormSheet.tsx:255`, 그때 `StepRows` 는 방금 마운트)뿐이라 **도달 불가**지만 **task-019(AI 제안 적용)가 이 경로를 만든다.** 프로젝트 자신의 "파생상태 원칙"과 같은 종류다. 권고: task-019 가 연산을 적용할 때 `<StepRows key={적용 횟수}>` 로 다시 마운트하거나, 안내문을 `lifted` 에서 파생시킨다. task-019 전제 표(L7)에 한 줄 더하면 된다. |

- **developer 보고와 같은 값**: lint/typecheck/build exit·경고 38·테스트 23(기존 13 + 10)·`role=status` 같은 노드·높이 34→0·`capture` 대조군(버블 0 · capture 1)·누수 0 전부 일치. **다른 값은 없다.**
- **미검증**: Android WebView·실터치 · 한글 IME 조합 중 타이핑 · 라이트 모드 명암비 실계산(이번 변경이 색을 건드리지 않아 재계산 안 함) · 실제 `RecipeFormSheet`(인증 필요 — 위 하네스는 실제 `Sheet`+`StepRows` 이고 폼 시트가 아니다) · 저장 왕복 · 전체 `npm test` 재실행.
- **QA 에 넘기는 최종 `high_risk_areas`** (1차 10항목을 갱신)
  1. **`role="status"` 선택자 범위 — 이번 변경으로 더 중요해졌다.** n=1 에서 이 노드는 **존재하지만 글자가 `""`** 다. 실제 시트에는 `role="status"` 가 **둘 이상**(재료 변경 경고 `div`, Toast)이라 「조리 단계」 `Field` 안으로 좁히지 않으면 **다른 노드를 읽고 "안 비었다/있다" 를 오판**한다. 합격 조건: n=1 → status **1개 존재 · 빈 글자 · 높이 0 · 같은 노드**, n=2 복귀 → `이동할 단계의 번호를 누르세요.`. "노드가 없다"는 **실패**다(live region 이 사라진 것).
  2. **실제 폼 시트에서 목록 밖 탭** — 내 하네스는 진짜 `Sheet` 까지만 봤다. 실제 폼의 **재료 입력칸·영양칸·분류·바코드·저장 버튼**과 **닫을 때의 미저장 확인(`guardedClose`)** 을 들린 상태에서 눌러 "들림 해제 + 원래 동작 둘 다" 되는지. 시트 닫힘 뒤 `body.style.overflow` 복원.
  3. **터치 스크롤 중 해제(L2)** — 50단계에서 들고 목록 밖에서 스크롤 → 「여기」 탭 → 아무 줄도 안 움직이는지.
  4. **360px 18px 점프의 결과(L5 재지적 아님 — 실측만 전한다)**: 360px 에서 들림 안내문이 2줄(52px)이라 **목록 밖 탭으로 들림을 풀면 목록 아래 요소가 18px 위로 올라온다.** 하네스 실측 360×800: 패널이 맨 아래까지 스크롤된 상태에서는 저장 버튼이 안 움직이지만(`scrollTop` 이 같이 줄어든다), **맨 아래가 아닐 때**(`scrollTop 170/195`) 저장 버튼 아래쪽 4px 를 누르면 `pointerdown` 해제 → 버튼이 18px 올라가 손가락 밑이 `DIV` 가 되어 **그 탭의 `click` 이 버튼에 안 간다**(두 번째 탭은 정상). 390/412 는 34→34 라 해당 없음. 데이터 손실 없는 한 번 헛탭이라 LOW 이고 결정은 designer·Leader 몫이다 — QA 는 360px 에서 들린 채 **목록 아래 컨트롤**을 누르는 경로를 확인.
  5. **라이트·다크 명암비** — 들린 손잡이(accent/on-accent) · 「여기」(ink on accent-soft) · 꺼진 ↑↓·n=1 손잡이(ink3/surface2). 이번 라운드 색 변경 0이지만 실계산은 미완.
  6. **한글 IME** — 들린 채 입력(조합 중 `rows` 변경 → 리스너 재등록)에서 글자 유실·캐럿 점프(하네스는 영문 `input` 이벤트 3회까지만 봤다).
  7. **삭제 경로** — 들린 채 다른 줄 ✕(들림 유지·안내문 재계산) · 2→1 줄이 되면 자동 해제 · 마지막 1줄 삭제 시 빈 줄 재생성 · 이어서 `+ 단계 추가` 로 2줄이 되면 hint 와 안내문이 살아나는지(하네스에서는 확인됨).
  8. **저장 왕복** — 순서만 바꿔 저장 → 상세 번호 1,2,3…(중복·구멍 0), 다시 수정 시트를 열면 **아무 줄도 안 들려 있음**, 글자 유실 0, 순서만 바꾼 폼이 "변경 없음"으로 저장 막히지 않는지(`guardedClose`/저장 버튼 활성 조건에 `steps` 가 안 들어 있다 — 기존 동작 그대로지만 확인).
  9. **`+ 단계 추가`** 는 44px 미달 그대로(가이드 §13 — 결함 아님). 51번째 줄 추가는 UI 상한이 없고 서버가 400(기존 동작).
  10. **미러 빌드**: 위 ④ 대로 깨끗하다 — QA 가 하네스 파일을 미러 루트에 새로 만들지 않게(`.mts`·`.ts` 금지) 지시할 것.
  11. **같은 폴더에 대소문자만 다른 파일 금지** — task-019 구현이 `stepRows.ts` 를 만들지 않는지(L8).

```json
{
  "reviewId": "REV-020-R2",
  "status": "PASS",
  "issues": [
    { "issue": "task-019 전제 표가 순수 함수 파일 이름을 옛 이름 stepRows.ts 로 적고 있다", "severity": "LOW", "component": "agent-vault/10-Flow/tasks/task-019-recipe-ai-edit.md:795", "risk": "task-019 구현이 stepRows.ts 를 만들면 맥에서만 typecheck 가 죽는 대소문자 충돌이 재발", "evidence": "stepOrder.ts 로 개명됨(task-020 Developer 기록 2차), task-019:795 는 stepRows.ts 그대로", "recommendation": "stepOrder.ts 로 정정(Leader)" },
    { "issue": "↑↓ disabled·MV_OFF 색·nudge 범위에 i===0 / i===total-1 이 5곳 직접 적혀 focusTargetAfterMove 의 off 식과 수작업 동기", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:300,305,312,317,171 ↔ stepOrder.ts:118", "risk": "JSX 쪽만 고치면 단위 테스트가 못 잡고 포커스 복구가 꺼진 버튼에 걸림", "evidence": "handleKindOf 는 한 곳이 됐으나 ↑↓ 꺼짐 판정은 미추출, :104-105 주석이 과장", "recommendation": "canNudge(rows,i,dir) 를 stepOrder.ts 에 두고 전부 그것을 보게(선택)" },
    { "issue": "들림은 배열에서 파생되는데 안내문(liveMsg)은 증분 상태라 부모가 줄을 통째로 교체하면 '들었습니다' 가 남는다(잠재)", "severity": "LOW", "component": "src/components/recipes/StepRows.tsx:83", "risk": "task-019 의 AI 제안 적용 경로에서 중립색 배너가 들림을 말함", "evidence": "하네스: setRows(새 id 3줄) 후 안내문 동일·pressed 1→0. 현재 도달 불가(줄 교체는 시트 마운트 직후 :255 뿐)", "recommendation": "적용 시 <StepRows key={적용횟수}> 재마운트 또는 안내문을 lifted 에서 파생(task-019 전제 표에 한 줄)" }
  ],
  "summary": { "critical": 0, "high": 0, "medium": 0, "low": 3 },
  "high_risk_areas": ["role=status 선택자 범위(n=1 은 존재하되 글자 '' — 없으면 실패)", "실제 폼 시트 목록 밖 탭(재료·영양·분류·바코드·저장·guardedClose)", "터치 스크롤 중 해제(L2)", "360px 들림 해제 시 18px 점프로 목록 아래 컨트롤 헛탭(스크롤이 맨 아래가 아닐 때)", "라이트·다크 명암비 실계산", "한글 IME 조합", "삭제 경로·2→1 자동 해제·재추가", "저장 왕복·재열기·순서만 바꾼 저장", "대소문자만 다른 파일 금지(task-019 stepRows.ts)"]
}
```

## QA 기록

### QA 시각 검증 — 재현 조건 (2026-10-31 실행 검증)

- **도구**: 시스템 설치 Chrome 156.0.8078.74(headless) + playwright-core 1.64.1. 스크래치패드에만 설치·실행했고 프로젝트 파일 **쓰기 0건**. stash·commit·push 없음.
- **대상**: 실제 `RecipeFormSheet.tsx`(수정 모드·직접 입력 탭)를 `target` prop 으로 마운트. `StepRows.tsx`·`stepOrder.ts` 는 그 트리 안에서 실행. `globals.css` 는 원본 그대로(sha256 앞 12자 `dae8dd78f1e2`)를 Tailwind v4 로 컴파일.
- **격리**: `/api/*` 만 fetch 스텁(PATCH 는 보낸 `steps` 를 되돌려 줌). 로그인·세션·쿠키·서버·운영 DB 없음. 미러 `~/.node-local/themeal` 은 `node_modules` 를 읽기만 했고 pm2·포트 3009 접촉 0.
- **뷰포트**: 360×800 · 390×844 · 412×892, DPR 2.625, isMobile·hasTouch, ko-KR, Asia/Seoul. 색 체계 light / dark(`colorScheme`). 웹폰트 미사용(시스템 폰트), 애니메이션 기본값.
- **입력**: 손가락은 CDP `Input.dispatchTouchEvent`·`touchscreen.tap`, 한글 조합은 CDP `Input.imeSetComposition`·`Input.insertText`. **데스크톱 Chrome 엔진의 합성이며 Gboard·WebView IME 가 아니다.**
- **산출물 정리**: 스크린샷 **0개 생성 · 삭제 0개**(찍지 않았고 근거는 측정값을 글로 적었다). 스크립트·텍스트 로그는 `/private/tmp/claude-501/-Volumes-homes-brownjeon-project-TheMeal/0df05b74-0657-4ab4-bee9-6e5f750f1c73/scratchpad/qa-t020/` (`build.mjs`, `t020a.mjs`=A·B·C·J, `t020b.mjs`=D·F, `t020c.mjs`=E·G, `t020d.mjs`=K, `t020e.mjs`=N, 로그 `out/`).

### 판정: PASS (실브라우저 하네스 범위) — 제품 결함 0건

Critical 0 · High 0 · Medium 0 · Low 0. 관찰 O1 은 Leader 결정대로 측정만 했다. 실기기·인증 세션 항목은 아래 "미검증" 목록으로 분리했다.

### 결과

| 절 | 내용 | 결과 |
|---|---|---|
| A | role=status 범위 (「조리 단계」 Field 안): n=2 평상 · 들기 · 2→1 · 1→2 복귀 · 재료 경고와 전역 셀렉터 비교 | 5/5 (360·390·412 전부) |
| B | 들린 채 목록 밖 탭 17종 — 레시피 이름 · 재료 이름·수량 · 영양 4칸 · 분류 「양식」 · +재료 추가 · 빈 패널 영역 · 「조리 단계」 라벨 · 헤더 ✕ · 취소 · 배경 탭 · Esc · 저장 · +단계 추가(목록 안) | 17/17 (390). 360·412 재실행 A+B+C+J 27/27 |
| C | 삭제 경로: 다른 줄 ✕ 때 들림 유지 · 들린 줄에는 ✕ 없음 · 마지막 1줄 ✕ → 빈 줄 재생성 | 3/3 |
| D | 한글 IME(ㄱ→가→갈→확정) · 조합 중 자기 줄 ↑ · 조합 중 키보드 ArrowUp · 키보드 Enter 연타 포커스 체인 · 입력 보존 후 「여기로 옮기기」 | 5/5 (360·390·412) |
| E | 명암비 실계산, light·dark (아래 표) | 실패 0 · 정정 2건 |
| F | 50단계: 목록 밖 드래그 → 해제·순서 불변 · 해제 뒤 탭은 「들기」 · 목록 안 드래그 뒤 「여기」 탭 끼워 넣기(50개 전체 기대 배열 일치) | 3/3 (360·390·412) |
| G | 해제 때 높이 변화·헛탭 측정 (아래 표) | 측정 완료 · O1 |
| J | document `pointerdown`(capture) 리스너: 닫힘 0 → 들림 1 → 내려놓기 0 → 들린 채 닫기 0 → 배경 닫기 0 | 누수 0 |
| K | 끼워 넣기 후 저장: PATCH 1회 · steps 순서=화면 순서 · order 1..9 · 재열기 시 들림 0 · 들린 채 닫고 재열기 · 「바코드」 탭 왕복 시 들림 0·글자 보존 | 4/4 (클라이언트 쪽만) |
| N | 영양 검색 중 「취소」: 1회는 시트 유지·안내 토스트·들림 해제, 4초 안 2회째 닫힘·토스트 추가 없음 | 2/2 (390) |
| X | pageerror 0 · console error/warning 0 (개발 빌드, React key 경고 0) | 0 |

**E 명암비 (실제 적용된 computed 값, 390)** — 글자 기준 4.5, 비텍스트 3, 비활성은 면제.

| 요소 | light 글자 / 배경 | 비 | dark 글자 / 배경 | 비 |
|---|---|---|---|---|
| 들린 손잡이 번호 | #ffffff / #c8471f | **4.80** | #1a0e0a / #f06a45 | **6.17** |
| 들린 손잡이 경계(채움 vs 행 배경) | #c8471f / #fbe9e3 | 4.08 | #f06a45 / #3a241e | 4.72 |
| 「여기」 글자·숫자 | #1e2420 / #fbe9e3 | 13.45 | #ecefe9 / #3a241e | 12.47 |
| 「여기」 점선 테두리 | #c8471f / 인접 | 4.08 | #f06a45 / 인접 | 4.72 |
| ↓ 켜짐 | #434942 / #ffffff | 9.25 | #aeb6ac / #1d2320 | 7.68 |
| 평상 손잡이 번호(ink2 on surface2) | #434942 / #eef0ea | 8.05 | #aeb6ac / #262d29 | 6.77 |
| ↑ 꺼짐·n=1 손잡이(disabled) | #656e65 / #eef0ea | 4.60 (면제) | #8e968d / #262d29 | 4.63 (면제) |
| 들림 안내문 | #1e2420 / #fbe9e3 | 13.45 | #ecefe9 / #3a241e | 12.47 |
| 평상 안내문 | #434942 / #eef0ea | 8.05 | #aeb6ac / #262d29 | 6.77 |
| 힌트 · ✕ | #656e65 / #ffffff | 5.29 | #8e968d / #1d2320 | 5.25 |
| 「+ 단계 추가」 | #c8471f / #ffffff | 4.80 | #f06a45 / #1d2320 | 5.22 |
| 목록 입력 글자 | #1e2420 / #ffffff | 15.81 | #ecefe9 / #1d2320 | 13.77 |
| 평상 손잡이 테두리(식별 경계) | #dde2d9 / #eef0ea | **1.15 (3 미달 · O2)** | #333b36 / #262d29 | **1.22 (O2)** |

- 다크 토큰은 실제로 반전된다(배경 `#1d2320`, 글자 `#ecefe9`, `--ink3` `#8e968d`). 글자 기준 미달 0건.
- **정정 2건**: 자동 측정이 「들린 손잡이 테두리」를 자기 채움과 비교해 1.00:1 을 찍었다. 측정 오류다. 행 배경과의 경계는 4.08(light) · 4.72(dark)다. 「평상 손잡이 테두리」는 실제 미달이므로 O2 로 남긴다.

**G 360 / 390 / 412 — 해제 때 밀림과 헛탭 측정**

- 상태 문장 높이: **360 = 34 평상 → 52 들림(+18px)** · 390 = 34→34 · 412 = 34→34.
- 대상은 「분량」 입력칸(목록 **아래**, 높이 46). 누름점 d = 누른 y − 입력칸 하단. 위치별 12회(d = −20 … +2, 2px 간격). 포커스가 입력칸에 가면 성공.

| 폭 | 입력칸 화면 top (scrollTop) | 해제 때 이동 | 헛탭 |
|---|---|---|---|
| 360 | 700 (495) | **−18px** | **8/12** — d = −18, −16, −8, −6, −4, −2, 0, +2 |
| 360 | 600 (595) | 0 (스크롤 앵커가 −18 보정) | 0/12 |
| 360 | 500 (695) | 0 (보정) | 0/12 |
| 360 | 400 (795) | **−18px** | **8/12** — 같은 d |
| 390 · 412 | 700 · 600 · 500 · 400 | 0 | 0/12 (전부) |

- 해석: 헛탭 한 번은 첫 탭이 들림만 풀고 입력칸에 포커스를 주지 않는 것이다. 데이터 손실은 없다. 발생 조건은 360 폭이고, 스크롤 위치에 따라 Chrome 의 스크롤 앵커 보정이 걸리는지에 달려 있다. 안드로이드 WebView 에서 같은지는 확인하지 않았다.
- 저장 버튼도 측정하려 했으나 시트 맨 아래에 있어 화면 중간에 놓을 수 없다(scrollTop 최대 996). 그래서 「분량」 칸으로 대체했다.

### 관찰 (결함 아님)

- **O1 (LOW, 측정만)** 360px 해제 시 18px 밀림 → 바로 아래 칸 첫 탭 헛탭. 위 G 표가 근거다. 360 폭에서만 나고 데이터 손실은 없다. 고칠지 여부는 Leader 결정(데모와 같은 reflow).
- **O2 (정보, designer 판단)** 평상 손잡이의 테두리 대비가 1.15:1(light) · 1.22:1(dark)다. 식별은 번호 글자(8.05 / 6.77)와 3×2 점 패턴이 맡고 있어 WCAG 1.4.11 필수 요건을 깨는지는 **[추측]**이다. 디자인 판단은 designer 몫이다.
- **O3 (테스트 주의)** 재료 변경 경고(`재료가 바뀌었습니다…`, `role=status`)가 시트에 떠 있으면 문서 전역 `[role=status]` 의 첫 노드가 그쪽이다. 조리 단계 노드가 아니다(A3 에서 확인). 검사는 반드시 「조리 단계」 Field 안으로 좁힌다.
- **O4 (사양대로, UX 메모)** 들린 채 목록 밖을 누르거나, 목록 밖에서 시작한 스크롤을 하면 들림이 풀린다(F1). 50단계에서 긴 스크롤 뒤에는 「여기」가 화면에서 사라진다. 사양 §4-1 ④ 의 의도다.

### 미검증 — 사용자 확인 또는 배포 후 확인으로 분리 (NOT_VERIFIED)

1. **실기기 Android 터치·IME**: Gboard 한글 조합, 소프트 키보드가 올라온 상태의 ↑ 탭, WebView 에서의 헛탭(O1). 이 하네스는 데스크톱 Chrome 합성만 봤다.
2. **저장 왕복의 서버 쪽**: `parseSteps` 재번호, 재열기 시 실데이터, 운영 DB. 인증이 필요해 로그인하지 않았다. 클라이언트 페이로드와 재열기는 스텁으로 K1·K1b 까지만 확인했다.
3. **인증된 실제 시트**: 실제 레시피·사진·영상 데이터 대신 픽스처를 썼다.
4. **사진·영상 추가 버튼의 파일 선택 창**: 자동화하지 않았다. 같은 「목록 밖 탭」 해제 경로는 B10·B11 로 확인했다.
5. **영양 웹검색 실제 응답**: 4초 지연 스텁으로 대체했다(N).

### 사용자가 확인할 것 (배포 후)

- 어디서: 레시피 수정 → 조리 단계. 정상 기준: 손잡이 탭 → ↑↓ 또는 「여기」로 옮김 → 번호가 즉시 다시 매겨짐 → 저장 → 상세 화면 번호 1,2,3… 과 순서가 같고, 다시 열면 아무 줄도 들려 있지 않음.
- 360 폭 기기가 있다면: 줄을 든 채 「분량」 칸 근처를 누를 때 첫 탭이 안 먹는지(O1).
- 한글 입력 중 ↑ 를 눌렀을 때 글자가 빠지지 않는지(Gboard).

### 판단 메모

- Reviewer 2차 `high_risk_areas` 9항목 중 1~8(role=status · 목록 밖 탭 · 터치 스크롤 · 360 헛탭 · 명암비 · IME · 삭제 경로 · 저장 왕복)은 이 절에서 실측했다. 저장 왕복은 클라이언트 쪽만이다(서버 쪽은 NOT_VERIFIED 2). 9(`+ 단계 추가` 44px·51번째 줄)는 Leader 지시대로 범위 밖이라 측정하지 않았다. 대소문자 충돌 항목은 `src` 아래 `stepRows.ts` 가 없고(`ls` 확인), 미러 루트 항목 이름이 작업 전과 같다(쓰기 0건).
- 수정 요청 없음 → Developer 반송 없음, Reviewer 재시작 알림 없음.
- `20-Log/2026-10-31.md` 한 줄은 쓰지 않았다(지시대로 Leader 몫).

## 배포 기록

**2026-11-13 22:00 운영 반영.** 사용자 승인(「비커밋 변경 작업은 커밋 및 푸시해서 운영에 배포해주고」)으로 메인 세션이 실행했다.

| 항목 | 값 |
|---|---|
| 배포 시각(KST) | 2026-11-13 **22:00** (pm2 up 22:00:25) |
| 커밋 | **`8eb1238`** (코드 4파일) — `RecipeFormSheet.tsx` · `StepRows.tsx` · `stepOrder.ts` · `__tests__/stepOrder.test.ts` |
| 릴리스 | **`20261113-220008-9c349080`** (merge 커밋 `9c34908` 기준) |
| 방식 | push → webhook → blue/green. `scripts/deploy.sh` 미실행 |
| 결과 | ✅ 헬스 **200** · `degraded: []` · pm2 online · **restarts=0** |
| 배포본 실물 확인 | `StepRows.tsx`·`stepOrder.ts` 존재 · `RecipeFormSheet` 의 `StepRows` 참조 **4건** |
| DB 마이그레이션 | **없음**(`steps` 는 기존 `Json?` 컬럼, 배열 순서만 바꾼다) |
| **함께 실린 다른 작업** | 🔴 **같은 배포에 4건이 더 실렸다** — `53e318e` capacitor/app-shell **주석만** · `76c30c4` 에이전트 설정·스킬·훅 + CLAUDE.md/AGENTS.md · `896c3de` vault 기록·데모 HTML · `fded59c` 저장소에 들어온 NAS 메타데이터(`@eaDir/.env@SynoEAStream`) 제거. 그리고 **merge `9c34908`** 이 origin 에만 있던 에이전트 설정 커밋 3건을 통합했다. **앱 코드 변경은 이 task 의 4파일뿐**이다 |
| 배포 전 검증 | `npm run build` **EXIT=0**(`✓ Compiled successfully`, 출력 자르지 않음) · 전체 테스트 **866 중 844 pass / 22 fail**, 기준 커밋 `143fab3` 대조 **838 중 816 pass / 22 fail** 로 **실패 이름 집합 `diff` 완전 일치 = 회귀 0** |

⚠️ **테스트 실패 건수는 고정값이 아니다.** 이 task 의 앞선 단계들은 "13건"으로 보고했는데 메인 세션 환경에서는 **22건**이었다.
같은 macOS `/var`↔`/private/var` realpath 유형이지만 **건수가 `TMPDIR` 에 따라 달라진다.** 회귀 판정의 근거는 건수가 아니라
**기준 커밋과 실패 집합이 같은지**다. 앞으로 숫자를 고정값처럼 인용하지 않는다.

## 👉 사용자가 확인할 것

| 무엇 | 어디서 | 정상 기준 | 언제부터 |
|---|---|---|---|
| 조리 단계 순서 변경 | 앱 또는 `meal.미라클펭귄.com` → 레시피 상세 → **수정** → 조리 단계 | 단계 **손잡이(번호)를 탭**하면 들리고, **↑↓** 로 옮기거나 다른 번호의 **「여기」** 를 눌러 끼워 넣을 수 있다. 옮기면 **번호가 다시 매겨지고**, 저장한 뒤 상세 화면 순서가 그대로다 | **2026-11-13 22:00 이후** |

**앱 재설치 불필요** — 웹 변경이라 앱이 운영 웹을 그대로 불러온다.

**여전히 미검증**(사용자 실기기에서만 확인 가능):
- **360px 실기기에서 해제 직후 바로 아래 칸의 첫 탭**(O1 — 390·412 는 0/12 로 해당 없음. 앱 WebView ≈390px·S25+ 412px 이므로 실사용에는 안 걸릴 가능성이 높다)
- **Gboard 한글 조합 중 ↑ 키**(브라우저 IME 5/5 는 통과했으나 실제 Gboard 는 다르다)
- **Android WebView 실터치**

## 최종 요약 (Leader)

### [task-020] 조리 단계 순서를 버튼으로 바꾸기

**상태**: 완료 · **2026-11-13 22:00 운영 반영**.

#### 왜 했나

사용자 질문 *"레시피 순서변경을 하고싶으면 어떻게해? 드래그인드랍같은 방식으로 변경하는 방법이 가능해?"* 에서
시작했다. 실측해 보니 **순서를 바꾸는 수단이 아예 없었다** — 번호·입력칸·✕·추가뿐이라 **문장을 지우고 다시 타이핑**해야 했다.

#### 무엇이 바뀌었나

조리 단계의 **번호(손잡이)를 탭하면 그 줄이 들리고**, **↑↓** 로 옮기거나 다른 번호의 **「여기」** 를 눌러 그 자리에 끼워 넣는다.
옮기면 번호가 다시 매겨지고, 저장하면 상세 화면 순서가 그대로 따라간다.

**드래그는 일부러 2차로 미뤘다.** 터치에서 HTML5 드래그가 안 뜨고, 손잡이에 `touch-action:none` 을 걸면 시트 스크롤과
싸우며, **WCAG 2.5.7 이 "끌지 않는 대안"을 요구하므로 버튼식을 어차피 만들어야 한다** — 순서를 뒤집으면 두 번 만드는 일이 된다.

**저장 쪽은 0 변경**이다. `steps` 가 이미 `Json?` 이고 순서를 배열 순서로 다시 매기므로 **스키마·API·새 필드가 필요 없었다.**

#### 이 task 의 핵심 발견 — `key={i}` 는 순서 변경과 함께 쓸 수 없다

designer 가 잡았다. React 가 DOM 을 **자리로** 재사용하므로 줄이 움직이면 **입력칸은 제자리에 남고 글자만 옆칸으로 간다** —
**커서가 있는 칸의 글자가 다른 단계 문장으로 바뀌고, 이어 타이핑하면 엉뚱한 줄을 고친다.** `{id,text}[]` + `key={row.id}` 로 바꿨다.

**히트영역도 과거 결함을 그대로 되밟을 자리였다.** 행 높이 46·간격 8 이라 `::before` 확장을 쓰면 이웃과 겹쳐
**DOM 뒤 요소가 hit-test 를 이긴다.** 순서 변경은 **확인 창이 없어 삭제보다 위험**하므로 44px 을 요소 자신의 높이로 만들었다.

#### 검증

reviewer **2라운드 PASS**(최종 Critical/High/Medium 0) — **변이 33건 전부 예상대로** 잡혔고, `{capture:true}` 의 실효를
**대조군으로 증명**했다(capture 를 뺀 사본에서는 「1번」 탭에 **3번 줄이 1번 자리로 갔다**). 실브라우저 3폭에서
**자기 점유 505/505 · 겹침 0 · 최소 간격 10px**.
QA **PASS, 제품 결함 0건** — 목록 밖 탭 17/17 · 한글 IME 5/5(조합 중 ↑ 포함) · 명암비 실계산 미달 0건 · 50단계 3/3.

**데모와 다르게 간 3건은 Leader 판정**이다: 이동 뒤 포커스 복구 · n=1 손잡이 `disabled` + 안내 문구 비움 ·
들림 종료를 「목록 루트 밖」 기준으로. 두 번째는 **내 판정이 만든 결함을 reviewer 가 잡아 고친 것**이다
(②를 반만 고쳐 **꺼진 버튼을 누르라고 말하고 있었다**).

#### 사용자가 확인할 것 · 남은 일

위 **「👉 사용자가 확인할 것」** 절 참조(22:00 이후, 앱 재설치 불필요).
미검증은 **360px 실기기 첫 탭(O1)** · **Gboard 한글 조합 중 ↑** · **Android WebView 실터치** 세 가지이고, 모두 실기기에서만 확인된다.
O1 은 **390·412 에서 0/12 로 해당 없고**(앱 WebView ≈390px · S25+ 412px) 없애려면 505/505 검증을 무효화해야 하므로
**Leader 권고는 고치지 않는 것**이다.

## 데모 검토 (demo gate)

> 실행 판정 정본은 frontmatter `demo_gate` 이다. 이 표는 check.mjs 가 함께 기록하는 사람용 이력이다(docs/demo-review-gate.md).

| 버전 | 상태 | 저장소 파일 | Artifact | 사용자 결정 | 일시 |
|---|---|---|---|---|---|
| - | 작성중 | - | - | judge: delta (JV-ui_change) | 10-31 07:36 |
| v1 | 검토요청 | docs/demo/task-020-step-reorder-v1.html | https://claude.ai/artifact/KK2Cd5xGgCcp2n8jyW5bnn | 사용자 검토 요청 | 10-31 08:14 |
| v1 | 승인 | docs/demo/task-020-step-reorder-v1.html | https://claude.ai/artifact/KK2Cd5xGgCcp2n8jyW5bnn | "W-2 로 승인" | 10-31 08:17 |
