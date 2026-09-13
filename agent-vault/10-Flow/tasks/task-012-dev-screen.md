---
task_id: task-012
title: "Phase 7-A 공유 카드 — 화면측 구현 기록 (developer/screen)"
role: developer
scope: screen
status: done
tags:
  - type/note
  - domain/share
aliases:
  - 공유 화면
  - S5 구현
created: 2026-09-13
updated: 2026-09-13
---

# Phase 7-A 공유 카드(S5) — 화면측

> 작업지시서: [[task-012-phase7-share-app]] · 화면 가이드: [[task-012-design-guide]] ·
> 서버 인계: [[task-012-dev-server]] · 데모 S5 586~596행
>
> 서버(`src/lib/share/**`·`src/app/api/**`·`src/types/api.ts`)는 **읽기만** 했다.

## 만든 것

| 파일 | 구분 | 내용 |
|------|------|------|
| `src/app/(app)/recipes/[id]/share/page.tsx` | 신규 | `params` 풀어 `<ShareScreen id>` |
| `src/components/share/shareCardView.ts` | 신규 | 순수 함수 — `widthUnits` `titleLayout` `ingredientLine` `metaCells` `defaultCaption` `fileNameOf` `cardAriaLabel` |
| `src/components/share/ShareCard.tsx` | 신규 | **1080×1350 고정** 표현 전용(고정 hex·모서리 0·스크림 2장) |
| `src/components/share/sharePng.ts` | 신규 | 썸네일 data URL · `decode()` 대기 · `toCanvas(pixelRatio:1, skipFonts:true)` · 1080×1350 보정 · JPEG/PNG 분기 |
| `src/components/share/shareTargets.ts` | 신규 | `detectShareMode` · 앱/웹/다운로드 3갈래 · `AbortError` 처리 · 캡션 클립보드 |
| `src/components/share/shareActions.ts` | 신규 | `POST /api/recipes/:id/share-card` · 영상 HEAD 용량 · 진행률 다운로드 |
| `src/components/share/VideoSharePane.tsx` | 신규 | 영상 미리보기·용량·저장(스트리밍)/공유(진행률+취소) |
| `src/components/share/ShareScreen.tsx` | 신규 | S5 본체 |
| `src/components/share/__tests__/shareCardView.test.ts` | 신규 | 18 케이스 |
| `src/components/recipes/RecipeDetailScreen.tsx` | **수정 2곳** | 558행 `PhasePlaceholder` → `공유` 버튼 + 안 쓰게 된 import 제거 |

## 실제로 재서 확인한 것 (추론 아님)

측정 하네스: **실제 컴포넌트를 esbuild 로 묶어 헤드리스 크롬에 띄우고**, Tailwind v4 를
`@tailwindcss/postcss` 로 다시 컴파일한 진짜 CSS 를 물렸다. 서버만 mock 이다.
(운영 `.next`·pm2 는 손대지 않았다 — 지시대로 빌드하지 않았다.)

### 3폭 레이아웃 — 360 / 390 / 412

| 폭 | 문서 가로 넘침 | 이탈 요소 | 44px 미만 | 미리보기 | 배율 | CTA 하단(셸 기준) |
|----|--------------|---------|----------|---------|------|-----------------|
| 360 | **0** | 0 | 0 | 313×391 | 0.2898 | **623px** |
| 390 | **0** | 0 | 0 | 328×410 | 0.3037 | **642px** |
| 412 | **0** | 0 | 0 | 328×410 | 0.3037 | **642px** |

- 탭바 73px · `<main>` 707px 로 실측됐고 **CTA 가 스크롤 없이 보인다**(707 > 642).
  가이드 §3-2 의 계산값 635px 과 7px 차이 — 앱바 `mb-2.5`(2026-09-13 Leader 수정분)가
  가이드 산식에 없던 값이다. 접히는 선 780px 기준으로는 138px 여유.
- ⚠️ **360 의 미리보기가 313px 인 것은 하네스 아티팩트**다. 데스크톱 크롬은 세로
  스크롤바가 15px 을 먹어 `.content` 가 328→313 이 된다. 안드로이드는 오버레이
  스크롤바(0px)라 실기기에서는 세 폭 모두 328px 이다(390·412 가 이미 328 인 것이 근거).
- 44px 미만은 **영상 세그먼트 2칸(36px)** 뿐이고, 이건 기존 공용 `Segmented`(`h-9`)다 —
  가이드 §12-2 가 "이번 범위 밖"으로 지정한 그 항목이다(`components/common/**` 수정 금지).

### 실제로 만들어 본 이미지

| 케이스 | 형식 | 크기 | 치수 | 파일명 |
|-------|------|------|------|-------|
| 썸네일 있음(흰 사진) | JPEG q0.92 | **74,563 B** | 1080×1350 | `themeal-돼지고기김치찌개-20260913.jpg` |
| 썸네일 있음(재료 20개) | JPEG q0.92 | **92,353 B** | 1080×1350 | 동일 |
| 색면(썸네일 없음) | PNG | **1,182,184 B** | 1080×1350 | `themeal-…-20260913.png` |
| 색면 + 200자 제목 | PNG | **1,250,880 B** | 1080×1350 | 슬러그 40자 |

- **치수는 네 경우 모두 정확히 1080×1350** — `pixelRatio: 1` 이 먹었다.
- 상한 8MB(`SHARE_IMAGE_MAX_BYTES`) 대비 최대 **15%** 다.
- ⚠️ **Leader 판단 ④ 의 "색면 카드는 PNG 가 오히려 작다"는 실측과 다르다**: 색면 PNG 가
  1.13MB 로 사진 JPEG(74KB)보다 **16배 크다**. 그라데이션이 무손실에 불리하다(디더 노이즈).
  글자 가장자리 선명도 때문에 PNG 를 유지했지만, 숫자는 판단의 전제와 반대다 → Leader 확인.
  (흰 사진은 JPEG 가 유난히 잘 눌리므로 **실사진은 74KB 보다 크다** — 가이드 기대값 ~300KB 는
  실사진 기준으로 여전히 유효할 것으로 본다. 실사진으로는 아직 못 재 봤다.)

### 눈으로 본 것 (스크린샷·저장본 직접 확인)

- **완전히 흰 사진 위 흰 글씨** — 브랜드·제목·메타·재료 전부 읽힌다. 스크림 설계대로.
- **색면 카드** — `gradientOf(id)` 갈색 계열, 글자 대비 충분.
- **200자 띄어쓰기 없는 제목** — 68px 3줄에서 멈추고 **카드 밖으로 새지 않는다**.
  다만 3번째 줄이 프레임 끝까지 차고 **말줄임(…)이 보이지 않는다**(클램프는 동작). 정보
  손실 표시가 없다는 점만 남는다.
- **재료 20개** — `… 참기름 1작은술 외 11개` 로 정확히 3줄에서 끝난다(4줄 아님).
- **재료 0개** — 재료 줄 자체가 없고 글 블록이 그만큼 내려앉는다.

### 다크모드 — 저장본이 **바이트까지 같다**

`--force-dark-mode` 로 `prefers-color-scheme: dark` 를 실제로 켠 상태(`prefersDark: true`,
앱 셸 배경이 `rgb(29,35,32)` 로 바뀐 것으로 확인)에서 같은 카드를 저장했다.

```
light  sha256 72ad176e6762fe15…  1,182,184 B
dark   sha256 72ad176e6762fe15…  1,182,184 B   → identical: true
```

카드 배경/글자색도 두 모드에서 `rgb(26,26,26)` / `rgb(255,255,255)` 로 동일하다.
(가이드 §13 마지막 항목 — 토큰을 쓰지 않았다는 것의 실측 증명)

### 공유 3갈래 — **가짜 `navigator.share` 를 끼우고 실제로 눌러서** 확인

| 시나리오 | 결과 | 토스트 | 버튼 |
|---------|------|-------|------|
| 성공 | `share({files,text,title})` 호출 | **없음** | 활성 유지 |
| **취소(`AbortError`)** | share 호출 후 아무 일 없음 | **없음 ✓** | **활성 유지 ✓** |
| `NotAllowedError` | — | `다시 눌러 주세요` | 활성 유지 |
| 그 외 예외 | **다운로드 폴백 실행** | `공유 시트를 열지 못해 이미지를 저장했습니다` | 활성 유지 |
| `canShare({files})` false | **`공유하기` 버튼이 아예 없다** | — | `이미지 저장` 전폭 primary |
| `navigator.share` 없음(헤드리스 기본) | 동일 | — | 안내문 `이 브라우저는 파일 공유를 지원하지 않습니다 —…` |
| `이미지 저장` 탭 | `download:themeal-….jpg` | `이미지를 저장했어요` | — |

취소에 토스트가 뜨지 않는 것과, `없을 때`/`못할 때` 둘 다 같은 폴백으로 떨어지는 것을
각각 따로 확인했다(요구사항 ③).

### 검사 결과

```
tsc --noEmit                         → 0
eslint .                             → 0 error (warning 51 — 전부 기존 코드베이스와 같은
                                        `react-hooks/set-state-in-effect` 류, 내 파일 4건)
node --test <전체>                    → 591/591 pass (기존 573 + 신규 18)
```

## 함정 — 재발 가능한 것

### ① `--virtual-time-budget` 은 **진짜 비동기를 굶긴다**

`--dump-dom --virtual-time-budget=30000` 으로 재면 화면이 **영원히 `이미지 만드는 중…`**
이다. 가상 시간은 `setTimeout` 을 즉시 소진하지만 `FileReader`·`canvas.toBlob`·
`img.decode()` 같은 **실제 작업은 그동안 진행되지 않는다**. 처음엔 내 생성 코드가 멈춘 줄
알았다.

→ 페이지가 끝났을 때 **결과를 스스로 POST** 하게 하고 셸이 파일을 기다리는 방식으로 바꿨다
(가상 시간 플래그 없이). 실측 대기시간은 319~1803ms 였다.

### ② `--window-size` 가 `--dump-dom` 에 안 먹는다 — [[task-010-dev-screens]] 의 함정 재확인

셋 다 `innerWidth: 500` 이 나온다(2026-09-13 직접 재현). **정확한 폭의 iframe** 안에서
재면 해결된다(iframe 안 `innerWidth` = iframe 폭). 그 위에서 360/390/412 가 그대로 나왔다.

### ③ Tailwind 임의값 유틸리티는 **기존 빌드 CSS 에 없다**

`.next` 의 컴파일된 CSS 로 재면 `w-[min(100%,328px)]`·`aspect-[1080/1350]`·`h-[46px]` 이
전부 **없어서** 미리보기가 전폭으로 퍼진다(그러면 접히는 선 측정이 통째로 거짓이 된다).
`@tailwindcss/postcss` 로 소스에서 다시 컴파일해 물렸다.

### ④ `html-to-image` 복제본에 `position: static` 을 주면 카드가 무너진다

가이드 §6-2 는 `transform:none` 만 적었는데, 여기에 `position:'static'` 을 얹으면
**카드가 컨테이닝 블록이 아니게 되어** 안쪽 절대배치(사진·스크림·글 블록)가 전부
foreignObject 기준으로 빠져나간다. `position` 은 손대지 않고 `top/left` 만 0 으로 눌렀다.

### ⑤ 소스에 **리터럴 제어문자**를 넣으면 `grep` 이 파일을 바이너리로 본다

`fileNameOf` 의 제어문자 제거 정규식을 `/[<0x00>-<0x1f><0x7f>]/` 처럼 **실제 제어문자로**
쓰면 파일이 유효한 TS 인데도 `grep` 이 "binary file matches" 로 조용히 아무것도 출력하지
않는다(검색이 안 되는 파일이 된다). `\u0000` 형태의 **이스케이프 표기**로 고쳤다.

이 문서 자체도 같은 함정에 빠졌다 — 위 설명에 제어문자를 그대로 적었더니 `file` 이
`data` 로 판정했다. **마크다운이든 소스든 제어문자는 escape 로 적는다.**

### ⑥ 기본 캡션이 **캡션 상한을 넘길 수 있었다**

제목 상한(`TITLE_MAX=200`)과 캡션 상한(`SHARE_CAPTION_MAX=200`)이 같아서, 200자 제목이면
`오늘 저녁은 …` 기본값만으로 상한을 넘는다. 그대로 두면 **공유는 성공했는데 기록 저장만
400** 으로 조용히 실패한다(서버 `parseCaption`). 제목 쪽을 줄이도록 고쳤다 — 뒤를 자르면
해시태그가 사라진다. 길이는 서버와 같은 **코드포인트** 단위로 센다.

## 가이드와 다르게 한 것 (근거 포함)

1. **재료 구분자 폭 1.5 units** — 가이드 §2-7 은 2 units 라 적었지만 `widthUnits(' · ')` 로
   재면 1.5 다(`·` 는 U+00B7 반각). 규칙을 두 벌 두지 않으려고 실제 계산값을 썼다.
   차이는 재료 한둘이 더 들어가는 정도이고 CSS 3줄 클램프가 그대로 남아 있다.
2. **첫 재료는 예산을 넘겨도 넣는다** — 가이드에 없는 경계. 재료명이 아주 긴 한 건이면
   `외 12개` 한 줄만 남아 재료 정보가 0 이 된다. 테스트로 고정했다.
3. **기본 캡션 길이 클램프** — 위 함정 ⑥.
4. **iOS 다운로드 폴백은 타이머가 아니라 기능 감지** — 가이드 §6-6 은 "클릭 후 0.5초 안에
   아무 일 없으면 새 탭". 추측이라 **안드로이드에서 탭이 하나 더 열리는 오작동**이 된다.
   `'download' in HTMLAnchorElement.prototype` 로 판단한다.
5. **`objectURL` 해제는 1초 뒤** — 가이드는 `setTimeout 0`. 일부 브라우저가 클릭 직후 아직
   읽기 전이라 한 박자 더 뒀다.
6. **준비 중 안내문 한 줄 추가** — 가이드 §5 표의 1행은 `경과 N초` 만이다. `경과` 는 2초
   뒤에야 뜨므로 그 전 구간이 완전히 비어 있어, 버튼 아래 문구 자리를 비워 두지 않았다.
7. **탄단지 줄은 넣지 않았다** — Leader 판단 ②(데모가 kcal 하나뿐).

## Leader 확인 요청

1. **`@capacitor/share`·`Filesystem` 접근 경로.** 지시가 "`bridge.ts` 를 통해라 / `@capacitor/*`
   직접 import 금지"인데 `bridge.ts` 는 `Browser`·`App` 두 플러그인만 타입에 갖고 있고
   **`src/lib/**` 는 내 수정 범위가 아니다.** 그래서 `getBridge()` 로 전역을 받아 오되
   `shareTargets.ts` 안에서 **폭만 넓혀 읽는** 방식으로 했다(플러그인 import 0).
   `shareFiles()` 래퍼를 `bridge.ts` 에 올릴지는 Leader 판단이다.
2. **앱(네이티브) 공유 경로는 실행해 보지 못했다.** `Filesystem.writeFile(CACHE)` →
   `Share.share({files:[uri]})` 순서로 짰고, 어느 단계든 실패하면 **웹→다운로드로 조용히
   떨어진다.** 실기기 APK 확인이 필요하다(QA high risk).
3. **색면 PNG 1.13MB** — 위 실측. `assetPath` 디스크와 업로드 시간에 영향이 있다.
4. **200자 제목 카드에 말줄임이 보이지 않는다**(클램프는 정상). 표시를 넣으려면 카드
   레이아웃 변경이라 designer 판단이 필요하다.

## 확인하지 못한 것

- **실서버 왕복**(`POST /api/recipes/:id/share-card` 200/400/401/404) — 빌드·pm2 금지라
  새 라우트가 도는 서버가 없다. 화면은 mock 응답으로만 확인했다.
- **실사진 썸네일**로 만든 JPEG 크기(흰 사진 74KB 는 최소치에 가깝다).
- **네이티브 공유·앱 WebView 동작**, 실기기 터치.
- **영상 공유의 진행률·취소 실동작** — 하네스는 Content-Length 30MB 를 흉내낸 1KB 응답이라
  진행률 표시 자체는 그려지지만 실제 30MB 스트리밍은 못 재 봤다.
- **클립보드 복사 성공 경로** — 헤드리스는 권한이 막혀 항상 실패 분기로 떨어졌다
  (그 분기가 조용히 짧은 토스트로 줄어드는 것은 확인).
