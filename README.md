# TheMeal — 식단관리

SNS 링크·바코드로 레시피를 모으고, 냉장고 재고와 장보기를 관리하고, 조건에 맞는 음식을 추천받아 달력에 기록하고, 섭취 칼로리·영양소를 분석하는 개인용 식단관리 앱. **모바일 웹(meal.미라클펭귄.com)으로 테스트하고 Capacitor 안드로이드 앱으로 운영한다.**

## 🚩 어디서부터 읽나

| 문서 | 내용 |
|------|------|
| **[agent-vault/00-Context/ACTIVE.md](agent-vault/00-Context/ACTIVE.md)** | **← 새 세션은 여기부터.** 현재 위치·확정 결정·데모의 시뮬레이션 범위·사용자 대기 항목·다음 작업 |
| [docs/design-spec.md](docs/design-spec.md) | 설계 단일 출처 — 데이터 모델·API·AI 파이프라인·앱 인증·화면 18종·Phase 0~7 |
| [docs/demo/themeal-demo.html](docs/demo/themeal-demo.html) | 클릭 가능한 데모 (게시본: https://claude.ai/code/artifact/dd59200d-3c37-4b85-9210-94e1e75f1a3d) |
| [CLAUDE.md](CLAUDE.md) | 스택·금기·빌드 규약·에이전트 팀 |
| [agent-vault/10-Flow/board.md](agent-vault/10-Flow/board.md) | 칸반 — 다음 작업과 백로그 |

## 현재 상태 (2026-09-10)

**설계·데모 완료, 코드 0줄.** 다음은 Phase 0(스캐폴딩~라이브 배포)이며, 착수 전 사용자 인프라 준비 4건이 필요하다([ACTIVE.md §4](agent-vault/00-Context/ACTIVE.md)).

## 셋업 (Phase 0 이후 유효)

```bash
cp .env.example .env               # NAS MariaDB·Google OAuth·home-m4-api 키 입력
mkdir -p ~/.node-local/themeal && cp package.json .npmrc ~/.node-local/themeal/
(cd ~/.node-local/themeal && npm install)
npx prisma db push && npm run db:seed
npm run dev                        # http://localhost:3009
```

NFS는 noexec이므로 의존성 설치·실행은 항상 `~/.node-local/themeal/`에서 한다(이유는 [CLAUDE.md](CLAUDE.md) "빌드/실행").
