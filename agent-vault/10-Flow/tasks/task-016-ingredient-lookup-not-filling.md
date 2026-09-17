---
task_id: task-016
title: "레시피 재료 웹검색이 영양을 안 채우던 결함 — 기본 단위 `개` ↔ 검색 결과 `100g`"
status: done
roles_involved: [leader]
related_tasks:
  - task-014-recipe-media-and-ingredient-nutrition
  - task-015-ingredient-nutrition-sources
tags:
  - type/task
  - domain/recipes
  - domain/ai
  - domain/ui
aliases:
  - 재료 영양 안 채워짐
  - 단위 불일치
---
# task-016 · 재료 웹검색이 영양을 안 채웠다 (2026-09-15)

## 사용자 보고 (원문)

> 지금 레시피 등록시 재료를 웹검색했는데 영양소정보를 채워주기 않아

## 증거 — 서버는 멀쩡했다

`pm2 logs` 와 DB 가 서로 맞물려 그날 무슨 일이 있었는지 정확히 말해 준다.

| 시각(KST) | 일 |
|---|---|
| 12:32:29 | `claudeCli` WebSearch 29.3초 완료 → `NutritionCache` 에 **`양배추 100g 24kcal`**(지니어트) |
| 12:34:00 | `[api/nutrition/lookup] POST failed ClaudeCliTimeoutError 90000ms` (드레싱 추정) |
| 12:34:19 | WebSearch 18.0초 완료 → **`믹스너트 100g 617kcal`**(FatSecret) |

**세 요청이 90초 실패 뒤 1초 만에 다음으로 넘어갔다** — 사람이 돋보기를 누른 간격이 아니다.
`영양 전체 검색`(순차 실행)이 돌았다는 뜻이고, 재료 3줄은 09-14 에 저장된
`양배추 샐러드 feat 믹스너트`(양배추·저당 참깨 드레싱·믹스너트)와 일치한다.

즉 **서버는 두 건을 찾아서 캐시에 넣기까지 했는데 화면에는 아무것도 안 들어갔다.**

## 재현 — 실제 컴포넌트를 띄워서

`~/.node-local/themeal-harness-bug/`(task-015 하네스를 복제, esbuild+Tailwind → iframe)에
`RecipeFormSheet` 를 실제로 마운트하고 `fetch` 만 그날 서버가 준 값으로 목업했다.

기본 상태(단위를 안 건드림)로 재료 3줄 + 전체 검색:

```
notes  : "'100g' 기준 값이라 '개' 수량에 곱할 수 없어요 — 단위를 'g' 기준으로…"  ← 양배추
         "영양정보를 못 찾았어요 …"                                              ← 드레싱
         "'100g' 기준 값이라 '개' 수량에 곱할 수 없어요 …"                        ← 믹스너트
toasts : "3개 중 2개를 채웠어요 · 못 찾음 1개"      ← 🔴 아무것도 안 채웠는데
```

**사용자가 본 화면을 그대로 재현했다.**

## 근본 원인 — 결함 2개가 겹쳐 있었다

### ① 새 재료 줄의 기본 단위가 `개` 였다 (기능이 기본 상태에서 성립하지 않았다)

`emptyIngredient()` 가 `DEFAULT_UNIT`(=`개`)로 줄을 시작하는데, 영양 웹검색은 **거의 전부
질량·부피 기준**으로 돌아온다(`NutritionCache` 10건 전부 `g` — 100g·120g·270g·330g…).
`convertPerUnit` 은 계열을 안 넘으므로(그게 옳다 — `양배추 1개`가 몇 g 인지 우리는 모른다)
**찾아온 값을 통째로 버린다.**

→ 사용자는 30~90초를 기다린 끝에 빈 화면을 본다. **단위를 손대지 않는 한 절대 성공하지 않는다.**

### ② 요약 토스트가 거짓말을 했다

`useNutritionFill` 은 **응답을 받은 것만으로** `counts.found += 1` 했다. 화면은 `mismatchIds`
ref 로 줄 상태만 `unitMismatch` 로 덮었을 뿐 세는 쪽은 그대로였다.
개별 돋보기에는 거짓 토스트 차단(`suppressToast`)이 있었지만 **전체 검색 요약에는 없었다.**

줄마다 "단위를 바꾸세요"가 붙은 화면 위로 "2개를 채웠어요"가 뜬다 — 사용자는 어느 쪽이
사실인지 알 수 없다. 이쪽이 더 나쁜 결함이다: ①은 안 되는 것이고 ②는 **거짓말**이다.

## 고친 것

| 파일 | 내용 |
|---|---|
| `src/lib/recipes/taxonomy.ts` | `DEFAULT_INGREDIENT_UNIT = 'g'` 신설 (근거·경위 주석 포함) |
| `src/components/recipes/ingredientNutrition.ts` | `emptyIngredient()` 가 그 상수를 쓴다 |
| `src/components/common/nutritionActions.ts` | `FillCounts.mismatch` 추가 · 요약에 `단위 안 맞음 N개` |
| `src/components/common/useNutritionFill.ts` | `onFound` 반환값(`'mismatch'`)으로 센다 |
| `src/components/recipes/RecipeFormSheet.tsx` | `applyFound` 결과를 훅에 **돌려준다**(버리지 않는다) |
| 테스트 | `recipes/__tests__/ingredientNutrition.test.ts` +1 · `common/__tests__/nutritionActions.test.ts` 신설(4) · `calendar/__tests__/orderItems.test.ts` 리터럴 3곳 |

### 🔴 `DEFAULT_UNIT` 을 바꾸지 않은 이유

그쪽은 냉장고·장보기의 기본값이자 **서버가 단위 없는 옛 데이터를 읽을 때의 폴백**이다
(`inventory/dto.ts:293` · `inventory/items.ts:117` · `shopping.ts:470,502`).
바꾸면 **이미 저장된 행의 뜻이 조용히 달라진다** — 그래서 재료 줄 전용 상수를 따로 뒀다.

## 검증

- 하네스 실측(360·412): 기본 상태 전체 검색 → **2/3 채움 + `3개 중 2개를 채웠어요 · 못 찾음 1개`**(정확)
- 일부러 `개` 를 고른 경우 → `2개 중 1개를 채웠어요 · **단위 안 맞음 1개**` + 줄에 안내 (거짓말 없음)
- 개별 돋보기 → 출처 `웹검색 · 지니어트(geniet.co.kr)` · 합계 `총량 48 kcal`(200g × 0.24) 일치
- `tsc` 0 · `npm test` **764/764**(신규 8) · `eslint` 0 error(경고 38 = 변경 전과 동일)
- `npm run build` 성공 → `pm2 reload themeal` → `/api/health` **200**

## 사용자 판단 — 둘 다 닫혔다 (2026-09-15)

### ✅ 데모는 고치지 않는다

> "데모화면은 수정하지 않아도 돼"

데모(`themeal-demo.html:1751`)는 새 재료 줄을 `u:'개'` 로 만들지만, 그 기본값은 **돋보기가
없던 시절**(그 자리는 보유/부족 배지였다) 것이라 이번 기능의 제약을 반영하지 못한다.
**구현이 `g` 로 가고 데모는 그대로 둔다** — 설계 세션 대기열에서 뺐고 [[ACTIVE]] 확정 결정에
옮겼다.

### ✅ 단위 변경 시 수량은 **사용자 몫**

> "단위변경의 경우 모든 단위에 대하여 변경시 수량을 맞춰줄 수 없기 때문에 이건 사용자가
> 해야 하는 것이라고 생각해"

→ [[unit-change-quantity-is-users]] 로 승격. **코드는 이미 그렇게 동작하고 있었고**
(`withUnit` 은 영양만 비운다) 바꾼 것은 **문구**다 — 수량 환산을 안 하기로 한 이상
**고칠 곳을 빠짐없이 말해 주는 것**이 화면의 책임이기 때문이다.

| 자리 | 전 | 후 |
|---|---|---|
| 단위 변경 토스트 | `…영양을 지웠어요 — 돋보기로 다시 찾으세요` | `…영양을 지웠어요 — **수량도 새 단위에 맞게 고치고** 돋보기로 다시 찾으세요` |
| `unitMismatch` 줄 안내 | `…단위를 'g' 기준으로 바꾼 뒤 다시 찾으세요` | `…**단위와 수량을** 'g' 기준으로 고친 뒤 다시 찾으세요` |

**360px `line-clamp-2`(36px)에 잘리지 않고 들어간다**(실측). 잘리면 하필 잘려 나가는 부분이
"수량도 고치세요"라서 여기가 문구 길이의 상한이다. 재검증: tsc 0 · **764/764** · eslint 0 error
· build → `pm2 reload` → health 200.

## 남긴 것

1. `rowFromDto` 의 `dto.unit ?? DEFAULT_UNIT` 폴백은 **저장된 옛 행**용이라 손대지 않았다.
2. 하네스 `~/.node-local/themeal-harness-bug/` 를 QA 용으로 남겨 뒀다(`p=fillAllDefaultUnit`
   ·`p=fillAllCountUnit`·`p=defaultUnit`·`p=one`).
3. **커밋하지 않았다** — 사용자가 요청할 때 한다(운영에는 빌드로 이미 반영됨).

## 교훈

- **"서버가 찾았다"와 "화면이 채웠다"는 다른 사건이다.** 로그·DB 만 보면 성공으로 읽힌다.
  두 경계 사이에서 값이 버려지는 경로가 있었고, 그걸 본 것은 **실제 컴포넌트를 띄운 뒤**다.
- task-014·015 는 `HTTP 실호출 0건`·컴포넌트 테스트 0건으로 끝났다(reviewer 도 PASS 를 줬다).
  **순수 모듈 테스트 764개가 전부 통과하는 동안 기능은 기본 상태에서 한 번도 성공하지 못했다** —
  배선(기본값·카운트)은 순수 함수 테스트가 못 잡는 층이다.
- 상태를 **두 곳에서** 세면 갈라진다(훅의 `counts` vs 화면의 `mismatchIds`). 한쪽만 고치면
  다른 쪽이 조용히 거짓말한다.
