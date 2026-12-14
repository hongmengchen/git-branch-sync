const { spawn } = require('node:child_process')
const { access } = require('node:fs/promises')
const { X_OK } = require('node:fs').constants
const { homedir } = require('node:os')
const path = require('node:path')

const windows = process.platform === 'win32'

function spawnHarness(file, action, stdio) {
  const options = { cwd: homedir(), windowsHide: true, stdio }
  const args = action === 'version' ? ['--version'] : ['app-server']
  if (windows && /\.(cmd|bat)$/i.test(file)) {
    // Only fixed commands reach cmd.exe. The discovered path is passed separately.
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/v:off', '/c', `""%HARNESS_DESK_CLI%" ${args[0]}"`], {
      ...options,
      windowsVerbatimArguments: true,
      env: { ...process.env, HARNESS_DESK_CLI: file }
    })
  }
  return spawn(file, args, options)
}

function readVersion(file) {
  return new Promise((resolve, reject) => {
    const child = spawnHarness(file, 'version', ['ignore', 'pipe', 'ignore'])
    let output = ''
    const timeout = setTimeout(() => {
      child.kill()
      reject(new Error('版本检测超时。'))
    }, 8000)
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (output.length < 4096) output += chunk
    })
    child.once('error', error => { clearTimeout(timeout); reject(error) })
    child.once('close', code => {
      clearTimeout(timeout)
      const version = output.match(/\bv?(\d+\.\d+\.\d+(?:-[\w.]+)?(?:\+[\w.]+)?)\b/)?.[1]
      if (code === 0 && version) resolve(version)
      else reject(new Error('无法识别 CLI 版本。'))
    })
  })
}

async function findHarness(command) {
  const { APPDATA, LOCALAPPDATA } = process.env
  const searchPath = Object.entries(process.env).find(([key]) => key.toLowerCase() === 'path')?.[1] || ''
  const defaults = windows ? [
    path.join(homedir(), '.local', 'bin'),
    APPDATA && path.join(APPDATA, 'npm'),
    LOCALAPPDATA && path.join(LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')
  ] : [path.join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
  const folders = new Set([...searchPath.split(path.delimiter).map(folder => folder.replace(/^"|"$/g, '')), ...defaults])
  const filenames = windows ? [`${command}.exe`, `${command}.cmd`, `${command}.bat`] : [command]
  let found = false
  for (const folder of folders) {
    if (!folder || !path.isAbsolute(folder)) continue
    for (const filename of filenames) {
      const file = path.join(folder, filename)
      if (windows && /["\r\n]/.test(file)) continue
      try { await access(file, X_OK) } catch { continue }
      found = true
      try { return { file, version: await readVersion(file) } } catch {}
    }
  }
  return { error: found ? '已找到 CLI，但无法读取版本。' : '未检测到 CLI。' }
}

module.exports = { findHarness, spawnHarness }
