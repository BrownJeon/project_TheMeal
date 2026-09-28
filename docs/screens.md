# TheMeal 화면 설계 (screens.md)

> designer 가 관리하는 화면 설계 정본이다(파일 경계: designer). 2026-09-28 생성 — `design-spec.md` 는 이 파일을 "Phase 0에서 생성"으로 계획했지만 만들어지지 않은 채 역할 파일들이 참조하고 있었다.
> - **화면 목록·핵심 요소의 원문**: [`design-spec.md` §11 화면 구성](design-spec.md) (S0~S13). 이 문서는 그 목록을 실제 라우트에 대응시키고, 작업별 구현 가이드를 쌓는다.
> - **기준 데모**: [`demo/themeal-demo.html`](demo/themeal-demo.html) — 참조용 기준선. 새 화면·구조 변경은 [데모 검토 게이트](../../docs/demo-review-gate.md)로 `docs/demo/<task-id>-<slug>-v<N>.html` 버전별 데모를 만들어 사용자 승인을 받는다.
> - **토큰**: `src/app/globals.css` (`@theme`). 데모에는 값을 복사해 고정한다.

## 1. 공통 규칙

`design-spec.md` §11 끝의 규칙을 따른다 — 버튼 순서(확정 → 취소), 입력 단위 접미 표기, 세로 미디어 비율 `--media-ar:4/5`, `[hidden]{display:none!important}`, 모바일 412×892 기준(첫 화면 ≈780px 안에 핵심 정보·주요 CTA), `100dvh`, 터치 44px↑(행 56px), 본문 14px, safe-area, 화면당 세로 스크롤 1곳, 데스크톱(≥900px) 중앙 폭 제한.

## 2. 화면 ↔ 라우트

하단 탭 5개(`src/components/shell/TabBar.tsx`): 홈 `/home` · 레시피 `/recipes` · 냉장고 `/fridge` · 달력 `/calendar` · 분석 `/analysis`. 프로필은 상단 아바타(`AppBar.tsx` → `/profile`).

| # | 화면 | 라우트 / 위치 |
|---|---|---|
| S0 | 로그인 | `/login` (초대: `/invite`) |
| S1 | 홈(오늘) | `/home` |
| S2 | 레시피 목록 | `/recipes` |
| S3 | 레시피 등록 시트 | `/recipes` 안 시트 |
| S4 | 레시피 상세 | `/recipes/[id]` |
| S5 | SNS 공유 카드 | `/recipes/[id]/share` |
| S6 | 냉장고 | `/fridge` |
| S6b | 재료 등록 시트 | `/fridge` 안 시트 |
| S6c | 사용/폐기 이력 | `/fridge/history` |
| S6d | 사용·폐기·되돌리기 시트 | `/fridge`·`/fridge/history` 안 시트 |
| S7 | 장보기 | `/fridge/shopping/[id]` |
| S8 | 추천 허브 | `/recommend` (`RecommendHubScreen` — 오늘뭐먹지 → 즐겨찾기 → 식단계획표 순) |
| S8c | 즐겨찾기 | `/recipes?filter=fav` (허브에서 진입) |
| S8b | 냉장고 털기 | `/recommend/fridge` |
| S9 | 오늘뭐먹지 | `/recommend/today` (S9-1 카드 상세·S9-2 등록 확인은 시트) |
| S9b | 식단 계획표 | `/recommend/plan` |
| S10 | 달력 | `/calendar` |
| S11 | 기록 추가 시트 (S11a 재료 차감 제안 · S11b 식사 평가 · S11c 기록 수정) | `/calendar` 안 시트 |
| S12 | 분석 | `/analysis` |
| S12b | 장보기 내역 상세 | `/analysis` 안 시트(`SpendingDetailSheet`) |
| S13 | 프로필 | `/profile` |

## 3. 작업별 구현 가이드

designer 가 화면 작업마다 아래 형식으로 절을 추가한다(승인 데모 버전 필수). 형식: `designer.md` "구현 가이드 형식" — 화면 개요 · UI 구조(의사코드) · API 호출 계획 · 상태 관리 · 생성/수정 파일 · 구현 순서 · 주의사항.

```
### <task-id> <화면 이름> (S<번호>)
승인 데모: docs/demo/<task-id>-<slug>-v<N>.html (vN)
적용 토큰: --color-…, --media-ar, …
1. 화면 개요 …
```

(아직 없음 — 게이트 도입(2026-09-28) 이후 첫 화면 작업부터 쌓는다.)
