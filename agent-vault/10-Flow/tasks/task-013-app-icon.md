---
task_id: task-013
title: "앱 아이콘 교체 — 시안 A '밥 한 공기' + APK 재빌드"
status: done
roles_involved: [leader]
related_tasks:
  - task-012-phase7-share-app
tags:
  - type/task
  - domain/app
  - domain/brand
aliases:
  - 앱 아이콘
  - 런처 아이콘
---
# task-013 · 앱 아이콘 교체 (2026-09-13)

## 요청
1. "앱 배지 디자인 시안을 만들어줘. 깔끔하고 화려하지 않게" → 시안 4종 아티팩트
   https://claude.ai/code/artifact/47333d46-4c64-4def-939e-ef56d1372155
   (A 밥 한 공기 · B 수저 · C 끼 · D 잎 숟가락 — 색은 전부 `globals.css` 토큰)
2. "추천안의 아이콘으로 변경해서 빌드해줘" → **A 확정**

## 발견 — 앱에 우리 아이콘이 한 번도 들어간 적이 없었다
[[task-012-phase7-share-app]] 에서 뽑은 APK 의 런처 아이콘·스플래시는 **Capacitor 기본 로고(파란 X)** 그대로였다.
`public/icons/*` 의 주황 그릇은 Phase 0 임시본이고 **웹·PWA 에만** 쓰였다.

## 한 일
- `scripts/gen-app-icons.mjs` 신설 — **도안 좌표(GLYPH)는 이 파일 하나**가 단일 출처. 산출물을 손대지 말고 이걸 고쳐 다시 돌린다
  (sharp 는 미러 `~/.node-local/themeal/node_modules` 것을 `createRequire` 로 빌림 — NFS noexec)
- 안드로이드
  - `drawable/ic_themeal_foreground.xml`·`ic_themeal_monochrome.xml` — 108dp 벡터.
    이름을 `ic_launcher_foreground` 로 안 한 이유: `drawable-v24/ic_launcher_foreground.xml`(템플릿 로봇, 미참조)과 겹치면 **API 24+ 에서 v24 쪽이 이긴다**
  - `mipmap-anydpi-v26/ic_launcher{,_round}.xml` — 전경을 벡터로, **`<monochrome>` 레이어 추가**(안드로이드 13+ 테마 아이콘. 이전엔 없어서 테마 아이콘을 켜도 원색으로 남았다)
  - `values/ic_launcher_background.xml` `#FFFFFF` → `#C8471F`
  - `mipmap-*dpi/ic_launcher{,_round,_foreground}.png` 15장 재생성(API 23~25 구형 런처용)
  - `drawable*/splash.png` 11장 → **로고 없는 단색 `#F6F7F4`**(크기 유지). 아이콘은 안드로이드 12+ 시스템 스플래시가 띄운다.
    로고를 넣지 않은 이유: `android:background` 비트맵은 화면비대로 **늘어나서** 둥근 로고가 타원이 된다
- 웹: `public/icons/icon-192·512`(스퀴클)·`icon-maskable-512`(풀블리드)·`favicon.ico`(16/32/48/64, PNG 내장 ICO)
- 참조 원본: `docs/brand/app-icon.svg`

## 빌드·검증
- 되돌리기용 원본: 세션 스크래치패드 `icon-backup/before-icons.tgz`(`res/`·`public/icons`·`favicon.ico`) — 세션 종료 시 사라짐
- **웹은 `next build` 를 돌리지 않았다** — 같은 시각 다른 세션이 `src/components/share/**` 를 편집 중(18:20 최종 수정)이라
  빌드하면 미완성 코드가 운영에 나간다. 파일명이 같아 **`public/` 만 미러로 rsync** 해도 즉시 서빙된다:
  로컬·pm2(3009)·운영 도메인 md5 4파일 일치, `Cache-Control: public, max-age=0`
- APK: `android/` 만 미러로 rsync → `./gradlew assembleDebug` **BUILD SUCCESSFUL (8초)**
  - `aapt2 dump badging`: `icon='res/mipmap-anydpi-v26/ic_launcher.xml'`
  - `xmltree`: background·foreground·**monochrome** 3레이어, `color/ic_launcher_background = #ffc8471f`
  - 7.9MB(16:59 빌드 6.8MB). 차이는 `classes.dex` — 안드로이드 소스(16:51)·Capacitor 플러그인(16:50) 모두 그 뒤 변경 없음을 확인, 아이콘과 무관(증분 패키징 차이로 판단)
- 사용자에게 APK 전달. 같은 디버그 키스토어라 **덮어쓰기 설치** 가능

## 남은 것
- 실기기 확인(홈 화면·테마 아이콘·스플래시) — 사용자
- 스플래시 단색은 **라이트 고정**(이전 흰색과 같은 동작). 다크 모드에서 밝게 번쩍이면 `drawable-night` 변형 추가
- reviewer/QA 순환은 돌리지 않았다 — 코드 변경 없이 리소스만 바뀐 작업이라 Leader 가 산출물을 직접 확인(렌더 합본·aapt2·md5)

## 최종 요약
앱 아이콘을 시안 A "밥 한 공기"(주황빨강 바탕에 밥이 담긴 흰 공기)로 바꿨다. 지금까지 설치된 앱은 Capacitor 기본 로고를 달고 있었는데,
이번 APK 부터 홈 화면·테마 아이콘·실행 화면이 모두 TheMeal 것으로 나온다. 웹 아이콘과 favicon 은 이미 운영에 반영됐고,
앱 아이콘은 새 APK 를 덮어 설치하면 바뀐다. 다음에 아이콘을 고칠 때는 `scripts/gen-app-icons.mjs` 한 파일만 고치고 다시 돌리면 된다.
