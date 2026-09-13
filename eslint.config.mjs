import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts']),
  {
    rules: {
      /**
       * `react-hooks/set-state-in-effect` — **error → warn** (2026-09-12, Leader 결정)
       *
       * 이 규칙은 두 가지 서로 다른 패턴을 하나로 뭉뚱그린다(REV-003 Medium-4 분석):
       *
       *  (A) **마운트/의존성 변경 시 데이터 로드** — `void load()` 후 응답으로 setState.
       *      React 공식 문서가 "이 경우엔 Effect 가 필요하다"고 명시한 외부 시스템(네트워크)
       *      동기화다. 이 규칙(실험적, React 컴파일러 계열)이 과민 반응하는 잘 알려진 경우로,
       *      무한 루프·불필요 리렌더 위험이 없다(의존성이 `useCallback` 으로 안정화돼 있다).
       *
       *  (B) **prop 이 바뀔 때 state 를 통째로 리셋** — React 가 피하라고 명시한 패턴.
       *      `key` 기반 리마운트로 고치는 것이 맞다.
       *
       * **왜 warn 인가**: `error` 로 두면 `npm run lint` 가 저장소 전체에서 실패하고(23건,
       * Phase 0~4 전 구간), 그러면 **아무도 lint 를 안 돌린다** — 진짜 오류가 23건 뒤에
       * 묻힌다. 경고로 두면 계속 보이면서도 다른 규칙이 제 역할을 한다.
       *
       * **끄지 않는 이유**: (B) 는 진짜 결함이다. 해당 파일을 손볼 때 `key` 리마운트로
       * 고쳐 나가고, 새로 (B) 를 만들지 않는지 reviewer 가 본다.
       */
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
])

export default eslintConfig
