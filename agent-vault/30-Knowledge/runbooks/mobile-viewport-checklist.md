---
tags:
  - type/runbook
  - domain/ui
aliases:
  - 모바일 뷰포트 체크리스트
  - S25+ 검증
created: 2026-09-10
updated: 2026-09-12
---
# 모바일 뷰포트 체크리스트 (갤럭시 S25+)

[[task-001-design-and-demo]]에서 사용자가 두 번 지적해 발견한 결함들. 화면을 새로 만들 때마다 확인한다.

## 기준값
- CSS 뷰포트 **412×892** (물리 1080×2340, DPR ≈2.62, 19.5:9). `412×915`는 크롬 devtools의 **Galaxy S20 Ultra 프리셋**이지 S25+가 아니다.
- 크롬 주소창이 보이는 상태의 실제 표시영역 ≈ **412×780**. 첫 화면 판단은 이 높이로 한다.

## ⚠️ 가장 크게 물린 함정 — 페이지가 뷰포트보다 넓어져 통째로 잘림

**증상**: 앱/브라우저에서 화면 오른쪽이 20~30px 잘리고 스크롤도 안 된다(아바타·우측 링크·하단 탭이 잘림). 특정 화면이 아니라 **전 화면이 같은 양만큼** 잘린다.

**원인**: `grid-template-columns:1fr`은 `minmax(auto,1fr)`이라 **열이 min-content 아래로 줄지 못한다.** 어딘가에 min-content가 큰 요소(여기서는 긴 `<option>`을 가진 `<select>` — flex item의 기본 `min-width:auto` 때문에 축소 거부)가 있으면 그 값이 페이지 전체의 최소 폭이 되고, 뷰포트가 그보다 좁으면 `overflow:hidden`이 **스크롤 없이 그냥 잘라버린다.**

**처방**:
- 최상위 그리드는 `minmax(0,1fr)`. 화면을 채우는 모든 `1fr` 그리드도 마찬가지(`repeat(n,minmax(0,1fr))`).
- 줄어들어야 하는 flex item에는 `min-width:0`(특히 `<select>`, `flex:1`인 제목).
- 프레임 폭은 **인라인 style로 박지 말 것** — 미디어쿼리에서 못 덮는다. 클래스로 두고 모바일에서 `max-width:100%`로 푼다.
- `<select>` 옵션 텍스트를 짧게 — min-content 자체를 낮춘다.

**검증**: 360 / 390 / 412 세 폭에서 `el.getBoundingClientRect().right > document.documentElement.clientWidth`인 요소가 0인지 전수 확인.

> **`min-w-0`·`overflow-hidden` 은 부모에 걸지만, 그것만으로 자식이 눌리지는 않는다.** `place-items-center` 그리드의 자식은 min-content 로 부푼다 — **자식 자신에게 `max-w-full`** 이 있어야 폭 제한이 걸린다. 2026-09-12 Phase 2: 썸네일 대체 색면의 제목 `<span>` 이 부모에 `min-w-0 overflow-hidden` 이 다 있는데도 **360px 프레임 밖 1,101px** 까지 늘어났다(띄어쓰기 없는 200자 제목). 처방은 세 개가 다 필요하다 — `max-w-full`(폭 상한) + `overflow-wrap:anywhere`(공백 없는 문자열도 끊기) + `-webkit-line-clamp`(줄 수 제한). 텍스트가 **사용자 입력**이면(제목·이름·메모·SNS 캡션) 셋 다 없는 곳을 의심한다.
>
> **전수 검사 스크립트는 가로 스크롤 레일을 제외해야 한다.** 필터 칩 줄·홈 레일은 `overflow-x:auto` 안에서 **의도적으로** 넘친다. 조상 체인을 따라 올라가 `overflowX` 가 `auto|scroll` 인 조상이 있으면 건너뛴다 — 안 그러면 오탐에 묻혀 진짜 이탈을 못 본다(2026-09-12 첫 스캔에서 칩 3개가 오탐). 페이지 차원 판정은 `document.documentElement.scrollWidth === clientWidth` 하나로 충분하다.
> ```js
> const W = document.documentElement.clientWidth
> const over = [...document.querySelectorAll('*')].filter(el => {
>   const r = el.getBoundingClientRect()
>   if (!r.width && !r.height) return false
>   for (let p = el.parentElement; p; p = p.parentElement) {
>     const ox = getComputedStyle(p).overflowX
>     if (ox === 'auto' || ox === 'scroll') return false      // 의도된 레일
>   }
>   return r.right > W + 0.5 || r.left < -0.5
> })
> ```

> **폭은 412 하나로 가정하지 말 것.** 갤럭시 S25+ 크롬은 412px이지만 **Claude 앱 WebView는 ≈390px**이라, 412에서만 테스트하면 이 결함이 안 잡힌다(2026-09-10 실기기 스크린샷으로 발견, 390px에서 재현 성공).

## 터치 타겟 — 44px 은 "행 높이"가 아니라 "눌리는 요소의 높이"다

**행이 56px 이어도 그 안의 버튼이 37px 이면 37px 이다.** 2026-09-12 Phase 4 실측: 냉장고 재고 행은
`min-h-[56px]` 인데 정작 누르는 버튼은 글자 높이(37px)만큼만 잡혀서, 행 위아래 여백을 눌러도
아무 일이 안 생겼다. `self-stretch` 하나로 해결된다 — 눈으로는 **절대 안 보이는** 결함이라
반드시 재야 한다.

글자 링크(예: `사용·폐기 이력`, 16px)는 줄 간격을 벌리는 대신 **`::before` 로 히트영역만** 넓힌다:
`relative … before:absolute before:-inset-[14px] before:content-['']`. 레이아웃을 건드리지 않는다.

검사 스크립트는 `::before` 확장을 **계산에 넣어야** 한다 — 안 그러면 이미 처리된 것까지 결함으로
잡혀 진짜 미달이 묻힌다:
```js
const b = getComputedStyle(el, '::before')
let effH = el.getBoundingClientRect().height
if (b.position === 'absolute' && b.content !== 'none') {
  effH += Math.abs(parseFloat(b.top)||0) + Math.abs(parseFloat(b.bottom)||0)
}
```

> **알려진 미달(신규 아님)**: 앱바 아바타 32px(Phase 0), 공용 `ChipRow`·`Segmented` 30~40px
> (Phase 2 REV-003 LOW-1). 전 화면 공통이라 한 곳만 고치면 되지만 시각 리듬이 바뀌므로
> 설계 세션 판단이 필요하다 → [[OPS-QUEUE]].

## 반드시 확인할 4가지
1. **`100vh` 금지, `100dvh` 사용** — `100vh`는 주소창이 접힌 높이라 실제 표시영역보다 크다. 전체 높이 컨테이너에 `min-height:100vh`가 남아 있으면 페이지 자체가 세로로 스크롤되고 **하단 탭이 화면 밖으로 밀린다**.
2. **가로 스크롤 레일은 화면 끝까지 흘린다** — 칩·썸네일 캐러셀이 콘텐츠 좌우 패딩(16px) 안쪽에서 잘리면 "화면 비율이 안 맞아 잘린 것"으로 보인다. `margin-inline:-16px` + `padding-inline:16px`로 블리드하고, **넘치는 방향에만** 페이드를 건다(안 넘치면 페이드도 없어야 한다 — 넘치지 않는 줄에 페이드가 있으면 그것대로 잘린 것처럼 보인다).
3. **큰 카드의 종횡비 — 미디어가 아니라 `카드 전체`를 접히는 선과 비교한다.** 미디어 높이만 보고 판단하면 틀린다. 실측 대상은 *미디어 + 제목 + 메타*의 하단이 폰 상단 기준 780px 안에 들어오는가다.
   - 2026-09-11 현재: 레시피 미디어는 전 화면 **4:5 통일**(`--media-ar`). 412폭에서 피드 카드 전체 558px, 첫 카드 메타 하단 720px → **여유 61px**, 둘째 카드가 736px부터 살짝 보인다(인스타 피드와 같은 모양). 통과.
   - 예전에 "412에서 4:5는 잘린다"고 적어 두었으나 **직접 재보니 들어온다** — 그때는 미디어 높이(475px)만 보고 카드 전체를 재지 않았다. 비율을 바꿀 때는 항상 다시 잰다.
   - 카드 **전체 높이가 고정된** 컴포넌트(스와이프 덱)는 미디어를 늘리면 본문이 조용히 잘린다(`overflow:hidden`). `body.scrollHeight - body.clientHeight`가 0인지 확인할 것.
   - **비율을 키우면 그 아래가 접히는 선 밖으로 밀린다 — 뒤따르는 섹션 위치도 같이 잰다.** 상세화면 영상을 16:9(201px)→4:5(448px)로 키웠더니 재료 섹션이 861px 로 내려가 첫 화면에 레시피 내용이 하나도 안 보였고, 사용자가 "내용이 안 나온다"고 했다(2026-09-11). 화면의 **본문이 무엇인지** 정하고 그것을 접히는 선 안에 넣는다 — 순서를 바꾸는 것이 비율을 되돌리는 것보다 낫다(재료·조리순서를 영양·평가 앞으로 → 첫 재료 행 687px).
   - 측정은 `el.getBoundingClientRect().top - 폰컨테이너.top` 으로 **폰 기준 좌표**를 쓴다. 뷰포트 기준으로 재면 목업 프레임의 오프셋이 섞인다.
4. **페이지 레벨 스크롤 0** — 스크롤은 `.content` 한 곳에서만. `document.documentElement.scrollHeight === window.innerHeight`인지 확인.

## 실측 방법
로컬 확인 시 `python3 -m http.server`는 **charset을 안 보내 한글이 깨지고 글자 폭이 왜곡된다** — 폭·넘침을 재려면 `text/html; charset=utf-8`을 보내는 서버로 띄운다. 그러지 않으면 넘침 수치가 부풀려진다(1차 측정 222px → 실제 136px).

> **데모 HTML 은 아티팩트 조각이라 `<meta charset>` 이 아예 없다.** 게시할 때 런타임이 head 를 씌워 주므로 게시본은 멀쩡하지만, 로컬 서버로 열면 UTF-8 바이트가 windows-1252 로 디코딩돼 **한글이 전부 mojibake 가 된다.**
>
> 폭이 왜곡되는 것으로 끝나지 않는다 — **JS 문자열 비교까지 틀린 답을 낸다.** 2026-09-11 에 `stockOf('대파')` 가 `닭가슴살` 을 반환했다(깨진 바이트끼리 부분일치). 재료 총액이 5,100원이어야 하는데 3,900원으로 나왔고, 하마터면 멀쩡한 코드를 "버그"로 고칠 뻔했다.
>
> **처방**: 검증용으로 게시 환경과 같은 껍데기를 씌운 사본을 만들어 띄운다.
> ```bash
> { printf '%s' '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{color-scheme:light}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>'
>   cat docs/demo/themeal-demo.html; printf '%s' '</body></html>'; } > /tmp/serve/demo.html
> ```
> 페이지 제목이 `TheMeal 데모`로 제대로 보이는지부터 확인하고 측정을 시작한다. 깨져 보이면 **그 측정치는 전부 버린다.**
