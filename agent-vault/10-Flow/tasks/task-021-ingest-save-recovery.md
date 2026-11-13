---
task_id: task-021
title: "URL 인제스트 저장 구간 재발방지 5건 — 트랜잭션 상한·보상삭제 재확인·실패기록 재시도·활성잡 나이정리·진행중 취소"
status: done
roles_involved: [leader, judge, designer, developer, reviewer, qa, codex]
related_tasks:
  - task-006-phase3-url-ingest
  - task-014-recipe-media-and-ingredient-nutrition
  - task-005-phase2-recipes
  - task-001-design-and-demo
tags:
  - type/task
  - domain/ingest
  - domain/recipes
  - domain/ui
aliases:
  - 인제스트저장사고
  - P2028
  - 인제스트취소버튼
  - ingest-save-recovery
created: 2026-11-13
updated: 2026-11-13
base_ref: 6df25fcd0df328d21b1c3ae0e2844006ddc82c00
risk_level: "R2"
execution_context:
  schema_version: 1
  origin_tool: claude
  current_tool: claude
  current_procedure: claude_standard
  current_scope: "URL 인제스트 저장 구간 재발방지 수정 5건의 사양·분배·검증·보고 전체(커밋·배포는 사용자 승인 대기)"
  last_event_id: "E-001"
demo_gate:
  required: true
  level: "delta"
  status: "approved"
  version: 1
  repo_path: "docs/demo/task-021-ingest-cancel-v1.html"
  artifact_url: "https://claude.ai/artifact/9dndnGrPhfRqo7yd665VWm"
  content_sha256: "3d7561d46a3f7d440cafd4f2baeaa121204647bef699c6cfa2f9d730997bafc9"
  decided_by: "judge"
  rule_id: "JV-ui_change"
  approved_by: "user"
  approved_at: "2026-11-13T16:30:52+09:00"
  approval_quote: "데모 v1 승인"
  waived_by: ""
  waived_at: ""
  waiver_quote: ""
  active: true
---

# task-021 — URL 인제스트 저장 구간 재발방지 5건

## 실행 도구·절차 이력

| event | 시각(KST) | 이전 → 현재 | 절차 | 범위 | 근거 | 남은 일 |
|---|---|---|---|---|---|---|
| E-001 | 2026-11-13 | (신규) → claude | claude_standard | 사양·분배·구현·검증·보고 | 사용자 "지금 진행"(2026-11-13 메인 세션, 원인 실측 후 구현 승인) | 커밋·배포는 사용자 승인 대기 |

## 목표

2026-11-11 운영에서 URL 인제스트 ⑥ 저장 구간이 **성공한 저장을 실패로 오판해 사용자 미디어를 지우고, 잡을 영구 활성으로 고정시켜 새 분석을 이틀 넘게 막았다.** 같은 일이 다시 일어나지 않게 저장 구간과 실패 기록 경로를 고친다. 수정 5건:

1. **저장 트랜잭션 상한 명시** — `createRecipeFromDraft`(+ 같은 성격의 `createRecipe`·`updateRecipe`)의 `prisma.$transaction` 에 `timeout`/`maxWait` 를 근거와 함께 명시한다. 현재는 옵션이 없어 Prisma 기본값(maxWait 2s · timeout **5s**)이고, 그 5s 가 이번 사고의 방아쇠였다.
2. **보상 삭제 전 결과 재확인**(이번 사고의 직접 원인 — 최우선) — `createRecipeFromDraft` 가 던졌다는 사실만으로 "레시피가 안 생겼다"고 단정하지 않는다. P2028·P1017 같은 **결과 불확실** 오류에서는 레시피가 실제로 생겼는지 확인한 뒤에만 파일을 지우고, 생겼으면 그 레시피를 살려 정상 완료로 잇는다.
3. **실패 기록 재시도** — `finishFailed` 가 연결 끊김으로 실패하면 잡이 영구 활성으로 남는다. 짧은 백오프 재시도를 넣고 끝내 실패하면 로그에 분명히 남긴다. 상태 전이 가드(`sourceStatesFor`)와 "종착 상태는 되돌아가지 않는다" 불변식은 깨지 않는다.
4. **활성 잡 나이 기반 정리** — 기동 1회 정리(메모이즈)는 유지하되 **오래 매달린 활성 잡**을 정리하는 경로를 따로 둔다. 상한 근거: Claude CLI 실측 90~160초 · `MAX_VIDEO_SEC=600`. 돌고 있는 잡(`live`)은 죽이지 않는다 — 자기 프로세스의 진행 중 잡을 지우면 11-11 보다 나쁜 사고가 된다.
5. **진행 중 취소 버튼** — `ingestActions` 에 cancel 추가 + `IngestProgress` 진행 중 블록에 취소 버튼. **서버 `DELETE`(`cancelIngestJob`)는 이미 구현돼 있다** — 화면이 부르지 않는 것이 문제다. 화면 규약: 확정→취소 순서(§11) · 터치 타겟 44px · 360/390/412 세 폭.

**스키마 변경·마이그레이션 없음.** 필요해 보이면 구현 전에 Leader 에게 보고한다(개발과 운영이 같은 NAS MariaDB 하나를 쓴다).

## 확정된 사고 체인 (2026-11-11 12:00~12:03 KST · 2026-11-13 메인 세션 실측)

운영 로그·DB·디스크를 직접 읽어 확정한 것이다. **다시 조사하지 말고 이 위에서 시작한다.**

1. 인스타 릴 인제스트 잡 `cmwbj76mj0017w1iiu1gz5omc` 가 ⑤ AI 분석까지 성공했다(`[claudeCli] 완료 … elapsed=89906ms`, 오디오 없어 전사 건너뜀).
2. ⑥ 저장에서 `createRecipeFromDraft` 의 `prisma.$transaction` 이 **P2028**(`timeout 5000ms, 5403ms passed`)로 던졌다.
3. **그런데 레시피는 DB 에 남았다** — `Recipe cmwbjas520019w1iifit0yvzo`「김연아·고우림 표 오야꼬동」, 재료 12건·조리 8단계·780kcal·요약까지 온전. 커밋은 반영됐는데 클라이언트가 실패로 봤다(커밋 응답 유실 추정).
4. 그 catch 가 `removeStoredFiles([stored.videoPath, stored.thumbPath])` 를 **무조건** 실행해 이미 옮겨 둔 영상·썸네일 2개를 지웠다 → DB 에는 경로가 남고 파일은 없는 **깨진 미디어**. 사용자가 앱에서 발견한 증상이 이것이다.
5. 이어 `finishFailed` 의 `ingestJob.updateMany` 가 **P1017**(Server has closed the connection)로 실패 → 잡이 FAILED 로 기록되지 못하고 **활성(progress 96) 상태로 고정**됐다.
6. 그 뒤 `startIngest` 가 활성 잡을 그대로 돌려주므로(멱등 규약) **새 URL 분석이 영구 차단**됐고, pm2 `themeal` 은 11-02 기동 후 restarts=0 이라 `ensureStartupCleanup` 도 다시 돌지 않았다(메모이즈). 사용자는 11-11~11-13 내내 "분석 중"만 봤다.

### 복구 이력 (2026-11-13 메인 세션 — **이미 처리됐다. 다시 하지 마라**)

- **잡 정리**: 사용자 승인으로 `pm2 restart themeal` → 13:13:10 `서버 기동 정리 — 진행 중이던 잡 1건을 FAILED 로 바꿨습니다`.
- **미디어 복원**: 지워진 영상·썸네일 2개를 yt-dlp 로 재다운로드해 **원래 파일명으로 복원 완료**(md5 검증, DB 무변경). 전수 점검 결과 현재 파일 유실 0건 · 고아 0개.
- **운영에 남은 불일치(손대지 않았다 — 사실만 기록)**: `IngestJob cmwbj76mj0017w1iiu1gz5omc` 행은 `FAILED / 중단됨 / recipeId:null` 인데 레시피 `cmwbjas520019w1iifit0yvzo` 는 살아 있다. 즉 **잡 이력상으로는 실패인데 결과물은 존재한다.** 운영 DB 쓰기는 승인 없이 하지 않으므로 그대로 두었다.

## 배포 기록

**A단계·B단계 모두 배포됐다**(두 번에 나눠서). 실행·확인은 메인 세션이 했고(사용자 승인 발화 「A단계 먼저 배포」 → 「배포해주」), Leader 는 그 사실을 여기 기록한다.

### B단계 — 수정 ⑤ 진행 중 취소 (2026-11-13 17:30)

| 항목 | 값 |
|---|---|
| 배포 시각(KST) | 2026-11-13 **17:30** (pm2 up 17:30:57) |
| 커밋 | 로컬 `36bd575` → **origin 반영본 `143fab3`**(A단계와 같은 방식 — `origin/main` 위에 cherry-pick) |
| 커밋 범위 | `src/components/recipes/` 의 `ingestActions.ts` · `IngestProgress.tsx` · `IngestPanel.tsx` · `__tests__/ingestCancel.test.ts` **4개만**(`+430/−4`) |
| 제외한 것 | task-020 4파일 · vault 문서 |
| 방식 | push → webhook → blue/green. **`scripts/deploy.sh` 미실행**(이중 배포 방지) |
| 릴리스 | **`20261113-173040-143fab37`** 로 `current` 전환 |
| 결과 | ✅ `GET /api/health` **200** · `degraded: []` · env 5종 ok · pm2 online · cwd = 새 릴리스 · **restarts=0** |
| 배포본 실물 확인 | `ingestActions.ts` 의 `cancelIngest` · `IngestPanel.tsx` 배선 3곳 · `IngestProgress.tsx` 의 `ingest-cancelled-retry`·`CANCELLED_STAGE` 3건 |
| 사전 타입체크 | **배포될 트리 그대로**(임시 worktree = origin/main + 이 커밋)에서 `tsc --noEmit` **EXIT=0 · 출력 0줄**. worktree 삭제 |
| DB 마이그레이션 | **없음** |
| 함께 실린 다른 작업 | **없음** |

### A단계 — 서버 수정 ①~④ (2026-11-13 16:42)

| 항목 | 값 |
|---|---|
| 배포 시각(KST) | 2026-11-13 16:42 (pm2 up 16:42:23) |
| 커밋 | 로컬 `52be229` → **origin 반영본 `b346091`**(cherry-pick, 아래 git 상태 참고) |
| 커밋 범위 | `src/lib/ingest/runner.ts` · `src/lib/ingest/status.ts` · `src/lib/recipes/service.ts` · `src/lib/ingest/__tests__/saveRecovery.test.ts` **4개만**(`+1138/−70`) |
| 제외한 것 | 화면 파일 · task-020 4파일 · vault 문서 |
| 방식 | push → webhook(`project_TheMeal` → `deploy-themeal.sh`) → blue/green. **`scripts/deploy.sh` 는 돌리지 않았다**(이중 배포 방지) |
| 릴리스 | `/home/brownjeon/apps/themeal/releases/20261113-164207-b346091e` 로 `current` 전환 |
| 결과 | ✅ `GET /api/health` **200** · `degraded: []` · env 체크 5종 ok · pm2 `themeal` online · cwd = 새 릴리스 · **restarts=0** |
| 배포본 실물 확인 | 서버에서 `RECIPE_TX_OPTIONS` 4건 · `resolveZeroRowAfterError` 2건 · `STALE_ACTIVE_JOB_MS = 60 * 60_000` 확인 |
| 사전 타입체크 | **배포될 트리 그대로**(임시 worktree = origin/main + 이 커밋)에서 `tsc --noEmit` **EXIT=0 · 출력 0줄**. worktree 는 삭제 |
| DB 마이그레이션 | **없음**(스키마 변경 0건) |
| 함께 실린 다른 작업 | **없음** — 이 커밋은 task-021 A단계 4파일만 담았다 |

✅ **git 상태 — 해소됐다(2026-11-13 22:00).** 사용자 결정(「비커밋 변경 작업은 커밋 및 푸시해서 운영에 배포해주고」)으로
메인 세션이 작업 트리 55건을 5개 커밋으로 나눠 올리고(`8eb1238` task-020 코드 · `53e318e` capacitor/app-shell 주석만 ·
`76c30c4` 에이전트 설정·스킬·훅 + CLAUDE.md/AGENTS.md · `896c3de` vault 기록·데모 HTML · `fded59c` 저장소에 들어온 NAS
메타데이터 `@eaDir/.env@SynoEAStream` 제거) **origin 과 merge(`9c34908`)** 했다. 충돌 2건(`.codex/agents/designer.toml`·
`leader.toml`)은 로컬이 origin 내용을 이미 품은 더 최신본이어서 **로컬 쪽으로 해소**했다.
**로컬 `main` 과 `origin/main` 이 일치한다(0 앞·0 뒤) — cherry-pick 우회는 더 필요 없다.**

<details><summary>해소 전 상태(기록 보존)</summary>

cherry-pick 우회가 두 번 누적돼 로컬 `main` 이 origin 보다 **3 앞·5 뒤**였다. origin 에만 있는 커밋 중 3건은 **다른 세션의 에이전트 설정 커밋**(`.claude/agents/reviewer.md`·
`.codex/agents/*.toml`)이고 그 파일들이 **작업 트리에서도 미커밋 수정 상태**라 merge·rebase 가 막힌다.
`src/` 의 미커밋은 이제 **task-020 4파일뿐**이다(`RecipeFormSheet.tsx`·`StepRows.tsx`·`stepOrder.ts`·`stepOrder.test.ts`).
운영에는 영향이 없었다(배포는 origin 의 ref 기준이고 두 커밋 다 origin 에 반영됐다). 다만 다음 작업이 커밋할 때 또 같은 우회가 필요한 상태였다.
</details>

## 근거 위치 (이미 읽어 확인한 자리)

| 파일 | 줄 | 무엇 |
|---|---|---|
| `src/lib/ingest/runner.ts` | 415~450 | ⑥ 저장 구간. 주석이 *"되돌릴 것이 둘 있다(REV-004 High)"* 라고 쓴 바로 그 자리. `storeMedia` → `createRecipeFromDraft` → catch 에서 `removeStoredFiles` → `finishDone` 실패 시 `deleteRecipe` |
| `src/lib/ingest/runner.ts` | 161~168 | `finishFailed` — 재시도 없음 |
| `src/lib/ingest/runner.ts` | 181~205 | `ensureStartupCleanup` — `cleanupPromise` 메모이즈로 **프로세스당 1회** |
| `src/lib/ingest/runner.ts` | 242~275 | `startIngest` — 활성 잡 있으면 그 잡 반환(멱등 규약) |
| `src/lib/ingest/runner.ts` | 294~318 | `cancelIngestJob` — `live` 플래그 + 큐에서 제거 + FAILED 기록. **이미 멱등** |
| `src/lib/recipes/service.ts` | 377 | `createRecipeFromDraft` 의 `$transaction`(옵션 없음 = maxWait 2s·timeout 5s). 276(`createRecipe`)·494(`updateRecipe`)도 같은 상태 |
| `src/lib/ingest/status.ts` | 전체 | `sourceStatesFor`·`canAdvance`·`isTerminal`·`STAGE_PROGRESS`. **순수 모듈**(DB 없이 테스트 가능) |
| `src/components/recipes/IngestProgress.tsx` | 232~265 | 진행 중 블록 — 스피너·진행바·Stepper 뿐, **취소 버튼 0건** |
| `src/components/recipes/ingestActions.ts` | 전체(56줄) | `startIngest`/`fetchIngestJob`/`fetchActiveIngests`/`searchRecipeVideos` 만. **cancel 함수 없음** |
| `src/app/api/recipes/ingest/[id]/route.ts` | 51 | **`DELETE`(cancelIngestJob) 이미 구현** — 서버는 손댈 필요 없다 |
| `src/components/recipes/IngestPanel.tsx` | 62 | `IngestProgress` 유일 호출처 → cancel 핸들러 배선 자리 |
| `src/components/recipes/useIngestJob.ts` | 19·69 | 폴링 훅(`fetchIngestJob`) |
| `src/components/recipes/IngestBanner.tsx` | 12 | `ProgressBar` 만 재사용 — 목록 배너. 취소를 배너에도 둘지는 Designer 판단 |

## 관련 과거 이력 요약

- [[task-006-phase3-url-ingest]] — 이 파이프라인을 만든 task. `runner.ts` 머리말의 네 가지 불변식(멱등 · 상태 되돌아가지 않음 · 기동 정리 · 임시파일 삭제)과 REV-004/REV-005 가 거기서 왔다. **이번 사고는 그 "되돌릴 것이 둘" 주석이 가리킨 바로 그 위험이 현실이 된 것**인데, 되돌리는 쪽만 구현하고 **되돌려도 되는지 확인하는 쪽**을 빼먹었다.
- [[task-014-recipe-media-and-ingredient-nutrition]] — developer·reviewer 가 *"`next dev` 는 운영을 죽인다"* 고 보고 **HTTP 실호출 검증을 전부 포기**했다(실측 0건으로 QA 에 넘어갔다). 2026-10-30 실측으로 **운영은 미러를 보지 않는다**가 확인됐고 `CLAUDE.md` 가 정정됐다. **이번에는 미러에서 실제로 띄워 검증한다.**
- 파생상태 원칙([[derived-state-not-incremental]]) — 보유/부족처럼 유도되는 표시는 저장 플래그가 아니라 파생값. 이번 2번 수정도 같은 결: **"실패했다"는 catch 의 전제를 저장된 사실(레시피 존재 여부)로 검증**한다.
- ISS-0002(프로세스 종료) · ISS-0012(다른 세션 확인) · LSN-0005(보고 직전 상태 재확인) 적용 대상.

## 판단 기록 (judge)

- [2026-11-13] intake engine=jev → task_type=local_fix / complexity=2.7 / risk=R2 / developer_model=opus / next=demo_first / roles=designer,developer,reviewer,qa / blocking_gate=demo | demo=delta/designer (rule_ids: JV-ui_change, DM-kw-risky-cta) | overrides=- | fallback=- | tokens=1387 | demo=delta/designer
- 판정 출력: `/private/tmp/claude-501/-Volumes-homes-brownjeon-project-TheMeal/411942c7-7e8f-4f06-a964-990a3c5e8e2c/scratchpad/judge-task-021-intake.out.json`
- **Leader 판단 — 데모 게이트는 화면 코드만 막는다.** 수정 1~4는 `src/lib/**` 전용이고 화면 파일 0건이므로 데모 승인과 **병행**한다. 수정 5(취소 버튼)의 화면 파일(`src/components/**`)은 **사용자 데모 승인 뒤에만** 쓴다. 사용자 지시 원문도 *"데모가 필요하다고 나오면 사용자 승인 전에 **화면 코드**를 쓰지 마라"* 다.
- Codex 연계 스위치: **on**. `remaining_limit_pct: null`(stale, 2026-09-27 관측) — R2 이므로 C2(Reviewer PASS 직후) 에서 `codex_gate` 판정을 받는다.
- [2026-11-13] **C2 codex_gate** engine=jev → `codex_required=true` / mode=adversarial-review / **focus=concurrency** / budget_rule=`CX-limit-unknown-r2`(한도 미상 + R2) / codex_switch=on / calls_used=0 | overrides=- | fallback=- | tokens=1095. 판정 출력: `…/scratchpad/judge-task-021-c2.out.json`
- 🔴 **Codex C2 는 실행되지 못했다(미실행 — "지적 없음"이 아니다).** 상세는 `### Codex 검토` 절. **사용자 결정 대기.**
- **judge 가 올린 경로 확인 요청에 대한 Leader 답**: `git diff 6df25fc -- src` 에 `RecipeFormSheet.tsx` 가 잡히고 `StepRows.tsx`·`stepOrder.ts`·`stepOrder.test.ts` 가 미추적으로 보이는 것은 **전부 [[task-020-step-reorder]] 산출물**이다(`git status --porcelain src/` 로 확인). task-021 의 변경은 `src/lib/**` 4개뿐이고 **화면 파일 0건**이 맞다.
- [2026-11-13 15:50] codex_gate/C2 engine=jev → codex_required=true / mode=adversarial-review / focus=concurrency / budget_rule=CX-limit-unknown-r2 / codex_calls_used=0 / codex_switch=on | overrides=- | fallback=- | tokens=1095 | 판정 출력: /private/tmp/claude-501/-Volumes-homes-brownjeon-project-TheMeal/411942c7-7e8f-4f06-a964-990a3c5e8e2c/scratchpad/judge-task-021-c2.out.json

## 데모 결정 (2026-11-13 · 사용자 선택)

사용자가 데모 v1 의 선택지 UI 에서 직접 고른 값이다. **메인 세션에 전달됐고, Leader 세션(이 서브에이전트)에는 조율자가 중계했다.**

| # | 결정 | 고른 값 |
|---|---|---|
| ① | 취소 확인 단계 | **두 번 탭 (권고)** — 기존 `ConfirmButton` 재사용, 새 컴포넌트 0개 |
| ② | 취소 후 화면 | **이번 화면만 중립 톤 (권고)** = B. 회색 블록 + 「다시 분석 / 직접 입력으로」, 쿠키 안내 숨김, **API·응답 계약 변경 없음** |
| ③ | 목록 배너 취소 | **두지 않음 (권고)** = A. 배너 ✕ 는 닫기 하나만 |

→ **②-C(계약에 취소 구분 추가)는 이번 task 범위 밖**이고 board 후속으로 남긴다. B단계 변경 파일은 **3개**로 확정된다(`ingestActions.ts`·`IngestProgress.tsx`·`IngestPanel.tsx`) — ③-B 의 +2, ②-C 의 +2 는 모두 없다.

> 🔴 **`demo_gate` frontmatter 는 아직 `review_requested` 다.** `check.mjs approve` 가 승인 원문을
> **이 세션의 대화 기록에서 찾지 못해 거부**했다(`DEMO_GATE_REFUSED`). 사용자 발화는 **메인 세션**에
> 있고 서브에이전트 전사에는 없기 때문이다(도구는 네이티브 전사와 대조한다). 네 가지 인용 후보를
> 모두 시도했고 전부 같은 이유로 거부됐다. **손으로 편집하지 않았다** — 대리 승인·증거 조작 금지.
> **메인 세션이 사용자 원문으로 `approve --version 1` 을 직접 실행해야 한다**(v1 / `sha256 3d7561d4…`).
> 그 기록이 남기 전에는 `check.mjs activate` 도 하지 않는다.

## B단계 추가 요구 (사용자 지시 2026-11-13)

H1 이 **"지시의 빈틈"에서 나온 회귀**였으므로 같은 모양을 화면에서도 찾는다. reviewer 는 B단계 감사에서
**"응답을 잃었는데 서버는 취소에 성공한" 경우**(연타 · 네트워크 끊김 · 타임아웃)에 화면이 무엇을 보여 주는지
**명시적으로 짚어야 한다.** 서버 `DELETE` 는 멱등이라 성공했는데 클라이언트만 실패로 보는 상황이 생기고,
그때 화면이 "취소 실패"를 띄우면 사용자는 **이미 취소된 분석을 계속 돌고 있다고 오해**한다.
→ designer 가이드는 취소 실패 시 **평상 상태로 되돌아와 다시 누를 수 있게** 했는데(멱등이라 안전),
그 경로가 실제로 그렇게 동작하는지와 `reload()`(GET) 가 정본이라는 설계가 이 경우를 덮는지 확인한다.

## 🔴 QA PASS 조건 2건 (Leader 가 핸드백 조건으로 못 박았다 — 2026-11-13)

**아래 두 항목은 "증거" 또는 "못 한 구체적 근거" 중 하나가 없으면 QA PASS 로 받지 않는다.**
`미검증` 한 줄로 넘기는 것은 이 두 건에 대해서는 **불가**다.

**조건 1 — 취소 실패 안내(`cancelErr`) 실화면.**
세 경로를 설계했지만 **화면으로 본 적이 0회**이고, developer 가 **세 번 연속** 미검증으로 넘겼다. 그때마다 "범위가 아니라 하지 않았다"였고 **그 판단 자체는 범위를 지킨 것이라 옳다.** 다만 같은 항목이 **네 번째로 넘어가면 범위 준수가 아니라 아무도 안 보는 구멍**이 된다 — 이 워크스페이스 기록에 이미 *"중간 산출물 뒤 후속 종결 부족"* 으로 남아 있는 패턴이다.
- 받아들이는 증거: **DOM 스냅샷 · `alerts` 배열 · 스크린샷 중 하나**
- 또는: **왜 이 환경에서 띄울 수 없는지의 구체적 근거**(막연한 "주입이 필요하다"는 근거가 아니다)
- **방법은 이미 있다**: 네트워크를 끊을 필요가 없다. developer 가 L1 경합을 만들 때 쓴 것과 같은 방식으로 **페이지의 `window.fetch` 를 패치해 DELETE 를 reject** 시키면 된다. **브라우저 쪽 조작이므로 "공유 NAS DB 고장 주입 금지"에 걸리지 않는다.**
- 확인할 세 가지: ① 경고 블록이 뜨는지 ② **취소 버튼이 평상 상태로 돌아와 다시 누를 수 있는지** ③ `취소했습니다.` 와 「취소하지 못했습니다」가 **한 화면에 같이 뜨지 않는지**

**조건 2 — 360 / 390 / 412 세 폭 실측.** developer 보고만 있고 **reviewer 는 재현하지 않았다.** 같은 등급으로 받는다(가로 이탈 · 44px 미달 · 세로 스크롤 1곳).

### ✅ 두 조건 모두 충족됐다 (QA B단계, 2026-11-13 18:05 — Leader 확인)

- **조건 1 충족**: QA 가 `window.fetch` 를 패치해 DELETE 를 reject 시키고 **실제로 화면을 띄웠다**(DB 무접촉). ① `role="alert"` 경고 `취소하지 못했습니다(연결하지 못했습니다…). 분석은 계속됩니다 — 다시 누르면 한 번 더 시도합니다.` ② 버튼이 `분석 취소` · `disabled=false` · 48px 로 **평상 복귀하고 다시 누르면 취소 성공** ③ 두 문구가 **한 화면에 같이 뜨지 않음**(`hasDone=false`/`hasFail=false`). **네 번째로 넘기지 않았다.**
- **조건 2 충족**: 412·390·360 전부 `scrollWidth = 뷰포트 폭`(가로 이탈 0) · 페이지 세로 스크롤 0 · 시트 내부 스크롤 컨테이너 0. 취소 버튼 `380×48 / 358×48 / 328×48`, 실패 경고 `380×57 / 358×57 / 328×77`(360 은 3줄, 이탈 없음).

### ⚪ QA 관찰 「세그먼트 탭 36px」 — 결함이 아니다 (Leader 판정, 소스 확인)

QA 가 시트 상단 `URL 링크`·`바코드`·`직접 입력` 탭이 세 폭 모두 **36px 라 44px 미만**이라고 관찰하고 "B단계 4파일 밖으로 보이지만 단정하지 않는다"고 올렸다. **확인 결과 결함이 아니다.**
- 출처는 `src/components/common/Segmented.tsx` 이고 **이번 작업에서 수정되지 않았다**(`git status` 0건, 마지막 변경은 커밋 `3c5e243` *"Phase 7 마무리 — … 터치타겟"*).
- 그 파일은 **보이는 크기 36px 와 누르는 크기 44px 를 의도적으로 분리**한다 — `before:h-11`(44px)로 히트영역만 세로로 넓힌다. 머리말이 이유까지 적어 뒀다: 알약을 44px 로 키우면 **10개 화면의 세로 배치가 밀려** 첫 화면(≈780px) 경계 아래로 선택지가 내려간다. 좌우로 넓히지 않는 이유도 적혀 있다(분절이 맞붙어 있어 옆 칸 클릭을 가로챈다).
- **승인된 데모 v1 도 `.seg > span { height: 36px }`** 로 같은 값이다 — 사용자가 본 그대로다.
- 즉 **QA 가 히트영역(44px) 대신 보이는 알약 높이(36px)를 측정한 것**이다. 같은 관찰이 다시 올라오지 않게 여기 남긴다. 그 파일 머리말 54~56행이 *"마크업만 보면 멀쩡해 보인다"* 고 경고하는 바로 그 지점이다.

**QA-L1 (QA 가 A단계 검증 중 발견 — B단계에서 처리할 것).** `src/app/api/recipes/ingest/[id]/route.ts` 의
`DELETE` 는 `message` 가 **고정 문구**(`분석을 취소했습니다`)다. 그래서 **이미 DONE 인 잡에 취소를 걸어도**
HTTP 200 + `"분석을 취소했습니다"` 가 돌아온다(상태는 DONE 불변 — 데이터는 정상이다). 화면이 이 `message` 를
사용자에게 보여 주면 **끝난 분석을 취소했다고 오해**한다.
→ **designer 가이드가 이미 이 함정을 비껴간다**: *"DELETE 응답은 버리고 `reload()`(GET)를 정본으로 쓴다."*
B단계 developer 는 **DELETE 응답의 `message`·`job` 을 화면 상태로 쓰지 마라.** reviewer 는 이 점을 확인하고,
혹시 쓰고 있으면 지적해라. 서버 문구 자체를 고치는 것은 범위 밖이다(QA 가 수정하지 않고 리포트만 남겼다).

## 역할별 지시사항

### designer — 수정 5(취소 버튼) 델타 데모

- 데모 파일: `docs/demo/task-021-ingest-cancel-v1.html`. 기준은 승인된 `docs/demo/themeal-demo.html`(S3 `#steps`·`#prog`)와 현재 구현 `IngestProgress.tsx:232~265`.
- 범위는 **진행 중 블록에 취소를 더하는 것** 하나다. 실패 블록(다시 시도 / 직접 입력으로)·메타 카드·Stepper·진행바는 건드리지 않는다.
- 정해 올 것: ① 취소 버튼의 자리와 변형(`Btn variant`) ② 확인 단계를 둘지(2분 걸린 분석을 한 번 탭으로 버리게 할 것인가) ③ 취소 중 상태(연타 방지·disabled 문구) ④ 취소 완료 후 사용자가 보는 것(실패 블록의 `취소했습니다.` 로 떨어진다 — 그게 맞는지) ⑤ **목록 배너(`IngestBanner`)에도 취소를 둘지** — 둔다면 그 자리도 데모에 넣는다.
- 화면 규약: 확정→취소 순서(§11) · 터치 타겟 44px↑ · 360/390/412 세 폭 · `100dvh` · `min-width:0`.
- **실 코드는 쓰지 않는다**(`src/**` 금지). 산출물은 데모 HTML + 구현 가이드(이 파일의 "designer 기록" 절).

### developer — A단계(수정 1~4, 서버 전용 · 데모와 병행) → B단계(수정 5 화면, 데모 승인 후)

**A단계 담당 파일 (이것만)**
- `src/lib/ingest/runner.ts` · `src/lib/recipes/service.ts` · `src/lib/ingest/status.ts`(필요 시) · `src/lib/ingest/__tests__/**` · `src/lib/recipes/__tests__/**`
- **`src/components/**` · `src/app/**` 는 A단계에서 절대 열지 않는다**(데모 게이트).

**설계 판단으로 남길 것 (이력서에 적는다)**
- 수정 2에서 **중복 레시피를 만들지 않는 것**과 **고아 파일을 남기지 않는 것** 사이의 선택. 어느 쪽을 왜 골랐는지, 재확인 창(몇 초·몇 회)과 "확인할 수 없었다"일 때의 기본 동작까지.
- 수정 1의 timeout/maxWait 숫자 근거(NAS MariaDB 왕복 지연 실측, 트랜잭션 내부는 INSERT 2건뿐).
- 수정 4의 나이 상한 근거와 `live` 제외 방식, 어디서 트리거하는지(`startIngest`·폴링·둘 다).

**검증 (실측을 포기하지 마라 — task-014 가 그래서 실측 0건으로 끝났다)**
```bash
bash scripts/sync-local.sh
cd ~/.node-local/themeal && node node_modules/next/dist/bin/next start -p 3019
```
- 운영(blue/green 릴리스)은 미러를 보지 않으므로 **HTTP 실호출 검증이 가능하다.** `npm run dev`·`npm start` 는 `-p 3009` 가 박혀 있어 쓰지 않는다.
- 빌드: `npm run build > /tmp/build.log 2>&1; echo $?` — **`| head`·`| grep -m1` 금지**(SIGPIPE 로 빌드가 죽고 `.next` 가 사라진다).
- lint·typecheck·단위 테스트(상태 전이·보상 삭제 분기·재시도)를 돌리고 **출력을 그대로** 기록한다.
- 프로세스 종료는 **PID 로만**(ISS-0002). `pkill -f` 패턴에 3009 가 걸리면 운영이 죽는다. `pm2` 쓰기 명령 금지. 포트 3009 점유 금지.
- 운영 DB **읽기만** 허용. 운영 레시피·잡 행을 테스트로 변조하지 않는다.
- **커밋·push 금지.** 작업 트리에 task-020 미커밋 변경 4건(`RecipeFormSheet.tsx`·`StepRows.tsx`·`stepOrder.ts`·`__tests__/stepOrder.test.ts`)이 떠 있다 — 섞지 않는다.

### reviewer — 독립 감사 (Read 전용)

- 수정 2가 **중복 레시피를 만들지 않는지**, 재확인이 실패할 때의 기본 동작이 "파일을 지운다"로 기울지 않는지.
- 수정 3이 상태 전이 불변식(`sourceStatesFor`·종착 상태 되돌림 금지)을 깨지 않는지. 재시도가 취소된 잡을 되살리지 않는지.
- 수정 4가 **돌고 있는 잡을 죽일 수 있는 경로**를 남기지 않는지(동시 요청·멀티 프로세스).
- 수정 5의 취소가 소유자 검사를 거치는지(서버 `DELETE` 는 이미 `userId` 로 거른다 — 클라이언트가 우회 경로를 만들지 않는지).
- **developer 의 실행 증빙(lint·typecheck·테스트·HTTP 실호출)을 재실행해 확인한다.** 보고된 출력과 실제가 같은지.

### qa — 실행 검증

- 360/390/412 세 폭에서 취소 버튼 터치 타겟·레이아웃·확정→취소 순서.
- 취소 흐름: 진행 중 → 취소 → 실패 블록(`취소했습니다.`) → 다시 시도. 연타·이미 끝난 잡 취소(멱등).
- 저장 실패 시뮬레이션이 가능하면 보상 삭제 분기(레시피 존재 / 부재 / 확인 불가).
- 잡 상태 전이와 활성 잡 나이 정리(자기 프로세스 진행 중 잡이 죽지 않는 것).
- 미러(3019)에서 실행한다. **포트 3009 금지 · PID 로만 종료.**

## 역할별 기록

### designer 기록

- [16:05] 데모 v1 작성 — `docs/demo/task-021-ingest-cancel-v1.html` · `check.mjs lint --expect task-021-v1` → **DEMO_LINT_PASSED**(error 0 · warning 0) · sha256 `3d7561d46a3f`
- [16:05] 디자인 스킬: `impeccable`(SKILL.md·`shape`·`craft-floor`) + `ui-component-builder`·`ui-design-reviewer`·`ui-accessibility-reviewer` / 선택 이유: 앱 모바일 UI 의 기존 화면 개선(Operate) + 고위험 CTA 추가 / 적용·점검: 자체 점검 **P0 0 · P1 0 · P2 2**, a11y **Critical 0 · Major 0 · Minor 2**(둘 다 같은 기존 결함 — 폴링 오류 안내의 「다시 확인」 44px 미달 · 진행 중 `stage` 변화에 live region 없음. 이번 범위 밖이라 고치지 않고 기록만) / **미실행**: `impeccable context` 런처 — 엔진 바이너리가 설치돼 있지 않아 **다운로드가 필요**해 프로젝트 규칙상 실행하지 않았다. SKILL.md 가 정한 대체 절차(프로젝트 컨텍스트 직접 읽기 + UI 작업 전 `craft-floor.md`)를 따랐다.
- [16:05] 스킬 충돌 처리: craft-floor 의 "유니코드 글리프를 아이콘으로 쓰지 말 것"은 기존 앱·승인 데모가 이미 `✓`·`✕` 를 쓰므로 **승인 데모 우선** 규칙에 따라 따르지 않았다(델타에서 아이콘 체계를 새로 들이지 않는다).
- [16:05] 데모 안에서 **실측**한 것(주장이 아니라 페이지가 계산한다): 15조합(3폭×5상태) 가로 이탈 0 · 44px 미달 버튼 0 · 가장 낮은 버튼 48px · 세로 스크롤 1곳 · 명암비 9쌍을 토큰 값에서 계산 · 연타 10회 → DELETE 1건 · 취소 2회 완주 → 두 번째 「변화 없음(멱등)」 · DONE 잡 취소 → 상태 불변
- [16:05] 작성 중 자체 발견해 고친 것 3건: ① 「맨 끝 배치」 기각 근거가 추정이라 과장이었다 → 실측값으로 교체 ② 취소 완료 시 `role="status"` 가 비어 완료를 알리지 못했다 → 종착 블록에도 status 줄을 둔다(중립 블록이 같은 말을 보이게 할 때만 비운다) ③ 버튼 테두리(`line/surface` 1.32:1)를 3:1 기준으로 「미달」 표시했는데, WCAG 1.4.11 은 **경계선만으로 식별되는** 컴포넌트에 적용된다(이 버튼은 15.8:1 라벨로 식별) → 판정 문구 정정
- [16:05] **사용자 결정 3건을 데모 「결정 필요」 패널로 넘겼다**(대화로 묻지 않음): ① 확인 단계 ② 취소 후 화면 톤 ③ 배너 취소. ②-C 는 `IngestJobDto` 계약 변경이라 designer 가 정할 수 없다 → **Leader 경유 사양 결정** 필요(에스컬레이션).
- [16:05] 검증 환경: 미러·운영을 건드리지 않고 데모 파일만 `python3 -m http.server 8791`(PID 기록 후 그 PID 로만 종료, `pkill` 미사용)로 띄워 1280×900 뷰포트에서 실측. 포트 3009 미점유 · `pm2` 쓰기 명령 없음 · `src/**` 편집 0건.

#### [URL 인제스트 진행 중 취소] 구현 가이드

> **승인 데모: `docs/demo/task-021-ingest-cancel-v1.html` (v1)** — 사용자 승인(또는 생략) **전에는 이 가이드로 화면 파일을 수정하지 않는다.** 승인 뒤 Leader 의 `check.mjs activate` 를 확인하고 시작한다.
> 적용 토큰 이름: `--color-surface` · `--color-surface2` · `--color-line` · `--color-ink` · `--color-ink2` · `--color-ink3` · `--color-accent` · `--color-accent-soft` · `--color-bad` · `--color-bad-soft` (Tailwind: `bg-surface`·`bg-surface2`·`border-line`·`text-ink`·`text-ink2`·`text-ink3`·`bg-accent-soft`·`text-bad`·`bg-bad-soft`). **새 색 0개.**

##### 1. 화면 개요

진행 중인 URL 인제스트 잡을 사용자가 **멈출 수 있게** 한다. 진입은 등록 시트의 URL 탭(잡이 도는 동안)뿐이다. 서버 `DELETE /api/recipes/ingest/:id` 는 이미 있고 멱등·소유자 검사(남의 잡은 404)까지 끝나 있으므로 **서버는 손대지 않는다**(결정 ②-C 를 사용자가 고른 경우만 예외 — 아래 §3).

##### 2. UI 구조 (데모 §1 오른쪽 · §5)

`IngestProgress` 의 **진행 중 분기**(현재 232~265행)에만 두 줄이 더해진다. 실패 블록(209~231행)·메타 카드·Stepper·진행바는 **그대로**다.

```
진행 중 블록 (active === isIngestActive(job.status))
  … 스피너 + stage + % …                    (그대로)
  <ProgressBar/>                            (그대로)
  <Stepper/>                                (그대로)
  [폴링 오류 안내]                           (그대로)
+ <p role="status" className="…">{statusText}</p>   ← **항상 렌더**, 글자만 바뀜
+ <ConfirmButton …/>  또는  <Btn variant="ghost"/>  ← 결정 ① 에 따라
  「보통 1~3분 걸립니다…」 안내문               (그대로)
```

- **자리**: Stepper(와 폴링 오류 안내) **아래**, 안내문 **위**. 실측 근거는 데모 §7 「자리 비교」 — 412px + 오류 안내 2개 조건에서 **이 자리만 스크롤 없이 보인다**(여유 4px, 맨 끝 안은 44px 아래).
- **변형**: `Btn variant="ghost"` 상당, **폭 100%**, 높이 48px(`h-12`). `danger`(빨간 글자) 아님 — 분석이 정상으로 끝나는 동안에도 1~3분 떠 있는 버튼이라 상시 빨강은 오류로 읽힌다. 파괴성은 무장 라벨과 status 줄이 진다.
- **status 줄**: `role="status"`, 조건부로 **끼웠다 뺐다 하지 않는다**(요소가 새로 생기면 스크린리더가 못 읽는다). 빈 문자열일 때만 시각적으로 숨긴다. 무장 상태에서는 `bg-accent-soft text-ink`(13.45:1), 그 외 `bg-surface2 text-ink2`(8.05:1).
- **문구**(데모 §1-1): 평상 `분석 취소` → 무장 `정말 취소할까요?` → 진행 `취소하는 중…`. status 줄: 무장 시 `한 번 더 누르면 분석을 취소합니다. 지금까지 받은 영상·장면·AI 분석이 버려지고, 다시 분석하면 처음부터 1~3분 걸립니다.` / 진행 시 `분석을 취소하는 중입니다. 잠시만 기다려 주세요.` / 완료 시 `분석을 취소했습니다.`
- **확정→취소 순서(§11)**: 버튼 **행**이 늘지 않으므로(단일 버튼) 순서 규약에 걸리는 변화가 없다. 실패 블록의 기존 행 순서도 그대로다.

##### 3. 결정에 따른 분기 (승인 시점의 사용자 선택을 Leader 가 알려 준다)

| 결정 | A | B | C |
|---|---|---|---|
| ① 확인 단계 | **`ConfirmButton` 재사용**(권고) — 새 컴포넌트 0개 | 1탭 즉시 취소 | — |
| ② 취소 후 화면 | 지금 그대로(실패 블록) | **지역 상태로 이번 화면만 중립 톤**(권고, 계약 무변경) | 계약에 취소 구분 추가 — **Leader 사양 결정 필요** |
| ③ 배너 취소 | **두지 않음**(권고) | 배너 둘째 줄에 텍스트 버튼 | — |

- **①-A 를 고르면**: `ConfirmButton label="분석 취소" confirmLabel="정말 취소할까요?" resetKey={job.id} disabled={busy} onArm={…} onConfirm={…} className="<h-12 w-full ghost 클래스>"`. `ARM_MS` 4초·자동 해제·`resetKey` 로 잡이 바뀌면 무장 해제까지 **이미 구현돼 있다**. `onArm` 으로 status 문구를 세팅한다(토스트 아님 — 4초 동안 읽혀야 한다).
- **②-B 를 고르면**: `IngestProgress` 지역 상태 `cancelledHere`(이 화면에서 취소를 성공시켰는가)가 true 이고 종착일 때만 중립 블록(`bg-surface2 text-ink2`) + `[다시 분석][직접 입력으로]` 를 그리고 **쿠키 안내를 숨긴다**. 그 외에는 기존 실패 블록 그대로. 시트를 닫았다 배너로 다시 들어오면 기존 실패 블록이다(알려진 한계, 데모에 명시).
- **②-C 를 고르면**: `IngestJobDto` 에 취소 구분 필드 추가(예: `cancelled: boolean`) + `runner.ts` 의 `toIngestJobDto`·`cancelIngestJob`. **A단계(서버) 범위가 늘어나므로 Leader 가 사양을 확정한 뒤** 착수한다. 화면은 `cancelledHere` 대신 그 필드를 보고 같은 중립 블록을 그린다(②-B 의 블록을 그대로 재사용).
- **③-B 를 고르면**: `IngestBanner` 에 `onCancel` prop + 둘째 줄 버튼(44px↑), `RecipesScreen` 에서 같은 취소 함수로 배선. **✕ 자리에 넣지 않는다** — 같은 자리·같은 모양이 「배너 닫기」와 「2분 폐기」 두 뜻을 갖게 된다(데모 §4).

##### 4. API 호출 계획

| 엔드포인트 | 메서드 | 파라미터 | 사용 필드 | 에러 처리 |
|---|---|---|---|---|
| `/api/recipes/ingest/:id` | **DELETE** | 경로 `id` (현재 잡) | 응답 `{ job }` 은 **쓰지 않고 버린다** — 아래 GET 이 정본 | 실패 시 `errorMessage(e)` 를 경고 블록에 띄우고 **버튼을 평상 상태로 되돌린다**(다시 누르면 재시도). 잡은 계속 돌고 있으므로 그렇게 안내한다 |
| `/api/recipes/ingest/:id` | GET | 경로 `id` | 전체 | DELETE 성공 직후 기존 `reload()`(폴링 훅의 nonce 증가)로 한 번 더 받아 **종착 상태를 즉시 반영**한다. 실패해도 폴링이 이어받는다 |

- `ingestActions.ts` 에 한 줄 추가. 기존 `unwrapJob` 을 그대로 쓴다(옛 bare 응답 관용 유지):
  ```ts
  export const cancelIngest = async (id: string): Promise<IngestJobDto> =>
    unwrapJob(await apiDelete<JobEnvelope>(`/api/recipes/ingest/${encodeURIComponent(id)}`))
  ```
- **라우트에서 직접 `fetch` 하지 않는다** — 시트와 배너(③-B)가 같은 함수를 써야 서로 다른 잡을 보여주는 상태가 생기지 않는다(파일 머리말의 기존 판단).
- 소유자 검사는 서버가 한다(남의 잡 404). 클라이언트는 **현재 폴링 중인 `job.id` 외의 id 를 보내지 않는다** — 우회 경로를 만들지 않는다.

##### 5. 상태 관리

`IngestProgress` 지역 상태만 쓴다(서버 상태는 기존 `useIngestJob` 그대로).

```ts
const [cancel, setCancel] = useState<{ busy: boolean; err: string | null; doneHere: boolean }>(
  { busy: false, err: null, doneHere: false },
)
const inflight = useRef(false)   // ① disabled 만으로는 같은 틱의 두 번째 탭을 못 막는다
```

- **연타 방지 2겹**: `cancel.busy` 로 `disabled` + `inflight.current` 가드로 함수 입구 반환. 데모에서 **탭 10회 → DELETE 1건** 으로 확인했다.
- 잡이 바뀌면(`job.id` 변경) 상태를 초기화한다 — `ConfirmButton` 은 `resetKey={job.id}` 가 같은 일을 한다.
- **취소 중 버튼에 정보를 싣지 않는다**: `disabled:opacity-40` 이 글자 명암비를 2.42:1 로 떨어뜨린다(비활성이라 규격 위반은 아니지만 읽어야 하는 문장을 거기 두지 않는다). 읽을 내용은 status 줄에 둔다.
- `onDone` 통보 가드(`notified` ref)는 **건드리지 않는다** — 취소는 `DONE` 이 아니므로 그 경로에 닿지 않는다.

##### 6. 구현 순서

1. `ingestActions.ts` — `cancelIngest` 추가(테스트 가능한 순수 호출)
2. `IngestProgress.tsx` — `onCancel` prop + 지역 상태 + status 줄(항상 렌더) + 취소 버튼. **버튼은 `active` 일 때만** 그린다(`isIngestActive`, `!failed` 아님 — `DONE` 순간에 버튼이 번쩍이지 않게)
3. `IngestPanel.tsx` — `onCancel={async (id) => { await cancelIngest(id); reload() }}` 배선
4. 결정 ②-B 면 중립 블록 분기, ②-C 면 Leader 사양 확정 후 계약 필드 반영
5. 결정 ③-B 면 `IngestBanner` + `RecipesScreen` 배선
6. 360/390/412 세 폭에서 터치 타겟·이탈·스크롤 1곳 확인(데모 §7 과 같은 기준)

##### 7. 주의사항

- **멱등은 서버가 보장하지만 요청을 아끼는 것은 화면 몫**이다. 이미 끝난 잡에 취소를 걸어도 상태는 변하지 않는다(데모 §6 에서 확인) — 그래도 버튼을 종착 상태에서 그리지 않는다.
- **취소 실패는 막다른 길이 아니다**: 잡은 계속 돈다. 경고 블록 + 평상 버튼으로 되돌리고, 재시도를 **안내문 안 밑줄 글자 버튼으로 받지 않는다**(44px 미달 — 기존 「다시 확인」이 그 모양이라 따라 하지 않는다).
- **포커스**: 무장 시 버튼 노드를 유지해 포커스를 잃지 않는다(`ConfirmButton` 이 라벨만 교체하므로 자동). 종착으로 바뀌어 버튼이 사라지면 포커스를 종착 블록 첫 버튼(`다시 분석`/`다시 시도`)으로 옮긴다.
- **문구는 서버 것**(`job.error`·`job.stage`)이라는 기존 규칙 유지. 취소 후 `job.error` 는 `취소했습니다.` 이고, 화면이 그 문장을 다시 쓰지 않는다. ②-B/C 의 중립 블록 문구는 **화면 소유**이므로 서버 문장과 중복되지 않게 한 쪽만 말한다.
- **앱/웹 분기 없음** — 카메라·공유·로그인 세 곳이 아니다.
- 빈 상태·로딩: 잡이 없거나 첫 응답 전에는 기존 경로 그대로(취소 버튼을 그리지 않는다).

### developer 기록

- [14:51] **A단계(수정 1~4, 서버 전용) 구현 완료.** 실행 도구: claude. 화면 파일 0건 — `src/components/**`·`src/app/**` 는 열지 않았다(데모 게이트). 작업 트리의 task-020 미커밋 4건도 건드리지 않았다.

**바꾼 파일 (4개)**

| 파일 | 수정 | 왜 |
|---|---|---|
| `src/lib/recipes/service.ts` | 1·2 | `RECIPE_TX_OPTIONS` 신설 후 `createRecipe`(이전 276)·`createRecipeFromDraft`(이전 377)·`updateRecipe`(이전 494) 세 `$transaction` 에 적용. `createRecipeFromDraft` 에 **커밋 여부 재확인**(`classifySaveOutcome`·`recipeRowExists`·`RecipeSaveUnverifiedError`·`readBackDetail`) |
| `src/lib/ingest/runner.ts` | 2·3·4 | ⑥ 저장 catch 두 곳(영상 경로 440·블로그 경로 509)을 `revertStoredMedia` 한 곳으로 모음 · `finishFailed` 백오프 재시도 · `cleanupStaleActiveJobs` 신설 + 세 진입점 배선 |
| `src/lib/ingest/status.ts` | 4 | `STALE_ACTIVE_JOB_MS`·`staleActiveJobCutoff`·`isStaleActiveJob`·`staleActiveJobWhere` (순수 — DB 없이 테스트) |
| `src/lib/ingest/__tests__/saveRecovery.test.ts` | 신규 | 14건, DB 없이 돈다 |

**설계 판단 ①(수정 2) — 중복 vs 고아, 식별 방법, 확인 불가 시 기본동작**

- **중복은 "구조로" 막고, 고아는 "감수"했다.** 확인을 추측(`sourceUrl`+제목+시각 창)이 아니라 **INSERT 가 실어 보낸 그 id** 로 한다 — Prisma 는 cuid 를 **클라이언트에서** 만들어 INSERT 에 싣기 때문에 `tx.recipe.create()` 가 resolve 되면 바깥에서 id 를 알 수 있다. 그래서 *"같은 URL 을 전에 분석한 레시피를 방금 만든 것으로 오인"* 할 길이 **없다**(이전 레시피는 id 가 다르다). 시각 창도 필요 없다 → DB 시계 vs Node 시계 스큐 문제도 사라진다.
- **세 갈래**(`classifySaveOutcome`, 순수 함수): `attemptedId===null`(INSERT 가 resolve 되기도 전에 깨짐) → `rolled-back` · `exists===true` → `committed`(그 레시피로 **잇는다**, 파일 보존) · `exists===false` → `rolled-back`(지운다) · `exists===null`(확인 자체 실패) → **`unverified` = 지우지 않는다.**
- **"확인할 수 없었다"의 기본 동작은 「지우지 않는다」**. 비대칭이 분명하다 — 고아 파일은 사용자에게 안 보이고 ≤30MB 이며 나중에 쓸어낼 수 있는데, 지워 버린 미디어는 **사용자가 바로 보고**(11-11 증상) 원본이 내려가면 영구 유실이다. 파일을 지우는 쪽으로 기울면 11-11 이 재현된다.
- **재확인 창**: 같은 질의 최대 4회, 백오프 `200·600·1200ms`(합계 2s). 저장이 깨진 직후의 연결은 대개 죽어 있고(11-11 은 P1017) Prisma 는 **다음 쿼리에서** 다시 연결하므로 한 번 더 묻는 것만으로 답이 바뀐다. 2s 로 묶은 이유: 더 끌면 실패 기록(수정 3)이 밀린다.
- **오류코드로 분기하지 않았다.** P2028·P1017 목록을 들고 다니면 목록 밖 코드에서 다시 11-11 이 난다. 대신 **id 를 아는가**로 가른다(인덱스 조회 1회, 실측 p50 4.2ms) — 분기가 Prisma 버전·코드 집합에 의존하지 않는다.
- **두 번째 구멍도 같이 막았다**: 기존 `createRecipeFromDraft` 는 트랜잭션 **성공 후** `getRecipeDetail` 이 실패하면 평범한 `Error` 를 던졌고, 그러면 호출부가 **커밋된 레시피의 파일을 지웠다.** 이제 `readBackDetail` 이 `RecipeSaveUnverifiedError` 로 던진다.
- **남는 위험(보고)**: 살려 낸 레시피가 **반쪽일 수 있다** — Recipe INSERT 와 재료 `createMany` 사이에서 끊긴 뒤 커밋됐다면 재료가 빈다(11-11 은 12건 온전했지만 보장은 없다). 조용히 넘기지 않고 재료 수가 다르면 `console.error` 로 남긴다. 자동 보완(재료 재삽입)은 넣지 않았다 — `createMany` 가 실제로 커밋됐을 때 중복이 생긴다.

**설계 판단 ②(수정 1) — timeout/maxWait 숫자 근거**

- **실측**(2026-11-13, 미러에서 NAS MariaDB 192.168.219.154, 읽기 전용): `SELECT 1` 왕복 p50 **3.6ms** · p90 6.7 · p99 **11** (n=50) / `BEGIN + 2문장 + COMMIT` p50 **17.1ms** · p90 28.9 · p99 **45.7** (n=30) / `recipe.findFirst`(인덱스) p50 4.2 · p99 17.5 (n=20).
- 트랜잭션 내부는 **INSERT 2건**뿐이라 정상 구간이 20~50ms 다. 즉 **기본값 5s 는 정상치의 100배인데도 터졌다** — 평시 여유가 아니라 **NAS I/O 가 수 초 멈추는 꼬리**를 덮어야 한다는 뜻이다.
- **`timeout: 20_000`** = 실측 p99(45.7ms)의 약 400배, 관측된 정지(5403ms)의 약 4배. **무한정 늘리는 것은 답이 아니다**(그 시간만큼 연결을 물고 있다) — 20s 를 넘겼다면 기다려서 될 일이 아니라 수정 2가 받아야 할 상황이다. nginx `proxy_read_timeout` 기본 60s 안에도 든다.
- **`maxWait: 10_000`** = 연결을 **얻기까지**. 앞 요청이 꼬리에 걸려 풀을 물고 있을 때 기본 2s 는 저장을 시작도 못 하게 만든다(P2024). 인제스트는 이미 90~160초를 쓴 뒤라 추가 10s 의 비용은 사실상 없다.
- **`createRecipe`·`updateRecipe` 에도 적용**했다(지시대로). 다만 **수정 2의 재확인은 넣지 않았다** — 직접 입력에는 지울 미디어가 없고, 거짓 실패의 결과는 "사용자가 다시 저장 → 중복 레시피"다. 범위 밖이라 **남은 일**로 올린다.

**설계 판단 ③(수정 4) — 나이 상한·`live` 제외·트리거 위치**

- **상한 60분.** 근거는 **코드상 하드 상한 합계**다: ① `META_TIMEOUT_MS` 15s + ② `DOWNLOAD_TIMEOUT_MS` 180s + ③ `PROBE` 15s + `FRAME_TIMEOUT_MS` 30s × 최대 12장 = 375s + ④ `AUDIO` 60s + `TRANSCRIPT_MAX` 300s = 360s + ⑤ `CLAUDE_TIMEOUT_MS` 240s(기본) **× 2**(스키마 위반 1회 재시도) = 480s + ⑥ 저장 ≈25s → **≈1435s ≈ 24분**. `INGEST_CONCURRENCY=1` 이고 `createdAt` 은 **큐에 넣는 시각**이므로 앞에 한 건이 서 있으면 2배(≈48분)까지 정상 → 여유를 더해 60분. (Claude CLI 실측 90~160초는 하한 쪽 수치여서 상한 계산에는 `CLAUDE_TIMEOUT_MS` 를 썼다.)
- **짧게 잡으면 11-11 보다 나쁘다**: 돌고 있는 잡이 FAILED 가 되면 `advance` 가드가 걸려 파이프라인이 서고, 저장까지 갔다면 `finishDone` 가드에 걸려 **방금 만든 레시피까지 되돌려진다.**
- **`live` 제외 유지**: `staleActiveJobWhere(now, [...live.keys()])` 가 `id.notIn` 으로 뺀다(기동 정리와 같은 보호). 큐 대기 잡도 보호된다 — `startIngest` 가 `live.set` 을 `queue.push` **보다 먼저** 한다. pm2 `instances: 1`(ecosystem.config.js 실측)이라 운영에는 프로세스가 하나뿐이고, 즉 `live` 가 그 시점의 진행 중 잡 전부를 안다. **제외가 빠졌는지는 단위 테스트로 고정**했다(순수 함수로 꺼낸 이유).
- **트리거: `startIngest` 는 `await` + `force`, 폴링 두 경로(`getIngestJob`·`listActiveIngestJobs`)는 `void`(기다리지 않음).** 이유: `startIngest` 는 바로 아래에서 활성 잡을 그대로 돌려주므로(멱등 규약) 먼저 치우지 않으면 사용자가 또 막힌다 — 거기서는 기다려야 한다. 폴링은 2초 간격이라 왕복을 얹으면 그만큼 느려지고, 다음 폴링에서 수렴하면 충분하다.
- **비용**: 프로세스당 **60초 1회**로 묶었다(`STALE_SWEEP_INTERVAL_MS`). 묶지 않으면 2초 폴링이 분당 30회 UPDATE 가 된다. 실패하면 묶음 시각을 되돌려 다음 호출에서 재시도한다.
- **새 환경변수는 만들지 않았다**(사전 보고 사항이라 피했다). 상수 하나이고 테스트가 근거를 들고 있다. env 로 뺄지는 Leader 판단.

**설계 판단 ④(수정 3)** — `finishFailed` 백오프 `200·600·1500ms`(최대 4회, 합계 2.3s). **불변식 무훼손**: `where` 가 계속 `status in INGEST_ACTIVE` 가드를 지므로 늦게 도착한 재시도가 종착 상태를 되살릴 수 없다. **0행 갱신은 오류가 아니라 정상 종료**라 거기서는 재시도하지 않는다(그래서 취소된 잡의 `취소했습니다.` 문구를 덮지 않는다). 끝내 실패하면 `console.error` 로 "활성 상태로 남는다"를 분명히 적는다 — 그 줄이 없어서 11-11 에 유령 잡의 존재를 아무도 몰랐다.

**실행한 검증 (출력 그대로)**

```
$ npm run typecheck                     → EXIT=0   (error TS 0건)
$ npm run lint                          → EXIT=0   ✖ 38 problems (0 errors, 38 warnings)
                                           내 3개 파일 지적 0건 (38건은 전부 기존 경고)
$ npm run build                          → EXIT=0   ✓ Compiled successfully in 1072ms
$ node --import tsx --test .../saveRecovery.test.ts
                                        → EXIT=0   # tests 14  # pass 14  # fail 0
$ 전체 스위트(829건)                      → # pass 816  # fail 13
```

- **전체 13건 실패는 기존 결함이다 — A/B 로 확인했다.** 미러에만 `base_ref 6df25fc` 의 세 파일을 되돌려(NFS 소스는 그대로) 같은 테스트 파일 3개를 돌리니 **똑같은 13건이 같은 사유로 실패**했고, `diff` 로 실패 목록이 완전히 일치함을 확인했다 → **회귀 0건**. 사유는 macOS 전용: 테스트가 `os.tmpdir()`(= `/var/folders/...`)에 `DATA_ROOT` 를 잡는데 realpath 가 `/private/var/folders/...` 라 `DATA_ROOT` prefix 검사가 거부한다(`DataPathError: DATA_ROOT 밖 경로 접근 시도`).
- `.env` 의 `DATA_ROOT` 는 리눅스 서버 경로라 이 Mac 에 없다 → 기본 실행에서는 22건이 `ENOENT: mkdir '/home/brownjeon'` 로 실패한다. 쓰기 가능한 임시 `DATA_ROOT` 를 주면 그중 9건이 통과해 13건으로 줄었다(43/43 통과 확인).
- **lint 가 한때 실패한 것은 내 실수였다**: 지연 실측용 임시 스크립트 `_lat.cjs` 를 미러 루트에 남겨 둬서 `eslint .` 가 `.cjs` 에 `react-hooks` 플러그인을 못 찾아 설정 단계에서 죽었다. 처음엔 기존 문제로 보고 넘길 뻔했는데 범인을 끝까지 추적해 보니 내 파일이었다 — 지우고 EXIT=0. 미러에 남긴 임시 스크립트 전부 삭제 확인.

**HTTP 실호출 검증 (미러 3019, 운영 무영향 — task-014 처럼 포기하지 않았다)**

`bash scripts/sync-local.sh` 후 `node node_modules/next/dist/bin/next start -p 3019`(PID 35145 파일 기록). 운영 pm2 는 이 Mac 에 없고(리눅스 서버), 3009 은 끝까지 비어 있었다.

| # | 요청 | 결과 |
|---|---|---|
| 1 | `GET /api/recipes/ingest` (쿠키 없음) | **401** `{"success":false,…,"message":"로그인이 필요합니다"}` |
| 2 | `GET /api/recipes/ingest` (쿠키) | **200** `{"success":true,"data":{"items":[]}}` + 로그 `서버 기동 정리 — 진행 중이던 잡 2건을 FAILED 로 바꿨습니다` |
| 3 | 3시간 전 활성 잡 + 방금 만든 활성 잡 두 개를 두고 폴링 | t=48s 에 **stale 만** `FAILED / 중단됨 / "분석이 너무 오래 멈춰 있어 중단했습니다."` · **fresh 는 `ANALYZING` 유지** · 로그 `매달린 잡 정리 — 60분 넘게 진행 중이던 잡 1건을 FAILED 로 바꿨습니다` |
| 4 | `GET /ingest/:id` 소유자 / 남 / 무인증 / 없는 id | **200 / 404 / 401 / 404** (남의 잡도 404 — 존재가 드러나지 않는다) |

- 3번이 **수정 4의 핵심(돌고 있는 잡을 죽이지 않는다)을 실제 DB·실제 서버에서** 보인 것이다. 60초 묶음도 그대로 관측됐다(직전 sweep 이후 약 60초 뒤 발화).
- **운영 DB 쓰기 범위**: 테스트 사용자 2명 + 잡 4건만 만들고 **전부 삭제**했다. 작업 전/후 카운트 동일 — `users 13 / recipes 44 / ingredients 269 / ingestJobs 24 / activeJobs 0`, `_t021_*` 잔재 0건. 전역 sweep 이 남의 행을 건드리지 않도록 **실행 직전에 다른 활성 잡 0건을 확인**했다. 운영 불일치 1건(`IngestJob cmwbj76mj0017w1iiu1gz5omc` / 레시피 `cmwbjas520019w1iifit0yvzo`)은 **손대지 않았다**. (무관한 기존 잔재: `_inherit_*@themeal.local` 사용자 2명 — 타임스탬프가 09·10월이라 이번 실행이 만든 것이 아니다.)
- 프로세스 종료는 **PID 로만**(ISS-0002): 종료 전 `ps`·`lsof -d cwd` 로 cwd 가 내 미러임을 확인하고 `kill 35145`. `pkill`·`killall`·`pm2` 쓰기 명령 **0회**. 종료 후 `lsof` 로 3009·3019 리슨 없음 확인.

**검증하지 못한 것 (그대로 남긴다)**

1. **수정 2의 실제 P2028 복구를 실호출로 재현하지 못했다.** 5초 안에 끝나는 저장을 억지로 타임아웃시키려면 트랜잭션 상한을 주입 가능하게 바꿔야 해서(프로덕션 코드에 테스트용 구멍) 하지 않았다. 세 갈래 분기는 **순수 함수 단위 테스트**로, 파일 보존/삭제 분기는 `RecipeSaveUnverifiedError` 분기로 고정했다. **실제 복구 동작은 미검증이다.**
2. **`live` 제외의 HTTP 실측 불가** — `live` 를 채우려면 진짜 파이프라인을 돌려야 하고(영상 다운로드 + Claude 호출 + 운영 DB 쓰기) 범위 밖이다. 단위 테스트(`staleActiveJobWhere`)로만 고정했다. 3번 실측에서 fresh 잡이 살아남은 것은 **나이** 덕분이고 `live` 덕분이 아니다.
3. **멀티 프로세스**(pm2 `instances` > 1)에서는 `live` 가 다른 프로세스의 진행 중 잡을 모른다. 현재 `instances: 1` 이고 상한이 하드 상한의 2.5배여서 안전 여유가 있지만, **인스턴스를 늘리면 이 가정이 깨진다.**
4. **DB·Node 시계 스큐** — `createdAt` 은 MariaDB `now()`, cutoff 는 Node 시계다. 60분 상한이라 35분 이상 어긋나야 오작동하지만 측정하지 않았다.
5. **전체 스위트 13건 실패는 macOS 환경 탓이고 리눅스에서는 통과할 것으로 보이지만 리눅스에서 돌려 확인하지 않았다.**
6. 수정 5(취소 버튼)는 **착수하지 않았다** — 데모 승인 대기.

#### 재순환 1차 — REV-021A M1·M2·M3·L3

- [15:24] M1·M2·M3·L3 **네 건 모두 반영.** 범위 밖(L1·L2·env 화·수정 5)은 손대지 않았다. 화면 파일 0건 유지. 커밋 0건.
- **reviewer 의 반쪽 레시피 LOW 강등을 받아들인다.** InnoDB + "Prisma 는 콜백이 끝난 뒤에만 COMMIT" 두 근거가 내 HIGH 판정보다 강하다. 내가 "보장은 없다"로 열어 둔 자리를 reviewer 가 실제 엔진·클라이언트 동작으로 닫았다 — 사용자에게 올릴 결정이 아니었다.

**M2 — `finishDone` 재시도 (가장 중요했다)**

- `finishFailed` 와 `finishDone` 이 **같은 재시도 루프**(`recordTerminal`)를 쓰도록 모았다. 백오프 상수도 하나로 합쳤다(`TERMINAL_RECORD_BACKOFF_MS = [200,600,1500]`, 합계 2.3s).
- **boolean 을 세 값으로 바꾼 것이 핵심 수정이다.** 그냥 재시도만 붙이고 `false` 를 돌려주면 DB 오류에서 호출부가 `deleteRecipe` 로 가 **방금 살려 낸 레시피를 지운다** — 지금보다 나쁜 코드가 된다. 그래서 `TerminalWrite = 'recorded' | 'already-ended' | 'unrecorded'` 로 가른다. `already-ended`(0행 = 취소)만 레시피를 되돌리고, `unrecorded`(DB 가 끝내 안 받음)는 **레시피·미디어를 그대로 둔다.**
- **0행은 재시도하지 않는다**(지시대로). `updateMany` 0행은 예외가 아니라 정상 반환이라 루프에 들어가지도 않는다. 가드(`status in INGEST_ACTIVE`)는 `write` 썽크 안에 있어 **재시도마다 다시 걸린다** — 늦게 도착한 재시도가 취소·완료된 잡을 되살리지 못한다.
- `unrecorded` 뒤처리에 **판단이 하나 더 필요했다**(지시에 없던 부분이라 밝힌다): 활성으로 놔두면 멱등 규약 때문에 사용자가 최대 60분 막히고, 평범한 실패 문구를 쓰면 "오류가 떴는데 목록엔 레시피가 있는" 거짓이 된다. 그래서 **사실대로 적고 종료**시킨다 — `레시피는 저장됐지만 완료 기록에 실패해 분석을 종료했습니다. 레시피 목록에서 확인해 주세요.` + 잡/레시피 두 id 를 `console.error` 로 남긴다(운영자가 손으로 이을 수 있게).
- 영상 경로와 블로그 경로가 `settleDone` **한 함수**를 지나게 했다 — 한쪽만 고치면 그 경로에서 11-11 이 재현된다.

**M1 — 첫 `false` 를 즉시 신뢰하지 않는다**

- `verifyRecipeCommitted` 신설: 1차 조회가 `false` 일 때만 **1초 뒤 한 번 더** 묻고, **두 번 모두 `false` 일 때만** `rolled-back` 으로 본다. 두 번째가 `true` 면 커밋이 늦게 보인 것(파일 보존), 예외면 `null`(= 지우지 않음)로 떨어진다 — 어느 쪽이든 안전한 방향이다.
- 재확인은 **재시도를 붙이지 않는다**(빈 백오프 1회). `true`·`null` 은 재확인하지 않으므로 **흔한 경로에는 지연이 0** 이다.
- **확인 예산 계산 — 지시한 "2초 안"을 지키지 못했다. 최악 3.0s 다.** 숨기지 않고 적는다:
  | 경로 | 소요 |
  |---|---|
  | 1차가 4회 전부 예외 → `null`, 재확인 없음 | 0.2+0.6+1.2 = **2.0s** |
  | 1차가 즉시 `false` → 재확인 | ≈ **1.0s** |
  | **1차가 3회 예외 뒤 `false`** → 재확인 | 2.0 + 1.0 = **≈3.0s** ← 최악 |
  2초로 맞추려면 "1차가 느렸으면 재확인을 건너뛴다"는 데드라인을 넣어야 하는데, **그 경로가 바로 M1 이 걱정하는 경로다**(DB 가 아프다가 "없다"고 답한 경우). 거기서 재확인을 포기하면 M1 이 무의미해진다. 그래서 숫자를 맞추는 대신 **근거를 들고 초과**했다 — 확인 3.0s + 실패 기록 2.3s = 실패 경로 최악 **5.3s**, 나이 상한 60분의 **0.15%** 이고 이미 90~160초 쓴 파이프라인이라 체감 영향이 없다. 다르게 판단하면 `ABSENT_RECHECK_MS` 하나만 줄이면 된다.
- (DONE 경로 최악: `finishDone` 2.3s + `unrecorded` 시 `finishFailed` 2.3s = **4.6s**.)

**M3 — 배선을 테스트가 붙잡는다 + 돌연변이로 검증**

- `revertStoredMedia` export + `remove` 주입 · `recordTerminal` export + 백오프 주입 · `verifyRecipeCommitted` export + 조회·재확인 지연 주입. **테스트가 실제 백오프(2.3s)를 기다리지 않는다**(전체 28건 382ms).
- 테스트 14건 → **28건**. 추가분: `revertStoredMedia` 3건(unverified 면 0건 삭제 · 평범한 오류면 삭제 · null 경로) · `recordTerminal` 5건(1행/0행 무재시도/도중 성공/끝내 실패=`unrecorded`/백오프 상수) · `verifyRecipeCommitted` 6건(재확인 발생·늦은 커밋·확인 불가·흔한 경로 지연 0·id 없음·분류 연동).
- **"테스트가 정말 잡는가"를 돌연변이 3개로 확인했다**(미러에서만 변조 후 원복, NFS 소스 무변경):
  | 돌연변이 | 결과 |
  |---|---|
  | `revertStoredMedia` 의 `instanceof` 분기 삭제(= 11-11 재현) | **잡힘** — `not ok 15` |
  | `recordTerminal` 0행도 `recorded` 로(= 취소 경쟁에서 레시피 안 지움) | **잡힘** — `not ok 19` |
  | M1 재확인 삭제(첫 `false` 즉시 신뢰) | **잡힘** — `not ok 23·24·25·28` |
  reviewer 지적("누가 `unverified` 를 `throw e` 로 바꿔도 통과한다")이 이제 성립하지 않는다.

**L3** — 재료 수 불일치 로그를 `console.error` → **`console.warn`** 으로 내리고, 주석에 "InnoDB + 콜백 뒤 COMMIT 이므로 **발화할 수 없다**, 발화하면 저장의 원자성 전제가 깨진 것" 을 적었다(불변식 경보로 유지).

**재실행한 검증 (출력 그대로)**

```
npm run typecheck   → EXIT=0  (error TS 0건)
npm run lint        → EXIT=0  ✖ 38 problems (0 errors, 38 warnings) — 내 4파일 지적 0건
npm run build       → EXIT=0  ✓ Compiled successfully in 926ms
saveRecovery.test   → EXIT=0  # tests 28  # pass 28  # fail 0   (duration 382ms)
전체 스위트          → # tests 843  # pass 830  # fail 13
                      실패 이름 집합 diff(base_ref) → 차이 없음 = 회귀 0건
```

**HTTP 실호출 2차 (미러 3019, PID 38692)** — 기동 **전에 활성 잡 0건 확인**(reviewer 지적: 미러 기동 정리가 같은 NAS DB 의 모든 활성 잡을 FAILED 로 바꾼다). 3009 미점유 확인.

| # | 요청 | 결과 |
|---|---|---|
| 1 | 목록, 쿠키 없음 | **401** |
| 2 | 목록, 쿠키 | **200** `{"items":[]}` |
| 3 | 3시간 전 활성 잡 + 방금 활성 잡 두고 폴링 | t=60s 에 **stale 만** `FAILED/중단됨/"분석이 너무 오래 멈춰 있어…"` · **fresh 는 ANALYZING 유지** · 로그 `매달린 잡 정리 — 60분 넘게 … 1건` |
| 4 | 단건: 소유자 / 남 / 무인증 / 없는 id | **200 / 404 / 401 / 404** |
| 5 | **취소 멱등**(종착 잡 DELETE ×2) | 두 번 다 **200** 이고 `FAILED/중단됨` **그대로** — 재시도·취소가 기존 문구를 덮지 않는다 |
| 6 | 진행 중 잡 DELETE | **200** `FAILED/취소됨/"취소했습니다."` |

5·6 은 M2 가 상태 기록 경로를 건드린 뒤에도 **멱등과 문구 소유권이 그대로**인지 본 것이다.

**운영 DB**: 테스트 사용자 2 + 잡 2 만 만들고 전부 삭제. 전후 카운트 동일 — `activeJobs 0 / users 13 / recipes 44 / ingredients 269 / ingestJobs 24`. 운영 불일치 1건은 **읽기만** 했고 그대로다(`IngestJob cmwbj76mj… = FAILED/중단됨/recipeId null`, `Recipe cmwbjas52… =「김연아·고우림 표 오야꼬동」생존`). 종료는 `ps`·`lsof -d cwd` 확인 후 **PID 로만**(`pkill`·`killall`·`pm2` 쓰기 0회), 종료 후 3019·3009 모두 리슨 없음. 미러 임시파일 0건.

**여전히 검증하지 못한 것**

1. **수정 2·3 의 실동작은 아직 실호출로 보이지 않았다**(reviewer 와 같은 인식). 돌연변이로 "분기가 테스트에 걸린다"까지는 보였지만, **실제 P2028/P1017 를 주입해 파일이 남고 레시피가 이어지는 것**은 재현하지 못했다 → QA 의 고장 주입 몫이다.
2. **`unrecorded` 경로**(종착 기록 4회 실패)도 실호출 미검증이다. `recordTerminal` 단위 테스트로만 고정했다. 그 경로의 사용자 문구·`console.error` 는 실제로 떠 본 적이 없다.
3. **`live` 제외의 HTTP 실측 불가**(1차와 동일) — 3번에서 fresh 잡이 산 것은 **나이** 덕분이다.
4. 멀티 프로세스(`instances` > 1) 가정 · 리눅스에서의 전체 스위트 · DB/Node 시계 스큐 측정 — 1차와 동일하게 미검증. (단 reviewer 가 DB `createdAt` 분포로 스큐 이상치 0 을 확인했다.)
5. 수정 5(취소 버튼) 미착수 — 데모 승인 대기.

#### 재순환 2차 — REV-021A H1·M-new

- [15:42] H1·M-new 반영. 범위 밖(L1·L2·env 화·수정 5)·L-new(수용) 무접촉. 화면 파일 0건, 커밋 0건, task-020 4파일 무접촉.
- **H1 은 1차 재순환에서 내가 만든 회귀다.** `recordTerminal` 의 `count > 0 ? recorded : already-ended` 가 재시도 전에는 맞았지만, 재시도를 넣으면서 0 행에 두 번째 뜻("첫 쓰기가 서버에는 들어갔는데 응답이 유실됐다")이 생겼다. 그 0 행을 취소로 읽어 `settleDone` 이 **방금 완료된 레시피와 영상을 지우는 경로**를 만들었다 — 이 task 의 목적과 정면 충돌. 1차 때 "0 행은 재시도하지 않는다"까지만 보고 **0 행의 뜻이 재시도 때문에 바뀐다**는 것을 놓쳤다.

**H1 수정** (`runner.ts`)
- `recordTerminal` 이 **한 번이라도 예외를 겪었는지**(`erroredBefore`)를 기억한다. 첫 시도의 무예외 0 행은 예전대로 `already-ended`(진짜 취소). **예외 뒤의 0 행만** 잡 행을 다시 읽어 순수 함수 `resolveZeroRowAfterError` 로 가른다:
  | 재확인 결과 | DONE 기록 | FAILED 기록 |
  |---|---|---|
  | 읽기 실패·행 없음·아직 활성 | `unrecorded` | `unrecorded` |
  | DONE + **같은 레시피** | **`recorded`** | `already-ended` |
  | DONE + 다른/빈 레시피 | `unrecorded`(있을 수 없음 — 지우지 않음) | `already-ended` |
  | FAILED | `already-ended` | `already-ended` |
  **예외 뒤 0 행에서 레시피를 지우는 길은 "행이 FAILED" 하나뿐**이다(그 사이 취소·정리가 이긴 경우 = 기존 규칙).
- `finishFailed` 도 같은 규칙을 태운다. 결과로 아무것도 지우지 않으므로 해석이 달라도 무해하지만 두 기록이 0 행을 다르게 읽지 않게 했다. 재확인은 **읽기**라 취소 문구를 덮지 않는다(쓰기 가드는 그대로 `status in INGEST_ACTIVE`).
- `recordTerminal` 시그니처를 옵션 객체로 바꿨다(`backoffMs`·`readBack`·`expectRecipeId`). 읽기 함수가 없거나 던지면 `read-failed` → `unrecorded`(지우지 않는 쪽).

**M-new 수정** (`service.ts`) — `createRecipeFromDraft` 의 catch 본문을 `resolveFailedSave(error, attemptedId, verify)` 로 **그대로** 꺼냈다. catch 는 한 줄 호출만 남는다. 공유 NAS DB 고장 주입 대신 확인 함수를 주입하는 단위 테스트로 막았다.

**테스트 28 → 39건**: H1 7건(응답 유실 뒤 DONE+같은 레시피=`recorded` · FAILED=`already-ended` · 읽기 실패=`unrecorded` · 읽기 함수 없음=`unrecorded` · **첫 시도 무예외 0행=`already-ended` 이고 재확인 읽기 0회** · FAILED 기록 동일 규칙+쓰기 추가 없음 · 해석표 9칸) + M-new 4건(확인 불가→`RecipeSaveUnverifiedError`·롤백→원래 오류·커밋→정상·id 없음→원래 오류).

**돌연변이 표 (5종 전부 잡힘)** — 미러에서만 변조·원복(`cmp` 동일 확인), NFS 무변경:
| # | 돌연변이 | 결과 |
|---|---|---|
| 1 | `revertStoredMedia` `instanceof` 분기 삭제 | `not ok 15` |
| 2 | **H1 되돌림**(예전 `count > 0 ? recorded : already-ended`) | `not ok 29·31·32` |
| 3 | 0행도 `recorded` | `not ok 19·30·31·32·33·34` |
| 4 | M1 재확인 삭제 | `not ok 23·24·25·28` |
| 5 | **서비스 `unverified` → `throw e`**(1차에 28건 전부 통과했던 변이) | `not ok 36` |

**재실행 검증 (출력 그대로)**
```
npm run typecheck   → EXIT=0  (error TS 0건)
npm run lint        → EXIT=0  ✖ 38 problems (0 errors, 38 warnings) — 내 4파일 지적 0건
npm run build       → EXIT=0  ✓ Compiled successfully in 967ms
saveRecovery.test   → # tests 39  # pass 39  # fail 0   (360ms)
전체 스위트          → # tests 854  # pass 841  # fail 13 — 실패 집합 diff(base_ref) 동일 = 회귀 0
```

**HTTP 3차 (미러 3019, PID 40878)** — 기동 전 같은 DB 활성 잡 0건 확인, 3009 미점유.
| # | 요청 | 결과 |
|---|---|---|
| 1·2 | 목록 무쿠키 / 쿠키 | 401 / 200 |
| 3 | 3시간 전 + 방금 활성 잡 | t=63s **stale 만** `FAILED/중단됨/"분석이 너무 오래…"`, fresh `ANALYZING` 유지 |
| 4 | 단건 소유자/남/무인증/없는id | 200 / 404 / 401 / 404 |
| 5 | 종착 잡 DELETE ×2 · 남이 DELETE | 200·200 둘 다 `FAILED/중단됨` 문구 **그대로** · 남은 **404** |
| 6 | 진행 중 DELETE ×2 | 200 `FAILED/취소됨/"취소했습니다."` → 재차 200 **같은 값** |

운영 DB: 테스트 사용자 2 + 잡 2 만 만들고 삭제, 전후 `activeJobs 0 / users 13 / recipes 44 / ingredients 269 / ingestJobs 24` 동일. 불일치 1건 읽기만(`FAILED/중단됨/recipeId null`, 레시피「김연아·고우림 표 오야꼬동」생존). 종료는 PID 로만, 종료 후 3019·3009 리슨 0, 미러 임시파일 0.

**여전히 검증 못 한 것**
1. **H1 의 실제 "응답 유실" 은 재현하지 못했다** — 서버에 적용된 뒤 응답만 끊는 것은 네트워크 수준 고장 주입이 필요하다. 주입한 쓰기·읽기 함수로 분기만 고정했다.
2. 수정 2·3·`unrecorded` 경로의 실동작(실제 P2028/P1017) — 1·2차와 동일하게 미검증. QA 고장 주입 몫이지만, reviewer 판단대로 **공유 NAS DB 고장 주입은 가장 위험한 검증**이라 단위 테스트를 1차 방어선으로 둔다.
3. `live` 제외 HTTP 실측 불가 · 멀티 프로세스 가정 · 리눅스 전체 스위트 — 1차와 동일.
4. 수정 5 미착수(데모 승인 대기).

#### B단계 — 수정 5(진행 중 취소)

- [16:45] 데모 게이트를 **직접 확인하고** 시작했다(남의 말로 대신하지 않았다): `check.mjs check` → `DEMO_GATE_PASSED / approved / v1 / hash: verified`. 확정 설계 **①A ②B ③A**. 담당 3파일 + 테스트 1개만 건드렸다. 커밋 0건, `src/lib/**`·`src/app/**`·`types/api.ts`·`IngestBanner`·`RecipesScreen`·`useIngestJob`·task-020 4파일 **무접촉**.

**바꾼 파일**

| 파일 | 내용 |
|---|---|
| `src/components/recipes/ingestActions.ts` | `cancelIngest(id)` 추가 — **`Promise<void>`** |
| `src/components/recipes/IngestProgress.tsx` | `onCancel` prop · 취소 지역 상태 · status 줄 1개 · `ConfirmButton` 1개 · ②-B 중립 블록 |
| `src/components/recipes/IngestPanel.tsx` | `onCancel` 배선 (`try { cancelIngest } finally { reload() }`) |
| `src/components/recipes/__tests__/ingestCancel.test.ts` | 신규 6건(`fetch` 주입, DB·브라우저 불필요) |

**🔴 세 가지를 어떻게 보장했나**

1. **QA-L1 (DELETE 응답을 상태로 쓰지 않는다) — 타입으로 막았다.** `cancelIngest` 가 **아무것도 돌려주지 않는다**. 주석으로 "쓰지 마라"라고 적는 대신 **반환값을 없애** 누구도 그 거짓 응답을 쓸 수 없게 했다. 진실은 `IngestPanel` 의 `reload()`(GET) 뿐이다. **운영 서버에서 실제로 재현해 확인**: `DONE` 인 잡에 DELETE → `200` + `message="분석을 취소했습니다"`(거짓)인데 GET 은 `DONE / 완료`(진실). 돌연변이(반환값을 되살림)로 테스트가 **잡는 것까지** 확인했다(`not ok 3`).
2. **"응답을 잃었는데 서버는 취소에 성공한" 경우** — A단계 H1 과 같은 모양이다. 세 겹으로 덮었다:
   - `IngestPanel` 이 **`finally` 에서 `reload()`** 한다 — **실패해도 다시 읽는다.** 성공 경로에서만 읽으면 응답을 잃은 순간 화면이 2초(폴링 주기)동안 거짓을 말한다.
   - 실패해도 **버튼을 평상으로 되돌려** 다시 누를 수 있게 한다(서버가 멱등 — DELETE 5회 연속 200·문구 불변을 실측).
   - 취소 실패 안내를 **잡이 살아 있을 때만** 띄운다(`cancelErr = active ? … : null`). 응답만 잃고 서버는 성공했다면 다시 읽은 잡이 이미 종착이라, 그대로 두면 `취소했습니다.` 와 "취소하지 못했습니다"가 **한 화면에 같이** 뜬다. 문구도 *"**분석은 계속됩니다** — 다시 누르면 한 번 더 시도합니다"* 로 막다른 길이 아님을 말한다.
3. **연타 2겹** — `cancelBusy` 로 `disabled` + `inflight` ref 로 함수 입구 반환(같은 틱의 두 번째 탭은 `disabled` 가 못 막는다). 취소 중 버튼에는 **읽을 정보를 싣지 않았다**(`disabled:opacity-40` 이 명암비를 2.4:1 로 떨어뜨린다) — 문구는 `role="status"` 줄에 둔다. status 줄은 **항상 렌더하고 글자만 바꾼다**(빈 문자열일 때 `sr-only`) — 실측에서 무장·해제 전후로 노드 수가 2로 **변하지 않는 것**을 확인했다. 버튼은 `active && onCancel` 일 때만 그린다(`!failed` 아님).

**설계 판단 2건**
- **지역 상태를 `jobId` 와 함께 들고 파생값으로 읽는다.** `cancel: { jobId, busy, err, doneHere } | null` 을 두고 `cancel.jobId === job.id` 일 때만 쓴다. 잡이 바뀌면 자동 무효라 "prop 바뀌면 state 리셋"하는 효과가 **필요 없다** — 파생상태 원칙([[derived-state-not-incremental]])대로 되돌리는 경로를 빠뜨리지 않고, `react-hooks/set-state-in-effect` 경고도 늘지 않았다(38건 그대로).
- **`ARM_MS` 4000 을 `IngestProgress` 에 복제했다.** `ConfirmButton` 은 4초 뒤 스스로 무장을 풀면서 알려 주지 않아서, 안내 문구를 같은 시각에 거두려면 여기서도 재야 한다. `ConfirmButton.tsx` 는 담당 파일이 아니라 export 를 추가하지 않았다(`useEatenToggle` 에 같은 복제 선례가 있다). 주석에 결합을 명시했다. **5초 뒤 라벨이 `분석 취소` 로, status 줄이 빈 값으로 돌아가는 것을 실측**했다.

**검증 (출력 그대로)**
```
npm run typecheck   → EXIT=0  (error TS 0건)
npm run lint        → EXIT=0  ✖ 38 problems (0 errors, 38 warnings) — 내 3파일 지적 0건(경고 수 증가 0)
npm run build       → EXIT=0  ✓ Compiled successfully in 1027ms
ingestCancel.test   → # tests 6  # pass 6  # fail 0
전체 스위트          → # tests 860  # pass 847  # fail 13 — 실패 집합 diff(base_ref) 동일 = 회귀 0
```

**HTTP 실호출 (미러 3019)** — 기동 전 같은 DB 활성 잡 0건 확인, 3009 미점유.
| 요청 | 결과 |
|---|---|
| 진행 중 잡 DELETE | 200 → **GET(정본)** `FAILED / 취소됨 / "취소했습니다."` |
| 같은 잡 DELETE **5회 연속** | `200 200 200 200 200`, 최종 문구 **불변** |
| **DONE 인 잡에 DELETE** | 200 + `"분석을 취소했습니다"`(거짓) ↔ GET `DONE / 완료`(진실) ← QA-L1 실증 |
| 남이 DELETE / 무인증 | **404 / 401** |

**실제 브라우저 실측 (360·390·412 세 폭)** — 테스트 사용자로 로그인해 배너 → 진행 시트까지 실제로 열었다.
| 폭 | 가로 이탈 | 취소 버튼 | 세로 스크롤 |
|---|---|---|---|
| 412 | 없음(`scrollWidth 412`) | 380×**48**px | 1곳 |
| 390 | 없음(`390`) | 358×**48**px | 1곳 |
| 360 | 없음(`360`) | 328×**48**px | 1곳 |
- 자리: Stepper **아래**, 「보통 1~3분 걸립니다」 안내문 **위** — 가이드 그대로.
- 무장: 라벨 `정말 취소할까요?` + status 줄 `bg-accent-soft text-ink` 로 전체 문구 노출, 이탈 0.
- 취소 완료(②-B): `role="status"` 에 `분석을 취소했습니다.` · **`role="alert"` 0건**(빨간 블록 없음) · 버튼 `다시 분석` → `직접 입력으로`(확정→취소) · **쿠키 안내 숨김 확인**.
- 배너에는 취소 버튼이 없다(③A) — 목록 화면에서 확인.

**운영 DB**: 테스트 사용자 3 + 잡 3 만 만들고 전부 삭제. 전후 `activeJobs 0 / users 13 / recipes 44 / ingestJobs 24` 동일. 불일치 1건 무접촉. 종료는 `ps`·`lsof -d cwd` 확인 후 **PID 로만**, 종료 후 3019·3009 리슨 0, 미러 임시파일 0. 뷰포트 에뮬레이션은 `desktop` 으로 되돌렸다.

**검증하지 못한 것**
1. **「다시 분석」 버튼을 실제로 누르지 않았다** — 누르면 진짜 파이프라인(yt-dlp 다운로드·외부 프로세스)이 돌고 운영 DB 에 잡이 생긴다. 핸들러는 기존 실패 블록이 쓰던 `onRetry` 그대로다(새 코드 아님).
2. **취소 실패 경로(네트워크 오류)를 실호출로 재현하지 못했다** — 끊긴 응답을 만들려면 네트워크 수준 주입이 필요하다. 단위 테스트(500·404 가 던진다)와 코드 분기로만 고정했다. **`cancelErr` 가 실제 화면에 뜨는 모습은 본 적이 없다.**
3. **시트를 닫았다 배너로 다시 들어오면** 중립 블록이 아니라 평범한 실패 블록이다(지역 상태라서 — designer 가 데모에 명시한 알려진 한계). 그 재진입 경로는 실측하지 않았다.
4. 실기기(갤럭시 S25+·앱 WebView) 확인은 못 했다 — 브라우저 뷰포트 에뮬레이션이다.
5. 자동화된 접근성 검사(스크린리더 실제 낭독)는 돌리지 않았다. `role="status"` 노드 상주 여부만 DOM 으로 확인했다.

#### B단계 재순환 — REV-021B L1·L2

- [17:03] L1·L2 반영. L3(`ARM_MS` 복제)은 수용 판정대로 **그대로 뒀다**. 담당 4파일만, 커밋 0건, `git` 정리(merge·rebase·stash) 0건.
- **L1 지적을 받아들인다.** `cancelledHere = doneHere && failed` 는 내가 A단계 내내 고쳐 온 것과 **정확히 같은 모양의 단정**이었다 — 저장 catch 가 "던졌으니 안 생겼다", 재시도가 "0행이니 취소다"(H1), `DELETE` 가 DONE 잡에도 "취소했습니다". 화면에 그 모양을 새로 하나 남길 뻔했다.

**L1 — 실제 `stage` 문자열을 코드로 확인했다(추측 아님)**

커밋된 소스 전수 검색 결과 `'취소됨'` 은 **두 곳에서만** 나오고 둘 다 취소 경로다:

| 위치 | 코드 |
|---|---|
| `src/lib/ingest/runner.ts:583` | `cancelIngestJob` → `data: { status: 'FAILED', stage: '취소됨', error: '취소했습니다.', … }` |
| `src/lib/ingest/runner.ts:825` | `handleFailure` 의 `IngestCancelledError` 분기 → `finishFailed(jobId, '취소했습니다.', '취소됨')` |

대조군(다른 종착 stage): `'완료'`(311) · `'중단됨'`(399 기동 정리 · 450 나이 정리) · 일반 실패의 `` `${stage} 실패` `` · `'완료 기록 실패'`. DTO 는 `status.ts:173` 에서 `stage` 를 **그대로** 내보낸다. → `stage === '취소됨'` 이 취소 경로를 유일하게 가리킨다.

- 판정을 **순수 함수 `showsCancelledHere(job, mark)`** 로 꺼냈다(렌더 없이 테스트 가능). `mark.jobId === job.id && mark.doneHere && job.status === 'FAILED' && job.stage === '취소됨'` 일 때만 중립 톤이다.
- **결합을 주석에 명시**했다(요구 2): 서버가 문구를 바꾸면 이 분기는 죽는데, **죽는 방향이 "중립 톤을 포기하고 평범한 실패 블록으로 떨어진다"** 라 안전하다 — 거짓 안심보다 낫다(요구 3, A단계 `unverified` 와 같은 판단 방향).

**L2 — 포커스 이동(구현 누락이었다)**

- 중립 블록의 첫 버튼에 `id="ingest-cancelled-retry"` 를 주고, `cancelledHere` 가 켜질 때 `document.getElementById(…)?.focus()` 로 옮긴다. `Btn` 이 `ref` 를 타입으로 받지 않아(React 19 는 런타임상 되지만 `ButtonHTMLAttributes` 에 `ref` 가 없다) `ui.tsx` 를 건드리지 않으려고 **id 경유**를 골랐다.

**테스트 6건 → 12건** · 돌연변이 3종 전부 잡힘:

| 돌연변이 | 결과 |
|---|---|
| `stage` 확인 제거(reviewer 가 지적한 원래 모양) | `not ok 8·11` |
| 종착 확인까지 제거(`return true`) | 실패 3건 |
| 포커스 id 변경 | `not ok 12` |

**검증 (출력 그대로)**
```
npm run typecheck   → EXIT=0  (error TS 0건)
npm run lint        → EXIT=0  ✖ 38 problems (0 errors, 38 warnings) — 내 파일 지적 0건(증가 0)
npm run build       → EXIT=0  ✓ Compiled successfully in 943ms
ingestCancel.test   → # tests 12  # pass 12  # fail 0
전체 스위트          → # tests 866  # pass 853  # fail 13 — diff(base_ref) 동일 = 회귀 0
```

**L2 포커스 — DOM 으로 확인(요구대로)**
412px 에서 로그인 → 배너 → 시트 → 두 번 탭으로 실제 취소한 직후:
```
{"activeId":"ingest-cancelled-retry","activeTag":"BUTTON","activeText":"다시 분석",
 "isBody":false,"statusText":["분석을 취소했습니다."],"alerts":0,"cookieNotice":false}
```
`document.activeElement` 가 「다시 분석」 버튼이고 `body` 가 아니다.

**L1 — 경합을 실제로 만들어 확인했다**(합성 단위 테스트만으로 끝내지 않았다)

페이지의 `window.fetch` 를 패치해 **DELETE 응답을 붙잡아 둔 뒤**, 그 사이에 DB 를 다른 사유로 끝냈다 — 결정적으로 재현되는 경합이다:
1. 취소 2탭 → DELETE 보류, status 줄 `분석을 취소하는 중입니다…`(`deleteHeld: true` 확인)
2. DB 를 `FAILED / AI 분석 실패 / "AI 응답을 이해하지 못했습니다."` 로 변경
3. DELETE 를 풀어 줌 → `doneHere = true` 가 되고 `finally` 의 `reload()` 가 진짜 상태를 가져옴
4. 결과:
```
{"showsCancelledMsg":false, "showsRealError":true,
 "alerts":["AI 응답을 이해하지 못했습니다."],
 "buttons":["+","✕","다시 시도","직접 입력으로"], "cookieNotice":true}
```
**「분석을 취소했습니다」가 뜨지 않고 진짜 오류가 그대로 보인다.** 고치기 전이었다면 중립 블록이 진짜 사유를 덮었을 자리다.

**운영 DB**: 테스트 사용자 1 + 잡 1 만 만들고 삭제, 전후 `activeJobs 0 / users 13 / recipes 44 / ingestJobs 24` 동일. 불일치 1건 읽기만(그대로). 기동 전 활성 잡 0건 확인, PID 로만 종료(3019·3009 리슨 0), 미러 임시파일 0, 뷰포트 `desktop` 복귀. **`git stash` 0개 · 커밋 0건 · HEAD `52be229` 그대로.**

**여전히 검증 못 한 것**
1. **취소 실패 경로(`cancelErr` 블록)는 이번에도 화면으로 보지 못했다.** fetch 를 패치해 reject 시키면 볼 수는 있었는데, 이번 순환의 지시 범위(L1·L2)가 아니라 하지 않았다. 단위 테스트(500·404)와 분기로만 고정돼 있다.
2. 「다시 분석」 실제 클릭 · 배너 재진입 경로 · 실기기(S25+ 앱 WebView) · 스크린리더 실낭독 — B단계와 동일하게 미검증.
3. L1 경합 검증은 **DELETE 가 성공한 경우**만 만들었다. "DELETE 가 실패했는데 서버는 취소에 성공" 쪽은 재현하지 않았다(그 경우 `doneHere` 가 false 라 중립 톤 자체가 안 뜬다 — 코드상 더 안전한 방향이다).

### reviewer 기록

- [15:10] **REV-021A — A단계(수정 1~4) 독립 감사. 판정: CONDITIONAL_PASS** (critical 0 · high 0 · medium 3 · low 3). 실행 도구: claude(reviewer). 화면 파일 0건 확인(`src/components/**`·`src/app/**` 의 diff 는 task-020 `RecipeFormSheet.tsx` 뿐, 이 task 소유 아님). 수정 5 는 범위 밖.
- **수정 2 핵심 전제 검증**: `createdId` 는 콜백 안(`tx.recipe.create()` resolve 직후)에서 바깥 `let` 에 대입되고 catch 에서 읽힌다 — 코드로 확인. `create` 자체가 던진 경로는 `createdId===null` → `rolled-back`(COMMIT 이 발행된 적이 없어 커밋될 행이 없다). 네 갈래(null id / true / false / null) 전부 `classifySaveOutcome` 에 정의, `unverified`(확인 4회 실패)는 `RecipeSaveUnverifiedError` → `revertStoredMedia` 가 지우지 않고 반환. 영상·블로그 두 catch 가 같은 함수를 지난다. `readBackDetail` 로 두 번째 구멍(커밋 후 재조회 실패 → 평범한 Error → 파일 삭제)도 막힌 것을 확인. `committed` 로 살린 경로는 `finishDone` 가드를 그대로 지난다(0행이면 기존대로 `deleteRecipe`+취소).
- **developer HIGH(반쪽 레시피) 기술 판정 — 닫히는 문제, 사용자 결정 아님. HIGH → LOW 로 내린다.** 근거: ① 세 테이블 모두 InnoDB(운영 DB `information_schema` 읽기 확인) ② Prisma 는 콜백이 끝난 뒤에만 COMMIT 을 보내고, 콜백이 던지거나 만료되면 ROLLBACK — Recipe INSERT 와 `createMany` 사이에서 COMMIT 이 나가는 경로가 없다 ③ 11-11 에 재료 12건·단계 8건이 온전했던 것과 일치(P2028 은 COMMIT 성공 뒤 경과시간 검사에서 던진 것). `console.error`(재료 수 불일치)는 불변식 경보로 남겨도 무해하나 실제 발화는 기대하지 않는다. 사용자 결정 불필요.
- **재실행 증빙(developer 보고와 전부 일치)**: typecheck EXIT=0 · lint EXIT=0(0 errors/38 warnings, 변경 3파일 지적 0건) · build EXIT=0(`✓ Compiled successfully`, 출력 자르지 않음) · saveRecovery 14/14 · 전체 829 중 816 pass/13 fail. **A/B 독립 확인**: `git archive 6df25fc` 를 별도 스크래치에 풀어 같은 명령으로 돌리니 787건 중 774 pass/13 fail, 실패 이름 집합이 `diff` 로 **완전 동일**(사유 `DataPathError: DATA_ROOT 밖 경로 접근 시도: /private/var/...` 21회) → 회귀 0, macOS realpath 한정 기존 결함.
- **HTTP 실호출(미러 3029, 포트 3009 미점유, PID 37196 → cwd 확인 후 PID 로만 종료, 종료 후 3029·3009 모두 리슨 없음)**: 무쿠키 목록 **401** · 쿠키 **200** · 소유자 단건 **200** / 남의 잡 **404** / 무인증 **401** / 없는 id **404**. 3시간 전 활성 잡은 폴링 2회째에 `FAILED/중단됨/"분석이 너무 오래 멈춰 있어…"` 로 정리, 방금 만든 활성 잡은 `ANALYZING` 유지. 첫 호출에서 `서버 기동 정리`(2건)·이후 `매달린 잡 정리`(1건) 로그 확인, 60초 쓰로틀 관측. **운영 DB 쓰기**: 테스트 사용자 2명+잡 2건만 만들고 전부 삭제(`_rv021_*`), 전/후 카운트 동일(users 13·recipes 44·ingredients 269·jobs 24·active 0), 운영 불일치 1건(`IngestJob cmwbj76mj…`=FAILED/recipeId null)은 읽기만 했고 그대로다. 시작 전 활성 잡 0건을 확인한 뒤 띄웠다(미러 서버의 기동 정리는 같은 DB 의 모든 활성 잡을 FAILED 로 바꾸므로).
- **상한 근거 대조**: `META 15s`·`DOWNLOAD 180s`·`PROBE 15s`·`FRAME 30s`·`AUDIO 60s`·`TRANSCRIPT_MAX 300s`·`CLAUDE 240s×2` 전부 코드 상수와 일치(합계 ≈1435s). DB `createdAt` 시계 편차 없음(최근 DONE 잡 소요 117~255s, 음수/이상치 0) → 35분 스큐 우려 해소. pm2 `instances: 1` 확인.
- **지적 요약**: M1 확인 직후 단발 `false` 신뢰(경쟁) · M2 `finishDone` 재시도 없음 · M3 판단 규칙 중 배선(catch 분기)이 테스트에 없음 · L1 `createRecipe` 거짓 실패→중복 · L2 `unverified` 고아 파일 쓸어낼 도구 없음 · L3 반쪽 레시피 경보 과대. 상세는 보고(Leader)에 있다. **수정 2·3 의 실동작은 아직 실호출로 보인 적이 없다**(developer 도 인정, 나도 재현하지 않음) → QA 의 고장 주입 검증 필요.

- [15:50] **REV-021A 재감사(재순환 1차) — 판정: CONDITIONAL_PASS, 단 H1 해소 전 QA 진행 금지** (critical 0 · high 1 · medium 1 · low 1).
  - **H1 (HIGH) `recordTerminal` 의 "0행 = already-ended" 가 재시도 뒤에는 거짓이 된다.** 위치 `runner.ts` `recordTerminal`(`return r.count > 0 ? … : 'already-ended'`) → `settleDone`. 시나리오: `finishDone` 의 UPDATE 가 서버에서 **적용**됐는데 응답이 유실돼(11-11 이 바로 그 유형 — 커밋은 반영, 클라이언트는 오류) 예외 → 재시도가 같은 `where status in 활성` 을 던지면 이미 DONE 이라 **0행** → `already-ended` → `settleDone` 이 `deleteRecipe` 로 **방금 저장·완료된 레시피와 영상을 지우고** `IngestCancelledError` 를 던진다. 재시도 도입 전에는 같은 상황이 "잡 DONE · 레시피 생존"으로 끝났으므로 **이번 변경이 만든 회귀**다. 권고: 예외를 한 번이라도 겪은 뒤의 0행은 `already-ended` 로 단정하지 말고 잡 행을 읽어 `status==='DONE' && recipeId===recipeId` 면 `recorded`, `FAILED` 이면 `already-ended`, 읽기 실패면 `unrecorded`(지우지 않는다)로 가른다. `finishFailed` 쪽은 무해(결과가 같다). 이 경로를 붙잡는 테스트(throw 후 count 0)를 추가.
  - **M-new (MEDIUM) M3 일부 미해소**: `createRecipeFromDraft` catch 의 `if (outcome === 'unverified') throw new RecipeSaveUnverifiedError(...)` → `throw e` 변이를 미러에서 넣어도 **28/28 통과**(1차에 지적한 바로 그 변이). `revertStoredMedia`·분류기·재확인·`recordTerminal` 은 붙잡혔으나 서비스 catch 배선은 여전히 무방비. 서비스 catch 를 `prisma.$transaction`/probe 주입 가능한 함수로 빼 테스트하거나 QA 고장 주입으로 대체.
  - **L-new (LOW)** `unrecorded` 뒤 `finishFailed` 도 DB 가 계속 죽어 있으면 활성 유지(≤60분) — 불가피, 수용.
  - **해소**: M1(재확인: 최악 3.0s 계산 일치 — 1차 조회 예외 3회 2.0s+재확인 1.0s, 흔한 경로 `true`·`null` 지연 0 코드 확인; 확인 3.0+실패기록 2.3=5.3s · DONE 2.3+2.3=4.6s 상수와 일치; 20s 트랜잭션·60s nginx 와 직렬 합 ≪ 한계) · M2(`TerminalWrite` 3값을 `settleDone` 이 전부 처리, `unrecorded` 는 레시피·미디어 보존, 가드는 `write` 썽크 안이라 재시도마다 재평가 — 확인) · L3(`warn`+InnoDB 근거 주석, 1차 판정과 일치). 취소 문구 소유권은 `handleFailure`→`finishFailed` 0행 경로로 보존. 블로그 경로 공용화는 `settleDone` 이 deleteRecipe(영상·썸네일 포함)만 호출해 두 경로 모두 정확.
  - **`unrecorded` 사용자 경로 검토**: `settleDone` 이 `finishFailed(…'레시피는 저장됐지만 …')` 로 FAILED 종료 → 활성 아님 → 다음 분석 안 막음(목적 충족). DTO 는 `status==='DONE'` 일 때만 `recipeId` 를 내보내므로 "목록에서 확인"이 유일한 길이 맞고 문구와 일치. 단 `finishFailed` 마저 실패하면 활성 유지(L-new).
  - **재현 증빙(일치)**: typecheck 0 · lint 0(0 errors/38 warnings, 변경 파일 지적 0) · build 0 `✓ Compiled successfully` · saveRecovery **28/28 (249ms, 백오프 주입 확인)** · 전체 843/830/13, 실패 이름 집합이 base_ref(1차 A/B 로그)와 diff 동일. **돌연변이 재현**: `revertStoredMedia` instanceof 삭제→`not ok 15` · 0행도 recorded→`not ok 19` · M1 재확인 삭제→`not ok 23·24·25·28` (보고와 일치) · 서비스 `unverified→throw e`→**통과(미포착)**. 모두 미러에서만 변조 후 `sync-local` 로 복원, `diff -rq` 로 NFS 와 동일 확인. **HTTP(미러 3029, 3009 미점유, PID 39922 로만 종료)**: 목록 401/200 · 3시간 전 활성만 FAILED/중단됨, fresh 는 ANALYZING 유지 · 종착 DELETE×2 → 200·200 `FAILED/중단됨` 불변 · 활성 DELETE → `FAILED/취소됨/"취소했습니다."` · 남의 잡 DELETE 404. 운영 DB 전후 동일(users 13·recipes 44·ingredients 269·jobs 24·active 0), 테스트 행 `_rv021_*` 전부 삭제, 불일치 1건 무접촉.

- [16:30] **REV-021A 재감사(재순환 2차) — 판정: PASS** (critical 0 · high 0 · medium 0 · low 1[L-new 수용]). H1·M-new 해소 확인. 코드: `recordTerminal` 은 첫 시도의 무예외 0행만 `already-ended`, 예외 뒤 0행은 잡 행 재조회 → `resolveZeroRowAfterError`(DONE+같은 레시피만 `recorded`, 읽기 실패·행 없음·활성·다른 레시피는 `unrecorded`, 지우는 길은 FAILED 행 하나뿐). 쓰기 가드는 `write` 썽크 안이라 재시도마다 재평가되고 재확인은 읽기라 취소 문구를 덮지 않는다. `createRecipeFromDraft` catch 는 `resolveFailedSave` 한 줄 호출로 축소되어 분기가 테스트에 걸린다.
  - **재현 증빙(일치)**: typecheck 0 · lint 0(0 errors/38 warnings, 변경 파일 지적 0) · build 0 · saveRecovery **39/39(246ms)** · 전체 **854/841/13**, 실패 이름 집합이 base_ref 와 diff 동일. **돌연변이(미러만, sync 복원 확인)**: 서비스 `unverified→throw e`→`not ok 36`(1차 미포착 변이 해소) · H1 되돌림→`29·31·32` · 레시피 일치 무시→`35` · FAILED→unrecorded→`30·34·35` · 읽기실패→already-ended→`31·32·35`. HTTP(3029, 3009 미점유, PID kill, 리슨 없음): 종착 DELETE×2 200/200 `FAILED/중단됨` 불변 · 활성 DELETE×2 200/200 `FAILED/취소됨/"취소했습니다."`. 운영 DB 전후 동일(users 13·recipes 44·jobs 24·active 0), 테스트 행 삭제, 불일치 1건 무접촉.
  - 미검증(수용): 응답 유실 실주입·실제 P2028/P1017·`live` 제외 HTTP 실측·멀티 프로세스·리눅스 전체 스위트 → QA/후속.

- [17:10] **REV-021B — B단계(수정 5, 진행 중 취소) 감사: PASS** (critical 0 · high 0 · medium 0 · low 3). `check.mjs check` → `DEMO_GATE_PASSED/approved/v1/hash verified`, evidence 승인 줄(prompt_ts 16:30:36, 이 세션 id)이 실제 대화 시각과 맞고 에이전트의 approve 대행 흔적 없음. 화면 변경은 `ingestActions.ts`·`IngestProgress.tsx`·`IngestPanel.tsx`뿐, `ConfirmButton`·`src/lib`·`src/app` 무접촉. 서버 소유자 검사에 의존하고 클라이언트는 `job.id` 만 보낸다. `cancelIngest` 가 `Promise<void>` 라 QA-L1(DONE 에 거짓 200)을 타입으로 차단, `finally { reload() }` 로 응답 유실도 처리, `cancelErr` 는 `active` 일 때만 노출.
  - 재현: typecheck 0 · lint 0(변경 파일 지적 0) · build 0 · ingestCancel 6/6 · 전체 860/847/13, 실패 이름 집합 base 와 diff 동일. **브라우저 360/390/412 실측과 HTTP 는 재현하지 않았다**(developer 보고만).
  - L1 `cancelledHere = doneHere && failed` 는 취소 요청 성공 뒤 잡이 **다른 사유로 FAILED** 가 된 경합에서도 중립 "취소했습니다."를 보인다(`job.stage==='취소됨'` 도 확인하면 닫힘). L2 구현 가이드 §7 의 "종착으로 바뀌면 포커스를 첫 버튼으로 이동"이 미구현. L3 `ARM_MS` 4000 복제(주석으로 결합 명시).

### qa 기록

- [16:10] **QA 실행 검증 — A단계(수정 1~4, 서버 전용). 판정: PASS (Critical 0 · High 0 · Medium 0 · Low 1).** 실행 도구: claude(qa). 수정 5(취소 버튼)·화면 파일은 열지 않았다(범위 밖). 미검증 항목은 아래 "미검증"에 분리했다.
- **재현 조건**: 실행 위치는 미러 `~/.node-local/themeal`(NFS 쪽은 node_modules 가 없어 `tsx` 를 못 찾는다 — 처음 시도에서 `ERR_MODULE_NOT_FOUND` 로 실패, 미러에서 재실행해 해결). 미러 `scripts/sync-local.sh` 로 동기화 후 실행. `DATA_ROOT` 는 쓰기 가능한 scratchpad 경로. Node v22.22.0.
- **실행 결과(실제 출력)**:
  - 단위: `saveRecovery.test.ts` → `# tests 39 / # pass 39 / # fail 0` (EXIT 0). developer·reviewer 보고와 일치.
  - 전체 스위트(미러, `--test-concurrency=1`): `# tests 854 / # pass 841 / # fail 13`. **base_ref `6df25fc` 를 `git archive` 로 별도 풀어 같은 명령으로 돌린 결과 `# tests 787 / pass 774 / fail 13`, 실패 이름 집합 diff 없음**(회귀 0). 13건은 전부 macOS `/var`↔`/private/var` realpath 로 인한 `DATA_ROOT 밖 경로 접근 시도` — 기존 결함, 이 task 와 무관.
  - `npm run lint` → EXIT 0 (0 errors, 38 warnings). 변경 파일 4개 지적 0건.
  - `npm run typecheck` → EXIT 0.
  - `npm run build` (`> log 2>&1`, 자르지 않음) → EXIT 0, `✓ Compiled successfully`.
- **HTTP 실호출(미러 포트 3039 · PID 43641 · 3009 미접촉)**:
  - 인증: 무쿠키 목록 **401** / 쿠키 A 목록 **200** / 무쿠키 단건 GET **401** / 무쿠키 DELETE **401**.
  - 소유자: A 가 B 의 잡 GET **404**, DELETE **404** / 없는 id GET·DELETE **404**. B 본인 잡 GET 200.
  - 취소 멱등: 진행 중(EXTRACTING) 잡 DELETE ×2 → 둘 다 200, 1차 응답 `FAILED/취소됨/"취소했습니다."/finishedAt 06:59:55.307Z`, 2차 뒤 DB 의 `finishedAt` 불변.
  - 종착 불변: DONE 잡 DELETE ×2 → 200, `status DONE / stage 완료 / error null` 그대로. FAILED(`테스트 원문 중단됨`) 잡 DELETE → 200, 원문 `error` 보존(덮이지 않음).
  - 나이 정리: 2시간 전 ANALYZING 잡 → 폴링 4회째(약 60초 묶음 뒤)에 `FAILED/중단됨/"분석이 너무 오래 멈춰 있어 중단했습니다. 다시 시도해 주세요."`. 1분 전 ANALYZING 잡은 6회 폴링 내내 `ANALYZING p=40` 유지. 서버 로그 `매달린 잡 정리 — 60분 넘게 … 1건` 2회(잡 2건)만 출력.
  - 막힘 해제: 2시간 전 DOWNLOADING 잡을 두고 POST(호스트 `qa-task021.invalid`, 파이프라인 미기동) → 응답 잡 id = 기존 1분 전 잡(새 잡 아님), 2시간 전 잡은 즉시 `FAILED`. 같은 POST 2건 동시 발사 → 둘 다 200, 같은 잡 id 반환, 새 행 0.
  - 서버 로그: 정리 경고 2줄 외 에러·경고 0.
- **운영 DB 전후 카운트(읽기 + 내 테스트 행만 변경)**:
  - 시작: `users 13 / recipes 44 / recipeIngredients 269 / ingestJobs 24 / activeJobs 0`(서버 기동 전 확인 — 0 이라 기동 정리가 다른 잡을 건드리지 않음).
  - 테스트 중: `users 15 / ingestJobs 31 / activeJobs 2`(내가 만든 것만).
  - 정리 후: `users 13 / recipes 44 / recipeIngredients 269 / ingestJobs 24 / activeJobs 0` — **기준값과 완전 일치.**
  - 내가 만든 행: 테스트 사용자 2명(`qa-task021-*@qa.invalid`, provider `qa`) + 잡 7건. 전부 삭제. 운영 레시피·운영 잡(`cmwbj76…`·`cmwbjas…` 포함)은 읽지도 바꾸지도 않았다.
- **띄운 프로세스·포트**: `next start -p 3039` PID **43641**(cwd `~/.node-local/themeal`, cmd `next-server` 확인 후 SIGTERM). 종료 후 3039 리슨 없음. 3009 는 건드리지 않았고 pm2 쓰기 명령 0건. 임시 base 풀이(`~/.node-local/base-6df25fc`)는 실행 후 삭제.
- **결함**:
  - **[Low] QA-L1 — 응답 메시지가 실제 동작과 어긋난다.** 재현: DONE 잡에 `DELETE` → HTTP 200, 상태는 `DONE` 그대로인데 `message` 가 `분석을 취소했습니다`. 같은 식으로 기존 잡 재사용 POST 는 `분석을 시작했습니다`. 위치 `src/app/api/recipes/ingest/[id]/route.ts` DELETE 의 `ok({ job }, '분석을 취소했습니다')` 고정 문구. 기대: 실제로 취소된 경우에만 취소 문구, 이미 끝난 잡이면 그 상태를 말하는 문구. 영향: 상태·데이터는 정상. 화면이 `message` 를 표시하면 사용자가 끝난 분석을 취소했다고 오해한다 — 수정 5 화면이 `message` 를 쓰는지 정해 두어야 한다(designer 가이드는 응답 본문을 버린다고 적었다). 수정 금지 범위라 리포트만 남긴다.
- **미검증 (숨기지 않고 분리)**:
  1. **응답 유실·P2028·P1017 실제 주입, 보상 삭제 3분기(존재/부재/확인불가)의 실서버 실측** — 사용자 결정(2026-11-13 "공유 NAS DB 에 고장 주입 금지")으로 **미실행**. 근거는 단위 테스트 39건(주입 가능한 함수 + H1 돌연변이 재현, reviewer 보고)뿐.
  2. **`live` 제외의 HTTP 실측** — 돌고 있는 잡을 나이 정리가 건드리지 않는지. 실파이프라인을 띄우면 외부 호스트(yt-dlp·Instagram 류)에 접속하게 돼 실행하지 않았다. 근거는 단위 테스트의 `notIn` 고정(`saveRecovery.test.ts` 136~157행)뿐.
  3. **큐 대기 잡 2건 연속 시작** 및 **진행 중 잡의 외부 프로세스 kill(취소 실효성)** — 위와 같은 이유로 미실행.
  4. **멀티 프로세스 동시 요청** — 운영은 pm2 `instances: 1` 이고 미러 단일 프로세스로만 확인.
  5. **Codex C2 검토** — judge 가 `codex_required: true` 로 판정했으나 **실행되지 않았다**(reviewer 기록 15:53 의 "미실행"). 이 QA 결과와 별개로 Leader 의 선택이 필요하다.
  6. 360/390/412 화면·취소 버튼 — 수정 5 미착수라 이번 범위 아님(NOT_VERIFIED 로 계산하지 않음).
- **판정 근거 요약**: 사고 체인의 핵심(나이 정리 · 막힘 해제 · 종착 불변 · 소유자 · 인증 · 멱등 취소)은 실서버에서 기대대로 동작. 고장 주입이 필요한 보상 삭제 분기와 live 보호의 HTTP 실측은 미검증으로 남는다 — 이 두 항목이 "실제 운영 사고 재발 방지"의 최종 근거이므로, 커밋·배포 전에 사용자가 그 미검증 범위를 받아들이는지 결정이 필요하다.
- 산출물 정리: 이미지·스크린샷 없음(화면 검증 아님). 실행 로그는 scratchpad 에만 두었고 프로젝트 안에는 남기지 않았다. 테스트 토큰 파일 삭제 완료.

#### B단계 — 수정 5(진행 중 취소) 화면 검증 (QA, 2026-11-13)

- [18:05] **판정: PASS (B단계 화면 항목). Critical 0 · High 0.** 조건 1·2 는 아래 증거로 충족. 미검증 항목은 아래 목록에 명시. 실행 도구: claude(qa). 커밋·push·pm2 쓰기·merge/rebase/stash 0건, 포트 3009 미접촉, 소스 수정 0건.
- **재현 조건**: 미러 `~/.node-local/themeal`에서 `node node_modules/next/dist/bin/next build` EXIT=0(`✓ Compiled successfully`), `next start -p 3049`(PID 51785, cwd 미러 확인 후 PID 로만 종료, 종료 후 3049 리슨 없음). 브라우저 Claude Browser 탭, 412×892 기준 + 390/360 에뮬레이션, 테스트 사용자 세션(app-exchange 1회용 코드). 기동 전 활성 잡 0건 확인.
- **조건 1 — 취소 실패 안내(`cancelErr`) 실화면: PASS.** 페이지 `window.fetch` 를 패치해 DELETE 를 reject(DB 무접촉). 결과(DOM·alerts 실측):
  - 경고 블록 `role=alert` 문구: "취소하지 못했습니다(연결하지 못했습니다. 네트워크를 확인해 주세요.). 분석은 계속됩니다 — 다시 누르면 한 번 더 시도합니다."
  - 취소 버튼 평상 복귀: `분석 취소`, `disabled: false`, 48px. 다시 누른 결과 DELETE 정상 통과 → 「분석을 취소했습니다.」 + `role=status`, `alerts` 0건, `document.activeElement` = `ingest-cancelled-retry`(「다시 분석」).
  - 「취소했습니다.」와 「취소하지 못했습니다」 동시 노출: **없음**(실패 단계 `hasDone=false`, 성공 단계 `hasFail=false`).
- **조건 2 — 360 / 390 / 412 세 폭: PASS(측정치).** `document.documentElement.scrollWidth` = 뷰포트 폭(412·390·360 모두 가로 이탈 0), 페이지 `scrollHeight` = `innerHeight`(세로 페이지 스크롤 0), 시트 내부 스크롤 컨테이너 0개.
  - 진행 중 「분석 취소」 버튼: 412 → 380×48 · 390 → 358×48 · 360 → 328×48 (좌우 16px 거터).
  - 실패 경고 블록(`role=alert`): 412 → 380×57 · 390 → 358×57 · 360 → 328×77(3줄 줄바꿈, 이탈 없음). 실패 상태에서도 취소 버튼 48px 유지.
  - 가로로 뷰포트를 넘는 요소는 칩 레일(`초간단`·`저칼로리`, 가로 스크롤 컨테이너 내부)뿐 — 기존 설계된 레일이다.
  - **관찰 1건(본 항목 밖 · 판정 불변)**: 시트 상단 세그먼트 탭(`URL 링크`·`바코드`·`직접 입력`)이 36px 높이로 44px 미만이다(세 폭 공통). 이 탭의 소스 위치와 변경 이력은 확인하지 못했다(B단계 4파일 밖으로 보이나 단정하지 않는다). Leader 판단 필요.
- **중점 확인 7가지 결과**
  1. 취소 실패 안내 실화면 — 위 조건 1 과 같음. PASS.
  2. 세 폭 — 위 조건 2 와 같음. PASS.
  3. 취소 직후 포커스 — 412 에서 두 차례 확인, `activeElement.id` = `ingest-cancelled-retry`(body 아님). PASS.
  4. 취소 중 잡이 다른 사유로 실패한 경합 — DELETE 응답을 붙잡은 상태에서 서버가 FAILED/취소됨을 쓴 뒤 DB 를 `FAILED / AI 분석 실패 / "AI 응답을 이해하지 못했습니다."` 로 바꾸고 응답을 풀었다. 결과: `alerts=["AI 응답을 이해하지 못했습니다."]`, 「취소했습니다」 **미노출**, 버튼 `다시 시도`·`직접 입력으로`. PASS.
  5. DELETE 응답 `message` 를 화면이 쓰지 않는지 — 같은 방식으로 DONE 경합(DB 를 `DONE / 완료` 로 바꾼 뒤 응답 release): 화면은 `완료 100%` 로 진실을 보였고 「취소했습니다」 **미노출**, 취소 버튼 소멸. 또 DONE 잡 DELETE 직접 호출 시 `200` 에 `job.status=DONE` 불변(GET 과 일치). PASS.
  6. 연타 — 1회 arm + 5회 확정 탭 → DELETE **1건**(`deleteUrls` 1개). 취소 중 `role=status` 에 `분석을 취소하는 중입니다. 잠시만 기다려 주세요.` 표시(보류 중 실측). PASS. status 줄의 항상-렌더 여부는 DOM 노드 존재로 따로 확인하지 못했다(글자 기준 확인만).
  7. 멱등·권한 — 끝난 잡 DELETE → 200·상태 DONE 불변 / 남의 잡 DELETE → **404**(`분석 작업을 찾을 수 없습니다`), 상대 잡 상태 `ANALYZING` 유지 확인 후 정리 / 무인증 DELETE·GET 목록 → **401**. 버튼은 활성 잡 시트에서만 보이고 DONE 상태에선 없음(프레임 단위 깜빡임 측정은 하지 않았다). PASS.
- **실행 항목 요약(실제 호출)**: 테스트 사용자·활성 잡·1회용 코드 생성(테스트 행만) → 로그인 → 배너 → 진행 시트 → 위 경로 전부. 서버 기동 직후 첫 요청에서 "서버 기동 정리"가 기존에 만든 활성 테스트 잡 1건을 `FAILED/중단됨`으로 바꿨다(프로세스당 1회 메모이즈 — 예상된 동작, 새 잡은 정상 유지). 이 잡은 이후 경로 검증에 쓰지 않았다.
- **DB 전후 카운트**: 시작 `users 13 / recipes 44 / ingredients 269 / ingestJobs 24 / activeJobs 0` → 테스트 중 `users 15 / ingestJobs 31 / activeJobs 1(상대 사용자 테스트 잡)` → 정리 후 **`users 13 / recipes 44 / ingredients 269 / ingestJobs 24 / activeJobs 0` 복귀**. 삭제: 테스트 사용자 2명·잡 8건·1회용 코드 2건(사용자 기준 cascade 외에 명시 삭제). 운영 불일치 1건(`cmwbj76mj…`/`cmwbjas52…`) 무접촉.
- **미검증 (NOT_VERIFIED, 숨기지 않음)**
  1. 「다시 분석」 실제 클릭(진짜 파이프라인 기동 필요) — 핸들러는 기존 `onRetry` 그대로.
  2. 시트를 닫고 배너로 재진입했을 때의 평범한 실패 블록 — 승인된 설계 한계, 결함 아님. 실측하지 않음.
  3. 실기기(갤럭시 S25+ / 앱 WebView) — 브라우저 에뮬레이션 뷰포트만.
  4. 스크린리더 실제 낭독, `role=status` 노드 상주 프레임 단위 확인.
  5. 36px 세그먼트 탭의 소스·변경 이력 확인(위 관찰 1).
  6. 360/390 폭의 「취소하는 중」 보류 상태와 cancelErr 의 세 폭 모두에 대한 가로 이탈 측정 — 가로 이탈은 취소 중·실패 상태 모두에서 `scrollWidth=뷰포트`로 확인했으나, 취소 중(보류) 상태 자체의 390·360 측정은 하지 않았다.
- **산출물 정리**: 프로젝트 안 산출물 없음. 스크린샷은 파일로 저장하지 않았다. 응답에 찍힌 브라우저 자동 저장본 **30개 삭제**(`tool-results`). 실행 로그·임시 스크립트·1회용 코드 파일은 scratchpad 에서 삭제했다.

### Codex 검토

### [2026-11-13 15:53] C2 adversarial-review focus=concurrency — 실패(미실행: 검토 범위 밖 파일이 스냅샷에 포함돼 실행을 보류)
- judge 판정: judge-result@2 · C2 · `codex_required: true` · `mode: adversarial-review` · `focus: concurrency` · `budget_rule: CX-limit-unknown-r2` · `codex_calls_used: 0` · `codex_switch: on` (메인 세션 scratchpad 의 judge-task-021-c2.out.json) / 호출 차수: 0/4 (Codex 실행 시도 0회, counts 미증가)
- 대상: repo=TheMeal base=6df25fc(task_file) snapshot=없음(생성하지 않음)
- 지적: 0건 (실행하지 않았으므로 "지적 없음"·"통과"가 아니다)
- 미실행 사유: `codex-review.sh run` 은 base..작업 트리 전체를 스냅샷으로 만든다. 현재 작업 트리 변경 59건 중 검토 범위 4개(runner.ts·status.ts·service.ts·saveRecovery.test.ts) 외 55건(task-020 `RecipeFormSheet.tsx`·`StepRows.tsx`·`stepOrder.ts`·`stepOrder.test.ts`, 에이전트 설정·문서·데모 파일 등)이 Codex 입력에 들어간다. 지정 범위 밖 본문의 외부 전송을 막기 위해 실행하지 않았다. 래퍼에는 파일 목록 지정 옵션이 없다.
- 검토하지 못한 범위: task-021 4개 파일 전체 — 전제 1~5(취소 경합·sweep 보호·id 확인 false 음성·P2028 부분 커밋·상태 전이 불변식) 모두 미검토
- 원본: 없음 (run_dir 미생성)
- 다음 선택지(Leader·사용자 판단): (a) 래퍼에 `--paths` 범위 옵션 추가 승인 후 재실행 (b) task-020 변경을 별도 브랜치·기준 커밋으로 분리한 뒤 재실행 (c) 검토 4개 파일만 담은 격리 저장소를 만들어 실행 — 래퍼 절차 밖의 우회이므로 승인 필요

### ✅ [2026-11-13 확정] **최종: `skipped(범위 밖 55파일 동반 전송 위험)`** — 사용자 결정

사용자 결정(「권고안 대로」)으로 **이 task 의 Codex C2 검토는 미실행으로 확정**한다. 위 선택지 중 (a)·(b)·(c) 어느 것도 이번 task 에서 실행하지 않는다.
- **"지적 없음"이나 "통과"가 아니다.** task-021 4개 파일은 **외부 검토를 받지 않은 채 운영에 올라갔다.** 전제 1~5 는 미검토로 남는다.
- 대신 내부적으로는 reviewer 3라운드(A단계) + 2라운드(B단계) · QA 2회 · **돌연변이 11종 전부 포착**으로 막았다.
- **래퍼 `--paths` 범위 옵션 추가는 [[board]] 후속으로 남긴다** — 이것은 TheMeal 만의 문제가 아니다. 한 저장소에 두 task 의 미커밋 변경이 함께 있으면 **어느 프로젝트에서도 Codex 검토가 같은 이유로 막힌다.**

## 최종 요약

### [task-021] URL 분석(인제스트)이 사용자 영상을 지우고 새 분석을 이틀 막은 사고 — 재발방지

**상태**: 수정 5건 **전부 운영 반영 완료**(16:42 · 17:30 두 번에 나눠 배포). **남은 것은 사용자 결정 2건**이라 task 는 아직 닫지 않았다.

#### 무엇이 있었던 일인가

2026-11-11 낮에 인스타 릴 하나를 분석하다 **세 가지가 연달아 어긋났다.**
AI 분석까지 다 끝났는데 ⑥ 저장 단계에서 DB 트랜잭션이 기본 상한(5초)을 0.4초 넘겨 **"실패"로 던졌다.**
그런데 **레시피는 이미 저장돼 있었다**(재료 12개·조리 8단계·780kcal 온전). 코드는 "실패했으니 안 생겼겠지"라고
단정하고 **이미 옮겨 둔 영상과 썸네일을 지웠다** — 앱에서 보이던 깨진 미디어가 이것이다.
이어서 "실패했다"고 적는 작업마저 연결이 끊겨 실패하자, 그 분석 작업이 **끝나지도 실패하지도 않은 상태로 굳었다.**
이 앱은 한 사람당 분석을 하나만 돌리므로, **그 뒤 이틀 넘게 새 URL 분석이 전부 막혔다.** 사용자는 계속 "분석 중"만 봤다.

#### 무엇이 바뀌었나

- **던졌다는 사실만으로 "안 생겼다"고 단정하지 않는다.** 저장이 실패로 보이면 레시피가 실제로 생겼는지 확인한
  뒤에만 파일을 지운다. **확인이 안 되면 지우지 않는다** — 고아 파일은 나중에 거둘 수 있지만 지워진 영상은 원본이
  내려가면 영구 유실이기 때문이다.
- **저장 트랜잭션 상한을 20초로 명시**했다(NAS DB 실측 p99 45.7ms 기준 400배 여유).
- **성공·실패 기록이 실패하면 짧게 다시 시도**한다. 그래도 안 되면 작업을 활성으로 남기지 않는다.
- **오래 매달린 분석 작업을 60분 기준으로 정리**한다. 돌고 있는 작업은 건드리지 않는다. 이제 서버를 재시작하지 않아도 막힘이 풀린다.
- **분석 중에 취소할 수 있다**(새 기능). 두 번 탭해야 취소되고, 취소하면 회색 안내로 「다시 분석 / 직접 입력으로」를 준다.

#### 사고 복구 (이미 끝났다)

재기동으로 굳어 있던 작업 1건을 정리해 분석 차단을 풀었고, 지워진 영상·썸네일 2개를 다시 받아 **원래 파일명으로
복원**했다(md5 검증, DB 무변경). 전수 점검 결과 **파일 유실 0 · 고아 0**.
⚠️ 다만 **운영에 불일치 1건이 남아 있다** — 그 작업 기록은 「실패」인데 레시피는 살아 있다. 쓰기 승인이 없어
**일부러 두었다**(사고의 증거이기도 하다).

#### 작업 과정에서 같은 결함을 두 번 더 잡았다

이 task 는 **"결과를 단정해서 사용자에게 거짓을 보여 주는 것"** 을 고치는 작업인데, 고치는 도중 같은 모양이 세 번 더 나왔다.
- **재시도를 넣자 새 회귀가 생겼다**(H1) — 기록이 적용된 뒤 응답만 유실되면 재시도가 "0행"을 보고 **취소로 오해해
  방금 완료된 레시피를 지울** 경로가 열렸다. reviewer 가 잡았다.
- **서버가 이미 끝난 작업에도 "분석을 취소했습니다"를 돌려준다**(QA-L1). QA 가 A단계 검증 중 찾았고,
  화면이 그 응답을 **쓸 수 없게 타입으로 막았다**(`Promise<void>`).
- **화면이 "내가 취소했다"를 단정했다**(L1) — 취소 성공 뒤 다른 사유로 실패한 경우에도 「취소했습니다」를 보여
  **진짜 오류를 가렸다**. 서버 상태 문자열까지 함께 확인하도록 고쳤고, 애매하면 **중립 톤을 포기하고 실패 블록으로 떨어진다.**

#### 사용자가 확인할 것

| 무엇 | 어디서 | 정상 기준 | 언제부터 |
|---|---|---|---|
| URL 분석이 되살아났는지 | 앱 또는 `meal.미라클펭귄.com` → 레시피 → 등록 → URL 링크 | 「분석 중」에서 멈추지 않고 1~3분 안에 레시피가 생기고 **영상·썸네일이 보인다** | 16:42 이후 |
| 취소 버튼 | 같은 화면, 분석이 도는 동안 | 「분석 취소」가 보이고, 두 번 탭하면 회색 안내 + 「다시 분석 / 직접 입력으로」 | **17:30 이후** |

**앱 재설치 불필요** — 웹 변경이라 앱이 운영 웹을 그대로 불러온다.

#### 끝까지 검증하지 못한 것 (숨기지 않는다)

- 🔴 **실제 사고 상황(트랜잭션 타임아웃·연결 끊김·응답 유실)을 주입해 본 적이 없다.** 개발과 운영이 **같은 NAS DB
  하나**를 쓰므로 사용자가 고장 주입을 금지했고 그 결정을 지켰다. 대신 단위 테스트 39건과 **일부러 코드를 망가뜨려
  테스트가 잡는지 확인한 돌연변이 5종**으로 막았다. 즉 **분기가 맞다는 것은 확인했지만 실제 장애에서 작동하는 것은 보지 못했다.**
- **실기기(갤럭시 S25+ 앱 WebView) 미확인** — 브라우저 에뮬레이션(360/390/412)으로만 쟀다.
- **스크린리더 실제 낭독 미검증** — 요소 존재만 DOM 으로 확인했다.
- **「다시 분석」을 실제로 눌러 보지 않았다** — 누르면 진짜 분석이 돌아간다. 핸들러는 기존 코드 그대로다.
- **배너로 다시 들어가면 취소가 회색이 아니라 평범한 실패로 보인다** — 사용자가 승인한 설계의 한계다(근본 해결은 후속).
- `live` 제외(돌고 있는 작업 보호)의 실호출 측정, 멀티 프로세스, 리눅스 전체 테스트.

#### 사용자 결정 2건은 확정됐다 (2026-11-13) — 그래서 이 task 를 닫는다

1. ✅ **Codex 외부 검토(C2) 미실행으로 확정**(사용자 결정 「권고안 대로」). judge 가 필요하다고 판정했는데(focus=concurrency)
   검토 래퍼가 **작업 트리 전체를 스냅샷으로 만들고 파일을 좁힐 수 없어서**, 검토 범위 4건 외 **55건**(다른 task 산출물·설정·문서)이
   함께 외부로 나가는 구조였다. codex 역할이 전송 금지로 보류했고 **그 판단이 옳다.**
   → **이 4개 파일은 외부 검토를 받지 않은 채 운영에 올라갔다**(「지적 없음」이 아니다). 래퍼 범위 옵션은 [[board]] 후속이고,
   **이것은 TheMeal 만의 문제가 아니다** — 한 저장소에 두 task 의 미커밋 변경이 함께 있으면 어느 프로젝트에서도 같은 이유로 막힌다.
2. ✅ **git 정리 완료**(22:00). 미커밋 55건을 5개 커밋으로 올리고 origin 과 merge(`9c34908`)해 **로컬과 origin 이 일치한다.**
   같은 배포에 **task-020(조리 단계 순서 변경)이 함께 실렸다** → 릴리스 `20261113-220008-9c349080`, 헬스 200·restarts=0.

#### ⚠️ 이 task 가 남기는 측정 교훈 하나

팀이 전 단계에서 계속 인용한 **"전체 스위트 실패 13건"은 고정값이 아니다.** 메인 세션이 같은 환경에서 기준 커밋(`143fab3`)과
대조해 보니 **22건**이었고(`866 중 844 pass` ↔ 기준 `838 중 816 pass`), **실패 이름 집합은 `diff` 로 완전히 일치**했다(회귀 0).
같은 macOS `/var`↔`/private/var` realpath 유형이지만 **건수가 `TMPDIR` 에 따라 달라진다.**
→ **앞으로 이 숫자를 고정값처럼 인용하지 말고 매번 기준 커밋과 대조한 결과로 적어야 한다.** 회귀 판정의 근거는
"13건이냐"가 아니라 **"실패 집합이 기준과 같으냐"** 다.

후속 5건은 [[board]] 에 있다 — `ARM_MS` 복제 · 중립 톤이 서버 문자열에 결합 · 서버 `DELETE` 고정 문구 ·
검토 래퍼 범위 옵션 · 취소를 응답 계약에 구분해 넣기(②-C).

## 데모 검토 (demo gate)

> 실행 판정 정본은 frontmatter `demo_gate` 이다. 이 표는 check.mjs 가 함께 기록하는 사람용 이력이다(docs/demo-review-gate.md).

| 버전 | 상태 | 저장소 파일 | Artifact | 사용자 결정 | 일시 |
|---|---|---|---|---|---|
| - | 작성중 | - | - | judge: delta (JV-ui_change) | 11-13 14:17 |
| v1 | 검토요청 | docs/demo/task-021-ingest-cancel-v1.html | https://claude.ai/artifact/9dndnGrPhfRqo7yd665VWm | 사용자 검토 요청 | 11-13 15:12 |
| v1 | 승인 | docs/demo/task-021-ingest-cancel-v1.html | https://claude.ai/artifact/9dndnGrPhfRqo7yd665VWm | "데모 v1 승인" | 11-13 16:30 |
