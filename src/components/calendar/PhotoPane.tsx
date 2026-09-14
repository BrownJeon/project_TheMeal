'use client'

/**
 * 기록 시트의 **사진 촬영** 탭 (데모 S11 `#pane-photo`, 설계안 §7-5 · task-013).
 *
 * ── 흐름 4단계 ───────────────────────────────────────────────────────────────
 *   idle ──(촬영/선택)──▶ estimating ──(200)──▶ ready ──(저장)──▶ 닫힘 + 달력 갱신
 *                             └──(실패/시간초과)──▶ error ──(다시 시도 | 직접 입력으로)
 *                             └──(취소)──────────▶ idle (문구 없음)
 *
 * ── 모드 둘, 탭은 하나 (task-013) ───────────────────────────────────────────
 * `음식 사진` 은 모델이 **양과 영양을 추정**하고, `주문내역` 은 배달앱 스크린샷에서
 * **인쇄된 메뉴명·수량만 읽는다**(영양은 그 뒤 항목마다 웹검색으로 채운다). 새 탭을 만들지
 * 않는 이유는 그 뒤가 전부 같아서다 — 같은 항목 편집 UI, 같은 저장 경로(`createLog` +
 * `photoPath` + `items`). 갈라지는 것은 **무엇을 읽었는지 말하는 문구**(`photoModeCopy`)와
 * **영양을 어디서 얻는지**(`useNutritionFill`)뿐이다.
 *
 * ── 🔴 `0kcal` 이 두 가지 뜻이다 ────────────────────────────────────────────
 * 주문내역 응답에는 숫자가 하나도 없어 항목이 전부 0 으로 시작한다. 그것을 그냥 `0 kcal` 로
 * 그리면 사용자는 **아직 안 찾은 것인지, 찾았는데 0 인지** 알 수 없다. 그래서 항목마다
 * 상태(`OrderFillStatus`)를 따로 들고 글자로 보여 준다 — 상태를 값(`PhotoEditItem`)에 섞지
 * 않는 이유는 `orderItems.ts` 머리말에 있다.
 *
 * ── 사진은 저장 전까지 `MealLog` 가 아니다 (Leader 판단 ④) ───────────────────
 * `POST /api/meals/photo` 는 파일을 `users/<id>/photos/` 에 저장하고 **분석만** 돌려준다.
 * 기록이 되는 것은 사용자가 `기록 저장` 을 눌러 `MealLog.photoPath` 로 이어질 때다.
 *
 * ── 앱/웹 분기를 두지 않는다 (가이드 §8-8) ───────────────────────────────────
 * CLAUDE.md 가 분기를 허용한 세 곳 중 카메라가 여기지만, 이 코드베이스는 이미 두 번
 * "분기 없음"을 택했고 그게 맞다(`ProfileAvatar` · `BarcodeScanner`) — 안드로이드 WebView 도
 * 같은 Chromium 이라 `<input type="file">` 이 그대로 동작한다. 다만 `capture` 를 붙이면
 * **갤러리 선택지가 사라지므로** 입구를 촬영·앨범 둘로 나눈다(주문내역은 앨범이 먼저다).
 * `@capacitor/*` 를 import 하지 마라 — Phase 7 전까지 의존성이 없고 웹 빌드가 깨진다.
 */
import { useEffect, useRef, useState } from 'react'
import GeneratingBlock from '@/components/recommend/GeneratingBlock'
import Segmented from '@/components/common/Segmented'
import { Badge, Btn, BtnRow, Card, EmptyBlock, ErrorBlock, Field } from '@/components/common/ui'
import { createLog } from '@/components/common/mealActions'
import { errorMessage, isAbort } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
import { MEAL_SLOTS, SLOT_LABEL, type MealPhotoMode, type MealSlot } from '@/types/api'
import OrderFillBar from '@/components/common/OrderFillBar'
import PhotoItemCard from './PhotoItemCard'
import {
  PHOTO_MAX_BYTES,
  PHOTO_TIMEOUT_MS,
  estimatePhoto,
  isToolUnavailable,
  readOrderScreenshot,
  startDeadline,
  type PhotoDeadline,
} from './photoActions'
import {
  PHOTO_ITEMS_MAX,
  emptyItem,
  itemsFromEstimate,
  mealNameOf,
  namedItems,
  sumItems,
  toMealItems,
  type PhotoEditItem,
} from './photoItems'
import {
  ORDER_FILL_NOTE,
  isUnfilled,
  itemsFromOrder,
  statusAfterChange,
  unfilledWarning,
  withOrderLookup,
  type OrderFillStatus,
} from './orderItems'
import { MODE_COPY, MODE_OPTIONS } from './photoModeCopy'
import { useNutritionFill } from '@/components/common/useNutritionFill'

const SLOT_OPTIONS = MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))

const MACRO_LEGEND = [
  { key: 'carbG', label: '탄', color: 'var(--carb)' },
  { key: 'proteinG', label: '단', color: 'var(--protein)' },
  { key: 'fatG', label: '지', color: 'var(--fat)' },
] as const

type Stage =
  | { kind: 'idle' }
  | { kind: 'estimating' }
  | { kind: 'ready' }
  /** `retryable:false` 는 **다시 눌러도 안 되는 일**이다(503 = AI 도구 로그인 만료). */
  | { kind: 'error'; message: string; retryable: boolean }

export default function PhotoPane({
  date,
  slot,
  onSlot,
  onClose,
  onSaved,
  onManual,
  onToast,
}: {
  date: string
  /** 끼니는 시트가 들고 있는 값이다 — 탭을 오가도 고른 끼니가 유지된다. */
  slot: MealSlot
  onSlot: (slot: MealSlot) => void
  onClose: () => void
  onSaved: (message: string) => void
  /** 분석이 실패했을 때의 길 — **지금은 이 길이 유일하게 도는 길이다**(CLI 인증 만료). */
  onManual: () => void
  onToast: (message: string) => void
}) {
  const [mode, setMode] = useState<MealPhotoMode>('food')
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [preview, setPreview] = useState<string | null>(null)
  const [photoPath, setPhotoPath] = useState<string | null>(null)
  const [items, setItems] = useState<PhotoEditItem[]>([])
  /** 항목 id → 영양 채우기 상태. **값으로는 못 하는 구분**을 여기서 한다. */
  const [fillStatus, setFillStatus] = useState<Record<string, OrderFillStatus>>({})
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** 방금 추가한 항목 — 그 카드가 마운트될 때 이름 칸으로 커서가 간다. */
  const [focusId, setFocusId] = useState<string | null>(null)

  const cameraRef = useRef<HTMLInputElement>(null)
  const albumRef = useRef<HTMLInputElement>(null)
  const deadlineRef = useRef<PhotoDeadline | null>(null)
  /** `다시 시도` 가 같은 사진으로 돌 수 있게 들고 있는다 — 실패하면 서버가 파일을 지운다. */
  const fileRef = useRef<File | null>(null)
  /** `URL.createObjectURL` 은 **직접 해제해야** 한다. state 로만 들면 해제 시점을 놓친다. */
  const previewRef = useRef<string | null>(null)
  /**
   * 항목 id → **주문 수량**(주문내역 모드 전용). 저장되지 않는 값이라 항목에 넣지 않는다.
   *
   * state 가 아니라 ref 인 이유: 이 값을 읽는 곳이 전부 **콜백**(자동 채우기의 `onFound`,
   * 돋보기 클릭)이라 화면에 그릴 일이 없고, state 로 두면 **캐시가 0.01초에 답할 때**
   * 아직 커밋 전인 빈 map 을 읽어 수량이 조용히 1 로 접힌다 — `콜라 ×2` 가 한 캔이 된다.
   */
  const quantityRef = useRef<Record<string, number>>({})

  const copy = MODE_COPY[mode]

  const setStatus = (id: string, status: OrderFillStatus) =>
    setFillStatus((prev) => (prev[id] === status ? prev : { ...prev, [id]: status }))

  /**
   * 영양 채우기는 **한 번에 하나씩** 돈다(Leader 판단 ①-정정 — 서버가 동시성 1의 직렬 큐다).
   * 이름은 훅이 `nameOf` 로 **보낼 때** 묻는다 — 그 사이에 사용자가 고친 이름으로 찾는 것이
   * 맞다. 그래서 여기 넘기는 콜백들은 매 렌더 새로 만들어져도 된다(훅이 최신본만 본다).
   */
  const fill = useNutritionFill({
    nameOf: (id) => {
      const found = items.find((it) => it.id === id)
      if (found) return found.name
      // **`null` 은 "그런 id 를 모른다"** 는 뜻이다(읽은 직후라 아직 커밋 전). 목록이 이미
      // 있는데 없는 id 면 사용자가 지운 것이므로 `''` 로 답해 건너뛰게 한다.
      return items.length === 0 ? null : ''
    },
    onStatus: setStatus,
    onFound: (id, dto) =>
      setItems((prev) =>
        prev.map((it) => (it.id === id ? withOrderLookup(it, dto, quantityRef.current[id] ?? 1) : it)),
      ),
    onDone: (message) => onToast(message),
  })

  useEffect(
    () => () => {
      deadlineRef.current?.cancel()
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    },
    [],
  )

  function dropPreview() {
    fill.cancel()
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = null
    fileRef.current = null
    setPreview(null)
    setPhotoPath(null)
    setItems([])
    quantityRef.current = {}
    setFillStatus({})
  }

  /** 모드를 바꾸면 **읽던 것을 전부 버린다** — 모드가 다르면 읽은 결과의 뜻이 다르다. */
  function changeMode(next: MealPhotoMode) {
    if (next === mode) return
    deadlineRef.current?.cancel()
    dropPreview()
    setSaveError(null)
    setStage({ kind: 'idle' })
    setMode(next)
  }

  function run(file: File) {
    fileRef.current = file
    const url = URL.createObjectURL(file)
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = url
    fill.cancel()
    setPreview(url)
    setPhotoPath(null)
    setItems([])
    quantityRef.current = {}
    setFillStatus({})
    setSaveError(null)
    setStage({ kind: 'estimating' })

    // 마감시한은 두 모드가 같다 — 서버가 같은 비전 상한(120초)을 쓴다.
    const deadline = startDeadline(PHOTO_TIMEOUT_MS)
    deadlineRef.current = deadline
    const forMode = mode
    void (async () => {
      try {
        if (forMode === 'order') {
          const dto = await readOrderScreenshot(file, deadline.signal)
          const seed = itemsFromOrder(dto.items)
          setPhotoPath(dto.photoPath)
          setItems(seed.items)
          quantityRef.current = seed.quantities
          setFillStatus(seed.status)
          setStage({ kind: 'ready' })
          if (seed.items.length === 0) {
            // **빈 결과는 오류가 아니다**(판단 ④) — 직접 입력으로 잇는다.
            onToast('주문내역에서 메뉴를 찾지 못했어요 — 항목을 직접 추가해 주세요')
          } else {
            // 메뉴가 나오는 즉시 목록을 보여 주고, 영양은 그 뒤에 하나씩 채운다(판단 ①).
            // 이름을 함께 넘기는 이유: 이 시점에는 화면이 아직 커밋 전이라 `nameOf` 가
            // 이 항목들을 모른다(훅 머리말 참고).
            fill.start(seed.items.map((it) => ({ id: it.id, name: it.name })))
          }
          return
        }
        const dto = await estimatePhoto(file, deadline.signal)
        setPhotoPath(dto.photoPath)
        setItems(itemsFromEstimate(dto.items))
        setStage({ kind: 'ready' })
        if (dto.items.length === 0) {
          onToast('사진에서 음식을 찾지 못했어요 — 항목을 직접 추가해 주세요')
        }
      } catch (e) {
        if (isAbort(e)) {
          // 시간 초과는 이유를 말하고, 사용자가 누른 취소는 **아무 문구 없이** 되돌린다.
          if (deadline.timedOut()) {
            setStage({ kind: 'error', message: MODE_COPY[forMode].timeoutMessage, retryable: true })
          } else {
            dropPreview()
            setStage({ kind: 'idle' })
          }
          return
        }
        setStage({ kind: 'error', message: errorMessage(e), retryable: !isToolUnavailable(e) })
      } finally {
        deadline.dispose()
        deadlineRef.current = null
      }
    })()
  }

  function pick(file: File | null | undefined) {
    if (!file) return
    if (file.size > PHOTO_MAX_BYTES) {
      onToast(`사진은 ${Math.round(PHOTO_MAX_BYTES / (1024 * 1024))}MB 이하여야 합니다`)
      return
    }
    run(file)
  }

  const openPicker = (from: 'camera' | 'album') =>
    (from === 'camera' ? cameraRef : albumRef).current?.click()

  /** 같은 파일을 다시 고를 수 있게 비운다 — 안 비우면 두 번째 선택에서 `change` 가 안 뜬다. */
  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    pick(e.target.files?.[0])
    e.target.value = ''
  }

  function toManual() {
    // 저장 전이라 `MealLog` 가 아니다 — 화면에서 사진을 버린다(서버 파일 정리는 서버 몫).
    deadlineRef.current?.cancel()
    dropPreview()
    setStage({ kind: 'idle' })
    onManual()
  }

  function addItem() {
    if (items.length >= PHOTO_ITEMS_MAX) {
      onToast(`항목은 최대 ${PHOTO_ITEMS_MAX}개까지 담을 수 있어요`)
      return
    }
    const next = emptyItem()
    // 추가하고 나서 어디를 눌러야 하는지 찾게 두지 않는다 — 새 이름 칸으로 커서를 옮긴다.
    // `autoFocus` 는 **마운트 시점**에 걸리는데 새 카드가 바로 그때 생긴다. `requestAnimationFrame`
    // 으로 DOM 을 뒤져 옮기는 방식은 React 커밋과 경쟁해서 실제로 놓쳤다(하네스 실측).
    setFocusId(next.id)
    setItems((prev) => [...prev, next])
  }

  /**
   * 항목 편집 — 값과 **상태**를 함께 옮긴다. 사용자가 영양을 직접 채웠으면 `못 찾았어요`
   * 안내를 지우고, 돋보기로 다시 찾았으면 `found` 로 올린다(`statusAfterChange`).
   */
  function changeItem(prev: PhotoEditItem, next: PhotoEditItem) {
    setItems((list) => list.map((p) => (p.id === prev.id ? next : p)))
    if (mode !== 'order') return
    setFillStatus((map) => {
      const cur = map[prev.id]
      const after = statusAfterChange(cur, prev, next)
      if (after === cur) return map
      const copied = { ...map }
      if (after === undefined) delete copied[prev.id]
      else copied[prev.id] = after
      return copied
    })
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((p) => p.id !== id))
    delete quantityRef.current[id]
    setFillStatus((prev) => {
      if (!(id in prev)) return prev
      const copied = { ...prev }
      delete copied[id]
      return copied
    })
  }

  function save() {
    const named = namedItems(items)
    if (named.length === 0) {
      setSaveError('음식 이름을 입력해 주세요')
      return
    }
    // **저장하는 합계는 저장하는 항목의 합**이다. 화면 합계(이름 빈 항목 포함)를 그대로
    // 보내면 기록의 칼로리와 `items` 가 어긋나, 나중에 양을 고칠 때 근거가 맞지 않는다.
    const totals = sumItems(named)
    const dropped = items.length - named.length
    fill.cancel()
    setBusy(true)
    setSaveError(null)
    void (async () => {
      try {
        await createLog({
          date,
          slot,
          name: mealNameOf(items),
          source: 'PHOTO',
          photoPath,
          items: toMealItems(named),
          ...totals,
        })
        onSaved(
          `${named.length}개 항목 · ${fmtNum(totals.calories)} kcal로 기록했습니다` +
            (dropped > 0 ? ` · 이름이 빈 항목 ${dropped}개는 뺐습니다` : ''),
        )
      } catch (e) {
        setSaveError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    })()
  }

  const totals = sumItems(items)
  const filling = fill.run !== null
  const unfilledNote =
    mode === 'order' && !filling
      ? unfilledWarning(namedItems(items).filter((it) => isUnfilled(fillStatus[it.id])).length)
      : null

  /**
   * 끼니는 세 탭이 같은 상태를 나눠 쓴다 — 탭을 오가도 고른 끼니가 유지된다.
   *
   * **위치는 늘 확정 버튼 바로 위**다. 다른 두 탭처럼 맨 위에 두면 412px 실측에서
   * 첫 항목 카드 하단이 패널 상단 기준 **818px** 이 돼 시트 첫 화면(88dvh = 785px)을
   * 벗어난다 — "AI 가 뭘 읽었는지"가 안 보이는 것이 이 화면에서 가장 나쁜 결과다.
   * 데모(866행)의 사진 탭에도 끼니 칸이 없고 미리보기는 4:3 이다. 기능은 살리고
   * 데모의 첫 화면 구성을 지키는 자리가 여기다(끼니 아래로 내리면 750px).
   */
  const slotField = (
    <Field label="끼니">
      <Segmented options={SLOT_OPTIONS} value={slot} onChange={onSlot} ariaLabel="끼니" />
    </Field>
  )

  return (
    <div className="mt-3 flex min-w-0 flex-col gap-2.5">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={albumRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />

      {preview ? (
        <div className="relative min-w-0">
          {/* 사진 내용은 아래 항목 목록이 글자로 말한다 — 여기 `alt` 는 비운다. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL 이라 next/image 최적화 프록시를 태울 수 없다 */}
          <img src={preview} alt="" className="block aspect-[4/3] w-full rounded-[14px] object-cover" />
          {/* 분석 중에는 바꿀 수 없고, **다시 눌러도 안 되는 실패**(503 도구 로그인 만료)에서는
              다시 고르는 것도 재시도라 길을 열지 않는다 — 열어 두면 사용자가 몇 번이고 찍는다. */}
          {stage.kind === 'estimating' || (stage.kind === 'error' && !stage.retryable) ? null : (
            <button
              type="button"
              onClick={() => openPicker(copy.primaryPick)}
              className="absolute bottom-2 right-2 inline-flex h-11 items-center rounded-xl bg-black/45 px-3 text-[13px] font-semibold text-white"
            >
              {copy.retakeLabel}
            </button>
          )}
        </div>
      ) : null}

      {stage.kind === 'idle' ? (
        <>
          {/* 모드는 **무엇을 올리는지**를 정한다 — 아래 버튼 문구·안내·결과 해석이 전부 이
              선택에 달려 있으므로 맨 위에 둔다. 분석이 시작되면 사라진다(모드를 바꾸면
              읽던 것을 버려야 하는데, 기다린 30초를 무르게 하는 길을 열어 둘 이유가 없다). */}
          <Field label="사진 종류">
            <Segmented
              options={MODE_OPTIONS}
              value={mode}
              onChange={changeMode}
              ariaLabel="사진 종류"
            />
          </Field>
          {slotField}
          <div className="grid gap-2">
            <Btn onClick={() => openPicker(copy.primaryPick)}>{copy.primaryLabel}</Btn>
            <Btn variant="ghost" onClick={() => openPicker(copy.secondaryPick)}>
              {copy.secondaryLabel}
            </Btn>
          </div>
          <p className="text-[11px] leading-relaxed text-ink3">{copy.idleHint}</p>
        </>
      ) : null}

      {stage.kind === 'estimating' ? (
        <GeneratingBlock
          label={copy.generatingLabel}
          hint={copy.generatingHint}
          onCancel={() => deadlineRef.current?.cancel()}
        />
      ) : null}

      {stage.kind === 'error' ? (
        <>
          <ErrorBlock message={stage.message} />
          <BtnRow>
            {stage.retryable ? (
              <Btn onClick={() => fileRef.current && run(fileRef.current)}>다시 시도</Btn>
            ) : null}
            {/* 재시도가 없는 실패에서는 이것이 **유일한 길**이다 — ghost 로 두면 흰 바탕에
                테두리만 남아 길이 있다는 것이 안 보인다(412px 스크린샷에서 실제로 그랬다). */}
            <Btn variant={stage.retryable ? 'ghost' : 'primary'} onClick={toManual}>
              직접 입력으로
            </Btn>
          </BtnRow>
        </>
      ) : null}

      {stage.kind === 'ready' ? (
        <>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{copy.readyTitle}</b>
            <Badge tone={copy.badgeTone}>{copy.badgeText}</Badge>
          </div>
          <p className="text-[11px] leading-relaxed text-ink3">{copy.readyHint}</p>

          {/* 한 번에 하나씩 찾으므로 **어디까지 왔는지**를 보여 준다(메뉴 3개면 100초쯤 걸린다). */}
          {/* `key` 로 항목마다 새로 마운트한다 — 경과 초를 0 부터 다시 세는 유일한 자리다. */}
          {fill.run ? (
            <OrderFillBar key={fill.run.index} run={fill.run} onCancel={fill.cancel} />
          ) : null}

          {/* 토스트는 사라진다 — 항목이 하나도 없는 화면은 **왜 비었는지**를 계속 말해야 한다. */}
          {items.length === 0 ? <EmptyBlock>{copy.emptyHint}</EmptyBlock> : null}

          <div className="min-w-0">
            {items.map((it, i) => {
              const status = mode === 'order' ? fillStatus[it.id] : undefined
              return (
                <PhotoItemCard
                  key={it.id}
                  item={it}
                  index={i}
                  onChange={(next) => changeItem(it, next)}
                  onRemove={() => removeItem(it.id)}
                  onToast={onToast}
                  autoFocus={it.id === focusId}
                  // 돋보기도 자동 채우기와 **같은 규칙**을 쓴다 — 주문 수량을 곱한다.
                  applyLookup={
                    mode === 'order'
                      ? (target, dto) => withOrderLookup(target, dto, quantityRef.current[target.id] ?? 1)
                      : undefined
                  }
                  note={status ? ORDER_FILL_NOTE[status] : null}
                  searchDisabled={status === 'searching'}
                />
              )
            })}
          </div>

          <button
            type="button"
            onClick={addItem}
            className="inline-flex h-11 items-center self-start px-0.5 text-[13.5px] font-semibold text-accent"
          >
            + 항목 추가
          </button>

          {/* 저장을 막지는 않는다 — 영양을 모르는 채로 "뭘 먹었는지"만 남기는 것도 기록이다.
              다만 **합계가 왜 낮은지**는 말해야 한다(0 이 "0kcal"로 읽히면 안 된다). */}
          {unfilledNote ? (
            <div className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12px] leading-relaxed text-warn">
              {unfilledNote}
            </div>
          ) : null}

          <Card flat>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="text-ink2">합계</span>
              <span className="min-w-0">
                <b className="text-xl tabular-nums">{fmtNum(totals.calories)}</b>{' '}
                <span className="text-xs text-ink3">kcal</span>
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink2">
              {MACRO_LEGEND.map((m) => (
                <span key={m.key} className="whitespace-nowrap">
                  <b
                    className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px]"
                    style={{ background: m.color }}
                    aria-hidden="true"
                  />
                  {m.label} <span className="tabular-nums">{totals[m.key]}</span>g
                </span>
              ))}
            </div>
          </Card>

          {slotField}

          {saveError ? <ErrorBlock message={saveError} /> : null}

          <BtnRow>
            {/* 찾는 중에 저장하면 아직 채워지지 않은 항목이 0 으로 박힌다 — 위의 진행 줄이
                `나머지 검색 취소` 로 나가는 길을 함께 보여 주고 있다. */}
            <Btn onClick={save} disabled={busy || filling}>
              기록 저장
            </Btn>
            <Btn variant="ghost" onClick={onClose} disabled={busy}>
              취소
            </Btn>
          </BtnRow>

          <div className="text-[11px] leading-relaxed text-ink3">{copy.footerNote}</div>
        </>
      ) : null}
    </div>
  )
}
