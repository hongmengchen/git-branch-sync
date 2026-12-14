import React, { useEffect, useState } from 'react'
import { ChevronDown, FolderOpen, MessagesSquare, RefreshCw, Search } from 'lucide-react'
import './harness-history.css'

const api = window.harnessHistory
const roleLabels = { user: '用户', assistant: '助手', activity: '活动' }
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

function workspaceKey(workspace) {
  if (!workspace) return 'unknown'
  const windows = /^([a-z]:[\\/]|\\\\)/i.test(workspace)
  const normalized = windows ? workspace.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').replaceAll('\\', '/').toLowerCase() : workspace
  return normalized.replace(/\/+$/, '') || '/'
}

function shortWorkspace(workspace) {
  return workspace.split(/[\\/]/).filter(Boolean).at(-1) || workspace || '未知工作目录'
}

function ipcMessage(error) {
  return error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
}

function Transcript({ session }) {
  const [request, setRequest] = useState({ cursor: null })
  const [next, setNext] = useState(null)
  const [messages, setMessages] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.read(session.provider, session.id, request.cursor).then(page => {
      if (!active) return
      setMessages(previous => request.cursor === null ? page.messages : [...previous, ...page.messages])
      setNext(page.cursor === request.cursor ? null : page.cursor)
    }).catch(failure => {
      if (active) setError(ipcMessage(failure))
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [session.provider, session.id, request])

  function load(cursor) {
    setBusy(true)
    setError('')
    setRequest({ cursor })
  }

  const hasContent = messages.some(message => message.blocks.some(block => block.text || block.label))
  return <section className="session-reader" aria-label="会话内容">
    <div className="session-reader-heading">
      <h2>{session.title}</h2>
      <p title={session.workspace}>{session.providerName} · {session.workspace || '未知工作目录'}</p>
    </div>
    <div className="session-reader-scroll" tabIndex={0} aria-label="会话消息" aria-busy={busy}>
      {messages.map((message, index) => {
        const blocks = message.blocks.filter(block => block.text || block.label)
        if (!blocks.length) return null
        return <article className={`session-message ${message.role}`} key={index}>
          {message.role !== 'activity' && <h3>{roleLabels[message.role]}</h3>}
          {blocks.map((block, blockIndex) => block.label
            ? <details key={blockIndex}><summary>{block.label}</summary>{block.text && <pre>{block.text}</pre>}</details>
            : <div className="session-text" key={blockIndex}>{block.text}</div>)}
        </article>
      })}
      {error && <div className="session-reader-notice"><p className="error" role="alert">{error}</p><button className="secondary" onClick={() => load(request.cursor)}>重试</button></div>}
      {busy && <p className="session-reader-notice" role="status">正在读取会话内容…</p>}
      {!busy && !error && next !== null && <div className="session-reader-notice"><button className="secondary" onClick={() => load(next)}>加载后续消息 <ChevronDown size={14}/></button></div>}
      {!busy && !error && next === null && !hasContent && <p className="session-reader-notice">这段会话暂无可显示的内容。</p>}
    </div>
  </section>
}

export function HarnessHistory() {
  const [catalog, setCatalog] = useState([])
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [provider, setProvider] = useState('')
  const [workspace, setWorkspace] = useState('')
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState('')

  useEffect(() => {
    let active = true
    api.list().then(result => { if (active) setCatalog(result) }).catch(failure => {
      if (active) setError(ipcMessage(failure))
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [revision])

  const sessions = catalog.filter(entry => !provider || entry.id === provider).flatMap(entry => entry.sessions.map(session => ({
    ...session, provider: entry.id, providerName: entry.name, key: `${entry.id}:${session.id}`, workspaceKey: workspaceKey(session.workspace)
  }))).sort((a, b) => b.updatedAt - a.updatedAt)
  const workspaces = new Map(sessions.map(session => [session.workspaceKey, session.workspace]))
  const workspaceOptions = [...workspaces].sort(([, a], [, b]) => shortWorkspace(a).localeCompare(shortWorkspace(b)))
  const workspaceFilter = workspaces.has(workspace) ? workspace : ''
  const query = search.trim().toLocaleLowerCase()
  const visible = sessions.filter(session => (!workspaceFilter || session.workspaceKey === workspaceFilter) &&
    (!query || [session.title, session.workspace].some(text => text.toLocaleLowerCase().includes(query))))
  const selected = visible.find(session => session.key === selectedKey)

  function refresh() {
    setBusy(true)
    setError('')
    setRevision(value => value + 1)
  }

  function selectProvider(id) {
    setProvider(id)
    setWorkspace('')
  }

  return <section className="harness-history" aria-label="本机会话">
    <div className="harness-overview">
      <div className="harness-heading"><h1>本机会话</h1><button className="secondary" onClick={refresh} disabled={busy}><RefreshCw size={14} className={busy ? 'spin' : ''}/>刷新</button></div>
      {catalog.length > 0 && <div className="harness-providers" role="group" aria-label="按 Harness 筛选">
        <button className="harness-provider" aria-pressed={!provider} onClick={() => selectProvider('')}><strong>全部</strong><small>{catalog.reduce((count, entry) => count + entry.sessions.length, 0)} 个会话</small></button>
        {catalog.map(entry => <button key={entry.id} className="harness-provider" aria-pressed={provider === entry.id} onClick={() => selectProvider(entry.id)}>
          <strong><span className={entry.status === 'ready' ? 'dot active' : 'dot'}/>{entry.name}{entry.version && <span className="harness-version">{entry.version}</span>}</strong>
          <small>{entry.message || `${entry.sessions.length} 个会话`}</small>
        </button>)}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="harness-browser">
      <section className="session-list" aria-label="会话列表">
        <div className="session-filters">
          <label className="session-field"><span>项目 / 工作区</span><span className="select-wrap"><FolderOpen size={14}/><select value={workspaceFilter} onChange={event => setWorkspace(event.target.value)}>
            <option value="">全部工作目录</option>
            {workspaceOptions.map(([key, directory]) => <option key={key} value={key}>{directory || '未知工作目录'}</option>)}
          </select><ChevronDown size={14}/></span></label>
          <label className="session-field session-search"><Search size={15}/><input type="search" aria-label="搜索会话" placeholder="搜索会话名称或目录" value={search} onChange={event => setSearch(event.target.value)}/></label>
        </div>
        <div className="session-list-scroll" aria-busy={busy}>
          {!visible.length && <p className="session-empty" role="status">{busy ? '正在检测 Harness 并读取会话…' : query ? '没有匹配的会话。' : '暂无会话。'}</p>}
          {visible.map(session => <button key={session.key} className="session-row" aria-current={selected?.key === session.key ? 'true' : undefined} onClick={() => setSelectedKey(session.key)}>
            <strong title={session.title}>{session.title}</strong>
            <span title={session.workspace}>{session.providerName} · {shortWorkspace(session.workspace)}{session.archived && ' · 已归档'}</span>
            {Number.isFinite(session.updatedAt) && <time dateTime={new Date(session.updatedAt).toISOString()}>{dateFormat.format(session.updatedAt)}</time>}
          </button>)}
        </div>
      </section>
      {selected ? <Transcript key={`${selected.key}:${revision}`} session={selected}/> : <div className="session-placeholder"><MessagesSquare size={24}/><p>选择一个会话以查看内容</p></div>}
    </div>
  </section>
}
