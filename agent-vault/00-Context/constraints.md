---
tags:
  - type/context
---
# 제약 사항

- **NFS noexec**: `node_modules`·빌드는 `~/.node-local/themeal/`, 소스는 NFS `TheMeal/src`만 편집. (**pm2 운영 프로세스는 미러가 아니라 blue/green 릴리스 디렉터리 `apps/themeal/releases/<stamp>` 에서 돈다** — 2026-09-21 전환, 2026-10-31 실측 정정.) Turbopack이 루트 밖 심볼릭 링크를 거부하므로 `scripts/sync-local.sh`로 미러 후 그쪽 cwd에서 next 실행(VoiceVault task-001 해법).
- **Android WebView OAuth 차단**: Google 로그인은 Custom Tabs에서만. 세션은 `AppAuthCode`(60초·1회용) 교환으로 WebView에 발급.
- **M4 Ollama 비전 모델 없음**(2026-09-10): 프레임·사진 분석은 Claude CLI. `visionClient` 인터페이스 뒤에 두어 교체 가능.
- **home-m4-api `/v1/chat`**: system 메시지 없으면 주식분석가 프롬프트 자동 주입 → 항상 system 선행. `kb_collections` 사용 금지. 추론모델(glm-4.7-flash) 금지.
- **yt-dlp**: PATH 의존 금지(`YTDLP_PATH` → `~/.local/bin/yt-dlp` 절대경로). Instagram 스토리·비공개는 `sessionid` 쿠키 필요, 릴은 불필요.
- **nginx**: 600초 read timeout — 그보다 긴 작업은 반드시 백그라운드 잡.
- **서버 Android SDK 없음, JDK 11**: Capacitor 7은 JDK 17 필요(설계안 §12).
- **데이터 루트** `files/themeal/`은 소스 트리 밖·커밋 금지.
- **모바일 폭은 하나가 아니다** — S25+ 크롬 412px / **Claude 앱·인앱 WebView ≈390px**. 360·390·412 세 폭에서 잘림을 확인한다. 최상위 그리드는 `minmax(0,1fr)`, 축소돼야 하는 flex item에 `min-width:0`, 프레임 폭을 인라인 style로 박지 않는다 → [[mobile-viewport-checklist]]
- **보유/부족처럼 유도되는 표시는 파생값** — 저장 플래그로 두고 증분 갱신하면 되돌리는 경로가 빠진다. 상태가 바뀌면 전량 다시 그리고, 왕복·멱등으로 검증한다 → [[derived-state-not-incremental]]
- **단위는 "1단위당 값"의 기준** — 단위만 바꾸고 기준을 안 잡으면 수치가 무의미해진다(400g→인분 = "400인분 198kcal"). 총량 유지 + 계열 전환 시 기준 재설정 + g↔kg 실환산(설계안 §7-5).
- **CLI 웹검색은 동작 확인됨**(2026-09-10) — `claude --print --tools WebSearch --json-schema`로 영양정보+출처 JSON 수신. 출처는 반드시 표시하고, 못 찾으면 기존 값을 덮어쓰지 않는다.
