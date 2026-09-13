/**
 * 바코드 조회 API.
 *
 * `found=false` 는 **정상 경로**다(계약) — 국내 밀키트는 공개 DB 커버리지가 낮다.
 * 그래서 이 함수는 못 찾은 것을 예외로 던지지 않는다. 값을 지어내는 대신 화면이
 * 직접 입력으로 넘긴다.
 */
import { apiGet, apiPost } from '@/components/common/api'
import type { BarcodeLookupDto, BarcodeLookupInput } from '@/types/api'

/**
 * 조회 **시작**. 캐시·공개 DB 에서 나오면 그 자리에서 결과가 오고, 안 나오면
 * `pending:true` 가 온다 — 그때부터 `pollBarcode` 로 이어 본다(피드백 1-7).
 * 같은 코드를 두 번 눌러도 서버가 웹검색을 두 번 돌리지 않는다(멱등).
 */
export const lookupBarcode = (barcode: string) =>
  apiPost<BarcodeLookupDto>('/api/barcode/lookup', { barcode } satisfies BarcodeLookupInput)

/**
 * 진행 상태 **읽기 전용** 조회. `POST` 와 같은 `BarcodeLookupDto` 를 돌려주므로
 * 화면은 결과를 한 벌로만 다룬다.
 */
export const pollBarcode = (barcode: string) =>
  apiGet<BarcodeLookupDto>(`/api/barcode/lookup?barcode=${encodeURIComponent(barcode)}`)
