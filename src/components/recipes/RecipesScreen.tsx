'use client'

/**
 * 레시피 목록 (데모 S2).
 *
 * - **타일 · 카드 · 문구** 3종 토글은 localStorage 에 기억한다(설계안 §7-1(2),
 *   2026-09-12 피드백 1-2 로 기본값이 카드 → **타일**로 바뀌었다). 값 정의와 기본값은
 *   `./listView` 하나가 출처다.
 * - 타일형은 큰 타일(별점 4.5↑)이 위로 와야 하므로 **서버 정렬(`sort=rating`)** 을 쓴다.
 *   화면에서 다시 정렬하면 다음 페이지를 받았을 때 순서가 뒤섞인다.
 * - 필터는 전부 **서버 쿼리**로 나간다(`taxonomy.RECIPE_FILTER_CHIPS`). 화면에서 걸러
 *   내면 페이지 경계에서 결과가 들쭉날쭉해진다.
 * - 목록·타일·홈 레일이 **모두 이 API 하나에서 파생**된다. 하드코딩하면 썸네일과
 *   눌렀을 때 나오는 상세가 어긋난다(데모 v13 에서 실제로 그랬다).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import AppBar from '@/components/shell/AppBar'
import Toast, { useToast } from '@/components/common/Toast'
import { Btn, EmptyBlock, ErrorBlock, LoadingBlock } from '@/components/common/ui'
import { errorMessage } from '@/components/common/api'
import RecipeFeed, { RecipeTextList, RecipeTiles } from './RecipeFeed'
import VideoSearchSheet from './VideoSearchSheet'
import {
  DEFAULT_VIEW,
  VIEWS,
  VIEW_KEY,
  VIEW_LABEL,
  parseView,
  sortForView,
  type View,
} from './listView'
import RecipeFilterBar, { DEFAULT_FILTER, filterOf, type FilterKey } from './RecipeFilterBar'
import RecipeFormSheet, { type RecipeFormTarget } from './RecipeFormSheet'
import IngestBanner from './IngestBanner'
import { useIngestJob } from './useIngestJob'
import { fetchActiveIngests } from './ingestActions'
import { fetchRecipes, type RecipeListParams } from './recipeActions'
import { RECIPE_FILTER_CHIPS, recommendMatchParts } from '@/lib/recipes/taxonomy'
import { isIngestActive, type RecipeDetailDto, type RecipeSummaryDto } from '@/types/api'

const PAGE = 24

/**
 * 이 수보다 적게 나오면 "부족"으로 본다(설계안 §7-2 "결과가 없거나 **부족하면**").
 * 0건일 때만 길을 열면, 한 개 나온 검색에서는 그 하나가 마음에 안 들어도 막다른 길이 된다.
 */
const FEW_RESULTS = 3

/** 토글 아이콘 — 모양만 바뀌므로 `VIEWS` 순서(타일·카드·문구)에 맞춰 한 표로 둔다. */
const VIEW_ICON: Readonly<Record<View, React.ReactNode>> = {
  tile: (
    <>
      {[2, 7, 12].map((y) =>
        [2, 7, 12].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" />),
      )}
    </>
  ),
  feed: (
    <>
      <rect x="2" y="2" width="14" height="6" rx="1.5" />
      <rect x="2" y="10" width="14" height="6" rx="1.5" />
    </>
  ),
  // 문구형: 왼쪽 점 + 글줄 3벌 — '사진 없는 목록'을 한눈에 구분시킨다
  text: (
    <>
      {[3, 8, 13].map((y) => (
        <g key={y}>
          <rect x="2" y={y - 1} width="2" height="2" rx="0.5" />
          <rect x="6" y={y - 1} width="10" height="2" rx="1" />
        </g>
      ))}
    </>
  ),
}

function ViewToggle({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <div
      className="flex flex-none gap-0.5 rounded-[10px] bg-surface2 p-0.5"
      role="group"
      aria-label="목록 스타일"
    >
      {VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          aria-label={VIEW_LABEL[v]}
          aria-pressed={view === v}
          onClick={() => onView(v)}
          className={`grid h-10 w-10 place-items-center rounded-lg ${
            view === v ? 'bg-surface text-ink shadow-sm' : 'text-ink3'
          }`}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
            {VIEW_ICON[v]}
          </svg>
        </button>
      ))}
    </div>
  )
}

/**
 * 영상 찾기 입구 — 0건(`few` 없음)과 부족(`few`)에서 **같은 부품**을 쓴다. 두 곳에 각각
 * 적으면 문구가 갈라지고, 한쪽만 고쳐졌을 때 같은 기능이 다른 이름으로 보인다.
 */
function VideoSearchCta({
  keyword,
  onOpen,
  few = false,
}: {
  keyword: string
  onOpen: () => void
  few?: boolean
}) {
  return (
    <div className="mt-3">
      <Btn variant={few ? 'ghost' : 'primary'} onClick={onOpen} className="w-full">
        {/* 검색어는 사용자가 친 문자열이라 길이 상한이 없다 — 버튼을 밀지 않게 줄인다. */}
        <span className="min-w-0 truncate">&apos;{keyword}&apos;</span>
        <span className="flex-none">영상{few ? '으로 더 찾아보기' : '으로 찾아보기'}</span>
      </Btn>
      {few ? null : (
        <div className="mt-2 text-center text-[11px] leading-relaxed text-ink3">
          유튜브에서 후보 5개를 찾아 옵니다. 고르면 <b>URL 링크 분석</b>과 같은 경로로 레시피가
          만들어져요.
        </div>
      )}
    </div>
  )
}

export default function RecipesScreen() {
  const router = useRouter()
  const [view, setView] = useState<View>(DEFAULT_VIEW)
  const [filter, setFilter] = useState<FilterKey>(DEFAULT_FILTER)
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<RecipeSummaryDto[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<RecipeFormTarget | null>(null)
  const [bannerJobId, setBannerJobId] = useState<string | null>(null)
  /** 영상 찾기 시트의 검색어. `null` 이면 닫힘 — 열 때마다 `key` 로 새로 마운트한다. */
  const [videoKeyword, setVideoKeyword] = useState<string | null>(null)
  const { message, show } = useToast()

  // 시트가 열려 있는 동안에는 배너 폴링을 멈춘다 — 같은 잡을 두 곳에서 2초마다 긁을 이유가
  // 없고, 두 응답이 엇갈리면 진행률이 서로 다르게 보인다. 시트를 닫으면 다시 돈다.
  const { job: bannerJob } = useIngestJob(sheet ? null : bannerJobId)

  // 서버 렌더 결과와 어긋나지 않게 **마운트 후**에 읽는다.
  // 저장값이 있으면 그것이 이긴다 — 기본값이 카드에서 타일로 바뀌었어도(피드백 1-2)
  // 카드형으로 쓰던 사용자의 선택을 덮지 않는다.
  //
  // **`?filter=` 도 여기서 읽는다**(추천 허브의 `즐겨찾기` 진입, task-010).
  // 허브가 `/recipes?filter=fav` 로 보내는데 이 화면이 주소를 안 읽으면 **전체 목록이 떠서
  // 링크가 조용히 망가진다**(구현 중 실제로 그랬다). 칩 키가 곧 계약이므로
  // `RECIPE_FILTER_CHIPS` 에 있는 키만 받는다 — 모르는 값은 무시하고 기본값으로 둔다.
  //
  // `useSearchParams()` 를 쓰지 않는 이유: 이 페이지는 정적으로 프리렌더되는데 그 훅을 쓰면
  // Suspense 경계를 요구하거나 페이지가 통째로 동적으로 바뀐다. 이미 `localStorage` 를
  // 마운트 후에 읽고 있으므로 주소도 같은 자리에서 읽는 것이 일관적이다.
  useEffect(() => {
    try {
      const saved = parseView(window.localStorage.getItem(VIEW_KEY))
      if (saved) setView(saved)
    } catch {
      // 사생활 보호 모드 등에서 접근이 막혀도 기본값(타일)으로 동작하면 된다
    }
    const wanted = new URLSearchParams(window.location.search).get('filter')
    if (wanted !== null && RECIPE_FILTER_CHIPS.some((c) => c.key === wanted)) setFilter(wanted)
  }, [])

  const changeView = (v: View) => {
    setView(v)
    try {
      window.localStorage.setItem(VIEW_KEY, v)
    } catch {
      // 저장 못 해도 이번 화면에서는 바뀐다
    }
  }

  // 타자마다 요청하면 모바일에서 왕복이 쌓인다 — 입력이 멎고 300ms 뒤에 한 번 보낸다.
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(t)
  }, [qInput])

  const params = useMemo<RecipeListParams>(
    () => ({
      chip: filterOf(filter).query,
      q: q || undefined,
      sort: sortForView(view),
      limit: PAGE,
    }),
    [filter, q, view],
  )

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchRecipes(params)
      setItems(res.items)
      setCursor(res.nextCursor)
      setTotal(res.total)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [params])

  useEffect(() => {
    void load()
  }, [load])

  // 화면을 떠났다 돌아와도 진행 중인 잡을 되찾는다 — 없으면 분석이 죽은 줄 알고 같은
  // 링크를 다시 넣게 된다. **사용자당 동시 1건**이라 첫 항목만 본다.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetchActiveIngests()
        if (cancelled) return
        const first = res.items[0]
        if (first) setBannerJobId(first.id)
      } catch {
        // 배너는 보조 정보다 — 못 받아도 목록은 그대로 쓴다.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 분석이 끝나면 목록에 새 레시피가 생겼으니 **한 번** 다시 받는다. 잡 하나당 한 번인
  // 것이 중요하다 — 폴링이 멎기 전 재렌더마다 재조회하면 목록이 계속 깜빡인다.
  const doneNotified = useRef<string | null>(null)
  useEffect(() => {
    if (!bannerJob || bannerJob.status !== 'DONE') return
    if (doneNotified.current === bannerJob.id) return
    doneNotified.current = bannerJob.id
    show('분석이 끝났습니다 — 목록을 새로 받았습니다')
    void load()
  }, [bannerJob, load, show])

  async function loadMore() {
    if (!cursor || more) return
    setMore(true)
    try {
      const res = await fetchRecipes({ ...params, cursor })
      setItems((prev) => [...prev, ...res.items])
      setCursor(res.nextCursor)
      setTotal(res.total)
    } catch (e) {
      show(errorMessage(e))
    } finally {
      setMore(false)
    }
  }

  function onSaved(recipe: RecipeDetailDto) {
    setSheet(null)
    void load()
    // 등록한 값이 **어떤 추천 조건에 걸리는지** 한 번 더 알려 준다(설계안 §7-1(4)).
    // 문구는 등록 화면의 요약과 같은 함수에서 나온다 — 둘이 다르면 어느 쪽이 맞는지 모른다.
    const parts = recommendMatchParts(recipe)
    show(
      parts.length
        ? `'${recipe.title}' 등록 · 추천에서 ${parts.join(' · ')} 로 걸립니다`
        : `'${recipe.title}' 레시피를 등록했습니다`,
    )
  }

  return (
    <>
      <AppBar
        title="레시피"
        right={
          <span className="flex flex-none items-center gap-1.5">
            {/* 추천 진입(설계안 §11 "레시피 탭 상단 '추천' 진입", 데모 490행). */}
            <Link
              href="/recommend"
              className="inline-flex h-11 flex-none items-center rounded-full border border-accent bg-surface px-3 text-[13px] font-medium text-accent"
            >
              추천
            </Link>
            <ViewToggle view={view} onView={changeView} />
          </span>
        }
      />
      <div className="min-w-0 px-4 pb-24">
        {bannerJob ? (
          <IngestBanner
            job={bannerJob}
            onOpen={() => {
              if (bannerJob.status === 'DONE' && bannerJob.recipeId) {
                router.push(`/recipes/${bannerJob.recipeId}`)
                return
              }
              setSheet({ kind: 'create', pane: 'url', jobId: bannerJob.id })
            }}
            onDismiss={() => setBannerJobId(null)}
          />
        ) : null}

        <RecipeFilterBar q={qInput} onQ={setQInput} filter={filter} onFilter={setFilter} />

        {/* 개수는 **서버가 센 값**(total)이다 — 화면이 따로 세면 페이지를 더 받을 때마다 어긋난다. */}
        <div className="mb-3 mt-2.5 text-[11px] tabular-nums text-ink3">
          {loading ? ' ' : `총 ${total}개`}
        </div>

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorBlock message={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <>
            <EmptyBlock>
              {q || filter !== DEFAULT_FILTER ? (
                '조건에 맞는 레시피가 없습니다'
              ) : (
                <>
                  아직 등록한 레시피가 없습니다.
                  <br />
                  오른쪽 아래 <b>+</b> 로 SNS 링크·바코드·직접 입력 중에 골라 등록해 보세요.
                </>
              )}
            </EmptyBlock>
            {/* 검색 0건은 막다른 길이 아니다(설계안 §7-2) — 같은 낱말로 영상을 찾아
                기존 URL 인제스트로 넘긴다. 검색어가 있을 때만 띄운다(빈 목록에서는
                무엇으로 찾을지가 없다). */}
            {q ? <VideoSearchCta keyword={q} onOpen={() => setVideoKeyword(q)} /> : null}
          </>
        ) : view === 'feed' ? (
          <RecipeFeed items={items} />
        ) : view === 'text' ? (
          <RecipeTextList items={items} />
        ) : (
          <RecipeTiles items={items} />
        )}

        {/* 결과가 **부족할 때**도 같은 길을 연다(§7-2). 0건일 때만 열면 한두 개 나온
            검색에서 그 하나가 마음에 안 들 때 갈 곳이 없다. */}
        {!loading && !error && q && items.length > 0 && items.length < FEW_RESULTS ? (
          <VideoSearchCta keyword={q} onOpen={() => setVideoKeyword(q)} few />
        ) : null}

        {!loading && !error && cursor ? (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={more}
            className="mt-4 h-12 w-full rounded-xl border border-line bg-surface text-[15px] font-semibold disabled:opacity-40"
          >
            {more ? '불러오는 중…' : '더 보기'}
          </button>
        ) : null}
      </div>

      <button
        type="button"
        // 분석이 도는 중이면 **그 잡으로 연다**. 새 입력칸을 보여 주면 링크를 또 넣게 되는데,
        // 서버는 동시 1건이라 기존 잡을 돌려준다 — 방금 넣은 링크가 무시된 것처럼 보인다.
        onClick={() =>
          setSheet({
            kind: 'create',
            jobId: bannerJob && isIngestActive(bannerJob.status) ? bannerJob.id : undefined,
          })
        }
        aria-label="레시피 등록"
        className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-3xl leading-none text-on-accent shadow-lg"
        style={{ bottom: 'calc(86px + env(safe-area-inset-bottom))' }}
      >
        +
      </button>

      {/* `key` 로 여닫는다 — 열림 여부를 prop 으로 넘기고 효과에서 상태를 되돌리면 다시
          열었을 때 앞 낱말의 결과가 한 프레임 보인다. */}
      {videoKeyword !== null ? (
        <VideoSearchSheet
          key={videoKeyword}
          keyword={videoKeyword}
          onClose={() => setVideoKeyword(null)}
          onStarted={(job, sameUrl) => {
            setVideoKeyword(null)
            setBannerJobId(job.id)
            show(
              sameUrl
                ? '분석을 시작했습니다 — 진행 상황은 위 배너에서 볼 수 있어요'
                : '이미 분석 중인 링크가 있어 그 작업을 이어서 보여줍니다',
            )
          }}
        />
      ) : null}

      <RecipeFormSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSaved={onSaved}
        // 시트 안의 영양 검색·미디어 업로드가 말할 자리(task-014) — 시트에는 토스트가 없다.
        onToast={show}
        // 잡이 시작(또는 기존 잡을 이어받음)되면 배너가 그 잡을 따라간다 — 시트를 닫아도
        // 진행 상황을 잃지 않는다.
        onIngestStarted={(job) => setBannerJobId(job.id)}
        onIngested={(recipeId, job) => {
          setSheet(null)
          setBannerJobId(null)
          doneNotified.current = job.id
          void load()
          router.push(`/recipes/${recipeId}`)
        }}
      />
      <Toast message={message} />
    </>
  )
}
