import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const builtin = ['git-branch-manager', 'harness-sessions', 'skill-stats']
const tokens = ['argo-token', 'kube-token', 'npm-token']
const official = [...builtin, ...tokens]
type ObjectMap = Record<string, unknown>
type Entry = { runtime: 'node' | 'native'; file: string; args: string[] }
type Slot = { disabled?: boolean; removed?: boolean; locked?: boolean; active?: string | null; previous?: string | null }
export type Paths = { payload: string; data: string; cache: string }
type Options = { payload?: string; dev?: string }
export type Mode = 'cli' | 'tui'
export type Plugin = {
  id: string; name: string; version: string; protocol: 2; builtin: boolean
  enabled: boolean; locked: boolean; active: string | null; source: 'payload' | 'cache'
  permissions: string[]; entries: Partial<Record<Mode, Entry>>
}

function object(input: unknown): input is ObjectMap {
  return !!input && typeof input === 'object' && !Array.isArray(input)
}
function strings(input: unknown): input is string[] {
  return Array.isArray(input) && input.every(x => typeof x === 'string' && !/[\x00-\x1f\x7f]/.test(x))
}
function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
function json(file: string, label: string, optional = false): unknown {
  try {
    const info = lstatSync(file)
    if (!info.isFile() || info.size > 2 ** 20) throw Error()
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (optional && missing(error)) return undefined
    throw Error(label + '缺失、损坏或不可读。')
  }
}

// Do not search the caller's working directory. A project may contain an
// unrelated or malicious payload. Development roots must be selected explicitly
// or be adjacent to the source checkout containing this executable.
export function paths(options: Options): Paths {
  const profile = process.env.USERPROFILE || homedir()
  const local = process.env.LOCALAPPDATA || join(profile, 'AppData', 'Local')
  const data = process.env.HMCK_V2_ROOT ?? join(profile, '.config', 'hmck', 'v2')
  const cache = process.env.HMCK_V2_CACHE ?? join(local, 'hmck', 'v2')
  if (![data, cache, local].every(isAbsolute)) throw Error('HD 2 配置和缓存根目录必须是绝对路径。')
  const generated = 'src-tauri/generated/resources'
  const manual = options.dev !== undefined ? join(options.dev, generated)
    : options.payload ?? process.env.HD_V2_PAYLOAD
  const candidates: string[] = []
  if (manual !== undefined) {
    if (!manual.trim()) throw Error('请指定有效的 payload 目录。')
    candidates.push(resolve(manual))
  } else {
    const packageRoot = resolve(import.meta.dirname, '..')
    const checkout = packageRoot.endsWith(join('v2', 'cli', 'dist'))
      ? resolve(packageRoot, '../../..') : packageRoot.endsWith(join('v2', 'cli')) ? resolve(packageRoot, '../..') : null
    if (checkout) candidates.push(join(checkout, generated))
    candidates.push(join(local, 'Harness Desk 2', 'payload'), join(local, 'Programs', 'Harness Desk 2', 'payload'))
  }
  for (const candidate of candidates) {
    try {
      if (!statSync(join(candidate, 'catalog.json')).isFile()) continue
      return { payload: realpathSync.native(candidate), cache, data }
    } catch (error) {
      if (!missing(error)) throw Error('无法读取 HD 2 安装目录。')
    }
  }
  throw Error('未找到 HD 2 的 catalog.json。请使用 --payload DIR 或 --dev DIR 指定已构建的目录。')
}

function index(data: string) {
  const input = json(join(data, 'harness-desk', 'plugins.json'), '插件状态', true)
  if (input === undefined || (object(input) && Object.keys(input).length === 0)) return {}
  if (!object(input) || !object(input.slots)) throw Error('插件状态格式无效。')
  return input.slots
}
function slotFor(slots: ObjectMap, id: string): Slot {
  if (!official.includes(id)) throw Error('不支持的插件 ID。')
  const slot = slots[id]
  if (slot === undefined) return {}
  if (!object(slot) ||
    ['disabled', 'locked', 'removed'].some(k => k in slot && typeof slot[k] !== 'boolean') ||
    ['active', 'previous'].some(k => slot[k] != null &&
      (typeof slot[k] !== 'string' || !/^[a-f0-9]{64}$/i.test(slot[k])))) {
    throw Error('插件状态或缓存摘要无效。')
  }
  return slot
}
function installed(id: string, slot: Slot) {
  return !slot.removed && (builtin.includes(id) || !!slot.active)
}

// Reject junctions and symlinks at every component below the selected root.
function checked(root: string, relative: string, directory = false) {
  let current = root
  const parts = relative.split('/')
  for (const [i, part] of parts.entries()) {
    if (!part || /[\\:\0]|[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)) {
      throw Error('插件路径无效。')
    }
    current = join(current, part)
    try {
      const info = lstatSync(current)
      const expectDirectory = directory || i !== parts.length - 1
      if (expectDirectory ? !info.isDirectory() : !info.isFile()) throw Error()
    } catch { throw Error('插件文件缺失或路径包含链接。') }
  }
  return current
}

function catalog(payload: string) {
  const rows = json(join(payload, 'catalog.json'), 'HD 2 目录')
  if (!Array.isArray(rows)) throw Error('HD 2 目录格式错误。')
  const result = new Map<string, ObjectMap>()
  for (const row of rows) {
    if (!object(row) || typeof row.id !== 'string' || result.has(row.id)) throw Error('HD 2 目录身份重复或无效。')
    result.set(row.id, row)
  }
  return result
}

const numeric = /^(0|[1-9]\d*)$/
function version(value: string) {
  const match = /^(\d+\.\d+\.\d+)(?:-([a-z0-9.-]+))?(?:\+([a-z0-9.-]+))?$/i.exec(value)
  if (!match || !match[1].split('.').every(n => numeric.test(n))) return false
  if (match[2]?.split('.').some(n => !n || /^0\d+$/.test(n))) return false
  return !match[3]?.split('.').some(n => !n)
}
function validate(root: string, id: string, slot: Slot, bundled?: ObjectMap): Plugin {
  const m = json(checked(root, 'plugin.json'), '插件清单')
  if (!object(m) || m.id !== id || m.protocol !== 2 || !strings(m.platforms) ||
    !m.platforms.includes('win32-x64') || !object(m.engines) || m.engines.harnessDesk !== '^2.0.0') {
    throw Error('插件身份、协议、平台或宿主版本不匹配。')
  }
  const permissions = m.permissions ?? []
  const methods = m.methods ?? []
  if (typeof m.name !== 'string' || !m.name.trim() || typeof m.version !== 'string' ||
    !version(m.version) || !strings(permissions) || !strings(methods) ||
    new Set(methods).size !== methods.length || methods.some(v => !v || v.startsWith('$')) || !object(m.entries)) {
    throw Error('插件清单格式无效。')
  }
  if (!slot.active && (!bundled || bundled.version !== m.version || bundled.protocol !== 2 ||
    bundled.platform !== 'win32-x64' || bundled.builtin !== true ||
    !isDeepStrictEqual(bundled.permissions, permissions))) {
    throw Error('内置清单与 HD 2 目录不一致。')
  }
  const native = tokens.includes(id)
  if (native && (m.entries.gui || m.entries.service || methods.length || !m.entries.cli || !m.entries.tui)) {
    throw Error('凭据工具不符合原生插件契约。')
  }
  if (m.entries.gui != null) {
    if (typeof m.entries.gui !== 'string' || !/^ui\/.+\.html$/.test(m.entries.gui)) throw Error('插件页面无效。')
    checked(root, m.entries.gui)
  }
  const entries: Plugin['entries'] = {}
  let hasEntry = m.entries.gui != null
  for (const kind of ['cli', 'tui', 'service'] as const) {
    const raw = m.entries[kind]
    if (raw == null) continue
    if (!object(raw) || typeof raw.file !== 'string' || !strings(raw.args ?? [])) throw Error('入口格式无效。')
    const args = (raw.args ?? []) as string[]
    const runtime = raw.runtime
    if (!((runtime === 'node' && raw.file.endsWith('.cjs')) ||
      (runtime === 'native' && raw.file.endsWith('.exe')))) throw Error('运行时与入口类型不匹配。')
    checked(root, raw.file)
    hasEntry = true
    if (kind === 'service') continue
    if (native && (runtime !== 'native' || raw.file !== id + '.exe' || args.length)) {
      throw Error('原生程序身份与插件不一致。')
    }
    if (!native && runtime !== 'node') throw Error('当前桌面工具只支持 Node 命令入口。')
    entries[kind] = { runtime, file: raw.file, args }
  }
  if (!hasEntry) throw Error('插件没有入口。')
  return {
    id, name: m.name, version: m.version, protocol: 2, builtin: !native,
    enabled: !slot.disabled, locked: !!slot.locked, active: slot.active ?? null,
    source: slot.active ? 'cache' : 'payload', permissions, entries
  }
}

export function store(paths: Paths) {
  const slots = index(paths.data)
  const rows = catalog(paths.payload)
  function inspect(id: string) {
    const slot = slotFor(slots, id)
    if (!installed(id, slot)) throw Error('插件未安装或已经移除。')
    const root = slot.active ? checked(paths.cache, 'plugins/' + id + '/' + slot.active, true)
      : checked(paths.payload, 'plugins/' + id, true)
    const plugin = validate(root, id, slot, rows.get(id))
    return { plugin, root }
  }
  function list() {
    type Row = Plugin | { id: string; enabled: false; locked: boolean; error: string }
    return official.flatMap<Row>(id => {
      try {
        if (!installed(id, slotFor(slots, id))) return []
        return [inspect(id).plugin]
      } catch (e) {
        return [{ id, enabled: false, locked: object(slots[id]) && slots[id].locked === true,
          error: (e as Error).message }]
      }
    })
  }
  return { list, inspect }
}
