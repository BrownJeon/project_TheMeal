/**
 * 유통기한 자동 폐기 — **스케줄러 없는 지연 평가(lazy sweep)**(설계안 §7-3).
 *
 * 개인용 앱에 데몬을 하나 더 띄우지 않으려고, 냉장고·홈·분석을 **조회할 때** 기한이
 * 지난 항목을 정리한다. 그래서 사용자가 화면에서 보는 값은 항상 정리된 뒤의 값이다.
 *
 * 지켜야 하는 성질 둘:
 * 1. **멱등** — 두 번 돌아도 이벤트가 두 개 생기지 않는다. 재고 행을 지우는 것이 곧
 *    "내가 처리했다"는 표시이므로, `deleteMany` 가 1 을 돌려준 건에 대해서만 이벤트를
 *    남긴다. 두 요청이 동시에 들어와도 실제로 지운 쪽만 이벤트를 쓴다.
 * 2. **오늘 판정은 KST 고정** — 서버 시간대나 기기 시간대로 하면 하루가 밀려, 아직
 *    멀쩡한 재료가 자정 전에 사라지거나 지난 재료가 하루 더 남는다.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { toDbDate, todayKst } from '@/lib/dates'

export type PrismaTx = Prisma.TransactionClient

/**
 * 기한이 지난 항목을 한 트랜잭션에서 폐기한다. **처리 건수**를 돌려준다
 * (`InventoryListDto.autoDiscarded` — 말없이 사라지면 재고가 왜 줄었는지 알 수 없다).
 *
 * `expiresAt < 오늘` 이 기준이다. 오늘이 기한인 항목(D-0)은 아직 살아 있다 — 유통기한은
 * 그날까지 먹을 수 있다는 뜻이다.
 */
export async function sweepExpired(userId: string, todayDate: string = todayKst()): Promise<number> {
  const cutoff = toDbDate(todayDate)

  const expired = await prisma.inventoryItem.findMany({
    where: { userId, expiresAt: { not: null, lt: cutoff } },
    select: { id: true, name: true, quantity: true, unit: true, location: true },
  })
  if (expired.length === 0) return 0

  return prisma.$transaction(async (tx) => {
    let discarded = 0
    for (const item of expired) {
      // **삭제가 곧 선점이다.** 다른 요청이 먼저 처리했다면 count 가 0 이고, 그때는
      // 이벤트를 남기지 않는다 — 이 한 줄이 멱등성의 전부다.
      const { count } = await tx.inventoryItem.deleteMany({ where: { id: item.id, userId } })
      if (count === 0) continue
      discarded += 1
      if (item.quantity <= 0) continue
      await tx.inventoryEvent.create({
        data: {
          userId,
          // 재고 행을 방금 지웠으므로 참조를 걸 수 없다. 이력이 이름을 읽을 수 있는 것은
          // itemId 가 아니라 **스냅샷**(name·unit·location) 덕분이다.
          itemId: null,
          type: 'DISCARD',
          quantity: item.quantity,
          name: item.name,
          unit: item.unit,
          location: item.location,
          reason: 'EXPIRED',
          reasonNote: null,
          auto: true,
        },
      })
    }
    return discarded
  })
}
