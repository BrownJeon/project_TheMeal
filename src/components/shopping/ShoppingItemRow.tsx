'use client'

/**
 * 장보기 항목 한 줄 (데모 S7).
 *
 * ── 목록은 **보는 곳**, 고치는 곳은 시트다 (피드백 라운드1 후속) ─────────────
 * 한 줄에 `[체크] 이름 [양념·수량 칩] [금액] [✕]` 을 다 넣고 대체 재료까지 아래 줄로
 * 붙이니, 360px 에서 한 줄에 쓸 수 있는 폭 310px 을 요소들이 나눠 먹어 **이름이 78~101px
 * (6~7글자)** 까지 눌렸다. 이름을 못 읽는 장보기 목록은 목록이 아니다.
 *
 * 그래서 줄에 남기는 것은 **네 가지**다 — 읽을 것 셋(이름·수량·금액)과 지우기 하나.
 *
 *   [체크]  이름                 1병   [금액]  [✕]
 *           └── 여기가 수정 시트 ──┘
 *
 * 줄에서 뺀 것(출처/양념 배지 · 구매량 칩 · 대체 재료 줄)은 **사라진 게 아니라 시트로
 * 옮겼다** — 구매 단위 안내는 시트의 양념 설명문이, 대체 재료 세 갈래는
 * `ShoppingItemSheet` 가 들고 있다. `✕` 만 줄로 돌아왔다(사용자 요청): 장보기는 "이건
 * 안 살래"가 줄줄이 일어나는 화면이라, 그때마다 시트를 열고 닫는 것은 한 손으로 하기에
 * 너무 멀다. 시트의 `목록에서 빼기` 는 그대로 둔다 — 이미 시트를 열어 놓은 사람이
 * 닫았다가 다시 `✕` 를 찾아 누를 이유가 없다.
 *
 * ── 타겟이 넷이고 서로 말려들면 안 된다 ────────────────────────────────────
 * 체크하려다 시트가 열리거나, 금액을 고치려다 항목이 지워지면 최악이다. 그래서
 * **체크 · 이름/수량 버튼 · 금액칸 · ✕ 를 전부 형제로** 둔다 — 줄 전체를 버튼으로 감싸고
 * 안쪽에서 `stopPropagation` 하는 구조가 아니라, 애초에 겹치는 영역이 없어 이벤트가
 * 새어 나갈 길 자체가 없다. 그리고 `✕` 는 **두 번 눌러야** 지워진다(설계안 §11).
 *
 * ── 넘침이 구조적으로 불가능하다 ──────────────────────────────────────────
 * 고정 폭은 `체크 24 + gap 6 + ml 4 + gap 6 + 금액 92 + gap 6 + ✕ 32 = 170px` 뿐이고,
 * 나머지를 전부 먹는 버튼은 `min-w-0` 이라 얼마든지 줄어든다. 가장 좁은 360px 에서도
 * 카드 안쪽이 314px 이므로 고정분이 가용폭을 넘을 수 없다 →
 * `scrollWidth - clientWidth == 0` 이 **구조적으로 보장**된다.
 * (폭 산출: 360 − 페이지 `px-4` 32 − 카드 테두리 2 − 카드 `px-1.5` 12 = 314.
 *  390 → 344, 412 → 366.)
 */
import Check from '@/components/common/Check'
import ConfirmButton from '@/components/common/ConfirmButton'
import UnitInput from '@/components/common/UnitInput'
import { amountText } from './shoppingView'
import type { ShoppingItemDto } from '@/types/api'

const priceText = (v: number | null): string => (v === null ? '' : String(v))

/**
 * 줄에 띄울 이름 — **대체 재료를 골랐으면 실제로 살 것**을 보여준다.
 *
 * 대체 재료 줄이 목록에서 사라졌으므로, 고른 것을 아무 데도 안 비추면 사용자는 자기가 뭘
 * 사기로 했는지 잊는다. 그렇다고 줄을 늘리면 이번 정리의 목적이 무너진다. 그래서
 * **이름 자리를 바꿔 끼우고**(`두부` → `연두부`) 앞에 `↔` 한 글자(≈11px)만 붙인다 —
 * `대체` 배지(≈30px + 간격)의 1/4 값으로 같은 말을 한다. 원래 이름은 `title` 과
 * 스크린리더 이름에 남고, 시트를 열면 세 갈래 선택이 그대로 보인다.
 *
 * 저장된 대체 이름이 원래 이름과 같으면 **바꾼 것이 아니다** — 표식을 달지 않는다.
 * (`두부`/`두부 ` 처럼 공백만 다른 값이 들어와도 거짓 표식이 뜨지 않게 trim 비교한다.)
 */
export type RowLabel = { text: string; substituted: boolean; title: string }

export function rowLabel(item: ShoppingItemDto): RowLabel {
  const sub = (item.substitute ?? '').trim()
  if (sub === '' || sub === item.name.trim()) {
    return { text: item.name, substituted: false, title: item.name }
  }
  return { text: sub, substituted: true, title: `${item.name} 대신 ${sub}` }
}

export default function ShoppingItemRow({
  item,
  priceDraft,
  onToggle,
  onEdit,
  onPriceDraft,
  onPriceCommit,
  onDelete,
  onDeleteArm,
}: {
  item: ShoppingItemDto
  priceDraft: string | undefined
  onToggle: () => void
  /** 이름·수량 영역을 눌렀을 때 — 수정 시트를 연다(이름·수량·단위·금액·대체·삭제). */
  onEdit: () => void
  onPriceDraft: (v: string) => void
  onPriceCommit: () => void
  /** `✕` 를 **두 번째로** 눌렀을 때. 첫 탭은 `onDeleteArm` 만 부른다. */
  onDelete: () => void
  onDeleteArm: () => void
}) {
  const amount = amountText(item)
  const label = rowLabel(item)

  return (
    // 행 높이 57px = 버튼 44 + `py-1.5` 12 + 경계선 1(마지막 줄은 경계선이 없어 56px).
    // **높이를 행에 주지 않고 버튼에 준다** — 44px 은 행의 높이가 아니라 눌리는 요소의
    // 높이여야 한다(재고 행이 56px 인데 안쪽 버튼이 37px 이라 안 눌리던 그 사고).
    <div className="flex min-w-0 items-center gap-1.5 border-b border-line py-1.5 last:border-b-0">
      <Check checked={item.checked} onToggle={onToggle} label={`${label.text} 구매 완료`} inRow />

      <button
        type="button"
        onClick={onEdit}
        title={label.title}
        aria-label={`${label.title} · ${amount || '수량 미정'} — 항목 수정`}
        // `ml-1`(4px)은 장식이 아니라 **히트영역 분리**다. 체크박스는 보이는 크기가 24px
        // 이지만 `::before`(`-inset-2.5`)로 히트영역이 사방 10px 넓어져 44px 이 된다.
        // 줄 간격이 6px 이므로 그 영역이 버튼의 **왼쪽 4px 을 덮고**, 하필 거기가 이름
        // 글자가 시작되는 자리다 — `elementFromPoint(버튼왼쪽+1px)` 이 체크박스를 돌려주는
        // 것을 실측했다(3폭 전부). 4px 을 비우면 두 타겟이 정확히 맞닿고 겹치지 않는다.
        className="ml-1 flex h-11 min-w-0 flex-1 items-center justify-between gap-2 text-left"
      >
        {/* 상한 **8.5rem(136px) ≒ 10글자**(사용자 요청: *"이름 영역은 10글자 정도"*).
            `rem` 은 루트 기준 16px 이다 — `globals.css` 의 14px 은 `body` 에만 걸려 있다.
            13.5px 한글 한 글자가 ≈13.5px 이므로 136px 이 꼭 열 글자다.
            360px 에서는 상한보다 **flex 축소가 먼저** 걸려 ~120px(9글자)이고, 390·412
            에서 상한이 그대로 열 글자를 보여 준다. 잘린 전체 이름은 `title` 과 시트에 남는다. */}
        <span
          className={`min-w-0 max-w-[8.5rem] truncate text-[13.5px] font-medium ${
            item.checked ? 'text-ink3 line-through' : ''
          }`}
        >
          {label.substituted ? (
            <span aria-hidden="true" className="mr-0.5 text-accent">
              ↔
            </span>
          ) : null}
          {label.text}
        </span>

        {/* 수량은 **버튼이 아니라 글자**다(누르면 행 전체가 시트를 연다). 우측정렬이라
            줄마다 같은 자리에 서서 표의 한 칸처럼 읽힌다.
            빈 값은 그냥 비우지 않는다 — `대파 1줌` 처럼 유추가 안 된 재료는 수량이 비어
            담기는데, 빈칸만 두면 "왜 수량이 없지"로 끝난다. 채울 입구임을 accent 로 말한다.
            `max-w-[5.5rem]`(88px)은 서버가 긴 단위를 보내도 이름을 밀어내지 못하게 하는
            상한이다(전체 값은 `title`·시트에 남는다). */}
        <span
          className={`max-w-[5.5rem] shrink-0 truncate text-[12.5px] tabular-nums ${
            amount ? 'text-ink3' : 'font-medium text-accent'
          }`}
        >
          {amount || '수량 입력'}
        </span>
      </button>

      {/* 목록에서 직접 받는 유일한 입력. **여섯 자리(999,999원)까지**만 받는다 — 장보기 한
          품목이 100만 원을 넘을 일이 없다.

          ── 폭 92px 은 **계산이 아니라 화면으로** 정한 값이다 ────────────────────
          앞선 값 64px·84px 은 `패딩 + 글자폭` 을 더해서 잡았는데 둘 다 여섯 자리에서
          앞자리가 잘려 나갔다(사용자 보고: *"50만원을 입력하면 입력영역을 벗어난다"*).
          `<input>` 은 글자 상자 말고도 캐럿·인라인 여유를 ≈11px 더 잡아서, **더하기로는
          매번 모자라게 나온다.** 그래서 76~120px 을 1px 씩 훑어 `scrollWidth ==
          clientWidth` 가 되는 최소 폭을 찾고, 같은 폭 사다리를 실제로 렌더해 스크린샷으로
          확인했다 — 88px `50000(` / 90px `500000` 마지막 자리 걸침 / **92px 온전**.
          숫자폭이 바뀔 일(글꼴·자간)이 생기면 **같은 방법으로 다시 재고**, 더하기로
          줄이지 않는다.

          왼쪽 여백을 10 → 6px 으로 줄인 것(`UnitInput` 의 `compact`)은 **숫자가 우측정렬**
          이라 왼쪽 여백이 값을 띄우는 데 아무 일도 하지 않기 때문이다 — 그 4px 이 그대로
          재료명으로 간다.

          ⚠️ **높이 38px 은 44px 원칙에 못 미친다 — 의도한 것이다.** `<input>` 은 교체
          요소라 `::before` 로 히트영역을 넓힐 수 없다. 대신 폭이 92px 로 넓어 실제 탭 면적은
          충분하고 WCAG 2.5.8 AA(24px)를 여유 있게 넘는다. 시트의 입력칸은 46px 그대로다. */}
      <div className="w-[92px] flex-none">
        <UnitInput
          unit="원"
          // 좁은 칸이라 단위를 바짝 붙인다 — 기본 여백이면 금액이 `원` 아래로 파고든다.
          tight
          compact
          aria-label={`${label.text} 금액`}
          value={priceDraft ?? priceText(item.totalPrice)}
          // 여섯 자리에서 끊는다. `type="number"` 는 `maxLength` 가 안 먹으므로 값에서
          // 직접 자른다 — `max` 만 걸면 일곱 자리를 **친 뒤에** 거절돼 친 값이 사라진다.
          onChange={(e) => onPriceDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
          onBlur={onPriceCommit}
          // 저장 중이라고 입력칸을 잠그지 않는다 — 체크 하나를 켜는 동안 옆 칸이
          // 비활성화되면 치던 글자가 끊기고 포커스가 날아간다.
          type="number"
          inputMode="numeric"
          min="0"
          max="999999"
          step="1"
        />
      </div>

      {/* **폭을 32px 로 고정**한다 — 무장하면 글자가 `✕`(11.7px) → `삭제`(23.0px) 로
          바뀌는데, 폭이 내용을 따라가면 그 순간 줄 전체가 밀려 손가락 아래에서 버튼이
          움직인다. 둘 중 넓은 `삭제` 가 들어가는 32px 에 맞춰 두면 아무것도 움직이지 않는다.
          높이는 44px 을 지킨다 — 금액칸과 달리 `<button>` 이라 줄일 이유가 없다.

          첫 탭은 지우지 않고 **무장만** 한다(§11) — 글자가 `삭제` 로 바뀌고 토스트가
          한 번 더 누르라고 말한다. 4초 안에 안 누르면 저절로 풀린다. */}
      <ConfirmButton
        label="✕"
        // 피드백 2-2: 확인 문구는 `삭제?` 가 아니라 `삭제`.
        confirmLabel="삭제"
        resetKey={item.id}
        ariaLabel={`${label.text} 목록에서 빼기`}
        onArm={onDeleteArm}
        onConfirm={onDelete}
        className="grid h-11 w-8 flex-none place-items-center rounded-lg text-[13px] text-ink3"
      />
    </div>
  )
}
