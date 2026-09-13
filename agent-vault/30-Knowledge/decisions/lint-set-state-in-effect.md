---
tags:
  - type/decision
  - domain/ui
aliases:
  - set-state-in-effect
  - lint 정책
created: 2026-09-12
updated: 2026-09-12
---
# `react-hooks/set-state-in-effect` 는 **warn** 이다

## 결정

`eslint.config.mjs` 에서 `error` → **`warn`**. 끄지는 않는다.

## 왜

이 규칙은 **성격이 다른 두 패턴을 하나로 뭉뚱그린다**(REV-003 Medium-4 분석):

**(A) 마운트/의존성 변경 시 데이터 로드** — `void load()` 후 응답으로 `setState`.
React 공식 문서가 *"이 경우엔 Effect 가 필요하다"* 고 명시한 외부 시스템(네트워크) 동기화다.
이 규칙(실험적, React 컴파일러 계열)이 과민 반응하는 잘 알려진 경우이며, 의존성이
`useCallback` 으로 안정화돼 있어 무한 루프·불필요 리렌더 위험이 없다.

**(B) prop 이 바뀔 때 state 를 통째로 리셋** — React 가 피하라고 명시한 패턴. **진짜 결함이다.**
컴포넌트가 상시 마운트 상태면 이전 값이 한 프레임 비치고 effect 가 그다음에야 정정한다.
`key` 기반 리마운트로 고치는 것이 맞다.

## error 로 두면 생기는 일

Phase 0~4 전 구간에서 **23건**이 잡힌다. `npm run lint` 가 저장소 전체에서 실패하고,
그러면 **아무도 lint 를 돌리지 않는다** — 다른 규칙이 잡아 줄 진짜 오류가 23건 뒤에 묻힌다.
실제로 Phase 4 developer 가 *"Reviewer·QA 가 그대로 부딪힌다"* 고 보고했다.

경고로 두면 계속 보이면서도 lint 가 제 역할을 한다: **0 errors / 27 warnings**.

## 끄지 않는 이유

**(B) 는 고쳐야 한다.** 해당 파일을 손볼 때 `key` 리마운트로 바꿔 나가고, 새로 (B) 를
만들지 않는지 reviewer 가 본다. 규칙을 끄면 그 감시가 사라진다.

## 함께 정리한 것

`src/components/common/api.ts` 의 `window.location.href` 는 **의도적인 전체 새로고침**이다
(세션 만료 → 로그인). `router.push()` 로 바꾸면 죽은 세션으로 받아 둔 클라이언트 상태
(목록·폼 draft·폴링 타이머)가 살아남아 로그인 뒤 남의 화면처럼 보인다. 사유 주석과 함께
그 줄만 규칙을 껐다 — **규칙을 전역으로 끄지 않았다.**

관련: [[derived-state-not-incremental]]
