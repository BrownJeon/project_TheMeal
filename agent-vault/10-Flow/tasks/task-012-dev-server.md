---
task_id: task-012
title: "Phase 7-A 공유 — 서버측 구현 기록 (developer/server)"
role: developer
scope: server
status: done
tags:
  - type/note
  - domain/share
aliases:
  - 공유 서버
  - share-card API
created: 2026-09-13
updated: 2026-09-13
---

# Phase 7-A 공유 — 서버측

> 작업지시서: [[task-012-phase7-share-app]] (Leader 판단 ③ API 경로 · ④ PNG/JPEG) ·
> 화면 가이드: [[task-012-design-guide]] §7 · 설계안 §7-1(6)·§10
>
> **화면(`src/components/share/**`·`src/app/(app)/recipes/[id]/share/**`)은 다른 developer 가
> 동시에 작업 중이라 손대지 않았다.** 아래는 서버 쪽만이다.

## 만든 것

| 파일 | 구분 | 내용 |
|------|------|------|
| `src/types/api.ts` | 추가(말미) | `ShareKind` · `SharePostDto` · `shareAssetUrl()` · `SHARE_IMAGE_MAX_BYTES`(8MB) · `SHARE_CAPTION_MAX`(200) |
| `src/lib/ingest/paths.ts` | 추가 1개 | `userShareDir(userId)` → `users/<id>/share` |
| `src/lib/share/asset.ts` | 신규 | `sniffShareImageType`(PNG·JPEG만) · `saveShareImage` |
| `src/lib/share/service.ts` | 신규 | `parseShareKind` · `parseCaption` · `findShareTarget` · `createSharePost` · `findShareAssetPath` · `recipeShareAssetPaths` |
| `src/app/api/recipes/[id]/share-card/route.ts` | 신규 | POST multipart(IMAGE 파일 / VIDEO 텍스트필드) |
| `src/app/api/files/share/[id]/route.ts` | 신규 | GET 산출물 서빙(소유자 쿼리 조건 + Range) |
| `src/lib/recipes/service.ts` | **수정 1곳** | `deleteRecipe` 가 공유 파일까지 정리(완료 기준 3) |
| `src/lib/share/__tests__/share.test.ts` | 신규 | 13 케이스(순수 7 + DB 6) |

## 판단한 것 (사양에 없어 내가 정한 값 — Leader 확인 요청)

1. **상한 8MB**(`SHARE_IMAGE_MAX_BYTES`). designer 실측(PNG 2~4MB · JPEG ~300KB)의 두 배
   여유다. **부수 효과가 하나 있다**: 화면이 `pixelRatio: 1` 을 안 넘기면 S25+ 에서
   2835×3544(≈8MB)가 올라오는데(가이드 §12-6) 그건 여기서 걸린다. 1080×1350 산출물이
   아니므로 **걸리는 편이 맞다고 보고** 그 경계를 일부러 그 자리에 뒀다.
2. **캡션 200자, 코드포인트로 센다.** 화면 `maxLength` 는 UTF-16 이라 `🍲` 를 2로 센다 —
   서버가 UTF-16 으로 재면 **화면이 허용한 캡션을 서버가 거절**하는 구간이 생긴다.
   서버가 더 너그러운 쪽으로 맞췄다(테스트로 고정).
3. **`kind` 는 없으면 `IMAGE`, 오타는 400.** 조용히 `IMAGE` 로 떨어뜨리면
   "영상을 공유했는데 왜 이미지 기록이 남지"가 된다.
4. **응답은 `SharePostDto` 를 그대로 `data` 에** 싣는다(`{ post }` 로 한 겹 더 싸지 않음).
   `assetPath` 대신 `url: /api/files/share/<id>` 만 나간다 — 경로를 내보내면 그 트리의
   생김새가 드러나고 바로 옆이 `users/<id>/cookies/` 다.

## 함정 — 재발 가능한 것

### ① `SharePost` 는 `SetNull` 이 아니라 `Cascade` 다 (주석이 틀려 있었다)

`lib/recipes/service.ts` 의 `deleteRecipe` 주석이 *"`MealPlan`·`ShoppingList`·`IngestJob`·
`SharePost` 도 SetNull"* 이라고 적고 있었는데, `schema.prisma:468` 은
`recipe Recipe @relation(..., onDelete: Cascade)` 다. **주석만 믿었으면 "행이 남으니
나중에 정리하면 된다"고 잘못 판단**했을 자리다. 실제로는 행이 먼저 사라져 `assetPath` 를
되찾을 수 없으므로 **지우기 전에 읽어 두는 것**이 유일한 방법이다. 주석을 스키마에 맞게 고쳤다.

### ② `VIDEO` 공유의 `assetPath` 는 레시피의 `videoPath` **와 같은 파일**이다

- 실패 정리에서 **영상을 지우면 안 된다.** `createSharePost` 는 이번 호출이 직접 만든
  파일(`saved`)만 지운다 — `VIDEO` 는 `saved === null` 이라 손대지 않는다.
- 삭제 정리에서는 **중복을 접어야** 한다. `[videoPath, thumbPath, ...sharePaths]` 를 그대로
  넘기면 같은 경로를 두 번 unlink 해 `ENOENT` 경고만 남는다 → `new Set` 으로 접었다.

### ③ 테스트의 임시 `DATA_ROOT` 는 **async 로 감싸야 한다**

동기 `withDataRoot` 를 쓰면 `fn` 이 끝나기 전에 `finally` 가 임시 디렉터리를 지운다
(`lib/analysis/__tests__` 가 같은 함정을 이미 기록해 뒀다 — 그 주석 덕에 안 밟았다).
DB 테스트도 `before/after` 에서 `process.env.DATA_ROOT` 를 임시 루트로 바꿔 **진짜 데이터
루트를 건드리지 않는다.**

### ④ `Uint8Array` 제네릭 (TS)

`new File([bytes], ...)` 에 `Uint8Array`(= `Uint8Array<ArrayBufferLike>`)를 넘기면
`TS2322 ... not assignable to BlobPart` 로 막힌다. 헬퍼 반환/인자 타입을
**`Uint8Array<ArrayBuffer>`** 로 적어야 한다.

## 실제로 실행해 확인한 것

```
bash scripts/sync-local.sh
cd ~/.node-local/themeal && node node_modules/typescript/bin/tsc --noEmit      → exit 0
cd ~/.node-local/themeal && node node_modules/eslint/bin/eslint.js .           → 0 error (기존 warning 48, 내 파일 0)
cd ~/.node-local/themeal && node --env-file=.env --import tsx --test <전체>     → 573/573 pass (기존 560 + 신규 13)
```

DB 테스트 6건은 **실제 MariaDB + 실제 파일시스템**으로 돌았다(`DATABASE_URL` 있음):

- 남의 레시피 id 로는 `createSharePost` 가 `null`(→404)이고 행이 생기지 않는다
- IMAGE: `users/<id>/share/card-<16hex>.png` 저장 · DTO 에 `users/` 문자열이 하나도 없다 ·
  남의 `findShareAssetPath` 는 `null`
- VIDEO: 파일을 새로 만들지 않고 원본 mp4 를 가리킨다 · 영상 없으면 400
- 두 번 공유 → **두 행 · 두 파일**(캐시 아님)
- **레시피 삭제 → 카드 이미지·영상 파일이 실제로 사라진다**(완료 기준 3 실측)

## 확인하지 못한 것 (Leader·QA 에 넘김)

1. **HTTP 레벨 상태코드를 실측하지 못했다.** pm2 `themeal` 은 미러의 **기존 프로덕션 빌드**로
   `next start` 중이라 새 라우트가 그 번들에 없다. 빌드·pm2 는 지시대로 손대지 않았고,
   `next dev` 를 띄우면 같은 미러의 `.next` 를 건드려 운영 프로세스를 흔들 수 있어 하지 않았다.
   → **통합 빌드 후 확인 필요**: 무인증 401 · 남의 레시피 404 · `file` 없는 IMAGE 400 ·
   영상 없는 VIDEO 400 · 정상 200 `{success:true}` · `GET /api/files/share/:id` 남의 것 404.
2. **실제 `html-to-image` 산출물로 왕복해 보지 못했다**(화면이 아직 없다). 매직 바이트
   판정은 합성 바이트로만 확인했다 — 실제 PNG/JPEG 헤더는 규격 그대로라 문제 없을 것으로
   보지만 **e2e 한 번은 필요하다.**
3. **Range 서빙(영상 공유 다운로드)** 은 `serveStoredFile` 재사용이라 기존 경로와 같지만,
   `/api/files/share/:id` 로 붙여 실제로 seek 해 보지는 않았다.

## Leader 확인 요청 — 범위 밖에서 본 것

- **`middleware.ts` 에 `/shared/` 공개 프리픽스가 이미 등록돼 있다**(주석: *"Phase 7 SNS 공유
  공개 열람"*). 이번 범위에는 **공개 열람 화면이 없다** — 로그인 없이 보는 공유 페이지를
  만들 계획이 있는지, 없으면 그 프리픽스를 정리할지 판단이 필요하다. 지금은 그 경로에
  아무것도 없어 404 라 위험하지는 않다.
- **사용자 삭제 시 파일 정리 경로가 없다.** `User` cascade 로 `SharePost`·`Recipe` 행은
  사라지지만 `users/<id>/` 트리는 통째로 남는다(공유만의 문제가 아니라 영상·사진·쿠키 전부).
  개인용 앱이라 당장 급하지 않지만 **어딘가에 적혀 있어야** 한다.
- `agent-vault` 는 지시대로 **이 파일 하나만** 만들었다. `20-Log/2026-09-13.md` 와
  `task-012-phase7-share-app.md` 의 "Developer 기록" 은 화면 담당과 충돌할 수 있어
  건드리지 않았다 — **Leader 가 통합하며 적어 주기 바란다.**
