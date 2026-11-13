---
type: roadmap
project: TheMeal
updated: 2026-11-14
phases:
  - { id: 0, name: "스캐폴딩·로그인·인프라", status: done }
  - { id: 1, name: "프로필·달력·홈", status: done }
  - { id: 2, name: "레시피 등록·목록·상세", status: done }
  - { id: 3, name: "URL 인제스트·바코드", status: done }
  - { id: 4, name: "냉장고·장보기", status: done }
  - { id: 5, name: "추천 3종", status: done }
  - { id: 6, name: "사진 칼로리·분석", status: done }
  - { id: 7, name: "공유·안드로이드 앱·자동배포", status: done }
  - { id: 8, name: "실사용 개선", status: doing }
tags: [type/roadmap]
---

# TheMeal 로드맵

## 인증·진입 · public
### / | 루트 진입
- [x] (0) 홈으로 보내기 [[task-002-phase0-scaffolding]]
- [x] (0) 공개 경로만 통과시키는 로그인 가드 [[task-002-phase0-scaffolding]]

### /login | 로그인
- [x] (0) Google 계정 로그인 [[task-002-phase0-scaffolding]]
- [x] (0) 초대코드 안내 [[task-002-phase0-scaffolding]]

### /invite | 초대코드 입력
- [x] (0) 초대코드 입력·검증 [[task-002-phase0-scaffolding]]
- [x] (0) 가입 요청 메일(관리자에게만, 시간당 1통) [[task-008-shared-mail]]

## 식단관리 앱 · login
### /home | 홈(오늘)
- [x] (1) 섭취·권장 칼로리 링 [[task-004-phase1-profile-calendar-home]]
- [x] (1) 오늘 기록 요약 [[task-004-phase1-profile-calendar-home]]
- [x] (5) 유통기한 임박 재료와 '오늘 뭐먹지?' 진입 [[task-010-dev-touchpoints]]
- [x] (8) 권장 탄단지 대비 부족·초과 막대 [[task-017-macro-target-bars]]

### /recipes | 레시피 목록
- [x] 목록
  - [x] (2) 목록·검색 [[task-005-phase2-recipes]]
  - [x] (2) 별점·즐겨찾기 표시 [[task-005-phase2-recipes]]
  - [x] (8) 타일·카드·문구 3가지 보기와 사진 위 제목 [[task-009-feedback-round1]]
- [x] 등록
  - [x] (2) 직접 입력 등록(분류 블록·재료 단위) [[task-005-phase2-recipes]]
  - [x] (3) URL 링크로 등록(AI 분석 단계 표시) [[task-006-phase3-url-ingest]]
  - [x] (3) 바코드로 밀키트 등록 [[task-006-phase3-url-ingest]]
  - [x] (8) URL·바코드 등록을 백그라운드로 처리하고 진행 표시 [[task-009-feedback-round1]]
  - [x] (8) URL 분석을 진행 중에 취소 [[task-021-ingest-save-recovery]]
  - [x] (8) 조리 단계 순서 바꾸기(손잡이 탭 → 위·아래·끼워 넣기) [[task-020-step-reorder]]
  - [x] (8) 사진·영상 직접 올리기 [[task-014-recipe-media-and-ingredient-nutrition]]
  - [x] (8) 재료별 영양 검색과 합계 [[task-014-recipe-media-and-ingredient-nutrition]]
  - [~] (8) 냉장고에 입력한 영양을 재료가 물려받기 [[task-015-ingredient-nutrition-sources]]

### /recipes/[id] | 레시피 상세
- [x] (2) 내 평가(별점)와 즐겨찾기 [[task-005-phase2-recipes]]
- [x] (4) 재료 보유·부족 표시와 재료 총액 [[task-007-phase4-fridge-shopping]]
- [x] (8) 영상·영양·조리 순서·재료·평점 순서로 배치 [[task-009-feedback-round1]]
- [x] (8) 조리 순서 문구를 누르면 그 구간 재생 [[task-009-feedback-round1]]
- [x] (8) 분량을 바꾸면 영양이 바로 따라옴 [[task-009-feedback-round1]]
- [ ] (8) 말로 고치기 — 자연어 지시로 재료·조리단계 수정(AI 제안 → 연산별 확인 → 적용 → 영양 재계산 → 되돌리기) — **배포 2026-11-14 02:21, 사용자 실화면 확인 대기**(완료 기준 1·4·7 미결) [[task-019-recipe-ai-edit]]

### /recipes/[id]/share | 공유 카드
- [x] (7) 1080×1350 공유 카드 미리보기 [[task-012-dev-screen]]
- [x] (7) 이미지 공유(실패 시 다운로드) [[task-012-dev-screen]]
- [x] (7) 영상 공유와 공유 산출물 저장 [[task-012-dev-server]]

### /fridge | 냉장고
- [x] (4) 냉장·냉동·상온 재고 목록과 남은 일수 [[task-007-phase4-fridge-shopping]]
- [x] (4) 재료 등록·수정(이름만으로도 저장, 구매 금액) [[task-007-phase4-fridge-shopping]]
- [x] (4) 재료별 사용·폐기(폐기 사유 6종) [[task-003-inventory-usage-discard-history]]
- [x] (4) 유통기한 지나면 자동 폐기하고 되돌리기 [[task-003-inventory-usage-discard-history]]
- [x] (4) 식재료 단가와 재료 총액 [[task-007-phase4-fridge-shopping]]
- [~] (8) 제품 검색·영양성분표 사진으로 영양 입력 [[task-015-ingredient-nutrition-sources]]

### /fridge/history | 사용·폐기 이력
- [x] (4) 기간·유형 필터와 날짜별 목록 [[task-007-phase4-fridge-shopping]]
- [x] (4) 사용·폐기 요약과 폐기율 [[task-007-phase4-fridge-shopping]]
- [x] (4) 이력에서 되돌리기(새 유통기한 입력) [[task-003-inventory-usage-discard-history]]

### /fridge/shopping/[id] | 장보기
- [x] (4) 구매 체크·금액·총액 [[task-007-phase4-fridge-shopping]]
- [x] (4) 완료하면 기존 재고와 가중평균 단가로 합치고 되돌리기 [[task-007-phase4-fridge-shopping]]
- [x] (4) 완료 뒤 진입했던 화면으로 복귀 [[task-007-phase4-fridge-shopping]]
- [x] (8) 구매 단위·구매량 미리 채우기 [[task-009-feedback-round1]]
- [x] (8) 대체 재료 AI 제안 [[task-009-feedback-round1]]
- [x] (8) 장보기 취소(목록 삭제, 반영된 재고는 먼저 되돌림) [[task-009-feedback-round1]]

### /calendar | 달력
- [x] (1) 월 달력과 날짜별 상세 [[task-004-phase1-profile-calendar-home]]
- [x] (1) 식사 기록 추가·수정·삭제 [[task-004-phase1-profile-calendar-home]]
- [x] (4) 레시피로 기록 → 평가 → 재료 차감 제안 [[task-007-phase4-fridge-shopping]]
- [x] (6) 사진으로 칼로리 추정 [[task-011-dev-photo]]
- [x] (8) 배달 주문 스크린샷으로 끼니 기록 [[task-013-delivery-order]]
- [x] (8) 탄단지 목표 대비 부족·초과 표시 [[task-017-macro-target-bars]]
- [x] (8) 기록 직접 입력에 양·단위 칸(단위 기준 영양 재계산) — 커밋 `864d4fa` (task 이력서 없음)

### /analysis | 분석
- [x] (6) 기간을 골라 통계 타일·일별 칼로리 막대 [[task-011-dev-analysis]]
- [x] (6) 탄단지 도넛 [[task-011-dev-analysis]]
- [x] (6) 부족 영양소 리포트(캐시·수동 갱신) [[task-011-dev-server]]
- [x] (6) 지출 내역과 장보기 상세 [[task-011-dev-analysis]]

### /recommend | 추천 허브
- [x] (5) 오늘 뭐먹지·냉장고 털기·식단 계획표 진입 [[task-010-dev-screens]]
- [x] (5) 즐겨찾기 모아 보기(정렬·해제) [[task-010-dev-screens]]

### /recommend/today | 오늘 뭐먹지
- [x] (5) 조건 입력 후 카드 생성 [[task-010-dev-screens]]
- [x] (5) 스와이프 덱(탭 상세·좌우 이동·위로 선택) [[task-010-dev-screens]]
- [x] (5) 카드를 레시피로 등록 [[task-010-dev-server]]
- [x] (5) 영상 찾기 [[task-010-dev-server]]

### /recommend/fridge | 냉장고 털기
- [x] (5) 재료 고르기(임박 재료 강조) [[task-010-dev-screens]]
- [x] (5) 재고만으로 만들 수 있는 요리 카드 [[task-010-dev-server]]

### /recommend/plan | 식단 계획표
- [x] (5) 기간(최대 14일)·끼니를 골라 날짜×끼니 표 생성 [[task-010-dev-screens]]
- [x] (5) 계획을 달력에 일괄 반영 [[task-010-dev-server]]

### /profile | 프로필
- [x] (1) 신체 정보로 권장 칼로리 계산 [[task-004-phase1-profile-calendar-home]]
- [x] (1) 체중 기록과 추이 [[task-004-phase1-profile-calendar-home]]
- [x] (8) 권장 탄단지 표시 [[task-017-macro-target-bars]]
- [x] (8) 생년월일 선택·로그아웃 확인·프로필 사진 [[task-009-feedback-round1]]
- [x] (3) Instagram 쿠키 설정 [[task-006-phase3-url-ingest]]
- [x] (0) 알림 메일 설정과 테스트 발송 [[task-008-shared-mail]]

## API · api
### /api/auth | 인증 API
- [x] (0) Google 로그인·콜백·로그아웃·내 정보 [[task-002-phase0-scaffolding]]
- [x] (0) 앱 로그인 교환 코드(60초·1회용) [[task-002-phase0-scaffolding]]

### /api/analysis | 분석 API
- [x] (6) 기간별 분석 집계 [[task-011-dev-server]] [[task-011-phase6-analysis]]
- [x] (6) 영양 리포트 생성·캐시 [[task-011-dev-server]]

### /api/barcode | 바코드 API
- [x] (3) 바코드 조회(캐시→공개 DB→웹검색) [[task-006-phase3-url-ingest]]
- [x] (3) 바코드 상품 등록 [[task-006-phase3-url-ingest]]

### /api/files | 파일 API
- [x] (3) 레시피 썸네일·영상 제공 [[task-006-phase3-url-ingest]]
- [x] (7) 공유 산출물 제공 [[task-012-dev-server]]

### /api/health | 상태 확인 API
- [x] (0) 앱 상태 확인 [[task-002-phase0-scaffolding]]
- [x] (7) 5분 순찰 헬스체크 대상 [[task-012-phase7-share-app]]

### /api/inventory | 냉장고 API
- [x] (4) 재고 조회·등록·수정·삭제 [[task-007-phase4-fridge-shopping]]
- [x] (4) 사용·폐기·이력 되돌리기·차감 [[task-003-inventory-usage-discard-history]]

### /api/meals | 식사 기록 API
- [x] (1) 식사 기록 CRUD [[task-004-phase1-profile-calendar-home]]
- [x] (4) 식사 평가(별점) [[task-007-phase4-fridge-shopping]]
- [x] (5) 식단 계획 생성·일괄 반영 [[task-010-dev-server]]
- [x] (6) 사진 칼로리 추정 [[task-011-dev-server]]
- [x] (8) 배달 주문 스크린샷 읽기 [[task-013-dev-server]]

### /api/nutrition | 영양 API
- [x] (6) 이름으로 영양 웹검색(출처 표시) [[task-011-dev-server]]
- [x] (8) 못 찾은 이름을 7일간 기억(시간 초과는 기억 안 함) [[task-013-delivery-order]]
- [~] (8) 영양성분표 사진 읽기 [[task-015-ingredient-nutrition-sources]]
- [ ] (8) 90초를 넘기는 이름 검색 처리 재검토

### /api/profile | 프로필 API
- [x] (1) 프로필·권장 칼로리 저장 [[task-004-phase1-profile-calendar-home]]
- [x] (1) 체중 기록 [[task-004-phase1-profile-calendar-home]]
- [x] (8) 프로필 사진 [[task-009-feedback-round1]]
- [x] (8) 권장 탄단지 목표 [[task-017-macro-target-bars]]

### /api/recipes | 레시피 API
- [x] (2) 레시피 CRUD·별점·즐겨찾기 [[task-005-phase2-recipes]]
- [x] (3) URL 인제스트 시작·진행 조회 [[task-006-phase3-url-ingest]]
- [x] (4) 재료 총액 계산 [[task-007-phase4-fridge-shopping]]
- [x] (5) 카드→레시피 등록·영상 찾기 [[task-010-dev-server]]
- [x] (7) 공유 카드 생성 [[task-012-dev-server]]
- [x] (8) 사진·영상 업로드 [[task-014-recipe-media-and-ingredient-nutrition]]
- [ ] (8) AI 편집 제안·보정(연산만 산출, 영양 수치는 서버 파생) — **배포 2026-11-14 02:21**, 운영 실호출 `401`(인증 선행)·`405`(POST only)까지 확인, 인증 왕복 미확인 [[task-019-recipe-ai-edit]]

### /api/recommend | 추천 API
- [x] (5) 오늘 뭐먹지·냉장고 털기·계획표 생성 [[task-010-dev-server]]
- [x] (5) AI 모델 미리 올려 두기(warmup) [[task-010-phase5-recommend]]

### /api/settings | 설정 API
- [x] (3) Instagram 쿠키 저장·검사 [[task-006-phase3-url-ingest]]
- [x] (0) 알림 메일 설정·테스트 발송 [[task-008-shared-mail]]

### /api/shopping | 장보기 API
- [x] (4) 장보기 목록·항목 CRUD [[task-007-phase4-fridge-shopping]]
- [x] (4) 완료(재고 반영)와 되돌리기 [[task-007-phase4-fridge-shopping]]
- [x] (8) 대체 재료 제안 [[task-009-feedback-round1]]

## 서비스 · service
### themeal | 웹앱 서버(3009)
- [x] (0) Next.js·Prisma·MariaDB 기본 구조 [[task-002-phase0-scaffolding]]
- [x] (7) 재부팅 시 자동 기동(3중 등록) [[task-012-phase7-share-app]]
- [x] (8) 재료 검색 결과가 영양칸에 채워지지 않던 결함 수정 [[task-016-ingredient-lookup-not-filling]]
- [x] (8) 입력 중 터치 키보드가 내려가던 시트 포커스 결함 수정 — 커밋 `8208917` (task 이력서 없음)
- [x] (8) next 16.3.8 보안 패치 — 커밋 `51516d6` (task 이력서 없음)
- [ ] (8) 사용자 삭제 때 파일 폴더(users/<id>) 함께 정리

### ingest-job | URL 인제스트 작업
- [x] (3) 영상 내려받기·프레임·음성 전사·AI 분석 파이프라인 [[task-006-phase3-url-ingest]]
- [x] (3) 주소 위조(SSRF) 방어 [[task-006-phase3-url-ingest]]
- [x] (8) 플랫폼 대표이미지 우선 사용과 네이버 블로그 본문 읽기 [[task-009-feedback-round1]]
- [x] (8) 저장이 실패로 보일 때 결과를 확인한 뒤에만 되돌리기(사용자 미디어 보존) [[task-021-ingest-save-recovery]]
- [x] (8) 매달린 분석 작업을 나이 기준으로 정리해 새 분석이 막히지 않게 [[task-021-ingest-save-recovery]]

### ai-clients | AI 연동(M4·Claude CLI)
- [x] (0) 텍스트·비전 AI 클라이언트와 JSON 응답 검증 [[task-002-phase0-scaffolding]]
- [x] (5) 모델 상시 적재(keep_alive)로 첫 응답 지연 제거 [[task-010-phase5-recommend]]

## 운영 스크립트 · batch
### gen-app-icons | 앱 아이콘 생성
- [x] (8) 적응형·스플래시·웹 아이콘 일괄 생성 [[task-013-app-icon]]
- [x] (8) 새 아이콘으로 APK 재빌드 [[task-013-app-icon]]

## 안드로이드 앱 · app
### android-app | 안드로이드 앱(Capacitor)
- [x] (7) 운영 사이트를 불러오는 앱 껍데기(APK 사이드로드) [[task-012-phase7-share-app]]
- [x] (7) Google 로그인 후 앱으로 복귀(딥링크) [[task-012-phase7-share-app]]
- [x] (7) 카메라·공유 기능 [[task-012-phase7-share-app]]
- [x] (7) 상태바 겹침·앱바 여백 수정 [[task-012-phase7-share-app]]
- [x] (8) 앱 아이콘 교체 [[task-013-app-icon]]

## 디자인 시스템 · ui
### design-tokens | 디자인 토큰(색·명암비)
- [x] (0) 승인 데모 기준 토큰 정의(라이트·다크 2블록 + `@theme inline` 전파) [[task-002-phase0-scaffolding]]
- [x] (8) 탄단지 차트 3색 + 진행률 트랙색 [[task-017-macro-target-bars]]
- [x] (8) 본문 글자 명암비 WCAG AA 전역 반영(`--ink2`·`--ink3`·`--warn`) [[task-018-contrast-tokens-app-wide]]
- [ ] (8) 범위 밖 미달 토큰 5종(`--accent`·`--carb`·`--line`·`--protein`·`--on-accent`) [[task-018-contrast-tokens-app-wide]]
- [ ] (8) 어두운 칩 위 그래픽 전용 색 분리(썸네일 별점·칼로리 링 초과) [[task-018-contrast-tokens-app-wide]]
- [ ] (8) `public/app-shell` 은 토큰이 닿지 않아 구값 하드코딩(APK 재빌드 사안) [[task-018-contrast-tokens-app-wide]]

## 배포·검증 · infra
### deploy | 배포·운영 환경
- [x] (0) 운영 DB·nginx·pm2 3009 [[task-002-phase0-scaffolding]]
- [x] (7) push로 자동 배포(blue/green·헬스체크) [[task-012-phase7-share-app]]

### verification | 실사용 검증
- [x] (8) 레시피 사진·영상·재료 영양 QA [[task-014-recipe-media-and-ingredient-nutrition]]
- [~] (8) 냉장고 영양 입력 리뷰·QA [[task-015-ingredient-nutrition-sources]]
- [ ] (8) 추천 스와이프·영상 찾기·즐겨찾기 실기기 검증 [[task-010-qa]]
- [ ] (8) 실제 제품 포장 사진으로 영양성분표 읽기 확인
- [~] (8) 명암비 전역 반영 후 인증 화면 7종 실측(사용자 1회 로그인 필요) [[task-018-contrast-tokens-app-wide]]
