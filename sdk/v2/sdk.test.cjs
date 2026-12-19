'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { crc32 } = require('node:zlib')
const { create, validate, pack } = require('./index.cjs')

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-web-test-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const { root } = create('web-test', path.join(tmp, '临时 网页'))
  return { root, tmp, file: name => path.join(root, name) }
}

test('example and scaffold use the same zero-permission contract', t => {
  const { root, tmp } = fixture(t)
  const sample = validate(path.join(__dirname, 'example'))
  assert.equal(sample.name, '行去重')
  const m = validate(root)
  assert.equal(m.id, 'web-test')
  assert.deepEqual(m.entries, { gui: 'ui/index.html' })
  assert.deepEqual(m.permissions, [])
  assert.throws(() => create('web-other', root))
  for (const id of ['../evil', 'web-..', 'web-a/b', 'web-C:', 'harness-desk', 'git-branch-manager',
    'harness-sessions', 'skill-stats', 'argo-token', 'kube-token', 'npm-token']) {
    assert.throws(() => create(id, path.join(tmp, 'blocked')), /ID/)
  }
})

test('no service, terminal, native commands, permissions or unknown keys', t => {
  const { root, file } = fixture(t)
  const m = validate(root)
  for (const change of [
    { protocol: 1 }, { type: 'native' }, { version: '1.0.0/..' },
    { methods: ['spawn'] }, { permissions: ['terminal'] }, { backend: 'main.js' },
    { contributes: { label: 'x', background: true } }, { scripts: { prepare: 'never' } },
    { entries: { gui: '../outside.html' } }, { entries: { gui: 'ui\\index.html' } },
    ...['tui', 'cli', 'service'].map(key => ({ entries: { ...m.entries, [key]: { runtime: 'native', file: 'thing.exe' } } }))
  ]) {
    fs.writeFileSync(file('plugin.json'), JSON.stringify({ ...m, ...change }))
    assert.throws(() => validate(root))
    assert.throws(() => pack(root))
  }
})

test('strict page, UTF-8, size and package file allowlist', t => {
  const { root, file } = fixture(t)
  for (const name of ['package.json', '.env', 'ui/tool.exe', 'ui/extra.js']) {
    fs.writeFileSync(file(name), '{}')
    assert.throws(() => validate(root))
    fs.unlinkSync(file(name))
  }
  const html = file('ui/index.html')
  const original = fs.readFileSync(html, 'utf8')
  fs.writeFileSync(html, original.replace("connect-src 'none'", 'connect-src *'))
  assert.throws(() => pack(root), /CSP/)
  fs.writeFileSync(html, original)
  for (const data of [Buffer.from([255, 254]), 'MZbinary', '#!/bin/sh', Buffer.alloc(1048577, 65)]) {
    fs.writeFileSync(file('ui/app.js'), data)
    assert.throws(() => validate(root))
  }
})

test('reject junctions, symlinks and hard-linked files', t => {
  const { tmp, root, file } = fixture(t)
  const other = path.join(tmp, 'outside')
  fs.renameSync(file('ui'), other)
  fs.symlinkSync(other, file('ui'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => pack(root))
  fs.unlinkSync(file('ui'))
  fs.renameSync(other, file('ui'))
  fs.linkSync(file('ui/app.js'), path.join(tmp, 'alias'))
  assert.throws(() => validate(root))
})

test('pack never evaluates JS, omits no entry, is reproducible and refuses clobber', t => {
  const { root, tmp, file } = fixture(t)
  const marker = path.join(tmp, 'unexpected')
  fs.writeFileSync(file('ui/app.js'), "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ", 'executed')")
  assert.throws(() => pack(root, file('inside.zip')))
  assert.throws(() => pack(root, path.join(tmp, 'unsafe.exe')))
  const a = pack(root)
  const b = pack(root, path.join(tmp, 'other.zip'))
  assert.equal(fs.existsSync(marker), false)
  assert.throws(() => pack(root), /EEXIST/)
  const bytes = fs.readFileSync(a.output)
  assert.deepEqual(bytes, fs.readFileSync(b.output))
  assert.equal(a.sha256, createHash('sha256').update(bytes).digest('hex'))
  let pos = 0
  for (const expected of ['plugin.json', 'ui/index.html', 'ui/app.js', 'ui/style.css']) {
    assert.equal(bytes.readUInt32LE(pos), 0x04034b50)
    const length = bytes.readUInt32LE(pos + 18)
    const start = pos + 30 + bytes.readUInt16LE(pos + 26)
    assert.equal(bytes.toString('utf8', pos + 30, start), expected)
    const data = bytes.subarray(start, start + length)
    assert.equal(crc32(data), bytes.readUInt32LE(pos + 14))
    assert.equal(data.toString(), fs.readFileSync(file(expected), 'utf8').replace(/\r\n/g, '\n'))
    pos = start + length
  }
  assert.equal(bytes.readUInt32LE(pos), 0x02014b50)
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50)
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 4)
  assert.equal(bytes.readUInt32LE(bytes.length - 6), pos)
})
