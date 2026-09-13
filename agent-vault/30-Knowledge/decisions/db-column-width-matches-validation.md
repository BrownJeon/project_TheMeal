---
tags:
  - type/decision
  - domain/data
aliases:
  - VARCHAR(191)
  - 컬럼 폭은 검증 상한과 맞춘다
created: 2026-09-12
updated: 2026-09-12
---
# 문자열 컬럼 폭은 앱 검증 상한과 같아야 한다

## 규칙

`TITLE_MAX` 같은 상한을 코드에 적을 때는 **`schema.prisma` 에도 같은 수를 적는다.**

```prisma
title  String  @db.VarChar(200)   // TITLE_MAX = 200 과 맞춤
memo   String? @db.VarChar(500)   // MEMO_MAX  = 500 과 맞춤
```

## 왜

Prisma 의 MySQL 기본값은 **`VARCHAR(191)`** 이다(utf8mb4 에서 인덱스 767바이트에 들어가는 최대 길이라 그렇게 정해졌다). 앱 검증이 그보다 긴 값을 통과시키면 DB 가 대신 막는데, 그 결과는 **400 이 아니라 500** 이다 — 사용자에게는 "제목이 너무 깁니다"가 아니라 "알 수 없는 오류"로 보이고, 로그를 열기 전까지 원인을 알 수 없다.

## 어떻게 드러났나

2026-09-12 [[task-005-phase2-recipes]]. QA 가 "제목 실제 한도가 150자라 코드(200자)와 불일치"라고 보고했다. **숫자는 틀렸지만 가리킨 곳은 맞았다** — 150이 아니라 191이었고, 원인은 폼 검증이 아니라 컬럼이었다.

실측: 제목 199자 → **500**, 메모 250자 → **500**. 컬럼을 넓힌 뒤 199·200자 → 200, 201자 → **400**, 메모 250·500 → 200, 501 → **400**.

> **교훈 하나 더**: QA 보고의 *숫자*가 틀렸다고 보고 전체를 기각하면 안 된다. "코드 한도와 실제가 다르다"는 관찰 자체는 정확했다.

## 확인 방법

상한 상수를 새로 만들 때:
```bash
grep -rn "_MAX = " src/lib/ | while read -r l; do echo "$l"; done   # 상한 목록
grep -n "@db.VarChar" prisma/schema.prisma                           # 선언된 폭
```
둘이 짝이 맞지 않으면 **경계값 +1 로 POST 를 쏴서 400 이 나오는지** 확인한다. 500 이 나오면 컬럼이 좁은 것이다.

관련: [[derived-state-not-incremental]] · [[task-005-phase2-recipes]]
