/**
 * 화면에서만 쓰는 **표기 규칙**. 분류 낱말 자체는 여기에 두지 않는다 —
 * 나라·난이도·단위·필터 칩·구간 문구는 전부 `@/lib/recipes/taxonomy` 하나가 출처다
 * (설계안 §7-1(4): 화면이 자기 목록을 들고 있으면 등록한 레시피가 추천 조건에 안 걸린다).
 * 그 모듈은 Prisma·node 를 import 하지 않아 클라이언트에서 그대로 쓸 수 있다.
 */
import { DIFFICULTY_LABEL } from '@/lib/recipes/taxonomy'
import type { Difficulty, RecipeSource } from '@/types/api'

export const difficultyLabel = (d: Difficulty): string => DIFFICULTY_LABEL[d] ?? String(d)

/**
 * 등록 경로 배지 — 직접 입력만 중립색, 나머지(URL·AI·바코드)는 출처를 강조한다(데모 S2).
 *
 * `RecipeSource` 에 값이 늘면 **여기도 늘려야** 한다. Phase 3 에서 `BARCODE` 가 들어왔는데
 * 이 함수를 안 고치면 바코드로 등록한 레시피가 `직접 입력` 으로 표시된다(출처가 거짓이 된다).
 */
export function sourceLabel(sourceType: RecipeSource, platform: string | null): string {
  if (sourceType === 'URL') return platform?.trim() || '링크'
  if (sourceType === 'AI') return 'AI 추천'
  if (sourceType === 'BARCODE') return '바코드'
  return '직접 입력'
}
