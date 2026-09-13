'use client'

/**
 * 공유 카드 — **1080×1350 표현 전용**(가이드 §2·§4). props 만 받고 부작용이 없다.
 *
 * ── 이 파일이 지키는 세 가지 ────────────────────────────────────────────────
 *
 * ① **좌표계는 1080-space 하나다.** 카드는 언제나 `width:1080px; height:1350px` 이고,
 *    화면에는 `transform: scale()` 로만 줄여 보여 준다. 폭을 기기별로 재서 레이아웃하면
 *    같은 레시피가 기기마다 **다른 줄바꿈으로 저장된다** — 카드는 UI 가 아니라 결과물이다.
 *
 * ② **디자인 토큰을 쓰지 않는다.** `html-to-image` 는 계산된 스타일을 복제하므로 토큰이
 *    하나라도 섞이면 **다크모드 사용자와 라이트모드 사용자가 서로 다른 카드를 저장한다.**
 *    `RecipeMedia` 의 `GRADIENTS` 가 토큰이 아니라 고정 hex 인 것과 같은 판단이다.
 *
 * ③ **모서리는 0 이다.** 둥근 모서리로 내보내면 PNG 의 네 귀퉁이가 투명이 되고 인스타그램이
 *    흰/검정 배경에 합성하면서 모서리만 색이 튄다. 둥근 모양은 **미리보기 바깥 래퍼**가
 *    만든다(`ShareScreen`).
 *
 * 글꼴은 스택만 고정한다(Leader 판단 ①). 이 앱에는 웹폰트가 하나도 없고, 지금 들이면
 * 지금까지의 모든 폭 실측이 기기 폰트 기준이라 전부 다시 재야 한다. 대신
 * `html-to-image` 의 `skipFonts: true` 로 **가져올 것도 없는 스타일시트를 긁지 않게** 한다.
 */
import { gradientOf } from '@/components/recipes/RecipeMedia'
import {
  CARD_H,
  CARD_PAD,
  CARD_W,
  ING_FONT,
  ingredientLine,
  metaCells,
  titleLayout,
  type IngredientLike,
} from './shareCardView'

/**
 * 기기 기본 한글 폰트 스택. 데모의 IBM Plex Sans KR·Sunflower 는 **데모 전용**이라
 * 여기 없다(`layout.tsx` 에 `next/font` 없음, `globals.css` 에 `@font-face` 없음 — 확인함).
 */
const CARD_FONT =
  '"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,-apple-system,sans-serif'

/**
 * 아래 스크림 — **흰 사진 위에서도 4.5:1 을 넘기는 최소 알파**(가이드 §2-6).
 *
 * 흰 글씨가 4.5:1 이 되려면 배경 상대휘도 ≤ 0.1833 → 흰 바탕 위 검정 알파 ≥ 0.53 이어야
 * 한다. 글이 가장 높이 올라오는 경우(제목 3줄, y=720 = 바닥에서 46.7%)의 알파가 .62 라
 * 합성 후 휘도 0.119 → **6.2:1** 이다. 그림자는 계산에 넣지 않았다(없어도 통과한다).
 *
 * 썸네일이 있든 없든 **항상** 깐다: 데모의 고정 그라데이션은 아래 끝이 `#F4D5C2` 라
 * 흰 글씨 명암비가 1.40:1 이다. 380px 짜리 목업에서는 안 보였을 뿐이다.
 */
const SCRIM_BOTTOM =
  'linear-gradient(to top, rgba(0,0,0,.90) 0%, rgba(0,0,0,.82) 26%, rgba(0,0,0,.62) 47%, rgba(0,0,0,.24) 58%, rgba(0,0,0,0) 70%)'

/** 위 스크림 — 워드마크가 밝은 사진에서 사라지지 않게 하는 최소 장치(가독 대상 아님). */
const SCRIM_TOP = 'linear-gradient(to bottom, rgba(0,0,0,.55), rgba(0,0,0,0))'

export interface ShareCardRecipe {
  id: string
  title: string
  calories: number | null
  cookTimeMin: number | null
  servings: number
  ingredients: readonly IngredientLike[]
}

export default function ShareCard({
  recipe,
  thumbDataUrl,
  scale,
  cardRef,
}: {
  recipe: ShareCardRecipe
  /**
   * 썸네일을 **data URL 로 미리 받아** 넘긴다(가이드 §6-2 ①). `html-to-image` 에게 네트워크를
   * 맡기지 않는 이유: 썸네일은 쿠키 인증 라우트 뒤에 있고 라이브러리 내부 fetch 가 자격증명을
   * 싣는다는 보장이 없다. 내가 먼저 받아 심으면 **미리보기와 저장본이 같은 바이트**를 쓴다.
   */
  thumbDataUrl: string | null
  /** 화면 배율. 저장할 때는 `sharePng` 가 복제본에 `transform:none` 을 덮어쓴다. */
  scale: number
  cardRef?: React.Ref<HTMLDivElement>
}) {
  const title = titleLayout(recipe.title)
  const cells = metaCells(recipe)
  const ingredients = ingredientLine(recipe.ingredients)

  return (
    <div
      ref={cardRef}
      data-share-card=""
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: CARD_W,
        height: CARD_H,
        transformOrigin: '0 0',
        transform: `scale(${scale})`,
        overflow: 'hidden',
        // 사진이 로드되기 전과 JPEG 의 바탕이 되는 색. 카드 배경이 비어 보이는 프레임을 없앤다.
        background: '#1a1a1a',
        color: '#ffffff',
        fontFamily: CARD_FONT,
        // `-webkit-text-size-adjust` 가 걸린 기기에서 1080px 짜리 글자가 부풀지 않게 한다.
        WebkitTextSizeAdjust: '100%',
      }}
    >
      {thumbDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL 이라 next/image 대상이 아니다
        <img
          src={thumbDataUrl}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      ) : (
        // 색면은 `gradientOf(id)` 를 그대로 쓴다 — "같은 레시피는 어느 화면에서나 같은 색"이
        // `RecipeMedia` 가 이미 박아 둔 규칙이다. 카드만 다른 색이면 목록 타일과 공유본이
        // 다른 요리처럼 보인다(데모의 고정 그라데이션을 따르지 않는 이유).
        <div style={{ position: 'absolute', inset: 0, backgroundImage: gradientOf(recipe.id) }} />
      )}

      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 220, background: SCRIM_TOP }} />
      <div style={{ position: 'absolute', inset: 0, background: SCRIM_BOTTOM }} />

      {/* 브랜드는 앱 이름만 — **도메인은 넣지 않는다**(가이드 §2-8). 초대코드 기반 개인용
          앱이라 호스트를 SNS 에 광고할 이유가 없고, 퓨니코드 도메인은 플랫폼마다 다르게
          보여 이미지에 박으면 고칠 수 없다. */}
      <div
        style={{
          position: 'absolute',
          top: 51,
          left: CARD_PAD,
          fontSize: 37,
          fontWeight: 700,
          letterSpacing: '.02em',
          opacity: 0.9,
        }}
      >
        THEMEAL
      </div>

      {/* 글은 바닥에서 쌓아 올린다(데모 `.share-card` 의 `justify-content:flex-end`).
          어떤 경우에도 카드 위쪽 절반 이상이 사진으로 남는다. */}
      <div
        style={{
          position: 'absolute',
          left: CARD_PAD,
          right: CARD_PAD,
          bottom: CARD_PAD,
          top: 'auto',
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: title.fontSize,
            fontWeight: 700,
            lineHeight: 1.15,
            // 셋 다 있어야 **띄어쓰기 없는 200자 제목**이 카드를 뚫지 않는다
            // (2026-09-12 실측 1,101px). 카드는 `overflow:hidden` 이라 말없이 잘려 나간다.
            maxWidth: '100%',
            overflowWrap: 'anywhere',
            display: '-webkit-box',
            WebkitBoxOrient: 'vertical',
            // CSS 클램프는 **안전망으로 남긴다** — 글자 폭 추정(`widthUnits`)이 실제 렌더와
            // 몇 px 어긋나도 프레임을 뚫지 않는다. 잘렸다는 **표시**는 `title.text` 가 한다.
            WebkitLineClamp: title.lines,
            overflow: 'hidden',
            textShadow: '0 6px 34px rgba(0,0,0,.45)',
          }}
        >
          {title.text}
        </h2>

        {cells.length > 0 ? (
          <div
            style={{
              display: 'flex',
              gap: 40,
              marginTop: 23,
              fontSize: 37,
              fontWeight: 400,
              lineHeight: 1.2,
              opacity: 0.95,
            }}
          >
            {cells.map((c) => (
              <span key={c.key} style={{ whiteSpace: 'nowrap' }}>
                <b
                  style={{
                    fontSize: 51,
                    fontWeight: 500,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {c.value}
                </b>{' '}
                {c.unit}
              </span>
            ))}
          </div>
        ) : null}

        {/* 재료가 0개면(직접입력에서 가능) 줄 자체를 뺀다 — 빈 줄을 남기면 글 블록이
            떠 있는 것처럼 보인다. 탄단지 줄은 **넣지 않는다**(Leader 판단 ②: 데모 카드는
            kcal 하나뿐이고, 3색 토큰은 어두운 스크림 위에서 명암비가 미달한다). */}
        {ingredients === '' ? null : (
          <div
            style={{
              marginTop: 28,
              fontSize: ING_FONT,
              lineHeight: 1.5,
              opacity: 0.9,
              maxWidth: '100%',
              overflowWrap: 'anywhere',
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 3,
              overflow: 'hidden',
            }}
          >
            {ingredients}
          </div>
        )}
      </div>
    </div>
  )
}
