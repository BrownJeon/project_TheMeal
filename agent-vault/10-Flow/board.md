---
tags:
  - type/board
---
# 칸반 보드

> 현재 상태·인수인계는 [[ACTIVE]] 참조. 설계 과정 전체 기록은 [[task-001-design-and-demo]].

## Done
- [[task-012-phase7-share-app]] — **Phase 7 완료**(2026-09-13). 공유 카드 + Capacitor APK + 자동배포·자동기동. reviewer High 1 은 **Leader 실측으로 오탐 확정**(Next 16.3.2 가 GET 만으로 HEAD 자동 처리) · QA 가 "못 쟀음"으로 넘긴 HTTP 검증 9건을 Leader 가 직접 실행 · `bridge.ts` 에 `getNativeShare()` 통합 · 618/618
- [[task-013-delivery-order]] — **배달 주문내역 기록 완료**(2026-09-13). URL 방식이 세 군데서 막혀(배민 robots·쿠팡이츠 구조·영양정보 부재) **주문 스크린샷 읽기**로 전환. **실제 배민 스크린샷이 합성본이 못 잡은 결함을 드러냈다** — 옵션 줄의 사이드·증정 음식이 통째로 빠져 기준을 "옵션이냐"→**"먹는 것이냐"** 로 교체 · `NutritionLookupMiss`(TTL 7일) 신설 · 순차 검색(서버 동시성 1 실측)
- [[task-013-app-icon]] — **앱 아이콘 교체**(2026-09-13). 시안 4종 중 A "밥 한 공기" 확정 → 적응형 아이콘(+테마 아이콘 단색 레이어)·구형 PNG·스플래시 단색·웹/PWA/favicon. **설치된 APK 는 Capacitor 기본 로고였다.** 생성기 `scripts/gen-app-icons.mjs` 단일 출처 · APK 재빌드 전달 · 웹은 `public/` 만 동기화(공유 카드 작업 중이라 `next build` 안 함)
- [[task-011-phase6-analysis]] — **Phase 6 완료**(2026-09-13). 분석 4종·일별 막대·영양 리포트 캐시·지출 상세·사진 칼로리 + 라우트 6종. **착수 전 Claude CLI 인증 만료 발견**(URL 인제스트·바코드도 같이 죽어 있었다) → 사용자 재로그인 후 실측(사진 31초·웹검색 32.9초, 설계안 §8-1 값과 일치). reviewer HIGH 2건은 **Leader 가 리뷰 없이 통합한 코드**였다(항목 길이 무상한·합계 정합성) · 555/555
- [[task-010-phase5-recommend]] — **Phase 5 완료**(2026-09-13). 추천 허브·오늘 뭐먹지(스와이프 덱)·냉장고 털기·식단 계획표 + 카드→레시피 + 영상 찾기 + 진입점 4곳, 라우트 11종. **모델 콜드 스타트 147.7초 발견**(생성이 아니라 적재) → `warmup` 신설 · 화면/서버 타임아웃 불일치 · 즐겨찾기 링크 단절 · 중국어 요리명 3건을 통합에서 잡음. reviewer High 1(`lang=ko`) 반영 · 449/449
- [[task-001-design-and-demo]] — 설계안 + 데모(v10) + 5인 팀 + Agent Vault 구성. **사용자 피드백 10라운드 반영 완료**
- [[task-002-phase0-scaffolding]] — **Phase 0 완료**(2026-09-11). Next.js 16 골격·Prisma 17테이블·OAuth(웹+앱 딥링크)·AI 클라이언트 4종·앱 셸 5탭·PWA·`/api/health`·pm2 등록. 회귀 35/35 · 360/390/412 잘림 0건 · reviewer Critical(`.env.example` 시크릿) 해결. **남은 것: nginx sudo 1줄**(인프라 세션)
- [[task-004-phase1-profile-calendar-home]] — **Phase 1 완료**(2026-09-12). 프로필·권장칼로리·달력·기록 추가/수정/삭제·홈 요약 + API 9종. 홈·달력 합계 일치 · 토글 왕복/멱등 · reviewer High 2건·QA 1건 해결
- [[task-003-inventory-usage-discard-history]] — 냉장고 **사용/폐기 이력(S6c)·유통기한 자동 폐기·폐기 사유·되돌리기·식사기록 차감 제안**. 설계안 6개 절 갱신 + 데모 v11(원장 기반 재작성, 왕복·멱등·3폭 실측 통과)
- [[task-008-shared-mail]] — **공용 메일 완료**(2026-09-12). `@workspace/mail` 신설 · 초대코드 **가입요청 메일(관리자에게만, 시간당 1통)** · 프로필 알림메일 설정+테스트 발송 · HOME-SERVER 알림 스크립트. 수신자 필드 **타입+런타임 2중 차단** 실측 · Gmail 이 발신 주소를 조용히 바꾼다는 것을 실측으로 잡아 안내 문구 정정
- [[task-007-phase4-fridge-shopping]] — **Phase 4 완료**(2026-09-12). 냉장고 재고·자동폐기(멱등)·되돌리기·사용/폐기 이력·장보기(완료 라운드트립·가중평균)·식재료 단가·재료비·**식사기록 레시피 선택→평가→차감 제안** + API 14종. `PUT /api/meals/:id/rating` 신설 · **데모 산술 결함 발견**(가중평균이 없는 돈을 만듦) · 터치 타겟 3건 · 270/270
- [[task-006-phase3-url-ingest]] — **Phase 3 완료**(2026-09-12). URL 인제스트 파이프라인·잡 진행 UI·Instagram 쿠키·바코드 등록·`aiFilled` 배지 + API 9종. 유튜브 실등록 2회 성공(재료 15·단계 17·전사 기여) · **SSRF Critical(IPv6 표기 우회) 발견·수정** · reviewer High 2·Medium 3 해결 · 213/213
- [[task-005-phase2-recipes]] — **Phase 2 완료**(2026-09-12). 레시피 직접입력·목록(피드/타일)·검색·상세·별점 0.5·즐겨찾기 + API 6종. reviewer Medium 5건 해결 · QA 보고 2건 재검증(1건 오보, 1건은 **DB VARCHAR(191)** 이 진짜 원인) · Leader 가 **긴 제목 프레임 이탈**을 추가 발견·수정 · 360/390/412 이탈 0건

## Doing
- (없음) — 설계안 §15 의 7개 Phase 가 전부 Done 이다.

## Backlog
- **Gitea 저장소 생성 + webhook 등록** — 자동배포의 마지막 한 칸. 서버 쪽은 전부 끝났고 토큰만 필요하다 → [[OPS-QUEUE]]
- 실사용 후 재검토: `모둠튀김` 류 **90초 타임아웃 이름**(못 찾음이 아니라 검색이 상한을 넘긴다 — 상한을 올릴지 2회차부터 빨리 끊을지)
- 사용자 삭제 기능을 만들 때 **`users/<id>/` 파일 트리 정리**를 함께 넣을 것

## 미결정
- Android SDK 설치 위치(서버 vs PC) — Phase 7 전까지 → [[ACTIVE]] §4
- 영양 정확도: 1차 LLM/웹검색 추정, 식약처 DB 연동은 2차
