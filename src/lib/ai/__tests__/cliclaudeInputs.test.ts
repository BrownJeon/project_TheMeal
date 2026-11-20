/**
 * cliclaude 1.2.0 입력 파일(fd 3 manifest) 전환 회귀 테스트 — task-004 S-C2b-1.
 *
 * 실행: cd ~/.node-local/themeal && node --import tsx --test src/lib/ai/__tests__/cliclaudeInputs.test.ts
 *
 * 실제 `claude`·실제 shim·모델은 부르지 않는다. 판별은 realpath 훅으로, spawn 은 가짜 프로세스
 * 또는 `process.execPath` shebang 을 단 가짜 shim 스크립트로 확인한다.
 *
 * 고정하는 계약:
 *  ① 입력이 없으면 spawn(실행 파일·argv·cwd·stdio 3개)이 이 변경 전과 같다.
 *  ② fd 3 입력은 실행 파일 realpath 가 `/opt/cliclaude/<≥1.2.0>/shim.py` 일 때만 — env 롤백이면 예전 경로.
 *  ③ manifest 는 protocol §10 의 키만, 이름은 `inputs/NN.<ext>` 상대 이름, sha256·size 는 실제 바이트.
 *  ④ 파일당 16 MiB·합계 64 MiB 초과는 spawn 전에 한국어 문구로 거부.
 *  ⑤ shim 이 manifest 를 읽기 전에 끝나 fd 3 쓰기가 EPIPE 여도 앱이 죽지 않고 실패로 끝난다.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { spawn as realSpawn } from 'node:child_process'

import {
  CLICLAUDE_INPUT_FILE_MAX_BYTES,
  ClaudeCliExecError,
  _setClaudeCliTestHooks,
  assertInputName,
  buildClaudeArgs,
  buildClaudeSpawnPlan,
  buildInputsManifest,
  callClaude,
  isCliclaudeInputShim,
  prepareClaudeInputs,
  type ClaudeCliInputFile,
} from '../claudeCli'
import { LlmError } from '../llmClient'
import { analyzeImages, buildVisionPrompt, visionInputNames } from '../visionClient'

const SHA = 'a'.repeat(64)
const SHIM_REAL = '/opt/cliclaude/1.2.0/shim.py'

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void): Promise<void> {
  const prev: Record<string, string | undefined> = {}
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k]
    if (vars[k] === undefined) delete process.env[k]
    else process.env[k] = vars[k]
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const k of Object.keys(prev)) {
        if (prev[k] === undefined) delete process.env[k]
        else process.env[k] = prev[k]
      }
    })
}

/** 지정한 경로만 shim 설치본으로 보이게 한다. 나머지는 진짜 realpath. */
function fakeShimRealpath(shimPaths: string[], real = SHIM_REAL) {
  return (p: string) => (shimPaths.includes(p) ? real : fs.realpathSync(p))
}

function resetHooks(): void {
  _setClaudeCliTestHooks({ realpath: null, spawn: null })
}

// ── ② shim 판별 ──────────────────────────────────────────────────────────────

test('shim 판별: realpath 가 /opt/cliclaude/<≥1.2.0>/shim.py 일 때만 true', () => {
  try {
    const map: Record<string, string> = {
      '/opt/cliclaude/current/shim.py': '/opt/cliclaude/1.2.0/shim.py',
      '/x/v110': '/opt/cliclaude/1.1.0/shim.py',
      '/x/v1100': '/opt/cliclaude/1.10.0/shim.py',
      '/x/v200': '/opt/cliclaude/2.0.0/shim.py',
      '/x/v121': '/opt/cliclaude/1.2.1/shim.py',
      '/x/bak': '/opt/cliclaude/1.2.0/shim.py.bak',
      '/x/other': '/home/u/.npm-global/lib/node_modules/@anthropic-ai/claude-code/cli.js',
      '/x/nested': '/opt/cliclaude/1.2.0/sub/shim.py',
      '/x/prefix': '/evil/opt/cliclaude/1.2.0/shim.py',
    }
    _setClaudeCliTestHooks({
      realpath: (p) => {
        if (p in map) return map[p]
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      },
    })
    assert.equal(isCliclaudeInputShim('/opt/cliclaude/current/shim.py'), true)
    assert.equal(isCliclaudeInputShim('/x/v1100'), true)
    assert.equal(isCliclaudeInputShim('/x/v200'), true)
    assert.equal(isCliclaudeInputShim('/x/v121'), true)
    assert.equal(isCliclaudeInputShim('/x/v110'), false, '1.1.0 shim 은 fd 3 를 모른다')
    assert.equal(isCliclaudeInputShim('/x/bak'), false)
    assert.equal(isCliclaudeInputShim('/x/other'), false, '예전 CLAUDE_CLI_PATH 값 → 예전 경로')
    assert.equal(isCliclaudeInputShim('/x/nested'), false)
    assert.equal(isCliclaudeInputShim('/x/prefix'), false)
    assert.equal(isCliclaudeInputShim('/x/missing'), false, 'realpath 실패(파일 없음) → 예전 경로')
    // 상대 이름(PATH 조회)은 realpath 를 부르지도 않고 예전 경로
    assert.equal(isCliclaudeInputShim('claude'), false)
    assert.equal(isCliclaudeInputShim('opt/cliclaude/1.2.0/shim.py'), false)
  } finally {
    resetHooks()
  }
})

test('shim 판별: env 롤백(키 삭제 → claude, 예전 절대 경로) 이면 false', async () => {
  try {
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath(['/opt/cliclaude/current/shim.py']) })
    await withEnv({ CLAUDE_CLI_PATH: '/opt/cliclaude/current/shim.py' }, () => {
      assert.equal(isCliclaudeInputShim(), true)
    })
    await withEnv({ CLAUDE_CLI_PATH: undefined }, () => {
      assert.equal(isCliclaudeInputShim(), false)
    })
    await withEnv({ CLAUDE_CLI_PATH: '  ' }, () => {
      assert.equal(isCliclaudeInputShim(), false)
    })
    await withEnv({ CLAUDE_CLI_PATH: process.execPath }, () => {
      assert.equal(isCliclaudeInputShim(), false)
    })
  } finally {
    resetHooks()
  }
})

// ── ① 입력 없음 → 예전과 같은 spawn ──────────────────────────────────────────

test('spawn 계획: 입력이 없으면(생략·빈 배열) stdio 3개·manifest 없음·예전 cwd/argv', async () => {
  try {
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath(['/opt/cliclaude/current/shim.py']) })
    for (const cli of ['/opt/cliclaude/current/shim.py', '/usr/local/bin/claude']) {
      await withEnv({ CLAUDE_CLI_PATH: cli }, () => {
        for (const inputs of [undefined, []]) {
          const opts = { tools: ['WebSearch'] as const, model: 'sonnet', jsonSchema: { type: 'object' }, inputs }
          assert.deepEqual(buildClaudeSpawnPlan('p', opts), {
            command: cli,
            args: buildClaudeArgs('p', opts),
            cwd: os.tmpdir(),
            stdio: ['pipe', 'pipe', 'pipe'],
            manifest: null,
          })
          assert.deepEqual(buildClaudeSpawnPlan('p', { ...opts, cwd: '/srv/x' }).cwd, '/srv/x')
          assert.deepEqual(buildClaudeSpawnPlan('p', { ...opts, promptInArgv: true }).stdio, ['ignore', 'pipe', 'pipe'])
        }
      })
    }
  } finally {
    resetHooks()
  }
})

interface FakeProcOptions {
  exitCode: number
  stdout?: string
  stderr?: string
  fd3?: Writable
  delayMs?: number
}

function makeFakeProc(o: FakeProcOptions): ChildProcess {
  const proc = new EventEmitter() as unknown as ChildProcess & EventEmitter
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  stdin.resume()
  Object.assign(proc, {
    stdin,
    stdout,
    stderr,
    stdio: o.fd3 ? [stdin, stdout, stderr, o.fd3] : [stdin, stdout, stderr],
    kill: () => true,
  })
  setTimeout(() => {
    if (o.stdout) stdout.write(o.stdout)
    if (o.stderr) stderr.write(o.stderr)
    stdout.end()
    stderr.end()
    setTimeout(() => proc.emit('close', o.exitCode, null), 5)
  }, o.delayMs ?? 20)
  return proc
}

test('callClaude: 입력이 없으면 spawn 인자가 예전과 같다(실행 파일·argv·cwd·env 키 3개·stdio 3개)', async () => {
  const calls: Array<{ command: string; args: readonly string[]; options: SpawnOptions }> = []
  try {
    _setClaudeCliTestHooks({
      realpath: fakeShimRealpath(['/opt/cliclaude/current/shim.py']),
      spawn: (command, args, options) => {
        calls.push({ command, args, options })
        return makeFakeProc({ exitCode: 0, stdout: '{"ok":true}' })
      },
    })
    for (const cli of ['/opt/cliclaude/current/shim.py', '/usr/local/bin/claude']) {
      await withEnv({ CLAUDE_CLI_PATH: cli }, async () => {
        const opts = { tools: ['WebSearch'] as const, model: 'sonnet', jsonSchema: { type: 'object' } }
        const out = await callClaude('질문', opts)
        assert.equal(out, '{"ok":true}')
        const c = calls.at(-1)!
        assert.equal(c.command, cli)
        assert.deepEqual(c.args, buildClaudeArgs('질문', opts))
        assert.deepEqual(Object.keys(c.options).sort(), ['cwd', 'env', 'stdio'])
        assert.equal(c.options.cwd, os.tmpdir())
        assert.deepEqual(c.options.stdio, ['pipe', 'pipe', 'pipe'])
      })
    }
  } finally {
    resetHooks()
  }
})

// ── ③ manifest ───────────────────────────────────────────────────────────────

test('manifest: protocol §10 키만, 순서·값 그대로', () => {
  const inputs: ClaudeCliInputFile[] = [
    { src: '/data/u1/a.jpg', path: 'inputs/01.jpg', sha256: SHA, size: 10 },
    { src: '/data/u1/b.png', path: 'inputs/02.png', sha256: 'b'.repeat(64), size: 0 },
  ]
  const json = buildInputsManifest(inputs)
  assert.equal(
    json,
    '{"cliclaude_inputs":1,"files":[' +
      `{"src":"/data/u1/a.jpg","path":"inputs/01.jpg","sha256":"${SHA}","size":10},` +
      `{"src":"/data/u1/b.png","path":"inputs/02.png","sha256":"${'b'.repeat(64)}","size":0}]}`,
  )
  // 호출부가 객체에 다른 키를 얹어도 manifest 에는 실리지 않는다
  const extra = [{ ...inputs[0], secret: 'x' } as ClaudeCliInputFile]
  assert.ok(!buildInputsManifest(extra).includes('secret'))
})

test('manifest: 이름 규칙·중복·충돌·src·sha·size 위반은 spawn 전에 거부', () => {
  const ok = { src: '/data/a.jpg', sha256: SHA, size: 1 }
  for (const bad of [
    '',
    '/abs/a.jpg',
    '../a.jpg',
    'inputs/../a.jpg',
    'inputs/./a.jpg',
    '.claude/settings.json',
    'inputs/.hidden.jpg',
    '.mcp.json',
    'CLAUDE.md',
    'claude.local.md',
    'inputs\\01.jpg',
    'inputs//01.jpg',
    'inputs/사진.jpg',
    'inputs/a b.jpg',
    'inputs/a\n.jpg',
    'x/'.repeat(24) + 'a.jpg',
    'inputs/' + 'a'.repeat(256),
  ]) {
    assert.throws(() => buildInputsManifest([{ ...ok, path: bad }]), /이름/, `거부해야 함: ${JSON.stringify(bad)}`)
  }
  // 하위 폴더의 CLAUDE.md 는 runner 규칙상 허용(앱은 쓰지 않지만 규칙을 넓히지 않는다)
  assert.doesNotThrow(() => assertInputName('inputs/CLAUDE.md'))
  assert.throws(
    () => buildInputsManifest([{ ...ok, path: 'inputs/01.jpg' }, { ...ok, path: 'inputs/01.jpg' }]),
    /중복/,
  )
  assert.throws(
    () => buildInputsManifest([{ ...ok, path: 'inputs/01.jpg' }, { ...ok, path: 'INPUTS/01.JPG' }]),
    /중복/,
  )
  assert.throws(() => buildInputsManifest([{ ...ok, path: 'a' }, { ...ok, path: 'a/b.jpg' }]), /겹칩니다/)
  assert.throws(() => buildInputsManifest([{ ...ok, src: 'rel/a.jpg', path: 'inputs/01.jpg' }]), /절대 경로/)
  assert.throws(() => buildInputsManifest([{ ...ok, sha256: 'A'.repeat(64), path: 'inputs/01.jpg' }]), /sha256/)
  assert.throws(() => buildInputsManifest([{ ...ok, size: -1, path: 'inputs/01.jpg' }]), /크기/)
  assert.throws(() => buildInputsManifest([{ ...ok, size: 1.5, path: 'inputs/01.jpg' }]), /크기/)
  assert.throws(() => buildInputsManifest([]), /비었습니다/)
})

test('spawn 계획: 입력이 있는데 실행 파일이 shim 이 아니면 거부(실제 claude 로 상대 이름을 보내지 않는다)', async () => {
  const inputs = [{ src: '/data/a.jpg', path: 'inputs/01.jpg', sha256: SHA, size: 1 }]
  try {
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath(['/opt/cliclaude/current/shim.py']) })
    await withEnv({ CLAUDE_CLI_PATH: '/usr/local/bin/claude' }, () => {
      assert.throws(() => buildClaudeSpawnPlan('p', { tools: ['Read'], inputs }), /cliclaude shim/)
    })
    await withEnv({ CLAUDE_CLI_PATH: undefined }, () => {
      assert.throws(() => buildClaudeSpawnPlan('p', { tools: ['Read'], inputs }), /cliclaude shim/)
    })
    await withEnv({ CLAUDE_CLI_PATH: '/opt/cliclaude/current/shim.py' }, () => {
      const plan = buildClaudeSpawnPlan('p', { tools: ['Read'], model: 'sonnet', inputs, cwd: '/srv/x' })
      assert.deepEqual(plan.stdio, ['pipe', 'pipe', 'pipe', 'pipe'])
      assert.equal(plan.cwd, '/srv/x')
      assert.equal(plan.manifest, buildInputsManifest(inputs))
      // runner P-B: 입력 job 은 dontAsk
      assert.equal(plan.args[plan.args.indexOf('--permission-mode') + 1], 'dontAsk')
      assert.ok(!plan.args.includes('p'), '프롬프트는 argv 에 없다')
    })
  } finally {
    resetHooks()
  }
})

// ── 프롬프트 상대 이름 ───────────────────────────────────────────────────────

test('비전 프롬프트: cliclaude 경로는 inputs/NN.<ext> 상대 이름만, 예전 경로 문구는 그대로', () => {
  const abs = ['/data/u1/photos/f-1.JPG', '/data/u1/photos/f-2.png', '/data/u1/photos/x.webp']
  const names = visionInputNames(abs)
  assert.deepEqual(names, ['inputs/01.jpg', 'inputs/02.png', 'inputs/03.webp'])
  assert.deepEqual(visionInputNames(Array.from({ length: 12 }, (_, i) => `/d/${i}.jpeg`)).at(-1), 'inputs/12.jpeg')

  const req = { prompt: '  음식을 보라  ', schema: { type: 'object' } }
  const p = buildVisionPrompt(req, names, undefined, 'cliclaude-inputs')
  for (const n of names) assert.ok(p.includes(n))
  assert.ok(!p.includes('/data/'), '절대 경로·원래 파일명이 프롬프트에 없다')
  assert.ok(!p.includes('f-1'))
  assert.ok(p.includes('1. inputs/01.jpg\n2. inputs/02.png\n3. inputs/03.webp'))

  // 예전 경로 — 이 변경 전 문구와 바이트 단위로 같아야 한다(롤백 동등성)
  const legacy = buildVisionPrompt(req, abs)
  const expectedBase = `음식을 보라

[이미지 파일 — Read 도구로 아래 경로를 **번호 순서대로** 읽어 시각 분석하라. 파일은 이 목록에 있는 것만 읽는다.]
1. /data/u1/photos/f-1.JPG
2. /data/u1/photos/f-2.png
3. /data/u1/photos/x.webp`
  assert.ok(legacy.startsWith(expectedBase))
  assert.equal(buildVisionPrompt(req, abs, 'HINT'), `${legacy}\n\n---\nHINT`)
})

// ── ④ 크기 상한 ──────────────────────────────────────────────────────────────

function tmpDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
}

test('prepareClaudeInputs: 실제 바이트의 sha256·size 를 붙이고, 16 MiB·64 MiB 초과는 한국어 문구로 거부', async () => {
  const dir = tmpDir('themeal-cliclaude-prep-')
  try {
    const a = path.join(dir, 'a.jpg')
    fs.writeFileSync(a, Buffer.from('hello-image'))
    const [r] = await prepareClaudeInputs([{ src: a, path: 'inputs/01.jpg' }])
    assert.equal(r.size, 11)
    assert.equal(r.sha256, createHash('sha256').update('hello-image').digest('hex'))

    // 정확히 16 MiB 는 통과(sparse 파일 — 실제 디스크를 쓰지 않는다)
    const edge = path.join(dir, 'edge.jpg')
    fs.writeFileSync(edge, '')
    fs.truncateSync(edge, CLICLAUDE_INPUT_FILE_MAX_BYTES)
    const [e] = await prepareClaudeInputs([{ src: edge, path: 'inputs/01.jpg' }])
    assert.equal(e.size, CLICLAUDE_INPUT_FILE_MAX_BYTES)

    const big = path.join(dir, 'big.jpg')
    fs.writeFileSync(big, '')
    fs.truncateSync(big, CLICLAUDE_INPUT_FILE_MAX_BYTES + 1)
    await assert.rejects(prepareClaudeInputs([{ src: big, path: 'inputs/01.jpg' }]), (err: unknown) => {
      assert.ok(err instanceof LlmError)
      assert.match(err.userMessage, /16MB/)
      return true
    })

    const parts: Array<{ src: string; path: string }> = []
    for (let i = 0; i < 5; i++) {
      const f = path.join(dir, `p${i}.jpg`)
      fs.writeFileSync(f, '')
      fs.truncateSync(f, 13 * 1024 * 1024) // 5 × 13 MiB = 65 MiB > 64 MiB
      parts.push({ src: f, path: `inputs/0${i + 1}.jpg` })
    }
    await assert.rejects(prepareClaudeInputs(parts), (err: unknown) => {
      assert.ok(err instanceof LlmError)
      assert.match(err.userMessage, /64MB/)
      return true
    })

    // 마지막 조각 symlink 는 O_NOFOLLOW 로 거부(shim 과 같은 규칙)
    const link = path.join(dir, 'link.jpg')
    fs.symlinkSync(a, link)
    await assert.rejects(prepareClaudeInputs([{ src: link, path: 'inputs/01.jpg' }]), LlmError)
    await assert.rejects(prepareClaudeInputs([{ src: 'a.jpg', path: 'inputs/01.jpg' }]), /절대 경로/)
    await assert.rejects(prepareClaudeInputs([{ src: path.join(dir, 'nope.jpg'), path: 'inputs/01.jpg' }]), LlmError)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── ⑤ fd 3 오류 처리 ─────────────────────────────────────────────────────────

test('fd 3 EPIPE: shim 이 manifest 를 읽기 전에 거절·종료해도 앱이 죽지 않고 ExecError 로 끝난다', async () => {
  const inputs = [{ src: '/data/a.jpg', path: 'inputs/01.jpg', sha256: SHA, size: 1 }]
  let fd3Written = false
  const fd3 = new Writable({
    write(_chunk, _enc, cb) {
      fd3Written = true
      cb(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
    },
  })
  try {
    _setClaudeCliTestHooks({
      realpath: fakeShimRealpath(['/opt/cliclaude/current/shim.py']),
      spawn: () =>
        makeFakeProc({
          exitCode: 125,
          stderr: '[cliclaude] 실행 서비스가 요청을 거절했습니다(input_limit)\n',
          fd3,
        }),
    })
    await withEnv({ CLAUDE_CLI_PATH: '/opt/cliclaude/current/shim.py' }, async () => {
      await assert.rejects(callClaude('p', { tools: ['Read'], inputs, maxAttempts: 1 }), (err: unknown) => {
        assert.ok(err instanceof ClaudeCliExecError)
        assert.equal(err.exitCode, 125)
        assert.match(err.message, /input_limit/)
        return true
      })
    })
    assert.ok(fd3Written, 'manifest 를 fd 3 에 쓰려 했다')
  } finally {
    resetHooks()
  }
})

// ── 실제 프로세스: 가짜 shim 스크립트로 analyzeImages 전 구간 ───────────────────

const FAKE_SHIM_SRC = `
const fs = require('fs')
const rec = { manifest: null, prompt: '', cwd: process.cwd(), argv: process.argv.slice(2) }
if (process.env.FAKE_READ_FD3 === '1') rec.manifest = fs.readFileSync(3, 'utf8')
rec.prompt = fs.readFileSync(0, 'utf8')
fs.writeFileSync(process.env.FAKE_SHIM_RECORD, JSON.stringify(rec))
if (process.env.FAKE_EXIT) { process.stderr.write('[cliclaude] 실행 서비스가 요청을 거절했습니다(input_changed)\\n'); process.exit(Number(process.env.FAKE_EXIT)) }
process.stdout.write(JSON.stringify({ ok: true }))
`

function writeFakeShim(dir: string, name: string, src = FAKE_SHIM_SRC): string {
  const p = path.join(dir, name)
  fs.writeFileSync(p, `#!${process.execPath}\n${src}`, { mode: 0o755 })
  return p
}

const OK_SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] }

async function withVisionFixture(
  fn: (ctx: { root: string; photos: string; a: string; b: string; bin: string; record: string }) => Promise<void>,
): Promise<void> {
  const base = tmpDir('themeal-cliclaude-e2e-')
  const root = path.join(base, 'dataroot')
  const photos = path.join(root, 'users/u1/photos')
  fs.mkdirSync(photos, { recursive: true })
  const bin = path.join(base, 'bin')
  fs.mkdirSync(bin)
  const a = path.join(photos, 'meal-1.jpg')
  const b = path.join(photos, 'meal-2.PNG')
  fs.writeFileSync(a, Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]))
  fs.writeFileSync(b, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]))
  try {
    await withEnv({ DATA_ROOT: root, FAKE_SHIM_RECORD: path.join(base, 'record.json') }, () =>
      fn({ root, photos, a, b, bin, record: path.join(base, 'record.json') }),
    )
  } finally {
    resetHooks()
    fs.rmSync(base, { recursive: true, force: true })
  }
}

/** 실제 spawn 을 그대로 쓰되 stdio 개수만 기록한다. */
function recordingSpawn(log: Array<{ command: string; stdio: unknown; cwd: unknown }>) {
  return (command: string, args: readonly string[], options: SpawnOptions) => {
    log.push({ command, stdio: options.stdio, cwd: options.cwd })
    return realSpawn(command, args as string[], options)
  }
}

test('analyzeImages(cliclaude 경로): fd 3 로 manifest 가 가고 프롬프트에는 상대 이름만', async () => {
  await withVisionFixture(async ({ photos, a, b, bin, record }) => {
    const shim = writeFakeShim(bin, 'shim.py')
    const log: Array<{ command: string; stdio: unknown; cwd: unknown }> = []
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath([shim]), spawn: recordingSpawn(log) })
    await withEnv({ CLAUDE_CLI_PATH: shim, FAKE_READ_FD3: '1' }, async () => {
      const res = await analyzeImages({ paths: [a, 'users/u1/photos/meal-2.PNG'], prompt: '음식', schema: OK_SCHEMA, timeoutMs: 30_000 })
      assert.deepEqual(res.data, { ok: true })
    })
    assert.equal(log.length, 1)
    assert.deepEqual(log[0].stdio, ['pipe', 'pipe', 'pipe', 'pipe'])
    const rec = JSON.parse(fs.readFileSync(record, 'utf8'))
    const manifest = JSON.parse(rec.manifest)
    const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    assert.deepEqual(manifest, {
      cliclaude_inputs: 1,
      files: [
        { src: a, path: 'inputs/01.jpg', sha256: sha(a), size: 6 },
        { src: b, path: 'inputs/02.png', sha256: sha(b), size: 5 },
      ],
    })
    assert.ok(rec.prompt.includes('1. inputs/01.jpg\n2. inputs/02.png'))
    assert.ok(!rec.prompt.includes(photos), '호스트 절대 경로가 프롬프트에 없다')
    assert.ok(!rec.prompt.includes('meal-1'))
    assert.equal(rec.argv[rec.argv.indexOf('--permission-mode') + 1], 'dontAsk')
    assert.deepEqual(rec.argv.slice(rec.argv.indexOf('--tools'), rec.argv.indexOf('--tools') + 2), ['--tools', 'Read'])
  })
})

test('analyzeImages(env 롤백 = 예전 경로): 절대 경로·cwd=공통 폴더·stdio 3개, fd 3 없음', async () => {
  await withVisionFixture(async ({ photos, a, b, bin, record }) => {
    // 같은 스크립트라도 shim 설치본으로 보이지 않으면(예전 CLAUDE_CLI_PATH) 예전 경로다.
    const legacy = writeFakeShim(bin, 'claude')
    const log: Array<{ command: string; stdio: unknown; cwd: unknown }> = []
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath([]), spawn: recordingSpawn(log) })
    await withEnv({ CLAUDE_CLI_PATH: legacy, FAKE_READ_FD3: undefined }, async () => {
      const res = await analyzeImages({ paths: [a, b], prompt: '음식', schema: OK_SCHEMA, timeoutMs: 30_000 })
      assert.deepEqual(res.data, { ok: true })
    })
    assert.deepEqual(log, [{ command: legacy, stdio: ['pipe', 'pipe', 'pipe'], cwd: photos }])
    const rec = JSON.parse(fs.readFileSync(record, 'utf8'))
    assert.equal(rec.manifest, null)
    assert.equal(fs.realpathSync(rec.cwd), photos)
    assert.ok(rec.prompt.includes(`1. ${a}\n2. ${b}`))
    assert.ok(!rec.prompt.includes('inputs/01'))
  })
})

test('analyzeImages(cliclaude 경로): 16 MiB 초과 이미지는 spawn 없이 한국어 문구로 거부', async () => {
  await withVisionFixture(async ({ photos, bin }) => {
    const shim = writeFakeShim(bin, 'shim.py')
    const big = path.join(photos, 'big.jpg')
    fs.writeFileSync(big, '')
    fs.truncateSync(big, CLICLAUDE_INPUT_FILE_MAX_BYTES + 1)
    const log: Array<{ command: string; stdio: unknown; cwd: unknown }> = []
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath([shim]), spawn: recordingSpawn(log) })
    await withEnv({ CLAUDE_CLI_PATH: shim, FAKE_READ_FD3: '1' }, async () => {
      await assert.rejects(analyzeImages({ paths: [big], prompt: '음식', schema: OK_SCHEMA }), (err: unknown) => {
        assert.ok(err instanceof LlmError)
        assert.match(err.userMessage, /16MB/)
        return true
      })
    })
    assert.equal(log.length, 0, 'spawn 하지 않는다')
  })
})

test('analyzeImages(cliclaude 경로): shim 거절(125)은 실패다 — claude 로 대체 실행하지 않는다', async () => {
  await withVisionFixture(async ({ a, bin }) => {
    const shim = writeFakeShim(bin, 'shim.py')
    const log: Array<{ command: string; stdio: unknown; cwd: unknown }> = []
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath([shim]), spawn: recordingSpawn(log) })
    await withEnv({ CLAUDE_CLI_PATH: shim, FAKE_READ_FD3: '1', FAKE_EXIT: '125' }, async () => {
      await assert.rejects(
        analyzeImages({ paths: [a], prompt: '음식', schema: OK_SCHEMA, timeoutMs: 30_000, priority: 'batch' }),
        ClaudeCliExecError,
      )
    })
    assert.ok(log.length >= 1)
    assert.ok(log.every((l) => l.command === shim), '모든 시도가 같은 shim 이다')
  })
})

test('fd 3 실제 프로세스: shim 이 fd 3 를 읽지 않고 곧바로 끝나도 앱은 살아 있다', async () => {
  await withVisionFixture(async ({ a, bin }) => {
    const quick = writeFakeShim(bin, 'shim.py', `process.stderr.write('[cliclaude] x(inputs_manifest_invalid)\\n'); process.exit(125)`)
    _setClaudeCliTestHooks({ realpath: fakeShimRealpath([quick]) })
    const [file] = await prepareClaudeInputs([{ src: a, path: 'inputs/01.jpg' }])
    // manifest 를 크게 만들어 pipe 버퍼를 넘기게 한다 — 같은 파일을 여러 이름으로
    const inputs = Array.from({ length: 3000 }, (_, i) => ({ ...file, path: `inputs/${String(i).padStart(4, '0')}.jpg` }))
    await withEnv({ CLAUDE_CLI_PATH: quick }, async () => {
      await assert.rejects(callClaude('p', { tools: ['Read'], inputs, maxAttempts: 1, timeoutMs: 30_000 }), ClaudeCliExecError)
    })
  })
})
