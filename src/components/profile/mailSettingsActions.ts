/**
 * 알림 메일 설정 API.
 *
 * ⚠️ **테스트 발송은 본문을 보내지 않는다.** 수신자를 실어 보낼 수 있으면 로그인한 사람이
 * 원하는 주소로 서버 메일을 쏘는 경로가 된다 — 서버도 본문을 받지 않으므로 화면이 보낼
 * 자리 자체가 없다. 확인은 "저장 → 테스트" 순서로만 한다.
 *
 * 타입은 계약(`@/types/api`) 하나만 본다 — 서버와 화면이 각자 인터페이스를 적으면
 * 키 이름이 조용히 갈라진다(Phase 3 의 `content`/`cookie` 사고와 같은 함정).
 */
import { apiGet, apiPost, apiPut } from '@/components/common/api'
import type {
  MailSettingsDto,
  MailSettingsInput,
  MailTestResultDto,
} from '@/types/api'

const PATH = '/api/settings/mail'

export const fetchMailSettings = (): Promise<MailSettingsDto> => apiGet<MailSettingsDto>(PATH)

export const saveMailSettings = (input: MailSettingsInput): Promise<MailSettingsDto> =>
  apiPut<MailSettingsDto>(PATH, input)

export const sendMailTest = (): Promise<MailTestResultDto> =>
  apiPost<MailTestResultDto>(`${PATH}/test`)
