import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Plus, SquareTerminal, X } from 'lucide-react'
import { errorText, invoke, subscribe, type Launch, type Plugin, type PtyEvent } from './host'
import { Dialog, Notice } from './shared'
import { TerminalOutput } from './terminalOutput'
import type { Usage } from './usage'
import type { Tab } from './TerminalPane'
import './terminal.css'

const Pane = lazy(() => import('./TerminalPane'))
const programs = new Map([
  ['powershell.exe', 'PowerShell'], ['codex', 'Codex'], ['claude', 'Claude Code'],
  ['agy', 'Antigravity'], ['lazygit', 'LazyGit']
])
export type Request = Launch & { name: string; reuse?: boolean; plugin?: boolean }
type Props = {
  active: boolean; cwd: string; tools: Plugin[]; request?: Request
  count: (n: number) => void
  usage: Usage
}

export function Console({ active, cwd, tools, request, count, usage }: Props) {
  const [tabs, render] = useState<Tab[]>([])
  const [selected, select] = useState('')
  const [closing, prompt] = useState<Tab>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const open = useRef<(launch: Request) => void>(undefined)
  const available = useRef(tools)
  available.current = tools
  const sessions = useRef(new Map<string, Tab>())
  const strip = useRef<HTMLDivElement>(null)
  const current = tabs.find(t => t.id === selected)

  useEffect(() => {
    const map = sessions.current
    const early = new Map<string, TerminalOutput>()
    let opening = false
    let live = true
    function receive(event: PtyEvent) {
      const tab = map.get(event.id)
      if (!tab) {
        if (opening) {
          const output = early.get(event.id) ?? new TerminalOutput()
          output.receive(event)
          early.set(event.id, output)
        }
        return
      }
      tab.output.receive(event)
      if (event.exit) { tab.release?.(); render([...map.values()]) }
    }
    const subscription = subscribe('hd-pty', receive, fail)
    open.current = async ({ program, args, cwd, name, reuse, plugin }) => {
      if (reuse) {
        const existing = [...map.values()].find(tab =>
          tab.program === program && tab.cwd === cwd && !tab.done && !tab.closing
          && tab.args.length === args.length && tab.args.every((value, index) => args[index] === value))
        if (existing) {
          fail('')
          select(existing.id)
          return
        }
      }
      if (!cwd) { fail('请先选择项目目录。'); return }
      if (opening) { fail('正在启动终端，请稍后重试。'); return }
      if (plugin && !available.current.some(t => t.id === program && t.enabled)) {
        fail('插件未启用，无法启动终端。')
        return
      }
      let release: (() => void) | undefined
      opening = true
      wait(true)
      fail('')
      try {
        if (plugin) release = usage.reserve(program)
        await subscription.ready
        if (!live) return
        const id = await invoke('pty_open', { program, args, cwd, cols: 80, rows: 24 })
        if (!id) throw Error('终端未返回有效的会话编号')
        if (!live) { await invoke('pty_close', { id }); return }
        const output = early.get(id) ?? new TerminalOutput()
        const tab: Tab = { id, name, program, args, cwd, output, plugin, release, get done() { return output.done } }
        map.set(id, tab)
        if (!tab.done) release = undefined // the live tab now owns this reservation
        render([...map.values()])
        select(id)
      } catch (e) { if (live) fail(name + ' 无法启动。' + errorText(e)) }
      finally { release?.(); early.clear(); opening = false; if (live) wait(false) }
    }
    return () => {
      live = false
      subscription.stop()
      for (const tab of map.values()) {
        tab.release?.()
        if (!tab.done && !tab.closing) void invoke('pty_close', { id: tab.id }).catch(() => {})
      }
      map.clear()
    }
  }, [usage])

  useEffect(() => { if (request) open.current?.(request) }, [request])
  useEffect(() => count(tabs.filter(t => !t.done).length), [tabs, count])
  useEffect(() => {
    if (active) strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected, active])

  async function close(tab: Tab) {
    if (tab.closing) return
    prompt(undefined)
    tab.closing = true
    const map = sessions.current
    try {
      if (!tab.done) await invoke('pty_close', { id: tab.id })
    } catch (reason) {
      if (!tab.done) { tab.closing = false; fail(errorText(reason)); return }
    }
    const index = [...map.keys()].indexOf(tab.id)
    tab.release?.()
    map.delete(tab.id)
    const rest = [...map.values()]
    render(rest)
    select(value => value === tab.id ? rest[Math.min(index, rest.length - 1)]?.id ?? '' : value)
  }
  const ask = (tab: Tab) => tab.done ? void close(tab) : prompt(tab)
  const cycle = (delta: number) => select(tabs[(tabs.indexOf(current!) + delta + tabs.length) % tabs.length].id)

  return <div className="console" hidden={!active}>
    <div className="launch row">
      <Plus size={15} aria-label="新建终端"/>
      {[...programs].map(([program, name]) => <button key={program} aria-label={'新建终端 ' + name} disabled={pending || !cwd}
        onClick={() => open.current?.({ program, args: [], cwd, name })}>{name}</button>)}
      {!!tools.length && <select aria-label="新建插件终端" disabled={pending || !cwd} value=""
        onChange={event => {
          const tool = tools.find(p => p.id === event.target.value)
          if (tool) open.current?.({ program: tool.id, args: [], cwd, name: tool.name, plugin: true })
        }}>
        <option value="" disabled>插件终端</option>
        {tools.map(tool => <option key={tool.id} value={tool.id}>{tool.name}</option>)}
      </select>}
    </div>
    <Notice error={error} dismiss={() => fail('')}/>
    {tabs.length > 0 && <div className="terminal-strip row" ref={strip}>
      {tabs.map(tab => <div key={tab.id} className="row" data-active={selected === tab.id}>
        <button aria-pressed={selected === tab.id} onClick={() => select(tab.id)} title={tab.cwd}>
          <SquareTerminal/>{tab.name}{tab.done && ' · 已退出'}
        </button>
        <button className="icon" aria-label={'关闭 ' + tab.name} onClick={() => ask(tab)}><X/></button>
      </div>)}
    </div>}
    <div className="terminal-body">
      {!tabs.length && <div className="empty">
        <SquareTerminal size={34}/>
        <h2>{pending ? '正在启动…' : '选择上方程序，新建终端'}</h2>
        <p>切换工具时终端保持运行。更换项目目录只影响新终端。</p>
        <small>按住 Ctrl + Shift，使用 C / V 复制粘贴，PageUp / PageDown 切换，W 关闭</small>
      </div>}
      <Suspense fallback={<div className="empty">正在载入终端…</div>}>
        {tabs.map(tab => <Pane key={tab.id} tab={tab} fail={fail} cycle={cycle}
          active={active && tab.id === selected} close={() => ask(tab)}/>)}
      </Suspense>
    </div>
    {current && <div className="term-path row"><span className="truncate" title={current.cwd}>{current.cwd}</span>
      {current.done && (!current.plugin || tools.some(t => t.id === current.program)) && <button onClick={() => open.current?.(current)} disabled={pending}>重新运行</button>}</div>}
    {closing && <Dialog title={'关闭 ' + closing.name + '？'} close={() => prompt(undefined)}>
      <p>关闭会结束此终端内的进程，未保存的内容可能丢失。</p>
      <footer><button onClick={() => prompt(undefined)}>取消</button>
        <button className="danger" onClick={() => close(closing)}>关闭终端</button></footer>
    </Dialog>}
  </div>
}
