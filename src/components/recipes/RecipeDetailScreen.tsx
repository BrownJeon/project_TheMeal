'use client'

/**
 * 레시피 상세 (데모 S4).
 *
 * **순서가 규칙이다**: 영상(4:5) → 영양 → 조리 순서 → 재료 → 내 평가
 * (2026-09-12 실사용 피드백 1-4). 세로 미디어를 쓰면 그 아래가 접히는 선(≈780px) 밖으로
 * 밀리므로 무엇을 먼저 둘지가 화면의 전부다 — 2026-09-11 에는 재료·조리순서를 앞으로
 * 뺐고(설계안 §11 "내용과 영상이 안 나온다"), 실제로 써 본 사용자가 이 순서를 요청했다.
 * **영상과 재료 사이의 분류 칩 줄은 제거**했고, `분류 고치기` 와 `AI가 채운 값` 배지는
 * 영양 블록 아래로 옮겼다(없애면 분류가 빈 레시피가 추천에 영영 안 걸린다, §7-1(4)).
 *
 * 보유/부족은 **서버가 재고와 대조해 준 `owned`** 를 그대로 그린다. 화면이 다시
 * 판정하면 장보기·폐기로 재고가 바뀌었을 때 되돌리는 경로가 빠진다. 냉장고 등록은
 * Phase 4 라 **지금은 전부 '부족'으로 나오는 것이 정상**이다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmButton from '@/components/common/ConfirmButton'
import Toast, { useToast } from '@/components/common/Toast'
import {
  Badge,
  Btn,
  BtnRow,
  Card,
  EmptyBlock,
  ErrorBlock,
  LoadingBlock,
  Section,
  SectionHeader,
} from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import { fmtNum } from '@/components/common/format'
// Phase 4 — 재료 총액·장보기. 둘 다 **재고에서 파생되는 값**이라 냉장고·장보기 쪽에 둔다.
import RecipeCostCard from '@/components/fridge/RecipeCostCard'
import CreateShoppingListButton from '@/components/shopping/CreateShoppingListButton'
import { fmtDurationSec } from './ingestView'
import { MediaSurface } from './RecipeMedia'
import { macroTotals } from './nutritionScale'
import { activeStepIndex, canSeekStep, stepAtSec } from './stepSeek'
import { RateStars } from './Stars'
import RecipeFormSheet, { type RecipeFormTarget } from './RecipeFormSheet'
import AddToCalendarSheet from './AddToCalendarSheet'
import ClassifyEditCard from './ClassifyEditCard'
import { CLASSIFY_FIELDS, NUTRITION_FIELDS, aiFilledLabels, aiFilledOf, anyAiFilled } from './aiFilled'
import {
  deleteRecipe,
  fetchRecipe,
  setRecipeFavorite,
  setRecipeRating,
} from './recipeActions'
import { recipeThumbUrl, recipeVideoUrl, type RecipeDetailDto } from '@/types/api'

/** `AI가 채운 값` — **분류 줄에 한 번만** 띄운다. 고치면 서버가 목록에서 빼 자동으로 사라진다. */
function AiBadge() {
  return <Badge tone="warn">AI가 채운 값</Badge>
}

/**
 * 섹션 제목 옆의 **줄임 표식**. 재료 헤더에는 이미 `보유/부족` 두 배지가 있어서, 여기에
 * 긴 배지를 더 붙이면 360px 에서 제목이 `재…` 로 잘린다. 무엇이 AI 값인지는 영양 블록
 * 아래의 설명 문장이 말해 준다.
 */
function AiMark() {
  return (
    <span title="AI가 채운 값">
      <Badge tone="warn">AI</Badge>
    </span>
  )
}

function NutritionCells({ recipe }: { recipe: RecipeDetailDto }) {
  const cells: { value: string; unit?: string; label: string }[] = [
    { value: recipe.calories == null ? '—' : fmtNum(recipe.calories), label: 'kcal' },
    { value: recipe.carbG == null ? '—' : fmtNum(recipe.carbG), unit: 'g', label: '탄수화물' },
    { value: recipe.proteinG == null ? '—' : fmtNum(recipe.proteinG), unit: 'g', label: '단백질' },
    { value: recipe.fatG == null ? '—' : fmtNum(recipe.fatG), unit: 'g', label: '지방' },
  ]
  return (
    <div className="grid grid-cols-4 gap-2">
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

export default function RecipeDetailScreen({ id }: { id: string }) {
  const router = useRouter()
  const [recipe, setRecipe] = useState<RecipeDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<RecipeFormTarget | null>(null)
  const [editingClassify, setEditingClassify] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  /** 지금 재생 중인 구간의 단계 인덱스. `-1` 은 아직 어느 단계도 아님(도입부). */
  const [activeStep, setActiveStep] = useState(-1)

  /**
   * 조리 단계를 누르면 **위 플레이어가 그 지점으로 간다**(§7-1(1)).
   * 새 창·새 화면을 열지 않는다 — 레시피를 보면서 그 부분만 확인하는 동작이라
   * 화면을 갈아 끼우면 읽던 자리를 잃는다.
   *
   * 하이라이트를 **누른 즉시** 옮긴다 — `timeupdate` 를 기다리면 재생이 자동재생 정책에
   * 막혔을 때 영영 안 옮겨져 "눌렸는지 모르는 버튼"이 된다(bjj 의 목차도 같은 이유로
   * 클릭 시점에 `activeChapterId` 를 먼저 세운다).
   */
  const seekTo = useCallback((sec: number, index: number) => {
    setActiveStep(index)
    const el = videoRef.current
    if (!el) return
    el.currentTime = sec
    // 재생은 **시도만** 한다 — 브라우저 자동재생 정책으로 거부될 수 있고, 그때도
    // 탐색 자체는 이미 됐으므로 사용자가 재생 버튼만 누르면 된다.
    void el.play().catch(() => {})
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])
  const { message, show } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRecipe(await fetchRecipe(id))
      // 다른 레시피를 받아 오면 구간 하이라이트는 의미가 없다 — 남겨 두면 새 레시피의
      // 엉뚱한 단계가 칠해진 채로 뜬다.
      setActiveStep(-1)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  /**
   * 별점·즐겨찾기는 **전용 경로**(`PUT …/rating`·`PUT …/favorite`)로 보내고, 서버가
   * 돌려준 상세로 다시 그린다. 화면에서 값을 먼저 뒤집어 두면 실패했을 때 되돌릴 곳이
   * 한 군데 더 생긴다.
   */
  async function run(action: () => Promise<RecipeDetailDto>, done: (r: RecipeDetailDto) => string) {
    setBusy(true)
    try {
      const next = await action()
      setRecipe(next)
      show(done(next))
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function goBack() {
    // 딥링크로 바로 들어온 경우 뒤로 갈 곳이 없다 — 그때는 목록으로 보낸다.
    if (typeof window !== 'undefined' && window.history.length > 1) router.back()
    else router.push('/recipes')
  }

  const ownedCount = recipe?.ingredients.filter((g) => g.owned).length ?? 0
  const needCount = (recipe?.ingredients.length ?? 0) - ownedCount
  /** 눌러서 이동할 수 있는 단계가 하나라도 있는가 — 안내 문구를 띄울지 판단. */
  const seekableSteps =
    recipe?.steps.filter((s) => canSeekStep(s, recipe.hasVideo)).length ?? 0
  /** 전부 먹었을 때의 칼로리. 저장값은 1인분이라 **화면에서 파생**시킨다(등록 시트와 동일). */
  const totalCalories = recipe
    ? macroTotals(
        { calories: recipe.calories, carbG: null, proteinG: null, fatG: null },
        recipe.servings,
      ).calories
    : null

  return (
    <>
      <header className="sticky top-0 z-10 mb-2.5 flex h-[52px] flex-none items-center gap-1 bg-surface pl-1.5 pr-1.5">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로"
          className="grid h-11 w-11 flex-none place-items-center rounded-full text-xl text-ink2"
        >
          ←
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">
          {recipe?.title ?? '레시피'}
        </h1>
        {recipe ? (
          <button
            type="button"
            disabled={busy}
            aria-label="즐겨찾기"
            aria-pressed={recipe.favorite}
            onClick={() =>
              void run(
                () => setRecipeFavorite(recipe.id, !recipe.favorite),
                (r) =>
                  r.favorite ? `'${r.title}'을(를) 즐겨찾기에 넣었어요` : '즐겨찾기에서 뺐어요',
              )
            }
            className={`grid h-11 w-11 flex-none place-items-center rounded-full text-xl ${
              recipe.favorite ? 'text-warn' : 'text-ink3'
            }`}
          >
            {recipe.favorite ? '★' : '☆'}
          </button>
        ) : null}
      </header>

      <div className="min-w-0 px-4 pb-10">
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : recipe ? (
          <>
            {/* 영상이 있으면 히어로 자리를 그대로 플레이어가 차지한다 — 썸네일을 눌러
                별도 화면으로 보내면 4:5 히어로가 두 번 그려져 접히는 선이 그만큼 내려간다.
                `preload="metadata"` 라 목록에서 들어오기만 해도 통째로 받지는 않는다. */}
            {recipe.hasVideo ? (
              // eslint-disable-next-line jsx-a11y/media-has-caption -- 사용자가 올린 SNS 영상이라 자막 트랙이 없다
              <video
                ref={videoRef}
                // `?v=updatedAt` 를 빼면 영상·사진을 갈아 끼운 뒤 **한 시간 동안 옛 파일**이
                // 보인다(`serveStoredFile` 의 `max-age=3600`, 계약 735-742행).
                src={recipeVideoUrl(recipe.id, recipe.updatedAt)}
                poster={recipe.hasThumb ? recipeThumbUrl(recipe.id, recipe.updatedAt) : undefined}
                controls
                playsInline
                preload="metadata"
                // 재생 위치를 단계 목록에 대조해 **지금 하는 단계**를 칠한다(피드백 1-5).
                // `timeupdate` 는 초당 네 번쯤 오지만, 값이 그대로면 같은 인덱스를
                // 돌려줘 React 가 리렌더를 건너뛴다 — 목록이 깜빡이지 않는다.
                onTimeUpdate={(e) => {
                  const next = activeStepIndex(recipe.steps, e.currentTarget.currentTime)
                  setActiveStep((prev) => (prev === next ? prev : next))
                }}
                className="aspect-[var(--media-ar)] w-full rounded-[14px] bg-black object-contain"
              />
            ) : (
              /* 상세는 앱바에 제목이 이미 떠 있다 — 히어로에 또 얹으면 한 화면에 같은 제목이
                 두 번이다. 사진이 없을 때는 `MediaSurface` 가 `showLabel` 과 무관하게 색면에
                 제목을 그리므로(그게 유일한 단서다) 빈 칸으로 보일 걱정은 없다. */
              <MediaSurface
                id={recipe.id}
                label={recipe.title}
                hasThumb={recipe.hasThumb}
                // 수정 시트에서 사진을 갈아 끼운 직후 이 화면으로 돌아온다 — `v` 가 없으면
                // 한 시간 동안 옛 사진이 보인다(task-014).
                version={recipe.updatedAt}
                showLabel={false}
                radius="rounded-[14px]"
              />
            )}

            {recipe.summary ? (
              <p className="mt-2.5 max-w-full break-keep text-[13px] leading-relaxed text-ink2 [overflow-wrap:anywhere]">
                {recipe.summary}
              </p>
            ) : null}

            {/* 여기부터 순서가 규칙이다 — **영상 → 영양 → 조리 순서 → 재료 → 평점**
                (2026-09-12 실사용 피드백 1-4). 데모 S4 와 Phase 2 구현은 재료·조리순서를
                먼저 뒀지만, 사용자가 실제로 써 보고 이 순서를 요청했으므로 피드백이
                데모를 이긴다. 영상 바로 아래에 있던 **분류 칩 줄**(`한식`·`12분`·`일반`·
                `2인분`·출처 배지)은 요청대로 걷어냈다. */}
            <Section>
              <SectionHeader
                title="영양 (1인분)"
                right={
                  // 두 배지는 뜻이 다르다: `AI가 채운 값` = 아직 안 고친 필드가 있다(§7-1(4)),
                  // `AI 추정` = 수치 자체가 추정값이다. 둘 다일 수 있으므로 겹쳐 띄운다.
                  anyAiFilled(recipe.aiFilled, NUTRITION_FIELDS) || recipe.nutritionEstimated ? (
                    <span className="flex flex-none gap-1">
                      {anyAiFilled(recipe.aiFilled, NUTRITION_FIELDS) ? <AiMark /> : null}
                      {recipe.nutritionEstimated ? <Badge tone="warn">AI 추정</Badge> : null}
                    </span>
                  ) : undefined
                }
              />
              <NutritionCells recipe={recipe} />
              {/* 분량은 칩 줄과 함께 사라졌지만(피드백 1-4) **영양을 읽으려면 분량을
                  알아야 한다** — `2인분 레시피의 1인분 640kcal` 과 `1인분 레시피의
                  640kcal` 은 장 볼 양부터 다르다. 그래서 숫자가 의미를 갖는 이 자리에
                  한 줄로 되살린다. 총량 계산 규칙은 등록 시트와 **같은 함수**를 쓴다. */}
              {recipe.servings > 1 && totalCalories !== null ? (
                <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                  이 레시피는 <b>{recipe.servings}인분</b> 기준입니다 — 위 값은 1인분이고,
                  전부 먹으면 <b className="tabular-nums">{fmtNum(totalCalories)}kcal</b> 입니다.
                </div>
              ) : null}
              {recipe.nutritionEstimated ? (
                <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                  영양 수치는 <b>추정값</b>입니다. 아래 <b>수정</b>에서 실제 값으로 고칠 수
                  있습니다.
                </div>
              ) : null}

              {/* 칩 줄은 걷어냈지만 **`분류 고치기` 와 `AI가 채운 값` 배지는 남긴다** —
                  분류(나라·난이도·조리시간·칼로리)가 비면 그 레시피는 추천에 영영 안
                  걸린다(§7-1(4)). 고칠 입구가 화면에서 사라지면 아무도 안 고친다.
                  자리를 영양 블록 아래로 옮긴 이유: **칼로리가 분류 네 값 중 하나**라
                  방금 본 수치 바로 밑에서 고치는 것이 가장 가깝다. */}
              <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5">
                {anyAiFilled(recipe.aiFilled, CLASSIFY_FIELDS) ? <AiBadge /> : null}
                <button
                  type="button"
                  onClick={() => setEditingClassify((v) => !v)}
                  aria-expanded={editingClassify}
                  className="relative inline-flex h-[26px] flex-none items-center whitespace-nowrap rounded-[13px] border border-accent bg-surface px-2.5 text-xs font-medium text-accent before:absolute before:-inset-[9px] before:rounded-[18px] before:content-['']"
                >
                  {editingClassify ? '분류 닫기' : '분류 고치기'}
                </button>
              </div>

              {editingClassify ? (
                <ClassifyEditCard
                  recipe={recipe}
                  onError={show}
                  onClose={() => setEditingClassify(false)}
                  onSaved={(next) => {
                    setRecipe(next)
                    setEditingClassify(false)
                    show('분류를 고쳤습니다 — 추천 조건에 바로 반영됩니다')
                  }}
                />
              ) : null}

              {aiFilledOf(recipe.aiFilled).length > 0 ? (
                // 무엇이 아직 AI 값인지 한 줄로 알려 준다. 배지만으로는 "어떤 칸"인지 모른다.
                <p className="mt-2 max-w-full text-[11px] leading-relaxed text-ink3 [overflow-wrap:anywhere]">
                  <b className="text-warn">{aiFilledLabels(recipe.aiFilled).join(' · ')}</b> 는 AI가
                  영상·캡션에서 뽑은 값입니다. 고치면 이 표시가 사라집니다.
                </p>
              ) : null}
            </Section>

            <Section>
              <SectionHeader
                title="조리 순서"
                right={anyAiFilled(recipe.aiFilled, ['steps']) ? <AiMark /> : undefined}
              />
              {seekableSteps > 0 ? (
                // 눌러서 이동할 수 있다는 것을 적어 둔다 — 문구 전체가 버튼이 됐지만
                // 겉모습은 여전히 글이라, 안 적으면 아무도 누르지 않는다.
                <div className="mb-1.5 text-[11px] text-ink3">
                  단계를 누르면 영상이 <b>그 구간부터</b> 재생됩니다.
                </div>
              ) : null}
              {recipe.steps.length ? (
                <div className="flex flex-col gap-1">
                  {recipe.steps.map((s, i) => {
                    // 영상 구간(§7-1(1)). **없으면 아무것도 그리지 않는다** — 자리표시자를
                    // 두면 직접 입력 레시피가 "영상이 있는데 링크가 깨진 것"처럼 보인다.
                    const atSec = stepAtSec(s)
                    const at = fmtDurationSec(atSec)
                    // 영상이 없으면 구간이 있어도 누를 수 없다(웹페이지 등록 등) — 눌러도
                    // 아무 일이 없는 버튼은 고장으로 읽힌다.
                    const seekable = canSeekStep(s, recipe.hasVideo)
                    const active = seekable && activeStep === i
                    const key = s.order ?? i
                    const body = (
                      <>
                        <span
                          className={`w-5 flex-none text-center text-[15px] tabular-nums ${
                            active ? 'font-semibold text-accent' : 'text-ink3'
                          }`}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1 break-keep text-left leading-relaxed [overflow-wrap:anywhere]">
                          {s.text}
                          {at ? (
                            <span
                              className={`ml-1.5 inline-flex h-[18px] items-center rounded bg-surface2 px-1.5 align-middle text-[11px] tabular-nums ${
                                seekable ? 'font-medium text-accent' : 'text-ink3'
                              }`}
                            >
                              {seekable ? `▶ ${at}` : at}
                            </span>
                          ) : null}
                        </div>
                      </>
                    )
                    // 예전에는 이 `▶ mm:ss` 배지만 눌렸다. 18px 짜리 과녁이라 사용자는
                    // "안 눌린다"고 느꼈다 — 이제 **줄 전체**가 버튼이다(피드백 1-5).
                    return seekable ? (
                      <button
                        key={key}
                        type="button"
                        // `atSec` 은 `canSeekStep` 이 이미 걸러 준 값이다 — 그래도
                        // 캐스팅 대신 여기서 한 번 더 본다(계약이 바뀌어도 안 터지게).
                        onClick={() => {
                          if (atSec !== null) seekTo(atSec, i)
                        }}
                        aria-current={active ? 'true' : undefined}
                        aria-label={`${i + 1}단계 ${at} 구간 재생`}
                        className={`flex min-h-[44px] w-full min-w-0 items-start gap-2.5 rounded-lg px-1.5 py-2 text-left ${
                          active ? 'bg-accent-soft' : ''
                        }`}
                      >
                        {body}
                      </button>
                    ) : (
                      <div key={key} className="flex min-w-0 items-start gap-2.5 px-1.5 py-2">
                        {body}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <EmptyBlock>조리 순서가 없습니다</EmptyBlock>
              )}
            </Section>

            <Section>
              <SectionHeader
                title={
                  <>
                    재료 <span className="font-normal text-ink3">{recipe.ingredients.length}</span>
                  </>
                }
                right={
                  recipe.ingredients.length ? (
                    <span className="flex flex-none gap-1">
                      {anyAiFilled(recipe.aiFilled, ['ingredients']) ? <AiMark /> : null}
                      <Badge tone="good">보유 {ownedCount}</Badge>
                      {needCount > 0 ? <Badge tone="bad">부족 {needCount}</Badge> : null}
                    </span>
                  ) : undefined
                }
              />
              {recipe.ingredients.length ? (
                <Card className="px-3.5 py-0.5">
                  <div className="flex flex-col">
                    {recipe.ingredients.map((g) => (
                      <div
                        key={g.id}
                        className="flex min-h-[52px] items-center gap-3 border-b border-line py-2 last:border-b-0"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {g.name}
                            {g.optional ? <span className="text-xs text-ink3"> (선택)</span> : null}
                          </span>
                          {/* `note` 는 AI 가 **어림값임을 알리는 유일한 통로**다(피드백 1-3).
                              "정확한 단위는 모르지만 일단 적어 달라"는 요구라, 적힌 값이
                              어림인지 영상에 나온 값인지 구분되지 않으면 사용자가 그대로 믿는다.
                              이름이 길면 잘리므로 줄을 나눠 둔다. */}
                          {g.note ? (
                            <span className="block truncate text-[11.5px] text-ink3">{g.note}</span>
                          ) : null}
                        </span>
                        {g.amount == null && !g.unit ? null : (
                          <span className="flex-none whitespace-nowrap text-xs tabular-nums text-ink2">
                            {g.amount == null ? '' : fmtAmount(g.amount)}
                            {g.unit ?? ''}
                          </span>
                        )}
                        <Badge tone={g.owned ? 'good' : 'bad'}>{g.owned ? '보유' : '부족'}</Badge>
                      </div>
                    ))}
                  </div>
                </Card>
              ) : (
                <EmptyBlock>등록된 재료가 없습니다</EmptyBlock>
              )}
              {/* 재료 총액(Phase 4) — 값은 `GET /api/recipes/:id/cost` 가 준 것을 그대로
                  쓴다. 화면이 재고 단가를 다시 곱하면 단위 환산 규칙이 두 곳에 생긴다. */}
              {recipe.ingredients.length ? <RecipeCostCard recipeId={recipe.id} /> : null}
              <div className="mt-2 text-[11px] leading-relaxed text-ink3">
                보유·부족은 냉장고 재고와 이름을 맞춰 <b>그때그때</b> 계산합니다. 재료 총액은
                재고에 적어 둔 <b>단가</b>에서 나오므로, 값을 모르거나 단위 계열이 다른
                재료는 빠집니다 — 그래서 <b>부분값</b>으로 보일 수 있습니다.
              </div>
            </Section>

            <Section>
              <SectionHeader
                title="내 평가"
                right={
                  <span className="flex-none text-[11px] text-ink3">
                    {recipe.rating ? `${recipe.rating.toFixed(1)}점` : '아직 평가 전'}
                  </span>
                }
              />
              <Card>
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <RateStars
                    value={recipe.rating}
                    disabled={busy}
                    onChange={(v) =>
                      void run(
                        () => setRecipeRating(recipe.id, v),
                        () => `${v.toFixed(1)}점으로 평가했어요`,
                      )
                    }
                  />
                  {/* `지우기` 버튼은 사용자 요청으로 뺐다(2026-09-12 피드백 2차). 별점은
                      덮어쓰면 그만이라 지울 일이 드문데, 버튼이 별 바로 옆이라 오탭 자리였다.
                      **서버의 `rating: null`(평가 없음) 경로는 그대로 둔다** — 달력의 평가
                      시트가 같은 경로를 쓰고, 계약(`RecipeRatingInput`)도 null 을 '지우기'로
                      정의한다. 화면에서 입구만 없앤 것이다. */}
                </div>
                <div className="mt-2 text-[11px] text-ink3">
                  별 반쪽은 0.5점입니다. 다음에 또 만들지 판단하는 기준이 되고, 목록 타일
                  크기·정렬도 이 점수에서 다시 그려집니다.
                </div>
              </Card>
            </Section>

            <BtnRow>
              <Btn onClick={() => setSheet({ kind: 'edit', recipe })} disabled={busy}>
                수정
              </Btn>
              <ConfirmButton
                label="삭제"
                confirmLabel="정말 지울까요?"
                disabled={busy}
                resetKey={recipe.id}
                onArm={() => show('한 번 더 누르면 지워집니다')}
                onConfirm={() => {
                  setBusy(true)
                  void deleteRecipe(recipe.id)
                    .then(() => router.replace('/recipes'))
                    .catch((e) => {
                      show(errorMessage(e))
                      setBusy(false)
                    })
                }}
                className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[15px] font-semibold text-bad disabled:opacity-40"
              />
            </BtnRow>

            <Section>
              {/* 장보기(Phase 4) — 부족한 재료만 담는 판정은 **서버가 한다**. 화면이
                  `owned` 를 보고 골라 보내면 보내는 사이 재고가 바뀌었을 때 이미 산 것이
                  또 담긴다. */}
              <CreateShoppingListButton recipeId={recipe.id} onError={show} />

              {/* 달력에 추가(Phase 5, §7-4-5 ⑤) — `카드 → 레시피 등록 → 달력` 의 마지막 칸.
                  **계획만 만든다**(먹은 기록이 아니다). 장보기 버튼과 같은 폭·높이로 둔다 —
                  둘 다 "이 레시피로 다음에 무엇을 할까"에 대한 답이라 나란히 서야 한다. */}
              <div className="mt-3">
                <Btn variant="ghost" onClick={() => setCalendarOpen(true)} className="w-full">
                  달력에 추가
                </Btn>
              </div>

              {/* 공유(Phase 7, §7-1(6)) — 데모 582행은 `장보기 / 달력에 추가 / 공유` 3칸
                  한 줄이지만, 위 두 버튼이 각각 전폭이므로 **같은 형태로 세 번째 줄**에 둔다.
                  앱바 우측에는 넣지 않는다 — 지금 앱바는 `← / 제목 / ☆` 3칸이고 아이콘을
                  하나 더 넣으면 360px 에서 제목 폭이 줄어든다(Phase 2 에서 긴 제목이 실제로
                  문제가 됐던 자리다). */}
              <div className="mt-3">
                <Btn
                  variant="ghost"
                  onClick={() => router.push(`/recipes/${recipe.id}/share`)}
                  className="w-full"
                >
                  공유
                </Btn>
              </div>
            </Section>
          </>
        ) : null}
      </div>

      <RecipeFormSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSaved={(next, msg) => {
          setSheet(null)
          setRecipe(next)
          show(msg)
        }}
        // 시트 안의 영양 검색·미디어 업로드가 말할 자리(task-014).
        onToast={show}
        // **수정 모드의 사진·영상은 저장을 기다리지 않고 이미 서버에 반영됐다.** 시트를
        // 그냥 닫아도 상세가 옛 사진을 보여주지 않도록 응답 레시피로 바로 갈아끼운다.
        onMediaChanged={setRecipe}
      />
      {calendarOpen && recipe ? (
        <AddToCalendarSheet
          recipe={recipe}
          onClose={() => setCalendarOpen(false)}
          onSaved={(msg) => {
            setCalendarOpen(false)
            show(msg)
          }}
        />
      ) : null}
      <Toast message={message} />
    </>
  )
}

/** `0.25` 는 그대로, `1.0` 은 `1` 로 — 재료 수량은 정수가 훨씬 많다. */
function fmtAmount(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}
