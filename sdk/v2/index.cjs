#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const zip = require('./zip.cjs')

const official = ['git-branch-manager', 'harness-sessions', 'skill-stats', 'argo-token', 'kube-token', 'npm-token']
const files = ['plugin.json', 'ui/index.html', 'ui/app.js', 'ui/style.css']
const help = [
  'node sdk/v2/index.cjs create <web-id> [目录]',
  'node sdk/v2/index.cjs validate <目录>',
  'node sdk/v2/index.cjs pack <目录> [输出.zip]',
  '仅用于本地 Web 插件开发。正式目录仅支持六个官方工具：' + official.join(', ')
].join('\n')

function check(ok, message) {
  if (!ok) throw Error(message)
}

function manifest(id, name, version, label) {
  check(typeof id === 'string' && /^web-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && id.length <= 52, 'ID 请使用 web- 前缀、小写字母、数字和单个连字符')
  for (const s of [name, label]) {
    check(typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= 64 &&
      !/[\p{Cc}\p{Cf}\p{Cs}<>&]/u.test(s), '名称或导航标签无效')
  }
  check(typeof version === 'string' && /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version), '版本应为 x.y.z')
  return {
    id, name, version, protocol: 2, type: 'web',
    engines: { harnessDesk: '^2.0.0' }, platforms: ['win32-x64'],
    entries: { gui: 'ui/index.html' }, permissions: [], methods: [], contributes: { label }
  }
}

// Exact entry document keeps CSP ahead of all resources. Custom UI lives in
// app.js and style.css. Don't attempt to sanitize arbitrary HTML with regexes.
function page(name) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'">
  <meta name="referrer" content="no-referrer">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${name}</title>
  <link rel="stylesheet" href="./style.css">
  <script src="./app.js" defer></script>
</head>
<body><main id="app"></main></body>
</html>
`
}

function directory(dir) {
  const root = path.resolve(dir)
  let current = path.parse(root).root
  for (const part of root.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part)
    const stat = fs.lstatSync(current)
    check(stat.isDirectory() && !stat.isSymbolicLink(), '目录不能是链接或联接点')
  }
  return fs.realpathSync.native(root)
}

function readFile(file, limit) {
  const stat = fs.lstatSync(file, { bigint: true })
  check(stat.isFile() && stat.nlink === 1n && stat.size > 0 && stat.size <= limit, '拒绝链接、空文件、特殊文件或超限文件')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    const actual = fs.fstatSync(fd, { bigint: true })
    check(actual.dev === stat.dev && actual.ino === stat.ino && actual.nlink === 1n && actual.size === stat.size, '读取期间文件发生变化')
    const data = Buffer.alloc(Number(stat.size))
    check(fs.readSync(fd, data) === data.length && fs.fstatSync(fd).size === data.length, '文件大小发生变化')
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
    check(text.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text) && !/^(?:MZ|#!)/.test(text), '仅允许 UTF-8 网页文本')
    return text.replace(/\r\n/g, '\n')
  } finally { fs.closeSync(fd) }
}

function inspect(dir) {
  const root = directory(dir)
  const ui = directory(path.join(root, 'ui'))
  check(path.dirname(ui) === root, '网页目录越界')
  for (const [folder, names] of [[root, ['plugin.json', 'ui']], [ui, ['app.js', 'index.html', 'style.css']]]) {
    const actual = fs.readdirSync(folder)
    check(actual.length === names.length && names.every(s => actual.includes(s)), '目录仅允许 ' + files.join(', '))
  }
  // Only pack the exact bytes validated here. No imports, process spawning,
  // package managers, pre/post scripts or second read from the source tree.
  const text = files.map((name, i) => readFile(path.join(root, name), i === 0 ? 16384 : 1048576))
  const input = JSON.parse(text[0])
  const m = manifest(input?.id, input?.name, input?.version, input?.contributes?.label)
  check(require('node:util').isDeepStrictEqual(input, m), '仅允许协议 2 的零权限 Web 清单，不允许后台、命令、其他入口或额外字段')
  check(text[1] === page(m.name), '入口或 CSP 不符，请使用模板，title 与 name 保持一致')
  text[0] = JSON.stringify(m, null, 2) + '\n'
  return { root, manifest: m, entries: new Map(files.map((name, i) => [name, Buffer.from(text[i])])) }
}

function validate(dir) {
  return inspect(dir).manifest
}

function outputPath(target) {
  const base = path.basename(target)
  check(base && !/[<>:"\/\\|?*\x00-\x1f]|[. ]$/.test(base) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(base), '输出名称无效')
  return path.join(directory(path.dirname(target)), base)
}

function create(id, target = id) {
  const m = manifest(id, id, '1.0.0', id)
  const root = outputPath(target)
  const { entries } = inspect(path.join(__dirname, 'example'))
  entries.set('plugin.json', Buffer.from(JSON.stringify(m, null, 2) + '\n'))
  entries.set('ui/index.html', Buffer.from(page(m.name)))
  fs.mkdirSync(root)
  fs.mkdirSync(path.join(root, 'ui'))
  for (const [name, data] of entries) fs.writeFileSync(path.join(root, name), data, { flag: 'wx' })
  return { id, root }
}

function pack(dir, target) {
  const { root, manifest: m, entries } = inspect(dir)
  const output = outputPath(target ?? path.join(path.dirname(root), m.id + '-' + m.version + '.zip'))
  const rel = path.relative(root, output)
  check(output.endsWith('.zip') && (path.isAbsolute(rel) || rel.startsWith('..' + path.sep)), 'ZIP 必须在插件目录外')
  const bytes = zip(entries)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  fs.writeFileSync(output, bytes, { flag: 'wx' })
  return { id: m.id, version: m.version, output, bytes: bytes.length, sha256 }
}

function cli([command, ...args]) {
  if (!command || command === '--help') return help
  check(['create', 'pack', 'validate'].includes(command) && args[0] && args.length <= (command === 'validate' ? 1 : 2), help)
  return JSON.stringify({ create, validate, pack }[command](...args), null, 2)
}
module.exports = { create, validate, pack }
if (require.main === module) {
  try { console.log(cli(process.argv.slice(2))) }
  catch (error) { console.error(error.message); process.exitCode = 2 }
}
