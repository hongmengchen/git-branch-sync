import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  symlinkSync, writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const base = resolve(import.meta.dirname, '..')
const version = JSON.parse(readFileSync(join(base, 'package.json'))).version
const builtin = ['git-branch-manager', 'harness-sessions', 'skill-stats']
const id = builtin[0]
const hash = 'f'.repeat(64)
const mkdir = dir => { mkdirSync(dir, { recursive: true }); return dir }
const write = (file, value) => writeFileSync(file, JSON.stringify(value))
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const script = [
  "const args = process.argv.slice(2)",
  "if (args[0] === 'fail') { console.error('模拟失败'); process.exit(17) }",
  "console.log(JSON.stringify({ args, cwd:process.cwd(), data:process.env.HMCK_V2_ROOT,",
  "  id:require('./plugin.json').id, version:require('./plugin.json').version,",
  "  secret:process.env.TEST_SECRET, options:process.env.NODE_OPTIONS }))"
].join('\n')

function install(root, id, version) {
  const manifest = {
    id, name: id, protocol: 2, version, platforms: ['win32-x64'],
    engines: { harnessDesk: '^2.0.0' }, permissions: ['test'], methods: [],
    entries: { cli: { runtime: 'node', file: 'cli.cjs' }, tui: { runtime: 'node', file: 'cli.cjs', args: ['tui'] } }
  }
  mkdir(root)
  write(join(root, 'plugin.json'), manifest)
  writeFileSync(join(root, 'cli.cjs'), script)
  return { id, name: id, version, platform: 'win32-x64', protocol: 2, permissions: ['test'], builtin: true }
}

function box(t) {
  const root = mkdtempSync(join(mkdir(join(base, '.tmp')), 'test-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const home = mkdir(join(root, '测试 用户'))
  const local = mkdir(join(home, 'Local'))
  const data = join(home, '.config', 'hmck', 'v2')
  const cache = join(local, 'hmck', 'v2')
  const payload = mkdir(join(local, 'Harness Desk 2', 'payload'))
  const bundled = join(payload, 'plugins', id)
  const active = join(cache, 'plugins', id, hash)
  const state = join(data, 'harness-desk', 'plugins.json')
  const cwd = mkdir(join(root, '调用目录'))
  const cli = join(root, 'node_modules', '@hongmengchen', 'harness-desk')
  cpSync(join(base, 'dist'), cli, { recursive: true })
  const entry = join(cli, 'bin', 'hd.mjs')
  write(join(payload, 'catalog.json'), builtin.map(id => install(join(payload, 'plugins', id), id, '2.0.0-beta.1')))
  const env = {
    USERPROFILE: home, HOME: home, LOCALAPPDATA: local, APPDATA: mkdir(join(home, 'Roaming')),
    SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: root, TMP: root,
    PATH: mkdir(join(root, 'empty-bin')), TEST_SECRET: 'mock', NODE_OPTIONS: '--no-warnings'
  }
  function call(args, { tty = false, cliFile = entry, extraEnv = {} } = {}) {
    const driver = [
      "Object.defineProperty(process.stdin,'isTTY',{value:true})",
      "Object.defineProperty(process.stdout,'isTTY',{value:true})",
      "await import(" + JSON.stringify(pathToFileURL(cliFile).href) + ")"
    ].join(';')
    const r = spawnSync(process.execPath, [...(tty ? ['--input-type=module', '-e', driver, '--'] : []), cliFile, ...args],
      { cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 10000, shell: false, windowsHide: true })
    assert.ifError(r.error)
    return r
  }
  function ok(args, options) {
    const r = call(args, options)
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stderr, '')
    return JSON.parse(r.stdout)
  }
  function bad(args, code = 1, pattern = /.+/, options) {
    const r = call(args, options)
    assert.equal(r.status, code, r.stderr + r.stdout)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, pattern)
    return r.stderr
  }
  const slots = values => { mkdir(join(data, 'harness-desk')); write(state, { slots: values }) }
  return { root, home, local, cwd, entry, cli, payload, data, cache, bundled, active, state, call, ok, bad, slots }
}

test('包是纯 ESM，无生产依赖、生命周期脚本或额外运行文件', t => {
  const b = box(t)
  const pkg = read(join(b.cli, 'package.json'))
  assert.equal(pkg.name, '@hongmengchen/harness-desk')
  assert.deepEqual(pkg.bin, { hd: './bin/hd.mjs' })
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.scripts, undefined)
  assert.deepEqual(readdirSync(join(b.cli, 'bin')).sort(), ['hd.mjs', 'launch.mjs', 'store.mjs'])
  assert.match(readFileSync(b.entry, 'utf8'), /^#!\/usr\/bin\/env node/)
  const missing = { extraEnv: { HD_V2_PAYLOAD: join(b.root, 'missing') } }
  assert.deepEqual(b.ok(['--version', '--json'], missing), { version })
  assert.match(b.call(['--help'], missing).stdout, /hd tui/)
  assert.match(b.call(['--version'], missing).stdout, /hd 2\./)
  b.bad(['list'], 1, /catalog/, missing)
  b.bad(['disable', id], 2)
  b.bad(['run'], 2)
  b.bad(['inspect', id, '--unexpected'], 2)
  b.bad(['list', '--project', '.'], 2)
  assert.equal(existsSync(b.data), false)
})

test('当前用户安装、显式开发目录、payload 优先级及工作目录隔离', t => {
  const b = box(t)
  const rows = b.ok(['list', '--json'])
  assert.deepEqual(rows.map(p => p.id), builtin)
  assert.ok(rows.every(p => p.enabled && !p.locked && p.builtin))
  assert.match(b.call(['list']).stdout, /已启用/)
  const dev = mkdir(join(b.root, 'dev'))
  const staged = join(dev, 'src-tauri', 'generated', 'resources')
  const version = '2.0.0-beta.3'
  for (const dir of [staged, join(b.cwd, 'payload')]) {
    write(join(dir, 'catalog.json'), builtin.map(item => install(join(dir, 'plugins', item), item, version)))
  }
  const query = ['inspect', id, '--json']
  assert.equal(b.ok(query).version, '2.0.0-beta.1')
  assert.equal(b.ok(['--dev', dev, ...query]).version, version)
  assert.equal(b.ok([...query, '--payload', staged]).version, version)
  assert.equal(b.ok(query, { extraEnv: { HD_V2_PAYLOAD: staged } }).version, version)
  assert.equal(existsSync(b.data), false)
  assert.equal(existsSync(b.cache), false)
})

test('使用锁定的 active 摘要，不执行 previous，不写索引或锁文件', t => {
  const b = box(t)
  const slot = { active: hash, locked: true, previous: 'a'.repeat(64) }
  b.slots({ [id]: slot })
  const before = readFileSync(b.state)
  b.bad(['run', id], 1, /缺失/)
  install(b.active, id, '2.1.0')
  const detail = b.ok(['inspect', id, '--json'])
  assert.equal(detail.locked, true)
  assert.match(b.call(['inspect', id]).stdout, /已锁定/)
  assert.equal(detail.active, hash)
  assert.equal(detail.source, 'cache')
  assert.equal(b.ok(['run', id, 'list']).version, '2.1.0')
  assert.deepEqual(readFileSync(b.state), before)
  assert.deepEqual(readdirSync(join(b.data, 'harness-desk')), ['plugins.json'])
  b.slots({ [id]: { ...slot, disabled: true } })
  assert.equal(b.ok(['inspect', id, '--json']).enabled, false)
  const error = JSON.parse(b.bad(['run', id, '--json']))
  assert.equal(error.code, 1)
  assert.match(error.error, /停用/)
  b.bad(['tui', id], 1, /停用/)
  b.slots({ [id]: { ...slot, removed: true } })
  assert.equal(b.ok(['list', '--json']).length, 2)
  b.bad(['run', id], 1, /移除/)
  b.bad(['inspect', id])
})

test('字面参数、项目、中文路径、环境过滤、工具退出码和 TUI 预置参数', t => {
  const b = box(t)
  const project = mkdir(join(b.cwd, 'A 项目'))
  const tool = ['list', '--search', 'a & b | 你好', '--help', '*.txt', 'a"b', '']
  const result = b.ok(['run', id, '--project', 'A 项目', '--json', '--', ...tool])
  assert.deepEqual(result.args, [...tool, '--project', project, '--json'])
  assert.equal(result.cwd, project)
  assert.equal(result.data, b.data)
  assert.equal(result.secret, undefined)
  assert.equal(result.options, undefined)
  assert.deepEqual(b.ok(['run', id, '--', '--project', 'raw', '--json']).args, ['--project', 'raw', '--json'])
  b.bad(['run', id, 'fail'], 17, /模拟失败/)
  b.bad(['run', id, '--project', 'missing'], 2)
  b.bad(['tui', id], 2, /交互终端/)
  b.bad(['tui', id, '--json'], 2, /交互终端/, { tty: true })
  const tui = b.ok(['tui', id, '--project', project, '--', '--page', '2'], { tty: true })
  assert.deepEqual(tui.args, ['tui', '--page', '2', '--project', project])
  assert.equal(tui.cwd, project)
})

test('状态损坏、摘要异常、身份/版本不符、路径越界与目录联接全部拒绝', t => {
  const b = box(t)
  b.bad(['inspect', '../bad'])
  b.bad(['run', 'not-official'])
  b.slots({ [id]: { disabled: 'false' } })
  b.bad(['run', id])
  b.slots({ [id]: { active: '../bad' } })
  b.bad(['run', id])
  writeFileSync(b.state, '{')
  b.bad(['list'], 1, /损坏/)
  b.slots({})
  const file = join(b.bundled, 'plugin.json')
  const manifest = read(file)
  for (const patch of [{ id: 'skill-stats' }, { version: '2.9.0' }, { protocol: 1 },
    { platforms: ['win32-arm64'] }, { engines: { harnessDesk: '^3.0.0' } },
    { entries: { cli: { runtime: 'node', file: '../cli.cjs' } } },
    { entries: { cli: { runtime: 'native', file: 'cli.cjs' } } }]) {
    write(file, { ...manifest, ...patch })
    b.bad(['run', id])
    assert.ok(b.ok(['list', '--json'])[0].error)
  }
  write(file, manifest)
  install(join(b.root, 'elsewhere'), id, '2.0.1')
  mkdir(join(b.cache, 'plugins', id))
  symlinkSync(join(b.root, 'elsewhere'), b.active, 'junction')
  b.slots({ [id]: { active: hash } })
  b.bad(['run', id], 1, /链接/)
})

test('原生凭据工具必须显式安装，拒绝误绑文件和自报身份错误', t => {
  const b = box(t)
  const name = 'argo-token'
  const root = mkdir(join(b.cache, 'plugins', name, hash))
  const file = join(root, 'plugin.json')
  const entry = { runtime: 'native', file: name + '.exe' }
  const manifest = { id: name, version: '2.0.0', protocol: 2, name, platforms: ['win32-x64'],
    engines: { harnessDesk: '^2.0.0' }, entries: { cli: entry, tui: entry } }
  write(file, manifest)
  // An inert mock file, never an installed credential program.
  writeFileSync(join(root, entry.file), 'fixture')
  b.bad(['inspect', name])
  b.slots({ [name]: { active: hash, locked: true } })
  assert.equal(b.ok(['inspect', name, '--json']).locked, true)
  b.bad(['tui', name, '--', '--other'], 2, /不接受/, { tty: true })
  b.bad(['run', name, 'status'], 1, /原生程序/)
  write(file, { ...manifest, entries: { cli: entry, tui: { ...entry, file: 'other.exe' } } })
  writeFileSync(join(root, 'other.exe'), 'fixture')
  b.bad(['inspect', name], 1, /身份/)
})
