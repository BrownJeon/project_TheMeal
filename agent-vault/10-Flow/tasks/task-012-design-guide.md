---
task_id: task-012
title: "S5 SNS 공유 카드 — 화면 구현 가이드 (Phase 7-A)"
role: designer
status: ready
tags:
  - type/guide
  - domain/share
aliases:
  - 공유 카드 가이드
  - S5 가이드
created: 2026-09-13
updated: 2026-09-13
---

# S5 SNS 공유 카드 — 구현 가이드

> 작업지시서: [[task-012-phase7-share-app]] · 기준 데모: `docs/demo/themeal-demo.html` **586~596행**
> (`#share`, `.share-card` CSS 는 325~331행) · 설계안 §7-1(6) · §11 S5 · §12
>
> **데모의 S5 는 JS 가 없다** — 정적 목업이다(1033행의 화면 제목 사전에만 등장하고, 버튼에
> 핸들러가 없다). 즉 데모가 확정해 준 것은 **레이아웃·문구·버튼 순서**뿐이고, 생성·공유·폴백
> 동작은 전부 이 가이드가 처음 정한다. 그래서 §6·§7 이 이 문서의 본론이다.

---

## 1. 화면 개요

| 항목 | 값 |
|------|-----|
| 화면 | S5 SNS 공유 카드 |
| 경로 | `/recipes/<id>/share` (스택 화면, 하단 탭 유지 → 레시피 탭 활성) |
| 진입 | 레시피 상세 하단 `공유` 버튼 (현재 `RecipeDetailScreen.tsx:558` 점선 상자) |
| 목적 | 레시피 한 건을 **인스타그램 세로 규격(1080×1350) 이미지 한 장**으로 만들어 밖으로 내보낸다 |
| 분기 | 앱(`@capacitor/share`) / 웹(`navigator.share({files})`) / **다운로드**(끝단 폴백) |
| 두 갈래 | `이미지 카드`(항상) · `원본 영상`(`hasVideo === true` 인 레시피만) |

**경로를 `/recipes/<id>/` 아래에 두는 이유**는 `fridge/history` 와 같다 — `TabBar` 가
`pathname.startsWith('/recipes/')` 로 활성 탭을 고르므로 공유 화면에서도 **레시피 탭이 켜진
채**로 남는다. 최상위 `/share` 로 빼면 탭이 꺼져 "앱 밖으로 나왔다"처럼 읽힌다.

> **시트가 아니라 화면인 이유**: 데모가 `data-kind="stack"` + 뒤로가기 앱바 + `SNS 공유`
> 제목으로 그려 놨다(587~588행). 시트(`AddToCalendarSheet` 방식)로 하면 세로 여유는
> 늘지만 데모 합의를 뒤집는다. 세로 문제는 §3-4 에서 **미리보기 폭을 재서** 해결했다.

---

## 2. 카드 레이아웃 — 1080×1350 에서 실제로 읽히는가

### 2-1. 좌표계를 하나로 고정한다

카드 DOM 은 **언제나 `width:1080px; height:1350px`** 이고, 그 안의 모든 치수는 **1080-space
절대 px** 이다. 화면에는 `transform: scale()` 로만 줄여 보여 준다(§3).

폭을 기기별로 재서 레이아웃하면(예: 360폰은 328px, 412폰은 380px 로 레이아웃 후 배율만
올려 저장) **같은 레시피가 기기마다 다른 줄바꿈·다른 글자 크기로 저장된다.** 공유 카드는
UI 가 아니라 **결과물**이므로, 누가 어디서 만들든 픽셀이 같아야 한다.

### 2-2. 글자 크기 — 데모 값 × 2.8421

데모 카드는 412px 프레임의 `.content`(`padding: 4px 16px 24px`, 72행) 안이라 **폭 380px**,
높이 `380 × 1350/1080 = 475px` 로 그려진다. 배율 `1080 ÷ 380 = 2.8421` 을 **데모의 모든
치수에 똑같이 곱한** 값이 아래 표다. 임의로 정한 숫자가 하나도 없다.

| 요소 | 데모(380px) | **1080-space** | 인스타 피드에서(×0.3815) | 비고 |
|------|------------|---------------|----------------------|------|
| 카드 | 380×475 | **1080×1350** | 412×515 | 4:5, `--media-ar` 와 같은 비율 |
| 안쪽 여백 | 22 | **62** | — | 상하좌우 |
| 브랜드 `THEMEAL` | 13 / 700 | **37** / 700 / `letter-spacing:.02em` | 14.1px | top 51, left 62, opacity .9 |
| 제목(기본) | 30 / 700 / lh 1.15 | **84** / 700 / lh 1.15 / **2줄** | 32.0px | |
| 제목(긴 것) | — | **68** / 3줄 | 25.9px | §2-4 |
| 메타 숫자 | 18 / 500 | **51** / 500 / `tabular-nums` | 19.5px | |
| 메타 단위·라벨 | 13 | **37** / 400 | 14.1px | |
| 메타 칸 간격 | 14 | **40** | — | |
| 탄단지 줄(조건부) | — | **32** / 500 | 12.2px | §2-6 — 데모에 없음, 합의 필요 |
| 재료 | 12.5 / lh 1.5 | **36** / lh 1.5 / **3줄** | 13.7px | |
| 제목↑여백 | 8 | **23** | | `margin-top` |
| 재료↑여백 | 10 | **28** | | `margin-top` |

**"인스타 피드에서" 열의 근거**: 1080 폭 세로 게시물은 412px 폰의 피드에서 폭 412px 로
표시된다 → 배율 `412/1080 = 0.3815`. 그 열의 최솟값이 **12.2px** 이고 모든 값이 11px 를
넘는다. 화면 본문 14px 을 그대로 카드에 쓰면 피드에서 **5.3px** 이 되어 좁쌀이 된다 —
그래서 카드 안의 어떤 글자도 **32px 미만으로 내리지 않는다**(피드에서 12.2px 이 하한).

**3열 격자 썸네일(폰에서 셀 폭 ≈136px, 배율 0.126)** 에서는 제목 84px 만 10.6px 로 겨우
읽히고 나머지는 안 읽힌다. 정상이다 — **격자에서 읽혀야 하는 것은 사진과 제목뿐**이고,
칼로리·재료는 눌러서 보는 정보다. 이 전제로 제목을 다른 어떤 요소보다 크게 잡았다.

### 2-3. 세로 배치 — 바닥에서 쌓아 올린다

데모의 `.share-card` 는 `justify-content:flex-end`(326행)다. 글은 **아래에 붙고 위는 전부
사진**이다. 바닥에서 올라오며 쌓으면:

```
1350 ─┬─ (위 54% = 사진, 손대지 않는다)
      │
  762 ├─ 제목 top            84×1.15×2 = 193
  395 ├─ 메타 줄             51×1.2   = 61   (margin-top 23)
  311 ├─ 탄단지 줄(조건부)    32×1.4   = 45   (margin-top 14)
  252 ├─ 재료 3줄            36×1.5   = 162  (margin-top 28)
   62 ├─ padding-bottom 62
    0 ─┴─
```

- 기본(제목 2줄 + 탄단지 줄 포함): 글 블록 **588px**, 제목 top **y=762**(위에서 56%)
- 탄단지 줄 없음: 529px, 제목 top **y=821**
- 제목 3줄(68px): 630px, 제목 top **y=720** ← **글이 가장 높이 올라오는 경우**

→ 어떤 경우에도 **카드 위쪽 절반 이상이 사진**으로 남는다. 스크림 설계(§2-5)의 기준점은
가장 나쁜 경우인 **y=720(바닥에서 46.7%)** 이다.

### 2-4. 제목이 길 때 — 재지 않고 정하는 두 단계

제목은 `TITLE_MAX = 200`(`src/lib/recipes/dto.ts:40`)까지 들어온다. 한글 한 글자의 폭은
1em 이므로 **한 줄에 들어가는 글자 수 = 956 ÷ 글자크기**(956 = 1080 − 62×2).

| 크기 | 줄당 한글 | 허용 줄 | 총 수용 |
|------|----------|--------|--------|
| 84px | 11.4자 | 2줄 | **≈22자** |
| 68px | 14.1자 | 3줄 | **≈42자** |

```
제목 길이(widthUnits 기준)  ≤ 22  → 84px · 2줄
                            ≤ 42  → 68px · 3줄
                            > 42  → 68px · 3줄 + 말줄임(…)
```

- **측정하지 않는다.** 글자 수로 분기하는 **순수 함수** `titleLayout(title)` 로 정한다 —
  `ResizeObserver` 로 재서 줄이는 방식은 미리보기와 저장본이 다른 순간을 만들고, 테스트가
  안 된다. 이 함수는 단위테스트 대상이다.
- `widthUnits(s)`: 한글·한자·가나 = 1, 그 외 = 0.5. 영문 제목이 한글 기준으로 잘리는 것을
  막는다.
- 말줄임은 **CSS `-webkit-line-clamp:3`** 로 건다. 더불어 [[mobile-viewport-checklist]]가
  못 박은 세 짝을 카드 안에서도 지킨다 — `max-w-full` + `[overflow-wrap:anywhere]` +
  `-webkit-line-clamp`. **띄어쓰기 없는 200자 제목**이 실제로 프레임을 뚫은 적이 있고
  (2026-09-12 Phase 2), 카드는 `overflow:hidden` 이라 **말없이 잘려 나간다**.

### 2-5. 썸네일이 없는 레시피 — 이쪽이 더 흔하다

직접입력·바코드 레시피에는 썸네일이 없다. URL 인제스트(Phase 3)로 만든 것만 `hasThumb` 이
참이다. 그래서 **색면이 기본이라고 보고 설계한다.**

```
썸네일 있음 : <img src={dataUrl} object-cover>  +  스크림
썸네일 없음 : background-image: gradientOf(id)  +  스크림   ← 같은 스크림, 같은 코드 경로
```

- 색은 **`gradientOf(id)`**(`src/components/recipes/RecipeMedia.tsx`)를 그대로 쓴다.
  그 함수의 주석이 규칙을 이미 적어 뒀다 — *"같은 레시피는 어느 화면에서나 같은 색이어야
  한다 — id 로 정한다(무작위 금지)"*. 공유 카드만 다른 색이면 목록 타일과 공유본이 다른
  요리처럼 보인다.
- ⚠️ **데모와 어긋나는 지점 ①**: 데모 `.share-card` 는 고정 그라데이션
  `linear-gradient(160deg,#B84A2B 0%,#E28A5C 55%,#F4D5C2 100%)` 다(326행). 데모는 레시피가
  한 건뿐인 정적 목업이라 고정한 것으로 본다. **`gradientOf(id)`(135deg 2스톱)를 따른다.**
- ⚠️ **데모의 실제 결함 ②**: 그 고정 그라데이션은 **아래쪽 끝이 `#F4D5C2`(아주 밝은 살구색)**
  다. 그 위에 흰 글씨를 올리면 명암비가 **1.40:1** 이다(상대휘도 0.700). 데모에서는 카드가
  380px 로 작고 글자 그림자가 있어 눈에 띄지 않지만, **1080px 로 키우면 그대로 드러난다.**
  → 스크림을 **썸네일 유무와 무관하게 항상** 깐다(아래).

### 2-6. 스크림 — 어떤 사진 위에서도 4.5:1

최악은 **완전히 흰 사진**이다. 흰 글씨가 4.5:1 을 넘으려면 배경 상대휘도 ≤ 0.1833 →
sRGB 채널 ≤ 0.470 → 흰 바탕 위 **검정 알파 ≥ 0.53** 이어야 한다.

```css
/* 아래 스크림 — 글이 놓이는 자리 */
background: linear-gradient(to top,
  rgba(0,0,0,.90)   0%,
  rgba(0,0,0,.82)  26%,
  rgba(0,0,0,.62)  47%,   /* ← 가장 높은 글자(y=720, 46.7%)가 여기 */
  rgba(0,0,0,.24)  58%,
  rgba(0,0,0,0)    70%);

/* 위 스크림 — 브랜드 워드마크용, 위에서 220px */
background: linear-gradient(to bottom, rgba(0,0,0,.55), rgba(0,0,0,0));
```

검산:
- 46.7% 지점 알파 ≈ **.62** → 흰 사진 합성 후 휘도 0.119 → **6.2 : 1** ✓
- 색면(`#E28A5C`) 위 같은 지점 → 휘도 0.046 → **11.0 : 1** ✓
- 제목에는 데모의 그림자를 배율대로 키워 덧댄다: `text-shadow: 0 6px 34px rgba(0,0,0,.45)`
  (데모 `0 2px 12px rgba(0,0,0,.25)`, 328행). **그림자는 명암비 계산에 넣지 않는다** —
  위 검산은 그림자 없이도 통과한다.
- 브랜드 `THEMEAL` 은 **로고타입**이라 WCAG 1.4.3 의 명암비 대상이 아니다. 위 스크림은
  가독이 아니라 **밝은 사진에서 사라지지 않게** 하는 최소 장치다.

### 2-7. 재료 3줄 — 넘칠 때 `외 N개`

설계안 §7-1(6) 의 "재료 3줄"은 **재료 3개**가 아니라 **재료 문단을 3줄로 제한**한다는 뜻이다
(데모 591행이 ` · ` 로 이어 붙인 한 문단이다).

```
"돼지고기 300g · 신김치 1/4포기 · 두부 1/2모 · 대파 1대 · 외 6개"
```

**줄 수를 재지 않고 글자 예산으로 자른다**(§2-4 와 같은 이유):

- 한 줄 수용 = 956 ÷ 36 = **26.5 units**, 3줄 = **79.7 units**
- `외 N개` 자리로 **5 units** 를 미리 뺀다 → **예산 74 units**
- `ingredients`(서버가 준 `order` 순)를 앞에서부터 `이름 + 수량단위` 로 붙이며 예산을 넘기
  직전까지 담는다. 구분자 ` · ` 는 2 units.
- 남은 것이 있으면 끝에 ` 외 N개` 를 붙인다. **말줄임(…)만 남기지 않는다** — `…` 는
  "글자가 잘렸다"로 읽히고, `외 6개` 는 "재료가 6개 더 있다"는 정보다.
- 실측 감각: `돼지고기 300g` = 6.5 units → **74 units 에 대략 11개**가 들어간다. 재료
  7~15개짜리 일반 레시피는 대부분 통째로 들어가고, 긴 것만 `외 N개` 가 붙는다.
- CSS `-webkit-line-clamp:3` 은 **그래도 남겨 둔다** — 영문·숫자 위주 재료명에서 units
  추정이 어긋날 때의 마지막 방어선이다(잘려도 카드가 깨지지는 않는다).
- `optional` 재료도 그대로 포함한다. 순서를 바꾸거나 골라내면 상세화면의 재료 목록과
  공유본이 달라 보인다.

### 2-8. 브랜드 — 앱 이름만, **도메인은 넣지 않는다**

데모는 좌상단에 `THEMEAL` 한 줄만 둔다(591행). 도메인을 넣지 **않는** 것이 맞다:

1. TheMeal 은 **초대코드 기반 개인용 앱**이다(`SIGNUP_INVITE_CODE`). SNS 에 호스트를
   광고하면 가입 못 하는 사람을 불러들이는 꼴이다.
2. `meal.미라클펭귄.com` 은 **퓨니코드 도메인**이라 앱·플랫폼마다 `meal.xn--lh0b87…` 로
   보이기도 한다. 이미지에 박아 두면 고칠 수 없다.
3. 공유의 목적은 유입이 아니라 **내 식단 기록을 밖에 남기는 것**이다(§7-1(6)).

→ **`THEMEAL` 워드마크 한 줄만.** 바꾸려면 사용자 합의가 먼저다.

### 2-9. 카드는 테마를 따르지 않는다

카드 안에서는 **디자인 토큰(`--ink`·`--surface`…)을 쓰지 않는다. 고정 hex 만 쓴다.**
`html-to-image` 는 계산된 스타일을 복제하므로, 토큰이 하나라도 섞이면 **다크모드 사용자와
라이트모드 사용자가 서로 다른 카드를 저장하게 된다.** `RecipeMedia` 의 `GRADIENTS` 가 토큰이
아니라 고정 hex 인 것과 같은 판단이다.

모서리도 **0** 이다. 둥근 모서리로 내보내면 PNG 의 네 귀퉁이가 투명이 되고, 인스타그램이
흰/검정 배경에 합성하면서 **모서리만 색이 튄다.** 둥근 모양은 **미리보기 바깥 래퍼**가
`rounded-[14px] overflow-hidden` 으로 만든다(다른 카드들과 같은 반경). 저장본은 네모다.

**글꼴**: 이 앱에는 웹폰트가 하나도 없다(`layout.tsx`·`globals.css` 확인 — 데모의
IBM Plex Sans KR·Sunflower 는 데모에만 있다). 카드 노드에 글꼴 스택을 **명시로 고정**한다:
`font-family: "Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif`.
→ 미결 항목 ①(§9) 참고.

---

## 3. 미리보기 — 실물 크기로 보여줄 수 없다

### 3-1. 원칙: 노드는 하나다

**미리보기와 저장본은 같은 DOM 노드**여야 한다. 화면용 축소본과 저장용 오프스크린본을
따로 그리면 둘이 반드시 어긋난다(줄바꿈 하나만 달라도 사용자는 "저장하니 달라졌다"고 본다).

```
┌ 래퍼: width:min(100%,328px); aspect-ratio:1080/1350;
│       position:relative; overflow:hidden; rounded-[14px]; margin-inline:auto
│ ┌ 카드 노드(data-share-card): position:absolute; top:0; left:0;
│ │   width:1080px; height:1350px;
│ │   transform-origin:0 0; transform:scale(var(--share-scale))
│ └
└
```

- `--share-scale = 래퍼 실측폭 ÷ 1080` — `ResizeObserver` 로 한 번 계산해 CSS 변수로 넣는다.
- 카드는 `position:absolute` 라 **레이아웃에 참여하지 않는다.** 래퍼의 `overflow:hidden` 이
  1080px 을 가두므로 페이지 폭은 영향받지 않는다.
- 저장할 때는 **같은 노드**를 `html-to-image` 에 넘기고, 복제본에만 `transform:none` 을
  덮어써서 원래 크기(1080×1350)로 래스터한다. 레이아웃 계산은 이미 1080-space 에서 끝나
  있으므로 **줄바꿈·클램프가 미리보기와 100% 같다.**

### 3-2. 미리보기 폭 328px — 접히는 선에서 역산한 값

412×780(주소창 표시) 기준으로 **위에서부터 빼 내려간다**:

```
780  브라우저 표시영역
-72  TabBar (min-h-56 + pt 6 + pb max(10, safe-area))
-52  앱바(sticky)
────
656  ← .content 가 쓸 수 있는 높이
 -8  위 여백
-48  세그먼트(h-9 36 + mb-3 12)      ※ 영상 없는 레시피는 이 줄이 없다
-28  `실제 크기 1080 × 1350` 한 줄(mt 8 + 20)
-81  캡션 필드(mt 12 + 라벨 17 + gap 6 + input 46)
-60  버튼 줄(mt 12 + h-12 48)
────
431  ← 미리보기에 남는 높이  →  최대 폭 431 × 1080/1350 = 345px
```

→ **`width: min(100%, 328px)`** 로 잡는다(여유 21px). 결과:

| 기기 폭 | `.content` 폭 | 미리보기 | 배율 | 버튼 하단 |
|--------|-------------|---------|------|----------|
| 412 | 380 | **328 × 410** | 0.304 | 635px ✓ |
| 390 | 358 | **328 × 410** | 0.304 | 635px ✓ |
| 360 | 328 | **328 × 410** | 0.304 | 635px ✓ |

세 폭에서 **미리보기가 똑같아진다** — 덤으로 얻은 성질이지만 중요하다. 카드가 기기마다
다른 크기로 보이면 사용자가 "왜 다르지"를 먼저 묻는다.

> ⚠️ **데모와 어긋나는 지점 ③ — 데모대로 폭 380px 을 쓰면 접히는 선을 넘는다.**
> 데모는 스택 화면에서 **탭바를 숨긴다**(`tabbar.style.display = kind==='tab' ? 'flex' : 'none'`,
> 1045행). 실제 앱의 `(app)/layout.tsx` 는 **모든 경로에 탭바를 그린다.** 그 72px 차이 때문에
> 데모 폭을 그대로 쓰면 `공유하기` 버튼이 접히는 선 **약 110px 아래**로 밀린다. 데모가 기준
> 이지만 데모 자신도 (탭바를 숨기고도) 726 > 700 으로 조금 넘고 있었다 — **재 보니 달랐다.**
> 데모의 배치·순서·문구는 그대로 두고 **미리보기 폭만** 줄여 맞췄다.

### 3-3. "실제 크기"를 어떻게 알리나

미리보기 바로 아래 **한 줄**:

```
실제 크기 1080 × 1350 · 인스타그램 세로 규격
```

- **배율(30%)은 적지 않는다.** 기기 폭이 달라지면 값이 달라져 거짓말이 되고, 사용자에게
  쓸모도 없다. 필요한 정보는 "저장되는 것은 이것보다 크다"와 "규격이 맞다" 두 가지뿐이다.
- 데모의 긴 안내문 *"인스타그램 세로 규격 1080×1350. 앱에서는 공유 시트, 웹에서는 브라우저
  공유 → 없으면 이미지 저장."* 중 **뒷문장은 버튼 아래로 옮긴다.** 그 문장은 카드가 아니라
  **버튼이 무엇을 하는지**에 대한 설명이라 버튼 옆에 있어야 하고, 위에서 한 줄을 줄여야
  §3-2 의 계산이 성립한다.
- 미리보기 안의 글자는 화면에서 10.9~25.5px 로 보인다. **여기에는 11px 하한이 적용되지
  않는다** — 이것은 UI 가 아니라 **이미지의 축소 그림**이고, 진짜 크기는 위 한 줄이 말한다.
  S5 의 나머지(세그먼트·라벨·버튼·안내문)는 전부 11px 하한을 지킨다.

### 3-4. 접근성

- 래퍼에 `role="img"` + `aria-label={`공유 카드 미리보기 — ${title}, ${calories}kcal`}`,
  내부는 `aria-hidden`. 1080px 짜리 장식 DOM 을 스크린리더가 읽어 내려가면 화면이 끝나지
  않는다.
- 미리보기는 **누를 수 없다**(탭 타겟 아님). 누르면 확대되는 것을 기대하게 되는데 그 기능은
  범위 밖이다.

---

## 4. UI 구조 (의사코드)

```
<main>                                  ← (app)/layout.tsx 의 유일한 스크롤 영역
  <header sticky h-52>                  ← 데모 588행과 같은 모양(상세화면 앱바 재사용 형태)
    ← 뒤로(h-11 w-11)   "SNS 공유"   (우측 비움)
  </header>

  <div class="px-4 pb-10">

    {loading && <LoadingBlock label="레시피를 불러오는 중…" />}
    {error   && <ErrorBlock message onRetry />}

    {recipe && <>

      {recipe.hasVideo && (                          ← §6-3: 영상 없으면 이 줄 자체가 없다
        <Segmented ariaLabel="공유 형식"
                   options={[이미지 카드, 원본 영상]}
                   value={kind} onChange={setKind} />
      )}

      {kind === 'IMAGE' ? (
        <>
          <div ref={wrapRef}                          ← §3-1 래퍼
               role="img" aria-label={…}
               class="mx-auto mt-3 w-[min(100%,328px)] aspect-[1080/1350]
                      relative overflow-hidden rounded-[14px] bg-[#1a1a1a]">
            <ShareCard ref={cardRef} data-share-card   ← 1080×1350 고정
                       recipe={recipe} thumbDataUrl={thumb}
                       style={{ transform: `scale(${scale})` }} />
          </div>
          <p class="mt-2 text-center text-[12.5px] text-ink3">
            실제 크기 1080 × 1350 · 인스타그램 세로 규격
          </p>
        </>
      ) : (
        <VideoPreviewCard recipe />                    ← §6-3
      )}

      <Field label="캡션" htmlFor="share-caption">
        <input id="share-caption" maxLength={200}
               class="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface
                      px-3.5 outline-none focus:border-accent"
               value={caption} onChange={…} />
      </Field>

      <BtnRow>                                        ← §5
        <Btn variant="ghost"   onClick={onSave}   disabled={!ready}>이미지 저장</Btn>
        {canNativeShare && (
          <Btn variant="primary" onClick={onShare} disabled={!ready}>
            {ready ? '공유하기' : '이미지 만드는 중…'}
          </Btn>
        )}
      </BtnRow>

      {elapsed >= 2 && !ready && (
        <p aria-hidden class="mt-2 text-center text-xs tabular-nums text-ink3">경과 {elapsed}초</p>
      )}
      {genError && (
        <Card flat class="mt-3">
          이미지를 만들지 못했습니다 · {genError}
          <Btn variant="ghost" onClick={retry} class="mt-3 w-full">다시 시도</Btn>
        </Card>
      )}
      <p class="mt-2 text-[12px] leading-relaxed text-ink3">{fallbackNote}</p>   ← §6-4
    </>}
  </div>
  <Toast message={message} />
</main>
```

`ShareCard` 내부(1080-space, 전부 고정 hex):

```
<div data-share-card style="width:1080px;height:1350px;position:relative;overflow:hidden;
                            background:#1a1a1a;color:#fff;font-family:'Noto Sans KR',…">
  {thumbDataUrl
    ? <img src={thumbDataUrl} style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">
    : <div style="position:absolute;inset:0;background-image:gradientOf(recipe.id)">}

  <div style="position:absolute;inset:0 0 auto;height:220px;
              background:linear-gradient(to bottom,rgba(0,0,0,.55),rgba(0,0,0,0))"></div>
  <div style="position:absolute;inset:0;
              background:linear-gradient(to top,rgba(0,0,0,.90) 0%,rgba(0,0,0,.82) 26%,
                         rgba(0,0,0,.62) 47%,rgba(0,0,0,.24) 58%,rgba(0,0,0,0) 70%)"></div>

  <div style="position:absolute;top:51px;left:62px;font-size:37px;font-weight:700;
              letter-spacing:.02em;opacity:.9">THEMEAL</div>

  <div style="position:absolute;inset:auto 62px 62px 62px">
    <h2 style="font-size:{84|68}px;font-weight:700;line-height:1.15;margin:0;
               max-width:100%;overflow-wrap:anywhere;
               display:-webkit-box;-webkit-box-orient:vertical;
               -webkit-line-clamp:{2|3};overflow:hidden;
               text-shadow:0 6px 34px rgba(0,0,0,.45)">{title}</h2>

    <div style="display:flex;gap:40px;margin-top:23px;font-size:37px;line-height:1.2">
      <span><b style="font-size:51px;font-weight:500;font-variant-numeric:tabular-nums">640</b> kcal</span>
      <span><b …>25</b>분</span>          ← cookTimeMin 이 null 이면 이 칸 자체를 뺀다
      <span><b …>2</b>인분</span>
    </div>

    {hasAllMacros &&                                   ← §2-6 · 미결 ②
      <div style="margin-top:14px;font-size:32px;font-weight:500;opacity:.92">
        탄 62 · 단 38 · 지 24 g
      </div>}

    <div style="margin-top:28px;font-size:36px;line-height:1.5;opacity:.9;
                max-width:100%;overflow-wrap:anywhere;
                display:-webkit-box;-webkit-box-orient:vertical;
                -webkit-line-clamp:3;overflow:hidden">{ingredientLine}</div>
  </div>
</div>
```

> **`—` 를 카드에 찍지 않는다.** 상세화면의 영양 4칸은 값이 없으면 `—` 를 쓰지만, 카드는
> SNS 에 나가는 이미지다. **값이 없는 칸은 통째로 뺀다**(칼로리 없음 → kcal 칸 없음).
> `640 kcal · — 분 · 2인분` 은 "데이터가 빠진 앱"으로 읽힌다.

---

## 5. 버튼 배치

설계안 §11 말미: *"나란한 실행 동작(공유 화면의 `이미지 저장`/`공유하기`)은 취소가 아니므로
확정→취소 규칙 해당 없음"*. 데모 594행이 그 배치를 확정해 준다.

```
[ 이미지 저장 (ghost) ]  [ 공유하기 (primary) ]     ← 50 : 50, BtnRow 그대로
```

- **왼쪽 ghost, 오른쪽 primary.** `BtnRow` 는 children 순서를 그대로 쓰므로 이 순서로 쓴다.
- `Btn` 기본 높이 `h-12`(48px) ≥ 44px ✓. `BtnRow` 가 `[&>*]:min-w-0 [&>*]:flex-1` 을 걸어
  두므로 360px 에서도 라벨이 프레임을 밀지 않는다.
- **둘 다 실행 동작이므로 `ConfirmButton`(2단 확인)을 쓰지 않는다.** 되돌릴 수 없는 삭제가
  아니다.
- **공유 불가 환경에서는 `공유하기` 를 지우고 `이미지 저장` 을 전폭 primary 로 승격**한다
  (§6-4). 죽은 버튼을 남기지 않는다.

### 상태 전이 (버튼 줄 하나만 본 것)

| 시점 | 이미지 저장 | 공유하기 | 아래 한 줄 |
|------|-----------|---------|-----------|
| 마운트~PNG 준비 전 | disabled | disabled · `이미지 만드는 중…` | 2초 넘으면 `경과 N초` |
| 준비 완료 · 공유 가능 | enabled ghost | enabled primary | `앱에서는 공유 시트로 바로 올릴 수 있습니다` |
| 준비 완료 · 공유 불가 | **enabled primary 전폭** | **없음** | `이 브라우저는 파일 공유를 지원하지 않습니다 — 이미지를 저장해 올려 주세요` |
| 생성 실패 | disabled | disabled | 오류 카드 + `다시 시도` |

전이는 **한 번만** 일어난다(PNG 준비 시점). 버튼이 깜빡이며 바뀌지 않게, `공유하기` 는
처음부터 자리를 차지한 채 비활성으로 있다가 그 시점에 **사라지거나 켜진다.**

---

## 6. 공유 실행 — 폴백이 끝까지 있어야 한다

### 6-1. PNG 는 **탭하기 전에** 만들어 둔다

`navigator.share()` 는 **사용자 제스처 안에서** 호출돼야 한다. 탭 → PNG 생성(수백 ms~수 초)
→ `share()` 순서로 하면 iOS Safari 등에서 제스처가 소진돼 `NotAllowedError` 로 거절된다.

→ **카드 데이터가 확정되는 즉시(썸네일 로드 완료 후) 백그라운드로 PNG 를 만들어 Blob 을
   상태에 들고 있는다.** 탭은 그 Blob 을 그대로 넘기므로 동기적이다.

재생성 조건은 **셋뿐**이다: ① 레시피 로드 완료 ② 썸네일 data URL 준비 ③ `다시 시도`.
**캡션 변경은 재생성 대상이 아니다** — 데모에서도 캡션 필드는 `.share-card` **바깥**이다
(592~593행). 캡션은 이미지에 들어가지 않고 공유 텍스트·`SharePost.caption` 으로만 간다.

### 6-2. 생성 순서와 함정

```
1. fetch(recipeThumbUrl(id), { credentials:'same-origin' })   ← hasThumb 일 때만
     → blob → FileReader → data URL
     ⚠ html-to-image 에게 네트워크를 맡기지 않는다. 썸네일은 쿠키 인증 라우트 뒤에 있고
       (files/recipes/[id]/thumb), 라이브러리의 내부 fetch 가 자격증명을 싣는지 보장이 없다.
       내가 먼저 받아 data URL 로 심으면 CORS·쿠키·캐시 문제가 전부 사라지고,
       **미리보기와 저장본이 같은 바이트**를 쓰게 된다.
2. <img>.decode() 를 기다린다.        ⚠ 디코드 전에 캡처하면 배경이 빈 채로 저장된다.
3. toBlob(cardNode, {
     pixelRatio: 1,                   ⚠ 기본값은 devicePixelRatio(S25+ = 2.625)다.
                                        그대로 두면 2835×3544 · 8MB 짜리가 나온다.
     width: 1080, height: 1350,
     style: { transform:'none', transformOrigin:'0 0', margin:'0' },
     skipFonts: true,                 ⚠ 이 앱엔 웹폰트가 없다. 켜 두면 스타일시트를
                                        긁으러 가서 느려지고 실패 지점만 늘어난다.
     backgroundColor: '#1a1a1a',
   })
4. 결과 크기를 확인하고, 1080×1350 이 아니면 그 크기의 캔버스에 다시 그려 맞춘다.
```

### 6-3. 영상 공유

- **버튼이 아니라 세그먼트의 한 칸**이다(데모 590행 `원본 영상`).
- **`hasVideo === false` 인 레시피에서는 세그먼트 줄 자체를 렌더하지 않는다.**
  - *비활성이 아니라 숨김인 이유*: ① 직접입력·바코드 레시피가 다수라 대부분의 화면에서
    영원히 회색인 칸이 남는다. ② `Segmented` 는 `role="radiogroup"` 이다 — 고를 수 없는
    선택지를 라디오로 내놓는 것은 잘못된 의미다. ③ 칸이 하나뿐인 세그먼트는 선택지처럼
    보이지만 아무 일도 안 하는 **거짓 컨트롤**이다.
  - 영상이 있는 레시피(URL 인제스트)에 들어가면 그때 두 칸이 보이므로 기능 발견성은 남는다.
- 새 파이프라인을 만들지 않는다(Leader 판단 ③). **`recipeVideoUrl(id)`(소유자 검사 + Range)
  를 그대로 쓴다.**
- 미리보기 자리에는 `<video src={recipeVideoUrl(id)} controls playsInline preload="metadata"
  class="aspect-[var(--media-ar)] w-full rounded-[14px] bg-black object-contain">` —
  상세화면과 **같은 마크업**이다(`RecipeDetailScreen.tsx` 영상 블록). 그 아래 한 줄로
  `원본 영상을 그대로 내보냅니다 · 약 31MB` (`Content-Length` 를 HEAD 로 받아 표시).
- 공유 실행:
  - **다운로드**: `<a href={recipeVideoUrl(id)} download>` — **Blob 을 메모리에 올리지
    않는다.** `MAX_VIDEO_MB=300` 이고 실측 한 건이 30MB 다. 브라우저가 스트리밍으로 받는다.
  - **`navigator.share({files})`**: `File` 객체가 필요하므로 이때만 `fetch` → `blob` 한다.
    `Content-Length` 로 진행률을 보여 주고(`12.4 / 31.0 MB`), `Content-Length` 가 없으면
    `GeneratingBlock`(`components/recommend/GeneratingBlock.tsx`, 읽기 전용 재사용)의
    **경과 초 + 취소**로 떨어진다. `AbortController` 로 실제로 끊을 수 있어야 한다.
  - **80MB 를 넘으면 `navigator.share` 를 시도하지 않고** 바로 다운로드로 안내한다
    (`영상이 커서(148MB) 공유 시트로 보내면 실패할 수 있습니다 — 저장 후 올려 주세요`).
    모바일 WebView 에서 큰 Blob 을 만들면 탭이 조용히 죽는다.
- `SharePost.kind = 'VIDEO'`, 서버는 **이미 있는 `videoPath` 를 참조/복사**한다. 화면은
  파일을 업로드하지 않는다.

### 6-4. 세 갈래 감지 — 없을 때와 못할 때는 다르다

```
shareMode(file) :
  ① window.Capacitor?.isNativePlatform?.() === true
     && window.Capacitor?.Plugins?.Share                    → 'native'
  ② typeof navigator.share !== 'function'                   → 'download'   (공유 기능 자체가 없음)
  ③ navigator.canShare?.({ files: [file] }) !== true        → 'download'   (공유는 되는데 파일이 안 됨)
  ④ 그 외                                                    → 'web'
```

- **②와 ③은 다른 사건이다.**
  - ②는 **공유 API 가 아예 없다** — 데스크톱 Firefox, 구형 WebView. 마운트 직후에 알 수 있다.
  - ③은 **공유는 되는데 이 파일 타입을 못 보낸다** — 데스크톱 Chrome(파일 공유 미지원),
    일부 안드로이드에서 `image/png` 는 되고 `video/mp4` 는 안 되는 경우. **반드시 실제
    `File` 객체로, 공유 형식(이미지/영상)이 바뀔 때마다 다시 묻는다.** 타입에 따라 답이
    달라지므로 마운트 시점의 한 번으로 갈음할 수 없다.
  - 두 경우의 안내 문구는 같아도 된다(§5 표). **사용자가 알아야 하는 것은 "왜 안 되는지"가
    아니라 "그럼 어떻게 올리는지"** 다.
- **①의 `@capacitor/share` 는 절대 정적 import 하지 않는다.** Phase 7-B 가 JDK 17 대기로
  막혀 있어 패키지가 아직 없고, 있더라도 웹 번들에 네이티브 모듈을 끌어들이면 안 된다
  (`GoogleLoginButton.tsx` 의 `★` 주석이 확정해 둔 규칙). `window.Capacitor` 전역만
  feature-detect 하고, 실제 호출은 **네이티브 분기 안의 동적 `import()`** 로 한다. 플러그인이
  없으면 조용히 ②~④로 떨어진다.
- **SSR 안전**: `navigator` 는 서버에 없다. 초기 렌더는 **`공유하기` 를 비활성으로 그린 상태**
  이고(§5 표 1행), 판정은 `useEffect` + PNG 준비 이후에만 반영한다. 없던 버튼이 나타나는 것은
  괜찮지만 **있던 버튼이 사라지는 것은 나쁘다** — 그래서 처음부터 자리를 잡아 둔다.

### 6-5. 취소는 실패가 아니다

```
try {
  await navigator.share({ files:[file], text: caption, title: recipe.title })
} catch (e) {
  if (e?.name === 'AbortError') return            // ← 아무것도 하지 않는다
  if (e?.name === 'NotAllowedError') { toast('다시 눌러 주세요'); return }
  await downloadFallback(file)                     // 그 외는 다운로드로 구제
  toast('공유 시트를 열지 못해 이미지를 저장했습니다')
}
```

- **`AbortError` 에 토스트를 띄우지 않는다.** 사용자가 공유 시트에서 뒤로 나온 것뿐이다.
  오류 문구가 뜨면 "내가 뭘 잘못했나"가 되고, 다음부터 공유 버튼을 안 누른다.
- **버튼은 그대로 활성으로 남는다** — 취소 후 바로 다시 누르거나 `이미지 저장` 으로 갈 수
  있어야 한다. 이때 Blob 은 이미 손에 있으므로 재생성도 없다.
- 안드로이드 Chrome 은 진짜 실패도 `AbortError` 로 돌려주는 사례가 알려져 있다. 그래도
  **조용히 넘기는 쪽**이 맞다 — 버튼이 살아 있으므로 사용자는 다시 시도할 수 있고,
  없는 오류를 만들어 보여 주는 것보다 낫다.

### 6-6. 다운로드 폴백

```
const url = URL.createObjectURL(blob)
a.href = url; a.download = `themeal-${slug(title)}-${yyyymmdd}.png`; a.click()
URL.revokeObjectURL(url)           // click 직후 말고 setTimeout 0 이후
```

- 파일명: `themeal-돼지고기김치찌개-20260913.png`. 제목은 공백·`/`·제어문자를 제거하고
  **40자로 자른다**(200자 제목이 그대로 파일명이 되면 안드로이드 다운로드가 실패한다).
- **캡션은 파일에 딸려 가지 못한다** → 다운로드 성공 시 `navigator.clipboard.writeText(caption)`
  을 시도하고 토스트를 `이미지를 저장했어요 · 캡션을 복사했습니다` 로 바꾼다. 클립보드가
  막혀 있으면 조용히 `이미지를 저장했어요` 로 줄인다(이것도 실패로 다루지 않는다).
- iOS Safari 는 `download` 를 무시하는 경우가 있다 → 클릭 후 0.5초 안에 아무 일도 없으면
  새 탭으로 `window.open(url)`. 현재 대상은 안드로이드지만 한 줄이라 넣어 둔다.

### 6-7. 데스크톱 브라우저로 열었을 때

- 앱 셸이 그대로 뜨고, `(app)/layout.tsx` 가 높이를 `100dvh` 로 잡으므로 폭만 넓어진다.
  미리보기는 `min(100%, 328px)` 이라 **데스크톱에서도 328px** 로 고정된다 — 모니터 폭만큼
  카드가 커지면 "실제 크기"라는 착각을 준다.
- `navigator.share` 판정은 대체로 ②/③ → **`이미지 저장` 전폭 primary 하나**, 아래 한 줄은
  `이 브라우저는 파일 공유를 지원하지 않습니다 — 이미지를 저장해 올려 주세요`.
- 캡션 입력·복사는 그대로 동작한다. **데스크톱에서 만들어 저장 → 폰으로 올리는 흐름**이
  실제로 쓰인다.

---

## 7. API 호출 계획

| 엔드포인트 | 메서드 | 파라미터 | 화면이 쓰는 필드 | 에러 처리 |
|-----------|-------|---------|---------------|----------|
| `/api/recipes/:id` | GET | — | `title` `calories` `carbG` `proteinG` `fatG` `servings` `cookTimeMin` `hasThumb` `hasVideo` `ingredients[{name,amount,unit,order}]` | `ErrorBlock` + `다시 시도`. 404 → `레시피를 찾을 수 없습니다` 후 뒤로 |
| `/api/files/recipes/:id/thumb` | GET | — | 바이트 → data URL | 실패해도 **화면은 계속 간다** — 색면(`gradientOf(id)`)으로 떨어지고 토스트도 띄우지 않는다. 색면은 정상 표현이다 |
| `/api/files/recipes/:id/video` | GET / HEAD | `Range` | HEAD `Content-Length` → 용량 표시 / GET → `File` 또는 `<a download>` | HEAD 실패 시 용량 줄을 생략(공유는 그대로 가능) |
| **`POST /api/share`** | POST | **IMAGE**: multipart `file`(png) + `recipeId` + `caption` / **VIDEO**: JSON `{recipeId, kind:'VIDEO', caption}` | `SharePost` 1행 | **공유가 끝난 뒤 백그라운드로 호출**. 실패해도 공유를 되돌리지 않고 조용한 토스트 `공유 기록을 남기지 못했습니다` 만 |

> ⚠️ **서버 사양은 내가 정하지 않는다.** 위 `POST /api/share` 는 **화면이 필요로 하는 모양**을
> 적은 것이다(설계안 §10 에는 `POST /api/recipes/:id/share-card` 로 적혀 있어 경로가 다르다).
> 경로·필드 확정은 Leader → developer(서버) 몫이다 → 미결 ③(§9).

### 호출 순서 — 공유가 먼저, 기록이 나중

```
탭 → (Blob 은 이미 있다) → navigator.share / Capacitor.Share / download
   → 성공하면 → POST /api/share  (await 하지 않는다)
```

**기록을 먼저 올리면 안 된다.** ① 업로드 왕복(2~4MB)이 사용자 제스처를 소진해
`navigator.share` 가 거절된다. ② 사용자가 공유 시트에서 취소했는데 "내보냈다"는 기록이 남는다.

`SharePost` 는 **기록이지 캐시가 아니다**(Leader 판단 ④) — 같은 레시피를 두 번 공유하면
두 행이 남는 것이 정상이다. 화면은 중복을 막지 않는다.

---

## 8. 상태 관리

전부 `useState` 다. SWR·전역 스토어를 쓰지 않는다(화면 하나가 자기 것만 들고 있다).

| 상태 | 타입 | 비고 |
|------|------|------|
| `recipe` | `RecipeDetailDto \| null` | `fetchRecipe(id)` 1회 |
| `loading` `error` | `boolean` `string\|null` | 기존 화면과 같은 3상태 |
| `kind` | `'IMAGE' \| 'VIDEO'` | `hasVideo` 가 false 면 항상 `'IMAGE'`, 세그먼트 없음 |
| `thumb` | `string \| null` | data URL. 실패 = `null` = 색면 |
| `scale` | `number` | `ResizeObserver` → `래퍼폭 / 1080` |
| `png` | `{ blob: Blob; file: File } \| null` | 준비 완료 신호 겸용 |
| `genError` | `string \| null` | 생성 실패 |
| `elapsed` | `number` | 생성 중 경과 초(`Date.now()` 차이로 재계산 — `setInterval` 카운트업은 탭이 백그라운드로 가면 밀린다, `GeneratingBlock` 과 같은 처리) |
| `caption` | `string` | 기본값 §8-1 |
| `canNativeShare` | `boolean` | `png` 준비 후 `shareMode()` 결과 |
| `busy` | `boolean` | 공유/저장 진행 중 이중 탭 방지 |

**경합 처리**: `kind` 를 바꾸면 진행 중이던 fetch/생성을 `AbortController` 로 끊고, 도착한
응답은 요청 시점의 `kind`·`recipeId` 와 대조한 뒤에만 반영한다(`SpendingDetailSheet` 가 쓰는
"id 에 묶어서 들고 표시 직전에 대조" 관용구와 같다).

### 8-1. 캡션 기본값

```
`오늘 ${SLOT_LABEL[slotByHour()]}은 ${title} 🍲 #집밥 #themeal`
```

데모 593행 `오늘 저녁은 김치찌개 🍲 #집밥 #themeal` 을 일반화했다. `slotByHour()` 는
`src/components/calendar/mealFlow.ts` 에 이미 있고 KST 기준이다(기기 시간대로 재면 기록과
어긋난다는 Phase 1 의 판단을 그대로 따른다). 네 끼니 라벨(아침·점심·저녁·간식)이 모두
받침으로 끝나 조사는 항상 `은` 이다.

- `maxLength={200}` (제목과 같은 상한). 카운터는 두지 않는다.
- **사용자가 지우면 빈 채로 둔다** — 다시 기본값으로 되돌리지 않는다. 지운 것은 의도다.

---

## 9. 데모·설계안과 어긋난 지점 · 미결 항목

### 어긋난 지점 (판단 근거 포함)

| # | 무엇 | 데모/설계안 | 이 가이드 | 근거 |
|---|------|-----------|----------|------|
| ① | 색면 그라데이션 | 데모: 고정 `160deg #B84A2B→#E28A5C→#F4D5C2` | **`gradientOf(id)`** | 데모는 레시피 1건짜리 정적 목업. `RecipeMedia` 가 "같은 레시피는 어느 화면에서나 같은 색" 을 이미 규칙으로 박아 뒀다 |
| ② | 흰 글씨 명암비 | 데모 카드는 밝은 끝(`#F4D5C2`) 위에 흰 글씨 = **1.40:1** | **스크림 항상** | 접근성 4.5:1. 데모가 기준이지만 데모가 380px 라 안 보였을 뿐이다 |
| ③ | 미리보기 폭 | 데모: `.content` 전폭(380px) | **`min(100%,328px)`** | 실제 앱은 스택 화면에도 탭바가 있다(데모는 숨긴다, 1045행). 380px 이면 CTA 가 접히는 선 밖 |
| ④ | 안내문 위치 | 데모: 카드 아래 한 덩어리 | **카드 아래 규격 한 줄 / 버튼 아래 폴백 설명** | 폴백 설명은 버튼의 설명이고, 위 한 줄을 줄여야 ③의 계산이 성립 |
| ⑤ | 카드 모서리 | 데모: `border-radius:18px` | **저장본 0 · 미리보기 래퍼만 둥글게** | 투명 귀퉁이가 SNS 배경에 합성되며 튄다 |
| ⑥ | 영상 세그먼트 | 데모: 항상 2칸 | **`hasVideo` 일 때만 렌더** | 1칸짜리 라디오그룹은 거짓 컨트롤 |
| ⑦ | 메타 구성 | 설계안 §7-1(6) "칼로리·**영양 요약**" vs 데모 `kcal·분·인분` | **데모 3칸 + 탄단지 1줄(조건부)** | 아래 미결 ② |

### 미결 — Leader 판단 필요

**① 글꼴.** 이 앱에는 웹폰트가 하나도 없다(`layout.tsx` 에 폰트 import 없음, `globals.css`
에 `font-family` 선언 없음 — 데모의 IBM Plex Sans KR·Sunflower 는 데모 전용이다). 카드가
기기 기본 한글 폰트로 그려지므로 **같은 레시피도 기기마다 다른 글꼴로 저장된다.**
- (A) 받아들이고 폰트 스택만 고정 — 의존성 0, `skipFonts:true` 로 생성도 빠르다. **권장.**
- (B) 카드용 서브셋 웹폰트를 자체 호스팅하고 `fontEmbedCSS` 로 심는다 — 결과물은 일정해지나
  에셋·생성 시간·실패 지점이 늘고, **앱 전체 글꼴 정책**을 건드리는 별개 결정이 된다.

**② 탄단지 한 줄.** 설계안 §7-1(6) 은 "칼로리·**영양 요약**" 이라 하고 데모는 칼로리만
보여 준다. 가이드는 **세 값이 모두 있을 때만** 32px 한 줄(`탄 62 · 단 38 · 지 24 g`)을
넣도록 썼고, 빼도 레이아웃은 무너지지 않는다(글 블록 588→529px). 탄단지 3색
(`#C97B1E/#2F6FAB/#C2405A`)은 **쓰지 않는다** — 어두운 스크림 위에서 명암비가 안 나온다.
**사용자·Leader 합의가 필요한 유일한 "데모에 없는 추가"다.**

**③ `POST /api/share` 경로.** 설계안 §10 은 `POST /api/recipes/:id/share-card`, task-012
범위표는 `POST /api/share` 다. 화면은 어느 쪽이든 되지만 **하나로 정해져야** 한다.
IMAGE 는 multipart(PNG 2~4MB), VIDEO 는 JSON(서버가 기존 `videoPath` 참조)이라 **같은
엔드포인트가 두 몸통을 받는 모양**이 되는데, 이게 괜찮은지도 서버 쪽 판단이다.

**④ PNG 냐 JPEG 냐.** 설계안은 PNG 다. 사진 배경 1080×1350 PNG 는 **2~4MB**, 같은 것을
JPEG q0.92 로 하면 **~300KB** 다. SNS 는 어차피 재인코딩한다. 파일 크기는 `navigator.share`
성공률·`users/<id>/share/` 디스크·업로드 시간에 직접 영향을 준다. 바꾸면 `assetPath` 확장자와
다운로드 파일명도 같이 바뀐다. **색면(사진 없음) 카드는 PNG 가 오히려 작다** — 두 경로를
나눠도 된다.

**⑤ 파일 경계.** task-012 분담표에 `src/app/(app)/recipes/[id]/share/page.tsx`(신규 라우트
파일)가 없다. developer(화면) 담당으로 보는 것이 자연스럽지만 명시가 필요하다.

---

## 10. 생성/수정 파일

| 파일 | 구분 | 내용 |
|------|------|------|
| `src/app/(app)/recipes/[id]/share/page.tsx` | 신규 | `params` 풀어 `<ShareScreen id>` 렌더(5줄). `recipes/[id]/page.tsx` 와 같은 모양 |
| `src/components/share/ShareScreen.tsx` | 신규 | S5 본체 — 로드·상태·버튼·폴백 안내 |
| `src/components/share/ShareCard.tsx` | 신규 | **1080×1350 표현 전용**. props 만 받고 부작용 없음 |
| `src/components/share/shareCardView.ts` | 신규 | **순수 함수** — `widthUnits` `titleLayout` `ingredientLine` `defaultCaption` `metaCells` `fileNameOf` |
| `src/components/share/sharePng.ts` | 신규 | 썸네일 data URL · `decode()` 대기 · `toBlob` 호출 · 1080×1350 보정 |
| `src/components/share/shareTargets.ts` | 신규 | `shareMode()` 판정 · native 동적 import · web share · download 폴백 · `AbortError` 처리 |
| `src/components/share/shareActions.ts` | 신규 | `POST /api/share`(`components/common/api.ts` 경유) |
| `src/components/share/VideoSharePane.tsx` | 신규 | 영상 미리보기 + 용량 + 다운로드/공유 |
| `src/components/share/__tests__/shareCardView.test.ts` | 신규 | 아래 §11 |
| `src/components/recipes/RecipeDetailScreen.tsx` | **수정 1곳** | 558행 `PhasePlaceholder` → `공유` 버튼(`Link`/`router.push`) |
| `package.json` | Leader | `html-to-image` 추가 |

**읽기 전용으로 재사용**(수정 금지): `components/common/{ui,Sheet,api,format,Segmented,Toast}`,
`components/recipes/RecipeMedia.tsx`(`gradientOf`), `components/recommend/GeneratingBlock.tsx`,
`components/calendar/mealFlow.ts`(`slotByHour`), `types/api.ts`(`recipeThumbUrl`·`recipeVideoUrl`).

### 상세화면 공유 버튼 (558행)

데모 582행은 `장보기 목록 / 달력에 추가 / 공유` 3칸 한 줄이다. 현재 구현은 `장보기` 와
`달력에 추가` 가 각각 전폭이므로 **`공유` 도 같은 형태로 세 번째 줄**에 둔다.

```
<div className="mt-3">
  <Btn variant="ghost" onClick={() => router.push(`/recipes/${recipe.id}/share`)} className="w-full">
    공유
  </Btn>
</div>
```

앱바 우측(데모 561행의 `⇪`)에는 **넣지 않는다** — 지금 앱바는 `← / 제목 / ☆` 3칸이고
아이콘을 하나 더 넣으면 360px 에서 제목 폭이 줄어든다(Phase 2 에서 긴 제목이 실제로 문제가
됐던 자리다). 하단 액션 하나로 충분하다.

---

## 11. 구현 순서

1. **순수 함수부터**(`shareCardView.ts` + 테스트). 화면 없이 끝난다.
   - `widthUnits('돼지고기 300g') === 6.5`
   - `titleLayout` 경계: 22자 → 84/2줄, 23자 → 68/3줄, 43자 → clamp
   - `ingredientLine`: 재료 3개 전부 들어감 / 20개 → `… 외 N개`, 74 units 이하
   - `defaultCaption(title, hour)` 네 끼니
   - `fileNameOf`: 200자 제목 → 40자 이하, 공백·`/` 제거
2. **`ShareCard.tsx`** — 1080px 고정 DOM. 개발 중에는 `scale` 을 상수 0.3037 로 박아 눈으로
   본다. 썸네일 있음/없음, 제목 2줄/3줄/clamp, 재료 짧음/넘침 네 경우를 **직접 눈으로 확인**.
3. **`ShareScreen.tsx` 뼈대** — 로드·세그먼트·래퍼·`ResizeObserver`·캡션·버튼(동작 없음).
   여기서 **360/390/412 세 폭 접히는 선 측정**(§12).
4. **`sharePng.ts`** — 썸네일 data URL → `decode()` → `toBlob`. 저장된 PNG 를 열어
   **1080×1350 인지 파일로 확인**하고, 미리보기 스크린샷과 겹쳐 본다.
5. **`shareTargets.ts`** — download 먼저(가장 확실한 폴백), 그 다음 web share, 마지막에
   native 스텁. **폴백이 먼저 동작해야 위 갈래가 실패해도 화면이 막다른 길이 아니다.**
6. **`shareActions.ts`** + 상세화면 버튼 연결.
7. 영상 갈래(`VideoSharePane`).

---

## 12. 주의사항 — 하지 말 것

1. **`100vh` 금지.** `globals.css` 가 이미 `100dvh` 다. 새로 만드는 어떤 컨테이너에도
   `min-h-screen`·`h-screen`(= `100vh`)을 쓰지 않는다.
2. **44px 은 "행 높이"가 아니라 "눌리는 요소의 높이"다.** `Btn`(48px)·`Segmented`(36px —
   기존 공용 미달, 이번 범위 밖)·캡션 input(46px)·앱바 뒤로(44px)를 **실제로 재서** 확인한다.
   `self-stretch` 없는 버튼이 글자 높이(37px)만 잡히는 사고가 Phase 4 에 있었다.
3. **`place-items-center` 자식은 min-content 로 부푼다.** 카드 안 제목·재료는 `max-w-full`
   + `[overflow-wrap:anywhere]` + `-webkit-line-clamp` **셋 다** 있어야 한다. 하나만 빠져도
   띄어쓰기 없는 200자 제목이 카드를 뚫는다(2026-09-12 실측 1,101px).
4. **입력칸 폭은 재서 잡는다.** 캡션 input 에 `w-full min-w-0`. flex/grid 안의 input 은
   기본 `min-width:auto` 라 축소를 거부하고, 그것 하나가 **페이지 전체를 뷰포트보다 넓게**
   만들어 오른쪽이 잘린다([[mobile-viewport-checklist]]의 가장 큰 함정).
5. **이미지 생성 중 화면이 멈춘 것처럼 보이면 안 된다.** 버튼 라벨 `이미지 만드는 중…` →
   2초 초과 시 `경과 N초`(`aria-hidden`, `tabular-nums`) → 실패 시 `다시 시도`.
   **막다른 길을 만들지 않는다**(`IngestProgress` 의 규칙 ③과 같다).
6. **`pixelRatio: 1` 을 반드시 넘긴다.** 기본값은 `devicePixelRatio` 라 S25+ 에서
   2835×3544 · 8MB 가 나온다.
7. **`hidden` 속성으로 감추지 않는다.** `globals.css` 에 `[hidden]{display:none!important}`
   가 **없다**(확인함). 조건부 렌더로만 켜고 끈다.
8. ⚠️ **뷰포트 전수 검사 스크립트가 이 화면에서 오탐한다.** 카드 노드는 **일부러 1080px**
   이고 래퍼는 `overflow:hidden`(검사 스크립트는 `overflow-x: auto|scroll` 조상만 건너뛴다)
   이라 **이탈 요소로 잡힌다.** `[data-share-card]` 와 그 자손을 제외하도록 스크립트를
   고쳐 재고, **페이지 차원 판정(`documentElement.scrollWidth === clientWidth`)은 그대로
   0 이어야 한다** — 그쪽이 진짜 판정이다. QA 에 반드시 전달할 것.
9. **접히는 선 재측정 필수.** §3-2 는 계산값이다. 실제로는 폰 컨테이너 기준 좌표
   (`el.getBoundingClientRect().top - 폰.top`)로 **`공유하기` 버튼 하단이 780px 안**인지
   360/390/412 세 폭에서 잰다. 넘으면 미리보기 폭을 **312px 로 내린다**(높이 390 → 총 615).
10. **카드 안에서 토큰 금지.** `text-ink`·`bg-surface` 등을 쓰면 다크모드 사용자의 저장본이
    달라진다. 고정 hex 만.
11. **빈 상태**: 레시피 로드 실패 → `ErrorBlock` + 재시도. 썸네일 실패 → **오류가 아니다**,
    색면으로 간다. 영상 HEAD 실패 → 용량 줄만 생략. **재료 0개**(직접입력에서 가능) →
    재료 줄 자체를 빼고 글 블록이 그만큼 내려앉게 둔다(빈 줄을 남기지 않는다).
12. **앱/웹 분기는 이 화면에서 딱 한 곳**(`shareTargets.ts` 의 `shareMode`)이다. 다른 파일에
    `Capacitor` 를 흩뿌리지 않는다(§12 의 "세 곳만 분기" 원칙).

---

## 13. 완료 확인 (QA 에 넘길 항목)

- [ ] 360 / 390 / 412 에서 `documentElement.scrollWidth === clientWidth` (이탈 0)
- [ ] 세 폭에서 `공유하기` 버튼 하단이 폰 상단 기준 **780px 이내**
- [ ] 눌리는 요소 전부 44px 이상(`::before` 확장 포함해 계산)
- [ ] 저장된 PNG 가 **정확히 1080×1350**
- [ ] 미리보기 스크린샷과 저장본의 **줄바꿈 위치가 같다**(제목·재료)
- [ ] 썸네일 있는 레시피 / 없는 레시피(색면) 둘 다
- [ ] 제목 22자 / 23자 / 200자(띄어쓰기 없음) 세 경우 — 카드 밖으로 새지 않는다
- [ ] 재료 3개 / 20개 — `외 N개` 가 붙고 4줄이 되지 않는다
- [ ] 공유 시트를 **취소**했을 때 오류 문구가 뜨지 않고 버튼이 살아 있다
- [ ] 데스크톱 Chrome — `이미지 저장` 전폭 + 안내 문구
- [ ] 영상 없는 레시피 — **세그먼트 줄이 없다**
- [ ] 영상 있는 레시피 — 다운로드가 Blob 없이 스트리밍으로 받아진다
- [ ] `SharePost` 행이 남고, 두 번 공유하면 **두 행**
- [ ] 레시피 삭제 시 `users/<id>/share/` 파일까지 정리
- [ ] 다크모드에서 저장한 카드와 라이트모드에서 저장한 카드가 **같다**
