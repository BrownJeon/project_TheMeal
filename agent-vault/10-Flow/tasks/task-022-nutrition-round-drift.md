---
task_id: task-022
title: "재료 합계와 「전부 먹으면」이 어긋나는 반올림 드리프트 (1,075 / 1,076)"
status: backlog
waiting: intake
roles_involved: []
related_tasks:
  - task-019-recipe-ai-edit
  - task-014-recipe-media-and-ingredient-nutrition
  - task-015-ingredient-nutrition-sources
  - task-017-macro-target-bars
tags:
  - type/task
  - domain/recipes
  - domain/nutrition
  - domain/ui
aliases:
  - 드리프트
  - 반올림드리프트
  - nutrition-round-drift
created: 2026-11-14
updated: 2026-11-14
base_ref: 8e264bd
execution_context:
  schema_version: 1
  origin_tool: claude
  current_tool: claude
  current_procedure: claude_standard
  current_scope: "등록(접수 전). 구현·판정 범위는 착수 때 정한다"
  last_event_id: reg-2026-11-14
---

# task-022 — 재료 합계와 「전부 먹으면」이 어긋나는 반올림 드리프트

**등록만 된 상태다. 착수하지 마라** — judge 접수·데모 게이트 판정·designer 배정이 모두 안 됐다.

출처: [[task-019-recipe-ai-edit]] 데모 검토에서 Leader 가 **범위 밖**으로 확정한 결정 ⑤.
사용자 결정 **2026-11-14 「별도 task 등록」** 으로 백로그에 올렸다(그 전 결정은
*"이번 범위 밖으로 둔다"* 였고, 그 판단은 유지된다 — 여기서 뒤집지 않는다).

## 한 줄

**같은 레시피에서 칼로리가 두 개 보인다.** 재료 원장을 더한 `1,075kcal` 과, 저장된 1인분을
인분수로 곱한 `1,076kcal` 이다. **둘 다 코드대로 맞고**, 어긋나는 이유는 **반올림을 어디서
하는가**뿐이다.

## 현상과 근거 (이번 세션에서 직접 읽은 코드)

[확실] 두 숫자의 출처가 다르다.

| 보이는 값 | 어디서 | 계산 |
|---|---|---|
| **1,075** `지금 총량` | [`AiEditProposal.tsx:548`](../../../src/components/recipes/AiEditProposal.tsx) · 등록·수정 시트의 합계 카드([`RecipeFormSheet.tsx:763`](../../../src/components/recipes/RecipeFormSheet.tsx)) | `summarizeIngredientNutrition` 의 `total` = **재료 원장 raw 합을 마지막에 한 번 반올림** ([`nutrition.ts:96`](../../../src/lib/recipes/nutrition.ts)) |
| **1,076** `전부 먹으면 …kcal` | [`RecipeDetailScreen.tsx:740`](../../../src/components/recipes/RecipeDetailScreen.tsx) (값은 `:325` 에서 파생) · 시트 총량줄([`RecipeFormSheet.tsx:324`](../../../src/components/recipes/RecipeFormSheet.tsx)) | `macroTotals(저장된 1인분, 인분)` = **이미 반올림된 269 × 4** ([`nutritionScale.ts:52`](../../../src/components/recipes/nutritionScale.ts)) |

[확실] `nutrition.ts:55-57` 주석이 **의도를 명시**한다 — *"반올림은 마지막에 한 번만"*,
`total` 을 반올림한 뒤 나누지 않고 **원본 합계를 나눈 뒤** 반올림한다. 그래서
`perServing = round(1075/4) = round(268.75) = 269` 이고, 저장되는 1인분도 269 다.
**저장 시점에 소수가 버려지는 것**이 드리프트의 발생 지점이고, 화면은 그 269 를 다시 곱한다.

[확실] 오차 상한: 매크로 1개당 `|total − round(raw/n)×n| ≤ 0.5n + 0.5` (n=인분).
4인분이면 최대 **2.5kcal**, 관측된 사례는 **1kcal**. 인분이 클수록 커진다.

[확실] **두 숫자가 한 화면에 같이 보이는 경로가 실제로 있다** — 상세 화면에서 AI 편집 제안이
열려 있을 때다(`전부 먹으면` 줄 + 제안 패널의 `지금 총량`). task-019 데모 검토에서 이렇게
발견됐다. 수정 시트에서는 합계 카드(`총량`)와 총량줄이 같이 보인다.

[확실] **식단 기록·분석으로는 번지지 않는다** — 계획·기록은 레시피의 **1인분 값을 그대로
복사**하고(`src/lib/meals/day.ts:462` `calories: recipe?.calories ?? 0`) 항목 합계는
`macrosFromItems` 가 `perUnit × amount` 로 **다시 계산**한다(`day.ts:243-261`).
[가능성 높음] 그래서 영향 범위는 **레시피 화면의 표시**에 한정된다 — 다만 전수 조사는 아니고
위 두 지점만 읽었다.

## 선택지 (착수 때 사용자 결정 필요 — 아직 아무것도 고르지 않았다)

- **A — 「전부 먹으면」을 재료 합계 `total` 로 바꾼다.** 두 숫자가 일치한다. 🔴 **함정**: 원장이
  부분합이면(관측 사례는 `8개 중 5개`) 「전부 먹으면」의 뜻이 *"영양을 아는 재료 5개만 먹으면"* 이
  되어 **저장값과 정의가 갈라진다**. 재료 영양이 0개인 레시피(URL 인제스트·예전 직접입력)는
  원장이 없어 **파생 경로를 남겨야 하므로 분기가 하나 더 생긴다**.
- **B — 1인분을 소수로 저장한다.** 근본 수정이지만 `Recipe.calories` 가 `Int?`
  (`prisma/schema.prisma:172`)라 **마이그레이션**이고, 개발·운영이 같은 NAS DB 를 본다
  → **사용자 승인 사항**. 범위가 이 task 보다 크다.
- **C — 고치지 않고 화면에서 뜻을 분명히 한다.** 숫자 하나를 접거나 기준을 적어 준다. 최소 변경이고
  `nutrition.ts` 의 설계 의도(마지막 한 번 반올림)를 건드리지 않는다.

**권고는 아직 없다.** 어느 쪽이든 **화면 문구가 바뀌므로 데모 게이트 판정이 먼저**다(judge).

## 관련 과거 이력 요약

- `/이슈기록 관련 영양 계산 반올림 표시 일관성` → **승인된 교훈 0건**(2026-11-14 조회). 적용한 교훈 ID 없음.
- [[task-019-recipe-ai-edit]] — 이 드리프트를 발견한 곳. **영양을 LLM 이 내지 않고 원장에서 서버가
  재계산**하는 구조를 세웠다. 그 구조를 깨지 않는 선택지여야 한다.
- [[task-014-recipe-media-and-ingredient-nutrition]] — `perUnit` 원장과 `summarizeIngredientNutrition` 을
  만든 task. 반올림 규칙의 출처다.
- [[task-017-macro-target-bars]] — 같은 영양 수치를 막대로 보여 주는 화면. 기준을 바꾸면 여기도 본다.

## 미확인·주의

- 사용자가 **실제로 이 1kcal 차이를 불편해하는지** 확인되지 않았다. 체감 문제가 아니라면 C 가 맞을 수 있다.
- 분석·리포트 전수 조사는 안 했다(위 두 지점만 읽었다).
- 운영 DB 쓰기는 승인 사항이고, B 안은 마이그레이션이라 **별도 승인 없이 착수하지 않는다**.
