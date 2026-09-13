/** @type {import('pm2').StartOptions} */
// `next start` 는 반드시 ~/.node-local/themeal(node_modules 가 실제로 존재하는 곳)에서
// 실행해야 한다 — 이유는 scripts/sync-local.sh 주석 참고. 배포 시 `npm run build` 가
// 이미 node-local 을 최신 소스로 동기화해 두므로 pm2 는 그 결과물을 그대로 기동한다.
const fs = require('node:fs')

// pm2 는 out_file/error_file 의 **상위 디렉토리를 만들어 주지 않는다** — 없으면 로그
// 파일을 열지 못해 기동에 실패하고, 그 실패 자체가 어떤 로그에도 남지 않는다
// (VoiceVault 2026-09-02 실장애: 204회 크래시 루프). ecosystem 은 pm2 가 앱을 띄우기
// 전에 평가되므로 여기서 만드는 것이 확실하다.
const LOG_DIR = `${process.env.HOME}/.node-local/themeal/logs`
fs.mkdirSync(LOG_DIR, { recursive: true })

module.exports = {
  apps: [
    {
      name: 'themeal',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 0.0.0.0 -p 3009',
      cwd: `${process.env.HOME}/.node-local/themeal`,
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
