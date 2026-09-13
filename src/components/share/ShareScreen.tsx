'use client'

/**
 * S5 SNS 공유 카드 (데모 586~596행 · 가이드 전체).
 *
 * 레시피 한 건을 **인스타그램 세로 규격(1080×1350) 이미지 한 장**으로 만들어 밖으로 내보낸다.
 *
 * ── 이 화면이 지키는 것 ─────────────────────────────────────────────────────
 *
 * ① **미리보기와 저장본은 같은 노드다**(가이드 §3-1). 카드는 언제나 1080×1350 이고 화면에는
 *    `transform: scale()` 로만 줄여 보여 준다. 저장할 때는 같은 노드를 넘기고 복제본에만
 *    `transform:none` 을 덮어쓰므로 **줄바꿈·클램프가 100% 같다.**
 *
 * ② **PNG 는 탭하기 전에 만들어 둔다**(가이드 §6-1). `navigator.share()` 는 사용자 제스처
 *    안에서 호출돼야 한다 — 탭 → 생성(수 초) → share 순서로 하면 제스처가 소진돼
 *    `NotAllowedError` 로 거절된다. 그래서 카드 데이터가 확정되는 즉시 백그라운드로 만든다.
 *    **캡션 변경은 재생성 대상이 아니다** — 캡션은 이미지에 들어가지 않는다.
 *
 * ③ **폴백이 끝까지 있다**(Leader 판단 ②). 앱 → 웹 → 다운로드. 판정은 `shareTargets.ts`
 *    한 곳에서만 하고, 공유 불가 환경에서는 죽은 버튼을 남기지 않고 `이미지 저장` 을
 *    전폭 primary 로 승격한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Segmented from '@/components/common/Segmented'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, BtnRow, Card, ErrorBlock, Field, LoadingBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { goBackOr } from '@/components/common/navigation'
import { fetchRecipe } from '@/components/recipes/recipeActions'
import { SHARE_CAPTION_MAX, type RecipeDetailDto, type ShareKind } from '@/types/api'
import ShareCard from './ShareCard'
import VideoSharePane from './VideoSharePane'
import { recordShare } from './shareActions'
import { CARD_W, cardAriaLabel, defaultCaption } from './shareCardView'
import { loadThumbDataUrl, renderShareImage, type ShareImage } from './sharePng'
import {
  copyCaption,
  detectShareMode,
  downloadFile,
  shareFile,
  type ShareMode,
} from './shareTargets'

/**
 * 미리보기 폭 — **접히는 선에서 역산한 값**(가이드 §3-2).
 *
 * 412×780 에서 탭바(72) · 앱바(52) · 세그먼트(48) · 규격 한 줄(28) · 캡션(81) · 버튼(60) 을
 * 빼면 미리보기에 431px 이 남고, 그 높이로 가능한 최대 폭이 345px 이다. 여유를 두어 328px.
 * 세 폭(360·390·412)에서 **미리보기가 똑같아진다** — 기기마다 카드 크기가 달라 보이면
 * 사용자가 "왜 다르지"를 먼저 묻는다.
 *
 * ⚠️ 데모(폭 380px)를 그대로 쓰면 CTA 가 접히는 선 밖으로 밀린다. 데모는 스택 화면에서
 * **탭바를 숨기지만**(1045행) 실제 앱의 `(app)/layout.tsx` 는 모든 경로에 탭바를 그린다.
 */
const PREVIEW_MAX_W = 328

const KIND_OPTIONS: readonly { value: ShareKind; label: string }[] = [
  { value: 'IMAGE', label: '이미지 카드' },
  { value: 'VIDEO', label: '원본 영상' },
] as const

export default function ShareScreen({ id }: { id: string }) {
  const router = useRouter()
  const { message, show } = useToast()

  const [recipe, setRecipe] = useState<RecipeDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<ShareKind>('IMAGE')
  const [caption, setCaption] = useState('')

  const [thumb, setThumb] = useState<string | null>(null)
  /** 썸네일 시도가 **끝났는지**. 끝나기 전에 캡처하면 배경이 빈 카드가 저장된다. */
  const [thumbSettled, setThumbSettled] = useState(false)

  const [scale, setScale] = useState(PREVIEW_MAX_W / CARD_W)
  const [png, setPng] = useState<ShareImage | null>(null)
  const [genError, setGenError] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [mode, setMode] = useState<ShareMode | null>(null)
  const [busy, setBusy] = useState(false)
  /** `다시 시도` 카운터 — 재생성의 세 조건 중 하나(가이드 §6-1). */
  const [attempt, setAttempt] = useState(0)

  const wrapRef = useRef<HTMLDivElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  /** 이미 만든 카드의 입력 지문. 형식을 오갈 때 같은 그림을 다시 만들지 않는다. */
  const madeForRef = useRef<string | null>(null)

  // ── 레시피 ────────────────────────────────────────────────────────────
  const load = useCallback(() => {
    let alive = true
    setLoading(true)
    setError(null)
    fetchRecipe(id)
      .then((r) => {
        if (!alive) return
        setRecipe(r)
        // **사용자가 지우면 빈 채로 둔다** — 되돌리지 않는다. 지운 것은 의도다.
        // 그래서 기본값은 로드 시점 한 번만 넣는다.
        setCaption(defaultCaption(r.title))
        if (!r.hasVideo) setKind('IMAGE')
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  useEffect(() => load(), [load])

  // ── 썸네일 → data URL ─────────────────────────────────────────────────
  useEffect(() => {
    if (recipe === null) return
    setThumbSettled(false)
    if (!recipe.hasThumb) {
      setThumb(null)
      setThumbSettled(true)
      return
    }
    const ac = new AbortController()
    loadThumbDataUrl(recipe.id, ac.signal)
      .then((dataUrl) => {
        setThumb(dataUrl)
        setThumbSettled(true)
      })
      .catch(() => {
        // 취소(다른 레시피로 이동)면 여기서 끝. 실패는 `loadThumbDataUrl` 이 null 로 접는다.
      })
    return () => ac.abort()
  }, [recipe])

  // ── 미리보기 배율 ─────────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const update = () => setScale(el.clientWidth / CARD_W)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [recipe, kind])

  // ── 카드 이미지 생성 ──────────────────────────────────────────────────
  //
  // 재생성 조건은 셋뿐이다: ① 레시피 로드 완료 ② 썸네일 준비 ③ `다시 시도`.
  // 캡션은 이미지에 들어가지 않으므로 여기 없다.
  useEffect(() => {
    if (recipe === null || !thumbSettled || kind !== 'IMAGE') return
    const node = cardRef.current
    if (node === null) return

    const key = `${recipe.id}:${thumb === null ? 'plain' : 'thumb'}:${attempt}`
    if (madeForRef.current === key) return

    let alive = true
    setPng(null)
    setGenError(null)
    setElapsed(0)
    // 1초 간격 카운트업은 탭이 백그라운드로 가면 밀린다 — 실제 경과 시각으로 다시 잰다
    // (`GeneratingBlock` 과 같은 처리).
    const started = Date.now()
    const timer = setInterval(() => {
      if (alive) setElapsed(Math.floor((Date.now() - started) / 1000))
    }, 1000)

    renderShareImage(node, { hasThumb: thumb !== null, title: recipe.title })
      .then((img) => {
        if (!alive) return
        madeForRef.current = key
        setPng(img)
        // 판정은 **실제 File 로, PNG 준비 이후에만** 한다. `navigator` 는 서버에 없고,
        // 형식(png/jpeg)에 따라 답이 달라진다.
        setMode(detectShareMode(img.file))
      })
      .catch((e) => {
        if (alive) setGenError(errorMessage(e))
      })
      .finally(() => clearInterval(timer))

    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [recipe, thumb, thumbSettled, kind, attempt])

  const ready = png !== null
  /**
   * `공유하기` 는 **처음부터 자리를 차지한 채 비활성**으로 있다가 준비 시점에 사라지거나
   * 켜진다. 없던 버튼이 나타나는 것은 괜찮지만 **있던 버튼이 사라지는 것은 나쁘다** —
   * 그래서 판정 전에는 보이는 쪽으로 둔다(가이드 §5·§6-4).
   */
  const shareVisible = !ready || mode !== 'download'

  const record = useCallback(
    (file: File | null) => {
      if (recipe === null) return
      // **공유가 먼저, 기록이 나중**(가이드 §7). 실패해도 공유를 되돌리지 않는다.
      void recordShare(recipe.id, { kind: 'IMAGE', caption, file }).catch(() =>
        show('공유 기록을 남기지 못했습니다'),
      )
    },
    [caption, recipe, show],
  )

  async function onSave() {
    if (png === null || busy) return
    setBusy(true)
    try {
      downloadFile(png.file)
      // 캡션은 파일에 딸려 가지 못한다 — 클립보드로 건넨다. 막혀 있으면 조용히 줄인다.
      const copied = await copyCaption(caption)
      show(copied ? '이미지를 저장했어요 · 캡션을 복사했습니다' : '이미지를 저장했어요')
      record(png.file)
    } finally {
      setBusy(false)
    }
  }

  async function onShare() {
    if (png === null || recipe === null || busy) return
    setBusy(true)
    try {
      const outcome = await shareFile(png.file, { title: recipe.title, text: caption })
      // **취소는 실패가 아니다.** 오류 문구를 띄우지 않고 버튼도 그대로 살려 둔다 —
      // Blob 이 이미 손에 있으므로 다시 누르면 재생성 없이 바로 열린다.
      if (outcome.kind === 'cancelled') return
      if (outcome.kind === 'retry') {
        show('다시 눌러 주세요')
        return
      }
      if (outcome.kind === 'downloaded') {
        const copied = await copyCaption(caption)
        show(
          outcome.fallback
            ? '공유 시트를 열지 못해 이미지를 저장했습니다'
            : copied
              ? '이미지를 저장했어요 · 캡션을 복사했습니다'
              : '이미지를 저장했어요',
        )
      }
      record(png.file)
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const ariaLabel = useMemo(
    () => (recipe === null ? '공유 카드 미리보기' : cardAriaLabel(recipe.title, recipe.calories)),
    [recipe],
  )

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface pl-1.5 pr-1.5">
        <button
          type="button"
          onClick={() => goBackOr(router, `/recipes/${id}`)}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">SNS 공유</h1>
      </header>

      <div className="min-w-0 px-4 pb-10">
        {loading ? (
          <LoadingBlock label="레시피를 불러오는 중…" />
        ) : error !== null ? (
          <ErrorBlock message={error} onRetry={load} />
        ) : recipe !== null ? (
          <>
            {/* **영상이 없으면 세그먼트 줄 자체가 없다**(가이드 §6-3). 고를 수 없는 선택지를
                라디오로 내놓는 것은 잘못된 의미이고, 칸이 하나뿐인 세그먼트는 선택지처럼
                보이지만 아무 일도 안 하는 거짓 컨트롤이다. */}
            {recipe.hasVideo ? (
              <div className="mb-3">
                <Segmented
                  options={KIND_OPTIONS}
                  value={kind}
                  onChange={setKind}
                  ariaLabel="공유 형식"
                />
              </div>
            ) : null}

            {kind === 'IMAGE' ? (
              <>
                {/* 래퍼가 1080px 을 가둔다 — 카드는 `position:absolute` 라 레이아웃에
                    참여하지 않고, `overflow:hidden` 이 페이지 폭을 지킨다.
                    ⚠️ 그래서 뷰포트 전수 검사 스크립트가 이 안을 **이탈로 오탐**한다.
                    진짜 판정은 `documentElement.scrollWidth === clientWidth` 다(가이드 §12-8). */}
                <div
                  ref={wrapRef}
                  role="img"
                  aria-label={ariaLabel}
                  className="relative mx-auto aspect-[1080/1350] w-[min(100%,328px)] overflow-hidden rounded-[14px] bg-[#1a1a1a]"
                >
                  <ShareCard
                    cardRef={cardRef}
                    recipe={recipe}
                    thumbDataUrl={thumb}
                    scale={scale}
                  />
                </div>
                {/* **배율(30%)은 적지 않는다** — 기기 폭이 달라지면 거짓말이 되고 쓸모도 없다.
                    필요한 것은 "저장되는 것은 이것보다 크다"와 "규격이 맞다" 둘뿐이다. */}
                <p className="mt-2 text-center text-[12.5px] text-ink3">
                  실제 크기 1080 × 1350 · 인스타그램 세로 규격
                </p>
              </>
            ) : (
              <VideoSharePane recipe={recipe} caption={caption} onToast={show} />
            )}

            <Field label="캡션" htmlFor="share-caption" className="mt-3">
              <input
                id="share-caption"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={SHARE_CAPTION_MAX}
                // `min-w-0` 이 빠지면 input 하나가 페이지 전체를 뷰포트보다 넓게 만든다
                // ([[mobile-viewport-checklist]] 의 가장 큰 함정).
                className="h-[46px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 text-[14px] outline-none focus:border-accent"
              />
            </Field>

            {kind === 'IMAGE' ? (
              <>
                <BtnRow>
                  <Btn
                    variant={shareVisible ? 'ghost' : 'primary'}
                    onClick={() => void onSave()}
                    disabled={!ready || busy}
                  >
                    이미지 저장
                  </Btn>
                  {shareVisible ? (
                    <Btn onClick={() => void onShare()} disabled={!ready || busy}>
                      {ready ? '공유하기' : '이미지 만드는 중…'}
                    </Btn>
                  ) : null}
                </BtnRow>

                {/* 생성이 2초를 넘으면 **화면이 멈춘 것처럼 보이지 않게** 경과를 띄운다.
                    숫자는 `aria-hidden` 이다 — 1초마다 바뀌는 값을 읽히면 정작 무엇을
                    기다리는지 안 들린다(`GeneratingBlock` 과 같은 처리). */}
                {!ready && genError === null && elapsed >= 2 ? (
                  <p aria-hidden="true" className="mt-2 text-center text-xs tabular-nums text-ink3">
                    경과 {elapsed}초
                  </p>
                ) : null}

                {genError !== null ? (
                  <Card flat className="mt-3">
                    <div className="break-keep text-[13px]">
                      이미지를 만들지 못했습니다 · {genError}
                    </div>
                    {/* **막다른 길을 만들지 않는다**(`IngestProgress` 규칙 ③). */}
                    <Btn
                      variant="ghost"
                      onClick={() => setAttempt((n) => n + 1)}
                      className="mt-3 w-full"
                    >
                      다시 시도
                    </Btn>
                  </Card>
                ) : null}

                <p className="mt-2 text-[12px] leading-relaxed text-ink3">
                  {!ready
                    ? '카드 이미지를 만드는 중입니다. 다 되면 저장·공유를 누를 수 있어요.'
                    : shareVisible
                      ? '앱에서는 공유 시트로 바로 올릴 수 있습니다.'
                      : '이 브라우저는 파일 공유를 지원하지 않습니다 — 이미지를 저장해 올려 주세요.'}
                </p>
              </>
            ) : null}
          </>
        ) : null}
      </div>
      <Toast message={message} />
    </>
  )
}
