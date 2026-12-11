const fs = require('node:fs/promises')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const exec = promisify(execFile)
const limit = 1024 * 1024
async function git(repo, args) {
  return (await exec('git', ['-C', repo, ...args], { windowsHide: true, timeout: 20000, maxBuffer: 4 * limit, encoding: 'buffer', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })).stdout
}
async function listChanges(repo) {
  const parts = (await git(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).toString('utf8').split('\0')
  const files = []
  for (let i = 0; i < parts.length && parts[i]; i++) {
    const entry = parts[i], status = entry.slice(0, 2), name = entry.slice(3)
    const original = /[RC]/.test(status) ? parts[++i] : name
    files.push({ path: name, original, status })
  }
  return files
}
function text(data) {
  if (data.length > limit) throw new Error('文件超过 1 MB，无法预览。')
  if (data.includes(0)) throw new Error('二进制文件无法预览。')
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}
async function show(repo, spec) {
  try { return text(await git(repo, ['show', spec])) }
  catch (error) { if (error.code === 128) return ''; throw error }
}
async function readChanges(repo, file, side) {
  const item = (await listChanges(repo)).find(entry => entry.path === file)
  if (!item) throw new Error('文件状态已变化，请刷新列表。')
  if (side !== 'staged' && side !== 'working') throw new Error('无效的查看类型。')
  const index = item.status === '??' ? '' : await show(repo, `:${file}`)
  if (side === 'staged') return { original: await show(repo, `HEAD:${item.original}`), modified: index }
  let modified = ''
  try {
    const root = await fs.realpath(repo), full = await fs.realpath(path.resolve(root, file))
    if (!full.toLowerCase().startsWith((root + path.sep).toLowerCase())) throw new Error('无法预览仓库外的文件。')
    const stat = await fs.stat(full)
    if (!stat.isFile() || stat.size > limit) throw new Error('文件不是普通文本或超过 1 MB，无法预览。')
    modified = text(await fs.readFile(full))
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  return { original: index, modified }
}
module.exports = { listChanges, readChanges }
