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
 *    (`current` 를 안 바꾸고 이전 릴리스가 계속 서 있는다).
 *
 *    ⚠️ **`__dirname` 은 일부러 이렇게 둔 것이다 — `<base>/current` 로 바꾸지 마라**
 *    (2026-11-14 에 바꿨다가 11-15 사용자 결정으로 되돌렸다. 근거: agent-vault
 *    `20-Log/2026-11-15.md`).
 *    node 는 심볼릭 링크를 실경로로 풀어 `__dirname` 을 주므로 값은 `…/releases/<그때의 id>`
 *    이고, pm2 는 **등록 시점의 cwd 문자열을 보관**하며 `reload` 로는 바꾸지 않는다. 그래서
 *    배포마다 `ensure_current_cwd` 가 불일치를 보고 `delete → start` 로 떨어진다
 *    = **매 배포 수 초 중단**이다. 이 중단은 버그가 아니라 **거짓 성공 탐지기의 값**이다 —
 *    cwd 를 `current` 로 주면 `readlink -f` 비교가 항상 일치해, **옛 코드를 그대로 돌고
 *    있어도 `status:ok`** 로 끝난다(VoiceVault 2026-09-18 실장애가 정확히 그것이었다).
 *    워크스페이스의 다른 7개 프로젝트도 같은 이유로 전부 `__dirname` 이다.
 *    무중단과 탐지를 함께 가져가려면 등록 문자열이 아니라 **실행 중 프로세스의
 *    `/proc/<pid>/cwd`** 를 보면 되지만, 그 코드는 전 프로젝트가 공유하는 `release.sh`
 *    라서 별도 승인이 필요하다.
 *
 * ② **NFS 편집 트리에서 읽힌 경우** — 현행 방식. NFS 는 noexec 이고 `node_modules` 도
 *    없으므로 그 자리에서는 못 돈다. 미러(`~/.node-local/themeal`)로 보낸다.
 *
 * 그래서 **`node_modules` 가 옆에 있는지**로 가른다 — 경로 문자열 비교보다 정확하다
 * (릴리스 id 는 매번 바뀌고 미러 경로는 `$HOME` 에 따라 달라진다).
 */
const HERE = __dirname
const MIRROR = `${process.env.HOME}/.node-local/themeal`
const CWD = fs.existsSync(`${HERE}/node_modules`) ? HERE : MIRROR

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
