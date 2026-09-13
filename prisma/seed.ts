import { PrismaClient, Role } from '@prisma/client'

const prisma = new PrismaClient()

/**
 * OWNER 시딩.
 *
 * 사용자 레코드를 미리 만들지 **않는다** — provider/oauthId 는 Google 이 첫 로그인 때
 * 알려주는 값이라, 가짜 값으로 미리 만들어 두면 실제 로그인 시 `@@unique([provider,
 * oauthId])` 와 어긋나 계정이 둘로 갈린다. 대신 이미 존재하는 계정의 역할만 올린다.
 * (첫 로그인 시점의 OWNER 승격은 인증 콜백이 `OWNER_EMAIL` 을 보고 처리한다.)
 */
async function main() {
  const email = process.env.OWNER_EMAIL?.trim()
  if (!email) {
    console.log('[seed] OWNER_EMAIL 이 비어 있어 건너뜁니다.')
    return
  }

  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    console.log(`[seed] ${email} 계정이 아직 없습니다 — 첫 Google 로그인 때 OWNER 로 생성됩니다.`)
    return
  }
  if (user.role === Role.OWNER) {
    console.log(`[seed] ${email} 는 이미 OWNER 입니다.`)
    return
  }
  await prisma.user.update({ where: { id: user.id }, data: { role: Role.OWNER } })
  console.log(`[seed] ${email} 를 OWNER 로 승격했습니다.`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
