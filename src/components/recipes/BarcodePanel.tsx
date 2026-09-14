'use client'

/**
 * 등록 시트의 **바코드 탭** (데모 S3 `#pane-barcode`).
 *
 * 조회 순서는 서버가 맡는다(캐시 → 공개 DB → 웹검색). 화면이 지키는 것은 넷이다.
 *  ① **`source` 를 반드시 표시한다** — 공개 DB 값과 웹검색 추정값을 구분할 수 있어야 한다.
 *  ② **`found=false` 는 정상 경로다** — 국내 밀키트는 커버리지가 낮다. 값을 지어내지 않고
 *     비운 채 직접 입력으로 넘긴다.
 *  ③ **`pending` 이면 폴링한다**(피드백 1-7) — 웹검색이 실측 40초대라 서버가 백그라운드로
 *     돌린다. 단계 문구는 **서버가 준 `stage`** 를 그대로 쓴다(화면이 만들면 두 곳이 갈라진다).
 *  ④ **기다리는 동안에도 빠져나갈 수 있다** — 40초는 기다리다 직접 입력으로 넘어가고 싶은
 *     시간이다. 폴링 중에도 `직접 입력으로`·`조회 그만두기`를 누를 수 있게 둔다.
 */
import { useCallback, useEffect, useState } from 'react'
import BarcodeScanner, { isScanSupported } from '@/components/scan/BarcodeScanner'
import { normalizeBarcode } from '@/components/scan/barcode'
import { lookupBarcode, pollBarcode } from '@/components/scan/barcodeActions'
import { Badge, Btn, BtnRow, Card, ErrorBlock, Field } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import ClassifyBlock from './ClassifyBlock'
import { draftFromProduct, type BarcodeDraft } from './barcodeDraft'
import { rowsToInput } from './ingredientNutrition'
import { toPositive } from './numText'
import { DEFAULT_CUISINE, DEFAULT_DIFFICULTY } from '@/lib/recipes/taxonomy'
import { BARCODE_STAGE_LABEL } from '@/types/api'
import type { BarcodeLookupDto, BarcodeProductDto, BarcodeRegisterInput, Difficulty } from '@/types/api'

/** 폴링 간격. 인제스트 잡(`useIngestJob`)과 같은 2초다. */
const POLL_MS = 2000
/** 폴링이 실패했을 때의 간격 — 서버가 잠깐 막힌 것일 수 있어 바로 포기하지 않는다. */
const RETRY_MS = 5000
/** 연속 실패 한도. 넘으면 멈추고 직접 입력으로 안내한다(무한 재요청 금지). */
const MAX_FAILS = 5

const NOT_FOUND_FALLBACK = '등록된 제품 정보를 찾지 못했습니다. 직접 입력으로 이어서 등록할 수 있습니다.'

/** 진행 막대 — 조회 진행률. `IngestProgress` 의 것과 모양은 같지만 `aria-label` 이 다르다. */
function LookupBar({ percent }: { percent: number }) {
  return (
    <div
      className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface2"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label="제품 정보 조회 진행률"
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

function NutritionCells({ draft }: { draft: BarcodeDraft }) {
  // 값이 없으면 `0` 이 아니라 `—` 다 — 0kcal 제품과 "모름"은 다른 뜻이다(§계약 servingAmount 주석).
  const cell = (text: string, label: string, unit?: string) => {
    const n = toPositive(text)
    if (text.trim() === '0') return { value: '0', unit, label }
    return { value: n === null ? '—' : fmtNum(n), unit: n === null ? undefined : unit, label }
  }
  const cells = [
    cell(draft.calories, 'kcal'),
    cell(draft.carb, '탄수화물', 'g'),
    cell(draft.protein, '단백질', 'g'),
    cell(draft.fat, '지방', 'g'),
  ]
  return (
    <div className="mt-2.5 grid grid-cols-4 gap-2">
      {cells.map((c) => (
        <div key={c.label} className="min-w-0 rounded-xl bg-surface2 px-1.5 py-2.5 text-center">
          <div className="truncate text-[19px] font-medium leading-tight tabular-nums">
            {c.value}
            {c.unit ? <span className="text-xs font-normal">{c.unit}</span> : null}
          </div>
          <div className="truncate text-[11px] text-ink3">{c.label}</div>
        </div>
      ))}
    </div>
  )
}

export default function BarcodePanel({
  onRegister,
  onManual,
  busy,
}: {
  /** 저장 — 시트가 `POST /api/barcode/register` 를 부른다(등록 경로를 한 곳에 모아 둔다).
   *  `POST /api/recipes` 가 아니다: 그 경로는 `sourceType` 을 `MANUAL` 로 고정한다. */
  onRegister: (input: BarcodeRegisterInput) => void
  /** 직접 입력 탭으로 넘기기. 찾은 값이 있으면 들고 간다 */
  onManual: (draft: BarcodeDraft | null) => void
  busy: boolean
}) {
  const [scanning, setScanning] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [looking, setLooking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [product, setProduct] = useState<BarcodeProductDto | null>(null)
  const [draft, setDraft] = useState<BarcodeDraft | null>(null)

  /** 폴링 중인 바코드. **효과의 키**라 진행률과 따로 둔다 — 한 상태로 묶으면 진행률이
   *  바뀔 때마다 효과가 다시 돌아 폴링이 처음부터 다시 시작된다. */
  const [pendingCode, setPendingCode] = useState<string | null>(null)
  const [pendingView, setPendingView] = useState({
    stage: BARCODE_STAGE_LABEL.websearch as string,
    percent: 0,
  })

  // 분류는 제품 바코드로 알 수 없다 — 기본값에서 시작해 사용자가 고른다(`barcodeDraft` 주석).
  const [cuisine, setCuisine] = useState<string>(DEFAULT_CUISINE)
  const [difficulty, setDifficulty] = useState<Difficulty>(DEFAULT_DIFFICULTY)
  const [cookTime, setCookTime] = useState('')
  const [calories, setCalories] = useState('')
  /** 조회가 채워 준 칼로리 원본. 사용자가 고쳤는지 판정해 **고친 값에는 배지를 안 붙인다**. */
  const [lookupCalories, setLookupCalories] = useState('')

  const supported = isScanSupported()

  /** 앞 조회의 결과를 지운다 — 새 조회를 시작할 때 옛 제품 카드가 남아 있으면 안 된다. */
  const clearResult = useCallback(() => {
    setProduct(null)
    setDraft(null)
    setLookupCalories('')
  }, [])

  /**
   * 끝난 결과 하나를 화면에 반영한다. **`POST` 응답과 폴링 응답이 같은 DTO** 라 여기
   * 한 곳만 지나간다 — 두 벌로 나누면 한쪽에만 고친 버그가 남는다.
   */
  const applyResult = useCallback(
    (res: BarcodeLookupDto) => {
      if (res.found && res.product) {
        const d = draftFromProduct(res.product)
        setProduct(res.product)
        setDraft(d)
        // 칼로리를 알면서 비워 두면 추천에서 빠진다(§7-1(4)) — 조회값을 분류 블록에 채운다.
        setCalories(d.calories)
        setLookupCalories(d.calories)
      } else {
        clearResult()
        setNotice(res.message ?? NOT_FOUND_FALLBACK)
      }
    },
    [clearResult],
  )

  /**
   * 폴링. **`setInterval` 이 아니라 응답을 받고 나서 다음 타이머를 거는 체인**이다 —
   * 모바일 회선에서 응답이 2초보다 오래 걸리면 interval 은 요청을 겹쳐 쌓고, 늦게 도착한
   * 옛 응답이 새 응답을 덮어써 진행률이 뒤로 간다(`useIngestJob` 과 같은 판단).
   *
   * 정리(cleanup)에서 타이머를 반드시 끊는다 — 시트를 닫거나 다른 코드를 다시 찍으면
   * 남은 타이머가 쌓여 2초마다 여러 번 요청하게 된다.
   */
  useEffect(() => {
    if (pendingCode === null) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let fails = 0

    const tick = async () => {
      try {
        const res = await pollBarcode(pendingCode)
        if (cancelled) return
        fails = 0
        if (res.pending) {
          setPendingView({ stage: res.stage ?? BARCODE_STAGE_LABEL.websearch, percent: res.progress })
          timer = setTimeout(() => void tick(), POLL_MS)
          return
        }
        setPendingCode(null)
        applyResult(res)
      } catch (e) {
        if (cancelled) return
        fails += 1
        if (fails >= MAX_FAILS) {
          setPendingCode(null)
          setError(errorMessage(e))
          return
        }
        timer = setTimeout(() => void tick(), RETRY_MS)
      }
    }

    // 방금 `POST` 응답을 받았으니 곧바로 묻지 않고 한 박자 쉰다.
    timer = setTimeout(() => void tick(), POLL_MS)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [pendingCode, applyResult])

  async function runLookup(raw: string) {
    const check = normalizeBarcode(raw)
    if (!check.ok) {
      setError(check.message)
      return
    }
    setScanning(false)
    setPendingCode(null) // 앞 코드의 폴링을 먼저 끊는다(효과 정리가 타이머를 치운다)
    setLooking(true)
    setError(null)
    setNotice(
      check.checksumOk
        ? null
        : // **서버가 거절한다**(`normalizeBarcode`) — 오독한 코드의 '못 찾음'이 전역 캐시에
          // 박히면 그 제품은 영영 안 찾아지기 때문이다. 예전 문구는 "그래도 조회는 해 봅니다"
          // 였는데, 그러면 사용자는 안내 직후에 오류를 본다. **약속과 실제가 달라선 안 된다.**
          '확인 숫자가 맞지 않습니다 — 다시 스캔하거나, 아래에서 제품 정보를 직접 입력해 주세요.',
    )
    try {
      const res = await lookupBarcode(check.barcode)
      if (res.pending) {
        clearResult()
        setPendingView({ stage: res.stage ?? BARCODE_STAGE_LABEL.websearch, percent: res.progress })
        setPendingCode(check.barcode)
      } else {
        applyResult(res)
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLooking(false)
    }
  }

  /** 기다리기를 그만둔다. **서버의 웹검색은 계속 돈다** — 같은 코드를 다시 조회하면
   *  이미 찾아 둔 결과(또는 진행 중 상태)를 그대로 받는다(멱등). */
  function stopPolling() {
    setPendingCode(null)
    setNotice('조회를 그만뒀습니다. 다시 조회하거나 직접 입력으로 등록할 수 있습니다.')
  }

  function goManual() {
    setPendingCode(null)
    onManual(null)
  }

  function register() {
    if (!draft) return
    const kcal = toPositive(calories)
    const time = toPositive(cookTime)
    if (!time || !kcal) {
      setError('조리 시간과 칼로리를 채워야 추천 조건에 걸립니다')
      return
    }
    // 배지는 **조회값 그대로인 것에만** 붙인다. 나라·난이도·조리시간은 바코드로 알 수 없어
    // 사용자가 고른 값이고, 칼로리도 고쳤다면 더는 "AI가 채운 값"이 아니다.
    const aiFilled = lookupCalories !== '' && calories === lookupCalories ? ['calories'] : []
    onRegister({
      barcode: draft.barcode,
      aiFilled,
      recipe: {
      title: draft.title,
      servings: 1,
      cookTimeMin: time,
      difficulty,
      cuisine,
      calories: kcal,
      carbG: toPositive(draft.carb),
      proteinG: toPositive(draft.protein),
      fatG: toPositive(draft.fat),
      // 제품 표기 영양성분은 사람이 지어낸 값이 아니다 — 대신 **출처를 요약에 남긴다**
      // (데모 S3 도 바코드 결과에는 `영양 추정값` 배지를 달지 않고 출처 줄을 쓴다).
      nutritionEstimated: false,
      summary: draft.summary,
      // 바코드 탭에서 **바로 등록**할 때도 재료 줄에 `perUnit`·출처를 실어 보낸다
      // (task-014 §7) — 그래야 등록 직후 상세의 재료 합계가 맞는다. 변환은
      // `rowsToInput` 한 곳이다(직접 입력 탭과 규칙이 갈라지면 안 된다).
      ingredients: rowsToInput(draft.ingredients),
      steps: [],
      },
    })
  }

  return (
    <div className="mt-3 min-w-0">
      {scanning ? (
        <>
          <BarcodeScanner
            active
            onDetected={(code) => void runLookup(code)}
            onError={(m) => {
              setScanning(false)
              setError(m)
            }}
          />
          <BtnRow>
            <Btn variant="ghost" onClick={() => setScanning(false)}>
              스캔 그만두기
            </Btn>
          </BtnRow>
        </>
      ) : (
        <>
          {supported ? (
            <Btn
              onClick={() => {
                setError(null)
                setScanning(true)
              }}
              disabled={looking || busy}
              className="w-full"
            >
              {product ? '다시 스캔' : '바코드 스캔'}
            </Btn>
          ) : (
            <div className="rounded-xl bg-surface2 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink2">
              이 브라우저는 카메라 스캔을 지원하지 않습니다. 제품 뒷면의 숫자를 그대로
              입력해 주세요.
            </div>
          )}

          <div className="mt-3">
            <Field label="바코드 숫자 직접 입력" htmlFor="bc-code">
              <div className="flex min-w-0 gap-2">
                <input
                  id="bc-code"
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value)
                    if (error) setError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !looking) void runLookup(manualCode)
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="8801007014302"
                  className="h-[46px] min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 tabular-nums outline-none focus:border-accent"
                />
                <Btn
                  variant="ghost"
                  onClick={() => void runLookup(manualCode)}
                  disabled={looking || busy}
                  className="flex-none px-4"
                >
                  {looking ? '조회 중…' : '조회'}
                </Btn>
              </div>
            </Field>
          </div>
        </>
      )}

      {error ? (
        <div className="mt-3">
          <ErrorBlock message={error} />
        </div>
      ) : null}

      {/* 조회가 백그라운드로 넘어간 동안 — 진행률·단계 문구·빠져나갈 두 길 */}
      {pendingCode !== null ? (
        <Card flat className="mt-3">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 flex-none animate-spin rounded-full border-2 border-line border-t-accent motion-reduce:animate-none"
            />
            {/* 단계 문구는 **서버가 준 것**이다. 화면이 상태값으로 문장을 만들지 않는다. */}
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {pendingView.stage}
            </span>
            <span className="flex-none text-[13px] tabular-nums text-ink3">
              {pendingView.percent}%
            </span>
          </div>
          <LookupBar percent={pendingView.percent} />
          <div className="mt-2 flex min-w-0 items-center gap-2 text-[11.5px] text-ink3">
            <span className="flex-none font-semibold">바코드</span>
            <span className="min-w-0 flex-1 truncate tabular-nums" dir="ltr">
              {pendingCode}
            </span>
          </div>
          <div className="mt-2 text-[11px] leading-relaxed text-ink3">
            공개 제품 DB 에 없어 웹에서 찾고 있습니다 — <b>40초쯤</b> 걸립니다. 기다리지 않고
            바로 직접 입력으로 넘어가도 됩니다.
          </div>
          {/* 확정 → 취소 순서(§11). 폴링 중에도 눌린다 — 이게 이 카드의 존재 이유다 */}
          <BtnRow>
            <Btn onClick={goManual} disabled={busy}>
              직접 입력으로
            </Btn>
            <Btn variant="ghost" onClick={stopPolling} disabled={busy}>
              조회 그만두기
            </Btn>
          </BtnRow>
        </Card>
      ) : null}

      {notice ? (
        <div className="mt-3 rounded-xl bg-surface2 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink2">
          <span className="max-w-full break-keep [overflow-wrap:anywhere]">{notice}</span>
          {!draft ? (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => onManual(null)}
                className="text-[13px] font-medium text-accent"
              >
                직접 입력으로 등록하기
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {draft && product ? (
        <Card flat className="mt-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            {/* 제품명은 **외부 문자열**이다 — max-w-full + anywhere + 줄수 제한 셋이 필요하다 */}
            <b
              className="max-w-full min-w-0 flex-1 text-[14.5px] leading-snug [overflow-wrap:anywhere]"
              style={{
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
                overflow: 'hidden',
              }}
            >
              {draft.title}
            </b>
            <Badge tone="neutral">{product.barcode}</Badge>
          </div>
          {draft.servingLine ? (
            <div className="mt-1 text-[12px] text-ink3">{draft.servingLine}</div>
          ) : null}

          <NutritionCells draft={draft} />

          {/* 출처는 **반드시** 보인다(계약). 웹검색 추정값과 제품 표기값을 구분할 수 있어야 한다. */}
          <div className="mt-2 max-w-full text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
            {draft.sourceLine}
          </div>

          <div className="mt-3">
            <ClassifyBlock
              cuisine={cuisine}
              onCuisine={setCuisine}
              difficulty={difficulty}
              onDifficulty={setDifficulty}
              cookTime={cookTime}
              onCookTime={setCookTime}
              calories={calories}
              onCalories={setCalories}
              aiNote
              disabled={busy}
            />
          </div>

          {/* 확정 → 취소 순서(§11) */}
          {/* 확정 → 취소 순서(§11). 터치 타겟 44px 이라 `size="sm"` 을 쓰지 않는다 */}
          <BtnRow>
            <Btn onClick={register} disabled={busy}>
              레시피로 등록
            </Btn>
            <Btn variant="ghost" onClick={() => onManual(draft)} disabled={busy}>
              수정해서 등록
            </Btn>
          </BtnRow>
        </Card>
      ) : null}

      <div className="mt-3 text-[11px] leading-relaxed text-ink3">
        제품 바코드(EAN-13)를 읽어 제품명·1회 제공량·영양정보를 채웁니다. 등록된 제품 정보가
        없으면 웹에서 찾고(40초쯤), 그래도 없으면 직접 입력으로 넘어갑니다. 조리 시간은
        바코드로 알 수 없어 <b>직접 채워야</b> 추천에 걸립니다.
      </div>
    </div>
  )
}
