import type { LinkedTask, Selection } from './linkedTask'

export interface Plugin {
  id: string
  name: string
  version: string
  enabled: boolean
  gui?: string | null
  error?: string
  contributes?: { label?: string; split?: number; background?: boolean }
  permissions?: string[]
  locked: boolean
  builtin: boolean
}
export interface Settings {
  theme: 'system' | 'light' | 'dark'
  pet: boolean
  autostart: boolean
}
export interface State {
  plugins: Plugin[]
  settings: Settings
  home: string
}
export interface Entry {
  id: string
  name: string
  version: string
  notes?: string
  permissions?: string[]
}
export interface Focus { id: string; data?: unknown }
export interface Alert extends Focus { title: string; message: string }
export interface PtyEvent { id: string; bytes?: number[]; exit?: boolean }
export interface ImportSource { id: string; name: string; count: number; unit?:string; paths?:string[] }
export interface Check { status: string; message: string }
export interface Launch { program: string; args: string[]; cwd: string }
type Id = { id: string }
type Size = { cols: number; rows: number }
export interface LegacyApp { id:string; name:string; version:string; path:string }
type Commands = {
  legacy_apps: [{id:string|null; remove?:boolean}, LegacyApp[] | string]
  hd_state: [undefined, State]
  hd_linked: [{ action: 'state'; data: null } | { action: 'execute'; data: Selection }, LinkedTask | null]
  hd_toggle: [Id & { enabled: boolean }, unknown]
  hd_lock: [Id & { locked: boolean }, unknown]
  hd_settings: [{ settings: Settings }, unknown]
  hd_select_folder: [undefined, string | null]
  hd_check: [Id, Check]
  hd_update: [undefined, string]
  hd_catalog: [undefined, Entry[]]
  hd_install: [Id & { version: string }, unknown]
  hd_uninstall: [Id, unknown]
  hd_rollback: [Id, unknown]
  hd_call: [Id & { method: string; args: unknown[] }, unknown]
  hd_route: [Id & { kind: string; data: unknown }, unknown]
  hd_focus: [Focus, unknown]
  hd_import_preview: [undefined, ImportSource[]]
  hd_import: [{ ids: string[] }, string]
  pty_open: [Launch & Size, string]
  pty_write: [Id & { bytes: number[] }, unknown]
  pty_resize: [Id & Size, unknown]
  pty_close: [Id, unknown]
}
type Events = {
  'hd-plugin': Id & { event: string; value: unknown }
  'hd-alert': Alert
  'hd-focus': Focus
  'hd-resume': unknown
  'hd-pty': PtyEvent
}
type Stop = () => void
declare global {
  interface Window {
    __TAURI__?: {
      core: {
        invoke<T>(command: string, args?: unknown): Promise<T>
        convertFileSrc(path: string): string
      }
      event: { listen<T>(name: string, callback: (event: { payload: T }) => void): Promise<Stop> }
    }
  }
}

function host() {
  if (!window.__TAURI__) throw Error('无法连接本地服务。请通过 Harness Desk 打开此页面。')
  return window.__TAURI__
}

export async function invoke<K extends keyof Commands>(command: K,
  ...args: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
): Promise<Commands[K][1]> {
  return host().core.invoke(command, args[0])
}

export function asset(path: string) {
  const url = new URL(host().core.convertFileSrc(path))
  if (!['https://asset.localhost', 'http://asset.localhost'].includes(url.origin)
      || url.origin === window.location.origin || url.username || url.password) {
    throw Error('插件地址不属于受信的本地资源域。')
  }
  // Tauri can percent-encode the whole Windows path as one URL segment.
  // Restore separators only. Decoding names here would reinterpret literal
  // %, # or ? and could make neighboring resources resolve outside ui/.
  url.pathname = url.pathname.replace(/%(?:5c|2f)/gi, '/')
  return url
}

export function errorText(reason: unknown) {
  if (reason instanceof Error) return reason.message
  return typeof reason === 'string' && reason ? reason : '操作未完成，请稍后重试。'
}

// listen resolves asynchronously. Unmount can win the race against registration.
export function subscribe<K extends keyof Events>(name: K, receive: (payload: Events[K]) => void,
  fail: (message: string) => void) {
  let closed = false
  const ready = (async () => host().event.listen<Events[K]>(name, e => {
    if (!closed) receive(e.payload)
  }))()
  ready.catch(error => { if (!closed) fail(errorText(error)) })
  return {
    ready,
    stop() {
      closed = true
      void ready.then(remove => remove()).catch(() => {})
    }
  }
}
