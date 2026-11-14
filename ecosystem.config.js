/** @type {import('pm2').StartOptions} */
// `next start` 는 반드시 ~/.node-local/themeal(node_modules 가 실제로 존재하는 곳)에서
// 실행해야 한다 — 이유는 scripts/sync-local.sh 주석 참고. 배포 시 `npm run build` 가
// 이미 node-local 을 최신 소스로 동기화해 두므로 pm2 는 그 결과물을 그대로 기동한다.
const fs = require('node:fs')

// pm2 는 out_file/error_file 의 **상위 디렉토리를 만들어 주지 않는다** — 없으면 로그
// 파일을 열지 못해 기동에 실패하고, 그 실패 자체가 어떤 로그에도 남지 않는다
// (VoiceVault 2026-09-02 실장애: 204회 크래시 루프). ecosystem 은 pm2 가 앱을 띄우기
// 전에 평가되므로 여기서 만드는 것이 확실하다.
/**
 * ── 실행 위치는 **두 세계**를 모두 지원해야 한다 (2026-09-19) ─────────────────
 *
 * ① **blue/green 릴리스**(`/home/brownjeon/apps/themeal/releases/<id>/`) — 새 방식.
 *    거기엔 `node_modules` 와 빌드 결과물이 함께 있으므로 **그 자리에서** 돈다.
 *    `release.sh` 의 `ensure_current_cwd` 가 pm2 의 cwd 가 릴리스를 가리키는지 검사하고,
 *    아니면 `current/ecosystem.config.js` 로 재등록한 뒤 **그래도 아니면 배포를 중단**한다
 *    (`current` 를 안 바꾸고 이전 릴리스가 계속 서 있는다). 즉 여기를 **특정 릴리스로
 *    고정**하면 blue/green 이 영원히 성공하지 못한다.
 *
 *    ⚠️ **그래서 `__dirname` 을 그대로 쓰면 안 된다** (2026-11-14 수정 — 그 전까지 그랬다).
 *    node 는 심볼릭 링크를 **실경로로 풀어** `__dirname` 을 주므로, `current` 를 통해
 *    읽혔어도 값은 `…/releases/<그때의 id>` 다. pm2 는 **등록 시점의 cwd 문자열을 보관**
 *    하고 `reload` 로는 그것을 바꾸지 않으므로, 다음 배포에서 `ensure_current_cwd` 가
 *    매번 불일치를 보고 **delete → start** 로 떨어진다 = **매 배포 수 초 중단**이고
 *    무중단 reload 경로를 한 번도 타지 못한다(11-14 에 3배포 연속 실측).
 *    → 릴리스에서 돌 때는 **`<base>/current` 심볼릭 링크 경로**를 cwd 로 준다. 그러면
 *    문자열이 릴리스마다 바뀌지 않고, `ensure_current_cwd` 는 `readlink -f` 로 풀어
 *    비교하므로 일치 판정이 난다. 재부팅 후 `pm2 resurrect` 도 항상 최신 릴리스를 잡는다.
 *    `logs`·`.env` 는 각 릴리스에서 shared 로 걸린 심볼릭 링크라 경유해도 같은 파일이다.
 *
 * ② **NFS 편집 트리에서 읽힌 경우** — 현행 방식. NFS 는 noexec 이고 `node_modules` 도
 *    없으므로 그 자리에서는 못 돈다. 미러(`~/.node-local/themeal`)로 보낸다.
 *
 * 그래서 **`node_modules` 가 옆에 있는지**로 가른다 — 경로 문자열 비교보다 정확하다
 * (릴리스 id 는 매번 바뀌고 미러 경로는 `$HOME` 에 따라 달라진다).
 */
const HERE = __dirname
const MIRROR = `${process.env.HOME}/.node-local/themeal`

/**
 * `<base>/releases/<id>` 를 `<base>/current` 로 되돌린다 — 단, **그 링크가 정말 이
 * 디렉토리를 가리킬 때만**. 가리키지 않으면(이전 릴리스에서 읽힌 경우·첫 배포로
 * 링크가 아직 없는 경우·구조가 다른 경우) `null` 을 돌려 `__dirname` 으로 떨어진다 —
 * 즉 **판정이 애매하면 고치기 전 동작**이고, 엉뚱한 릴리스를 가리킬 일은 없다.
 */
function currentLinkOf(dir) {
  const m = /^(.*)\/releases\/[^/]+$/.exec(dir)
  if (!m) return null
  const link = `${m[1]}/current`
  try {
    if (fs.realpathSync(link) === fs.realpathSync(dir)) return link
  } catch {
    /* 링크 없음·끊김 → 아래에서 null */
  }
  return null
}

const CWD = fs.existsSync(`${HERE}/node_modules`) ? currentLinkOf(HERE) || HERE : MIRROR

const LOG_DIR = `${CWD}/logs`
fs.mkdirSync(LOG_DIR, { recursive: true })

module.exports = {
  apps: [
    {
      name: 'themeal',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 0.0.0.0 -p 3009',
      cwd: CWD,
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: '3009',
      },
      out_file: `${LOG_DIR}/pm2-out.log`,
      error_file: `${LOG_DIR}/pm2-err.log`,
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
}
