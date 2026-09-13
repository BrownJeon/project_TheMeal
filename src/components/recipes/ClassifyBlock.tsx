'use client'

/**
 * 분류 블록 — 나라 · 난이도 (+ 지금 값이 **어떤 추천 조건에 걸리는지** 그 자리에서 보여줌).
 *
 * 설계안 §7-1(4): '오늘 뭐먹지?'의 조건은 나라·조리시간·난이도·칼로리다. 이 값이 등록
 * 때 정해지지 않으면 **등록한 레시피가 어떤 조건으로도 걸리지 않는다.** 그래서 등록
 * 화면이 조건을 문장으로 되읽어 준다 — 숫자(12분)와 필터 구간(15분 이내)의 대응을
 * 사용자가 암산하지 않아도 되게.
 *
 * **세 등록 경로(직접 입력·URL·바코드)와 상세의 인라인 수정이 이 한 조각을 쓴다.**
 *  - 직접 입력: 시간·칼로리는 위쪽 폼에 이미 있으므로 여기서는 **읽기만** 한다.
 *  - URL·바코드·상세 수정: `onCookTime`/`onCalories` 를 주면 이 블록이 입력칸을 **직접**
 *    갖는다(데모의 `cfg.own`). 값을 알면서 비워 두면 추천에서 빠지기 때문이다.
 *
 * 낱말·구간은 전부 `lib/recipes/taxonomy.ts` 에서 온다. 화면이 자기 목록을 들고 있으면
 * 추천 필터와 갈라진다.
 */
import { useId } from 'react'
import ChipRow, { type ChipOption } from './ChipRow'
import UnitInput from '@/components/common/UnitInput'
import { Field } from '@/components/common/ui'
import { toPositive } from './numText'
import {
  CUISINES,
  DIFFICULTIES,
  calorieBucketLabel,
  cookTimeBucketLabel,
} from '@/lib/recipes/taxonomy'
import type { Difficulty } from '@/types/api'

const CUISINE_OPTIONS: ChipOption<string>[] = CUISINES.map((c) => ({ value: c, label: c }))
const DIFFICULTY_OPTIONS: ChipOption<Difficulty>[] = DIFFICULTIES.map((d) => ({
  value: d.value,
  label: d.label,
}))

/** 줄 제목 옆에 붙는 작은 표식. 줄마다 `AI가 채운 값` 배지를 통째로 달면 같은 말이 네 번 반복된다. */
function AiMark({ on }: { on: boolean }) {
  if (!on) return null
  return (
    <span
      className="ml-1.5 inline-flex h-[15px] items-center rounded bg-warn-soft px-1 text-[10px] font-bold text-warn"
      title="AI가 채운 값 — 고치면 표시가 사라집니다"
    >
      AI
    </span>
  )
}

export default function ClassifyBlock({
  cuisine,
  onCuisine,
  difficulty,
  onDifficulty,
  cookTime,
  calories,
  onCookTime,
  onCalories,
  aiNote = false,
  aiFields,
  disabled = false,
}: {
  cuisine: string
  onCuisine: (v: string) => void
  difficulty: Difficulty
  onDifficulty: (v: Difficulty) => void
  /**
   * 조리 시간·칼로리는 **문자열**로 주고받는다 — 숫자로 왕복시키면 입력 중간 상태
   * (`''`·`'0'`·`'05'`)가 사라져 커서가 튀고 지우기가 안 된다.
   */
  cookTime: string
  calories: string
  /** 주면 이 블록이 입력칸을 직접 갖는다(URL·바코드·상세 수정). 없으면 위 폼 값을 읽기만 한다. */
  onCookTime?: (v: string) => void
  onCalories?: (v: string) => void
  /** 블록 맨 위에 `AI가 채운 값` 안내를 한 번 띄운다 */
  aiNote?: boolean
  /** 아직 AI 값 그대로인 필드 이름들(`cuisine`·`difficulty`·`cookTimeMin`·`calories`) */
  aiFields?: ReadonlySet<string>
  disabled?: boolean
}) {
  // 같은 화면에 이 블록이 둘 이상 뜰 수 있어(등록 시트 + 상세 인라인) id 를 고정하지 않는다 —
  // 중복 id 는 `<label for>` 가 엉뚱한 칸을 가리키게 만든다.
  const uid = useId()
  const own = onCookTime !== undefined && onCalories !== undefined
  const timeNum = toPositive(cookTime)
  const kcalNum = toPositive(calories)
  const time = cookTimeBucketLabel(timeNum)
  const kcal = calorieBucketLabel(kcalNum)
  const level = DIFFICULTIES.find((d) => d.value === difficulty)?.label ?? ''
  const ai = (f: string) => aiFields?.has(f) ?? false

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {aiNote ? (
        // 안내는 블록 맨 위에 **한 번만** — 줄마다 붙이면 같은 말이 네 번 반복된다(데모와 같음)
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex h-[22px] flex-none items-center rounded-md bg-warn-soft px-2 text-[11.5px] font-semibold text-warn">
            AI가 채운 값
          </span>
          <span className="min-w-0 flex-1 text-[11px] text-ink3">
            영상·캡션에서 뽑았습니다. 틀리면 눌러서 고치세요.
          </span>
        </div>
      ) : null}

      <div className="min-w-0">
        <div className="mb-1 flex items-center text-[11.5px] font-semibold tracking-wide text-ink3">
          나라
          <AiMark on={ai('cuisine')} />
        </div>
        <ChipRow
          options={CUISINE_OPTIONS}
          value={cuisine}
          onChange={onCuisine}
          ariaLabel="나라"
          bleed={false}
        />
      </div>
      <div className="min-w-0">
        <div className="mb-1 flex items-center text-[11.5px] font-semibold tracking-wide text-ink3">
          난이도
          <AiMark on={ai('difficulty')} />
        </div>
        <ChipRow
          options={DIFFICULTY_OPTIONS}
          value={difficulty}
          onChange={onDifficulty}
          ariaLabel="난이도"
          bleed={false}
        />
      </div>

      {own ? (
        <div className="flex min-w-0 gap-2">
          <Field label="조리 시간" htmlFor={`${uid}-time`} className="flex-1">
            <UnitInput
              id={`${uid}-time`}
              unit="분"
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="0"
              disabled={disabled}
              value={cookTime}
              onChange={(e) => onCookTime?.(e.target.value)}
            />
          </Field>
          <Field label="칼로리 (1인분)" htmlFor={`${uid}-kcal`} className="flex-1">
            <UnitInput
              id={`${uid}-kcal`}
              unit="kcal"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="0"
              disabled={disabled}
              value={calories}
              onChange={(e) => onCalories?.(e.target.value)}
            />
          </Field>
        </div>
      ) : null}

      {/* 비어 있는 값은 **비었다고 적는다** — 지어내면 "걸린다"고 해 놓고 안 걸린다.
          `recommendMatchParts()` 를 쓰지 않는 것은 의도다: 그 함수는 **빠진 값을 생략**해서
          "무엇이 비었는지"를 표현하지 못한다(목록 칩 요약용). 낱말은 같은 함수
          (`cookTimeBucketLabel`·`calorieBucketLabel`·`DIFFICULTIES`)에서 오므로 갈라질 여지는
          없다 — 여기를 `recommendMatchParts` 로 '정리'하면 미입력 안내가 사라진다. */}
      <p className="rounded-[9px] bg-surface2 px-2.5 py-2 text-xs leading-relaxed text-ink2">
        추천 <b className="text-ink">‘오늘 뭐먹지?’</b>에서 <b className="text-ink">{cuisine}</b> ·{' '}
        <b className="text-ink">{level}</b> ·{' '}
        {time ? <b className="text-ink">{time}</b> : <i className="text-ink3">시간 미입력</i>} ·{' '}
        {kcal ? <b className="text-ink">{kcal}</b> : <i className="text-ink3">칼로리 미입력</i>}{' '}
        조건으로 걸립니다.
      </p>
    </div>
  )
}
