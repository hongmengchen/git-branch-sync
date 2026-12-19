import './app.css'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpCircle, Bell, Blocks, Check, ChevronRight, FolderOpen, RefreshCw, Settings2, SquareTerminal, X } from 'lucide-react'
import { Mark, logo } from './brand'
import { Console, type Request } from './Console'
import { Linked } from './Linked'
import { Usage } from './usage'
import { resumeRequest } from './resume'
import { PluginFrame } from './PluginFrame'
import { Plugins, indexPlugins } from './Plugins'
import { Preferences } from './Preferences'
import { Dialog, Notice, type Run } from './shared'
import { errorText, invoke, subscribe, type Alert, type Entry, type Focus, type Plugin, type State } from './host'

type Page = 'terminal' | 'plugins' | 'settings' | `tool:${string}`
type Message = Alert & { key: number; time: string; unread: boolean }
const toolPage = (id: string): Page => `tool:${id}`
const clock = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
const label = (p: Plugin) => p.contributes?.label || p.name
const defaults: State['settings'] = { theme: 'system', pet: false, autostart: false }
const mutations = new Set(['toggle', 'lock', 'install', 'plugin-update', 'uninstall', 'rollback', 'import'])
const frameKey = (p: Plugin) => JSON.stringify([p.id, p.version, p.gui])
const visible = () => !document.hidden
function watchVisibility(change: () => void) {
  document.addEventListener('visibilitychange', change)
  return () => document.removeEventListener('visibilitychange', change)
}

function useDirectory(enabled: boolean) {
  const [entries, set] = useState<Entry[]>([])
  const [error, fail] = useState('')
  const [checked, stamp] = useState('')
  const [checking, wait] = useState(false)
  const inflight = useRef(false)
  const refresh = useCallback(async () => {
    if (inflight.current) return
    inflight.current = true
    wait(true)
    try {
      const list = await invoke('hd_catalog')
      if (!Array.isArray(list)) throw Error('插件目录暂不可用。')
      set(list)
      fail('')
      stamp(clock())
    } catch (reason) { fail('目录刷新失败。' + errorText(reason)) }
    finally { wait(false); inflight.current = false }
  }, [])
  useEffect(() => {
    if (!enabled) return
    void refresh()
    const timer = setInterval(refresh, 4 * 60 * 60 * 1000)
    return () => clearInterval(timer)
  }, [enabled, refresh])
  return { catalog: entries, catalogError: error, checked, checking, refresh }
}

export function App() {
  const [state, set] = useState<State>()
  const [error, fail] = useState('')
  const [busy, wait] = useState('')
  const working = useRef(false)
  const [page, visit] = useState<Page>()
  const [visited, keep] = useState<Set<string>>(new Set())
  const [project, choose] = useState('')
  const [usage] = useState(() => new Usage())
  const [terminal, request] = useState<Request>()
  const [running, count] = useState(0)
  const [notes, notify] = useState<Message[]>([])
  const [inbox, show] = useState(false)
  const [focus, jump] = useState<Focus>()
  const [incoming, receive] = useState<Focus>()
  const [initial, manage] = useState('')
  const [update, setUpdate] = useState('')
  const [revision, reload] = useState<Record<string, number>>({})
  const directory = useDirectory(!!state)
  const foreground = useSyncExternalStore(watchVisibility, visible)
  const tools = state?.plugins ?? []
  const enabled = tools.filter(p => p.enabled)
  const first = enabled.find(p => p.gui)
  const active = page ?? (first ? toolPage(first.id) : 'plugins')
  const current = enabled.find(p => toolPage(p.id) === active)
  const index = useMemo(() => indexPlugins(tools, directory.catalog), [tools, directory.catalog])
  const changes = index.updates
  const unread = notes.filter(n => n.unread).length
  const cwd = project || state?.home || ''

  async function load() {
    const data = await invoke('hd_state')
    if (!data) throw Error('无法读取本地设置。')
    const plugins = Array.isArray(data.plugins) ? data.plugins : []
    set({ home: data.home || '', plugins, settings: { ...defaults, ...data.settings } })
    // Retain unchanged pages. A replaced GUI should only start on its next visit.
    const available = new Set(plugins.filter(p => p.enabled && p.gui).map(frameKey))
    keep(previous => new Set([...previous].filter(key => available.has(key))))
    visit(previous => previous?.startsWith('tool:') &&
      !plugins.some(p => p.enabled && p.gui && toolPage(p.id) === previous) ? 'plugins' : previous)
  }
  const run: Run = async (key, task, pluginId) => {
    if (working.current) return false
    working.current = true
    wait(key)
    fail('')
    try {
      const execute = async () => {
        await task()
        if (mutations.has(key)) await load()
      }
      if (pluginId) await usage.change(pluginId, execute)
      else await execute()
      return true
    } catch (reason) { fail(errorText(reason)); return false }
    finally { working.current = false; wait('') }
  }

  useEffect(() => {
    let serial = 0
    const alerts = subscribe('hd-alert', note => {
      const item = { ...note, time: clock(), key: ++serial, unread: true }
      notify(list => [item, ...list].slice(0, 100))
    }, fail)
    const focus = subscribe('hd-focus', message => receive({ ...message }), fail)
    const resume = subscribe('hd-resume', message => {
      const launch = resumeRequest(message)
      if (!launch) { fail('无法继续会话，请检查客户端、会话参数和项目目录。'); return }
      show(false)
      fail('')
      request({ ...launch, reuse: true })
      visit('terminal')
    }, fail)
    void run('load', load)
    return () => { alerts.stop(); focus.stop(); resume.stop() }
  }, [])
  useEffect(() => {
    document.documentElement.style.colorScheme =
      state?.settings.theme === 'system' ? 'light dark' : state?.settings.theme || 'light dark'
  }, [state?.settings.theme])
  useEffect(() => {
    if (current?.gui && !visited.has(frameKey(current))) keep(previous => new Set(previous).add(frameKey(current)))
  }, [current, visited])

  function center(target = '') {
    manage(target)
    visit('plugins')
  }
  function launch(tool: Plugin, reuse = false) {
    request({ program: tool.id, args: [], cwd, name: tool.name, plugin: true, reuse })
    visit('terminal')
  }
  function open(tool: Plugin) {
    if (tool.gui) visit(toolPage(tool.id))
    else launch(tool, true)
  }
  function route(message: Focus) {
    show(false)
    if (!message.id) return
    const tool = tools.find(p => p.id === message.id)
    if (!tool?.enabled) {
      center(tool?.id)
      fail(tool ? tool.name + ' 已停用，可在插件中心启用。' : '对应插件尚未安装。')
      return
    }
    // Focus messages may carry arbitrary plugin data. Never interpret it as
    // a program, shell command or argument vector.
    if (tool.gui) jump({ id: tool.id, data: message.data })
    open(tool)
  }
  useEffect(() => {
    if (incoming && state) { receive(undefined); route(incoming) }
  }, [incoming, state])

  function folder() {
    void run('folder', async () => {
      const path = await invoke('hd_select_folder')
      if (path) choose(path)
    })
  }
  if (!state) return <div className="empty boot">
    <img width={40} src={logo} alt="Harness Desk"/>
    {error ? <><Notice error={error}/><button onClick={() => run('load', load)}><RefreshCw/>重新连接</button></>
      : <p role="status">正在加载工作区…</p>}
  </div>

  const actions = { run, busy, error }
  const nav = (key: Page, title: string, icon: React.ReactNode, click: () => void, dot = false, name = title) =>
    <button key={key} title={name} aria-pressed={active === key} onClick={click}>
      {icon}<span className="truncate">{title}</span>{dot && <i/>}
    </button>
  return <div className="desk">
    <nav aria-label="工作区">
      <img className="logo" width={32} src={logo} alt="Harness Desk"/>
      <div className="tools">
        {enabled.map(p => nav(toolPage(p.id), label(p), <Mark id={p.id}/>, () => open(p),
          notes.some(note => note.id === p.id && note.unread), p.name))}
        {nav('terminal', '终端', <SquareTerminal/>, () => visit('terminal'), !!running)}
      </div>
      {nav('plugins', '插件', <Blocks/>, () => center(), !!changes.length)}
      {nav('settings', '设置', <Settings2/>, () => visit('settings'))}
    </nav>
    <main>
      <header className="bar row">
        <strong className="truncate">{current?.name ?? (active === 'terminal' ? '终端' : 'Harness Desk')}</strong>
        {(current || active === 'terminal') && <>
          <button className="plain folder" title={project || '选择项目目录'} onClick={folder} disabled={!!busy}>
            <FolderOpen/><span className="truncate">{project || (active === 'terminal' && state.home) || '选择项目'}</span>
          </button>
          {project && <button className="icon" aria-label="清除项目筛选" onClick={() => choose('')}><X/></button>}
        </>}
        <div className="grow"/>
        {current && <>
          <button className="plain" onClick={() => launch(current)}><SquareTerminal/>在终端打开</button>
          <button className="icon" title="重新载入插件" onClick={() => reload(previous => ({
            ...previous, [current.id]: (previous[current.id] || 0) + 1
          }))}><RefreshCw/></button>
        </>}
        <button className="icon bell" aria-label={'消息中心，' + unread + ' 条未读'} onClick={() => show(true)}>
          <Bell/>{!!unread && <i/>}
        </button>
      </header>
      <Notice error={error} dismiss={() => fail('')}/>
      <div className="workspace">
        {enabled.filter(p => p.gui && (visited.has(frameKey(p)) || p.id === current?.id)).map(p =>
          <PluginFrame key={frameKey(p) + ':' + (revision[p.id] || 0)} plugin={p}
            active={p.id === current?.id} foreground={foreground} project={project} theme={state.settings.theme} focus={focus}/>)}
        <Console usage={usage} active={active === 'terminal'} request={terminal} cwd={cwd} tools={enabled} count={count}/>
        {active === 'plugins' && <Plugins usage={usage} key={initial} {...actions} {...directory} index={index} initial={initial} plugins={tools} open={open}/>}
        {active === 'settings' && <Preferences {...actions} settings={state.settings} update={update} setUpdate={setUpdate}
          changed={settings => set(previous => previous && { ...previous, settings })}/>}
      </div>
    </main>
    <footer className="status row">
      <Linked/>
      <button onClick={() => center()}><Check/>{enabled.length} 个插件已启用</button>
      {!!running && <button onClick={() => visit('terminal')}><SquareTerminal/>{running} 个终端运行中</button>}
      <div className="grow"/>
      {directory.checking ? <span role="status">正在检查插件更新…</span>
        : changes.length > 0 && <button className="accent" onClick={() => center('updates')}>
          <ArrowUpCircle/>{changes.length} 个插件可更新</button>}
      {busy === 'update' ? <button onClick={() => visit('settings')}>正在检查应用更新…</button>
        : update && active !== 'settings' && <button className="update-result" title={update}
          onClick={() => visit('settings')}><span className="truncate">{update}</span></button>}
      {!!unread && <button onClick={() => show(true)}><Bell/>{unread} 条未读</button>}
    </footer>
    {inbox && <Dialog title="消息中心" close={() => show(false)}>
      <div className="sheet-body">
        {!notes.length && <div className="empty compact"><Bell/>暂无消息</div>}
        {notes.map(note => <button key={note.key} className="message row" onClick={() => {
          notify(all => all.map(item => item.key === note.key ? { ...item, unread: false } : item))
          route(note)
        }}>
          <Mark id={note.id}/>
          <div className="grow"><strong>{note.title || note.id}</strong><p>{note.message}</p></div>
          <small>{note.time}</small>{note.unread && <i/>}<ChevronRight/>
        </button>)}
      </div>
      <footer><button disabled={!unread} onClick={() => notify(all => all.map(item => ({ ...item, unread: false })))}>
        全部已读</button><button onClick={() => show(false)}>关闭</button></footer>
    </Dialog>}
  </div>
}
