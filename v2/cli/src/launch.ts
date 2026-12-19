import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { store, type Mode, type Plugin, type Paths } from './store.ts'

const forwarded = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'OS',
  'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
  'PROGRAMW6432', 'PROGRAMDATA', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'USERNAME',
  'HOMEDRIVE', 'HOMEPATH', 'HOME', 'USER', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LANGUAGE',
  'LC_ALL', 'LC_CTYPE', 'TZ', 'TERM', 'COLORTERM', 'NO_COLOR', 'XDG_CONFIG_HOME',
  'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR',
  'GIT_TERMINAL_PROMPT', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'HMCK_DISABLE_STATS_INDEX'
]

function environment(data: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HMCK_V2_ROOT: data }
  for (const name of forwarded) {
    const value = process.env[name]
    if (value !== undefined) env[name] = value
  }
  return env
}

function verifyNative(file: string, root: string, env: NodeJS.ProcessEnv) {
  // An identity check inside a trusted official installation, not a sandbox
  // or a substitute for the host's package integrity checks.
  const result = spawnSync(file, ['--hd-manifest-v2'], {
    cwd: root, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024, env
  })
  try {
    if (result.status === 0 && isDeepStrictEqual(JSON.parse(result.stdout),
      JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8')))) return
  } catch { /* Never display arbitrary binary output. */ }
  throw Error('原生程序与已安装的插件清单不匹配。')
}

export class UsageError extends Error {}
export type Request = { id: string; mode: Mode; project?: string; args: string[]; json: boolean }

function prepare(plugin: Plugin, root: string, request: Request) {
  if (!plugin.enabled) throw Error('插件已停用，请在 HD 2 插件中心启用。')
  const { mode, project } = request
  const entry = plugin.entries[mode]
  if (!entry) throw Error('此插件没有 ' + mode.toUpperCase() + ' 入口。')
  if (mode === 'tui' && (request.json || request.args.includes('--json') ||
      !process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new UsageError('TUI 必须在交互终端中运行，不能使用 --json。')
  }
  const cwd = project === undefined ? process.cwd() : resolve(project)
  if (project !== undefined && (!project.trim() || !statSync(cwd, { throwIfNoEntry: false })?.isDirectory())) {
    throw new UsageError('项目目录不存在或不可用。')
  }
  const args = [...entry.args, ...request.args]
  const file = join(root, entry.file)
  if (entry.runtime === 'native') {
    if (mode === 'tui') {
      if (args.length) throw new UsageError('凭据工具的 TUI 不接受额外参数。')
      args.push('--hd-tui-v2')
    } else if (!args.length) {
      throw new UsageError('请指定工具命令，或使用 hd tui 打开交互界面。')
    }
  } else {
    if (project !== undefined) args.push('--project', cwd)
    args.unshift(file)
  }
  if (request.json && !args.includes('--json')) args.push('--json')
  return { file: entry.runtime === 'node' ? process.execPath : file, args, cwd, native: entry.runtime === 'native' }
}

export async function launch(paths: Paths, request: Request): Promise<number> {
  const { id } = request
  const initial = store(paths).inspect(id)
  const { file, args, cwd, native } = prepare(initial.plugin, initial.root, request)
  const env = environment(paths.data)
  if (native) verifyNative(file, initial.root, env)
  // The UI can change slots while resolving paths or probing a native binary.
  // Never proceed with a stale selection or silently fall back to the bundle.
  if (!isDeepStrictEqual(initial, store(paths).inspect(id))) throw Error('插件状态已变化，请重试。')
  return new Promise((resolveExit, reject) => {
    const child = spawn(file, args, { cwd, env, shell: false, windowsHide: true, stdio: 'inherit' })
    let interrupted = 0
    let timer: NodeJS.Timeout | undefined
    const interrupt = () => {
      interrupted = 130
      // Ctrl+C already reaches the foreground console group.
      timer = setTimeout(() => child.kill(), 1500)
      timer.unref()
    }
    const stop = () => { interrupted = 143; child.kill() }
    process.once('SIGINT', interrupt)
    process.once('SIGTERM', stop)
    child.once('error', () => reject(Error('无法启动插件进程。')))
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', stop)
      resolveExit(interrupted || (code ?? (signal === 'SIGINT' ? 130 : 1)))
    })
  })
}
