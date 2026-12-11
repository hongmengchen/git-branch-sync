const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const exec = promisify(execFile)
async function git(repo, args) {
  return (await exec('git', ['-C', repo, ...args], { windowsHide: true, timeout: 30000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })).stdout
}
async function listBranches(repo, baseName) {
  const output = await git(repo, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(symref)%00%(HEAD)', 'refs/heads/', 'refs/remotes/'])
  const rows = output.split(/\r?\n/).filter(Boolean).map(line => {
    const [ref, oid, symref, head] = line.split('\0')
    const local = ref.startsWith('refs/heads/')
    return { ref, oid, symref, name: ref.slice(local ? 11 : 13), type: local ? 'local' : 'remote', current: head === '*' }
  }).filter(row => !row.symref)
  const base = rows.find(row => row.ref === 'refs/heads/' + baseName)
  let index = 0
  async function worker() {
    while (index < rows.length) {
      const row = rows[index++]
      row.baseline = row === base
      if (!base) { row.error = '基准分支不存在'; continue }
      try {
        const result = (await git(repo, ['rev-list', '--left-right', '--count', `${base.oid}...${row.oid}`])).trim().split(/\s+/).map(Number)
        if (result.length !== 2 || result.some(n => !Number.isSafeInteger(n) || n < 0)) throw new Error('invalid count')
        row.behind = result[0]; row.ahead = result[1]
      } catch { row.error = '无法比较提交' }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker))
  return { base: baseName, baseExists: !!base, branches: rows.map(({ oid, symref, ...row }) => row) }
}
module.exports = { listBranches }
