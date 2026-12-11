const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const exec = promisify(execFile)
async function git(repo, args) {
  return (await exec('git', ['-C', repo, ...args], { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })).stdout
}
async function merged(repo, base, oid) {
  try { await git(repo, ['merge-base', '--is-ancestor', oid, base]); return true } catch (e) { if (e.code === 1) return false; throw e }
}
async function scanCleanup(repo, protectedBranch) {
  const remotes = (await git(repo, ['remote'])).trim().split(/\r?\n/).filter(Boolean)
  if (!remotes.includes('origin')) throw new Error('需要 origin 远程仓库才能识别默认分支。')
  const states = []
  for (const remote of remotes) {
    const urls = (await git(repo, ['remote', 'get-url', '--all', remote])).trim().split(/\r?\n/)
    const pushUrls = (await git(repo, ['remote', 'get-url', '--push', '--all', remote])).trim().split(/\r?\n/)
    if (urls.length !== 1 || pushUrls.length !== 1 || urls[0] !== pushUrls[0]) throw new Error(`远程 ${remote} 的读取和推送地址不同，无法安全检查。`)
    const lines = (await git(repo, ['ls-remote', '--symref', remote, 'HEAD', 'refs/heads/*'])).trim().split(/\r?\n/)
    const head = lines.find(line => /^ref: refs\/heads\/.+\tHEAD$/.test(line))
    if (!head) throw new Error(`无法确认远程 ${remote} 的默认分支。`)
    const defaultBranch = head.slice('ref: refs/heads/'.length, -'\tHEAD'.length)
    const refs = lines.map(line => line.match(/^([0-9a-f]{40,64})\trefs\/heads\/(.+)$/)).filter(Boolean).map(m => ({ oid: m[1], name: m[2] }))
    states.push({ remote, defaultBranch, refs })
  }
  const origin = states.find(state => state.remote === 'origin')
  const base = origin.refs.find(ref => ref.name === origin.defaultBranch)
  if (!base) throw new Error('无法读取 origin 默认分支。')
  try { await git(repo, ['cat-file', '-e', `${base.oid}^{commit}`]) } catch { throw new Error('默认分支的最新提交尚未获取，请先同步或运行 git fetch。') }
  const protectedNames = new Set([protectedBranch, ...states.map(s => s.defaultBranch)])
  const raw = await git(repo, ['worktree', 'list', '--porcelain', '-z'])
  const worktrees = raw.split('\0\0').filter(Boolean).map(block => Object.fromEntries(block.split('\0').filter(Boolean).map(line => { const i = line.indexOf(' '); return i < 0 ? [line, true] : [line.slice(0, i), line.slice(i + 1)] })))
  const local = (await git(repo, ['for-each-ref', '--format=%(refname)%00%(objectname)', 'refs/heads/'])).trim().split(/\r?\n/).filter(Boolean)
  const candidates = []
  const blockedNames = new Set()
  for (const line of local) {
    const [ref, oid] = line.split('\0'), name = ref.slice('refs/heads/'.length)
    if (protectedNames.has(name)) continue
    const wt = worktrees.find(w => w.branch === ref)
    if (wt && (wt === worktrees[0] || wt.locked || wt.prunable)) { blockedNames.add(name); continue }
    if (wt && (await git(wt.worktree, ['status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=none'])).trim()) { blockedNames.add(name); continue }
    if (await merged(repo, base.oid, oid)) candidates.push({ id: `local:${name}`, type: 'local', name, oid, worktree: wt?.worktree || '', base: base.oid })
    else blockedNames.add(name)
  }
  for (const state of states) for (const ref of state.refs) {
    if (protectedNames.has(ref.name) || blockedNames.has(ref.name)) continue
    try {
      if (await merged(repo, base.oid, ref.oid)) candidates.push({ id: `remote:${state.remote}:${ref.name}`, type: 'remote', remote: state.remote, name: ref.name, oid: ref.oid, worktree: '', base: base.oid })
    } catch { /* Remote commit is not available locally; fetch it before reconsidering. */ }
  }
  return { base: `origin/${origin.defaultBranch}`, candidates }
}
async function removeCandidate(repo, protectedBranch, candidate) {
  const current = (await scanCleanup(repo, protectedBranch)).candidates.find(item => item.id === candidate.id)
  if (!current || current.oid !== candidate.oid || current.base !== candidate.base || current.worktree !== candidate.worktree) throw new Error('分支、基准或工作区状态已变化，请重新审查。')
  if (current.type === 'remote') {
    const ref = `refs/heads/${current.name}`
    await git(repo, ['push', `--force-with-lease=${ref}:${current.oid}`, '--', current.remote, `:${ref}`])
  } else {
    if (current.worktree) await git(repo, ['worktree', 'remove', '--', current.worktree])
    try { await git(repo, ['branch', '-d', '--', current.name]) }
    catch (error) {
      if (current.worktree) throw new Error(`worktree 已删除，但分支删除失败：${(error.stderr || error.message).trim()}`)
      throw error
    }
  }
}
module.exports = { scanCleanup, removeCandidate }
