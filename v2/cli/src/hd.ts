#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { launch, UsageError } from './launch.ts'
import { paths, store } from './store.ts'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const help = `hd · Harness Desk 2 本地命令行

  hd list [--json]
  hd inspect ID [--json]
  hd run ID [--project DIR] [--json] [-- 工具参数…]
  hd tui ID [--project DIR] [-- 工具参数…]
  hd --help | --version

默认定位本机已安装的 HD 2。可在命令前指定 --payload DIR 或 --dev DIR（harness-desk 仓库）。
插件状态只读。启停、安装与锁定请在 HD 2 插件中心完成。
示例  hd run skill-stats --json -- rank
      hd tui git-branch-manager --project .`

function clean(value: string) {
  return stripVTControlCharacters(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
}
function parse(argv: string[]) {
  const options: { payload?: string; dev?: string; project?: string } = {}
  const args: string[] = []
  let command = '', id = '', json = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      if (!id || !['run', 'tui'].includes(command)) throw new UsageError('仅工具入口接受 -- 后的参数。')
      args.push(...argv.slice(i + 1))
      break
    }
    if (arg === '--json') { json = true; continue }
    if (arg === '--payload' || arg === '--dev' || arg === '--project') {
      const key = arg.slice(2) as keyof typeof options
      const value = argv[++i]
      if (!value?.trim() || value.startsWith('--') || options[key] !== undefined) {
        throw new UsageError(arg + ' 需要一个目录，且只能指定一次。')
      }
      options[key] = value
      continue
    }
    if (!command) command = arg
    else if (!id) id = arg
    else args.push(arg)
  }
  if (options.dev && options.payload) throw new UsageError('--dev 和 --payload 只能选择一个。')
  if (command === '-h' || !command) command = '--help'
  if (command === '-v') command = '--version'
  const tool = command === 'run' || command === 'tui'
  if (!['--help', '--version', 'list', 'inspect', 'run', 'tui'].includes(command) ||
    (!!id !== (tool || command === 'inspect')) || id.startsWith('-') ||
    (!tool && (args.length || options.project))) throw new UsageError('用法错误，请运行 hd --help。')
  return { command, id, json, args, ...options }
}

async function main(argv: string[]) {
  const input = parse(argv)
  const { command, id, json } = input
  if (command === '--help') return console.log(json ? JSON.stringify({ help }) : help)
  if (command === '--version') return console.log(json ? JSON.stringify({ version }) : 'hd ' + version)
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('HD 2 当前只支持 Windows x64。')
  const location = paths(input)
  if (command === 'run' || command === 'tui') {
    process.exitCode = await launch(location, { ...input, mode: command === 'run' ? 'cli' : 'tui' })
    return
  }
  const inventory = store(location)
  if (command === 'inspect') {
    const { plugin } = inventory.inspect(id)
    if (json) console.log(JSON.stringify(plugin))
    else {
      console.log(clean(plugin.name + '  ' + plugin.version + '  (' + plugin.id + ')'))
      console.log('状态  ' + (plugin.enabled ? '已启用' : '已停用') + '  ' + (plugin.locked ? '已锁定' : '未锁定'))
      console.log('来源  ' + (plugin.active ? '缓存 ' + plugin.active : 'HD 2 内置包'))
      console.log('协议  v' + plugin.protocol)
      console.log('权限  ' + clean(plugin.permissions.join(', ') || '未声明'))
      for (const [kind, entry] of Object.entries(plugin.entries)) {
        console.log(clean([kind.toUpperCase(), entry.runtime, entry.file, ...entry.args].join('  ')))
      }
    }
    return
  }
  const rows = inventory.list()
  if (json) console.log(JSON.stringify(rows))
  else {
    if (!rows.length) console.log('没有已安装的插件。')
    for (const row of rows) {
      const text = 'error' in row ? '不可用 · ' + row.error
        : [row.version, row.enabled ? '已启用' : '已停用', row.source === 'cache' ? '缓存' : '内置',
          Object.keys(row.entries).join('/')].join('  ')
      console.log(clean(row.id.padEnd(20) + text + (row.locked ? '  已锁定' : '')))
    }
  }
}

const argv = process.argv.slice(2)
main(argv).catch(error => {
  const code = error instanceof UsageError ? 2 : 1
  const message = error instanceof Error && !('code' in error) ? clean(error.message) : '访问插件或项目目录失败。'
  console.error(argv.includes('--json') ? JSON.stringify({ code, error: message }) : message)
  process.exitCode = code
})
