import React, { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Folder, FolderOpen, GitBranch, MessagesSquare, RefreshCw, Search } from 'lucide-react'
import './harness-history.css'

const api = window.harnessHistory
const roleLabels = { user: '用户', assistant: '助手', activity: '活动' }
const liveLabels = { working: '处理中', waiting: '等待操作', idle: '空闲', done: '本轮已完成', failed: '报错', stopped: '已停止', unknown: '实时状态未知' }
const turnLabels = { completed: '最近一轮已完成', failed: '最近一轮有错误', stopped: '最近一轮已停止', interrupted: '历史记录未确认结束', inProgress: '最近一轮有进行中记录' }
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

function Transcript({ session, finalOnly }) {
  const [request, setRequest] = useState({ cursor: null })
  const [next, setNext] = useState(null)
  const [messages, setMessages] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.read(session.provider, session.id, request.cursor, finalOnly).then(page => {
      if (!active) return
      setMessages(previous => request.cursor === null ? page.messages : [...previous, ...page.messages])
      setNext(page.cursor === request.cursor ? null : page.cursor)
    }).catch(failure => {
      if (active) setError(ipcMessage(failure))
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [session.provider, session.id, request, finalOnly])

  function load(cursor) {
    setBusy(true)
    setError('')
    setRequest({ cursor })
  }

  const hasContent = messages.some(message => message.blocks.some(block => block.text || block.label))
  return <div className="session-reader-scroll" tabIndex={0} aria-label="会话消息" aria-busy={busy}>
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
      {!busy && !error && next === null && !hasContent && <p className="session-reader-notice">{finalOnly ? '这段会话暂无已确认的最终消息。' : '这段会话暂无可显示的内容。'}</p>}
  </div>
}

function SessionReader({ session, finalOnly, onModeChange }) {
  const [observed, setObserved] = useState(null)
  const [changed, setChanged] = useState(false)
  const [lastActivity, setLastActivity] = useState(0)
  const [transcriptVersion, setTranscriptVersion] = useState(0)
  const [inspectionFailed, setInspectionFailed] = useState(false)

  useEffect(() => {
    let active = true
    let reading = false
    let revision = null
    async function poll() {
      if (reading || document.hidden) return
      reading = true
      try {
        const state = await api.inspect(session.provider, session.id)
        if (!active) return
        if (state.revision && revision && state.revision !== revision) {
          setChanged(true)
          setLastActivity(Date.now())
        }
        if (state.revision) revision = state.revision
        setInspectionFailed(false)
        setObserved(state)
      } catch {
        if (active) { setObserved(null); setInspectionFailed(true) }
      } finally {
        reading = false
      }
    }
    poll()
    const timer = setInterval(poll, 6000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [session.provider, session.id])

  const process = observed?.process
  const worktree = observed?.worktree
  const updating = observed && Date.now() - lastActivity < 15000
  return <section className="session-reader" aria-label="会话内容">
    <div className="session-reader-heading">
      <h2>{session.title}</h2>
      <p title={session.workspace}>{session.providerName} · {session.workspace || '未知工作目录'}</p>
      <div className="session-status-row">
        <span className="session-live" data-status={observed?.live}>
          <i className="dot"/>{liveLabels[observed?.live] || (inspectionFailed ? '状态暂不可用' : '正在读取状态…')}
        </span>
        {updating && <span className="session-live">历史记录有更新</span>}
        {worktree?.linked && <span className="session-live" title={worktree.root}><GitBranch size={13}/>Git worktree</span>}
        {process?.kind === 'background' && <span className="session-live">{process.alive ? '后台进程运行中' : '后台会话 · 进程未运行'}</span>}
      </div>
      {observed && <details className="session-details">
        <summary>会话详情</summary>
        <dl>
          <dt>实时状态</dt><dd>{liveLabels[observed.live]}{process?.waitingFor && ` · ${process.waitingFor}`}</dd>
          {turnLabels[observed.turn] && <><dt>最近一轮</dt><dd>{turnLabels[observed.turn]}</dd></>}
          <dt>工作目录</dt><dd>{worktree ? `${worktree.linked ? '关联 worktree' : '主工作树'}${worktree.branch ? ` · ${worktree.branch}` : ' · 分离 HEAD'} · ${worktree.root}` : '暂无可验证的 Git 工作树'}</dd>
          <dt>进程</dt><dd>{process ? `${process.kind === 'background' ? '后台会话' : '交互会话'} · ${process.alive ? '运行中' : '未运行'}` : '暂无可关联的进程信息'}</dd>
        </dl>
      </details>}
    </div>
    <div className="session-reader-controls">
      <label className="final-messages-toggle"><input type="checkbox" role="switch" checked={finalOnly} onChange={event => onModeChange(event.target.checked)}/>仅用户和助手最终消息</label>
      {changed && <button className="secondary" onClick={() => { setChanged(false); setTranscriptVersion(value => value + 1) }}>查看新增记录 <RefreshCw size={13}/></button>}
    </div>
    <Transcript key={`${finalOnly}:${transcriptVersion}`} finalOnly={finalOnly} session={session}/>
  </section>
}

function projectGroups(projects, sessions) {
  const groups = new Map(projects.map(project => [project.id, { ...project, named: true, sessions: [] }]))
  for (const session of sessions) {
    const id = session.projectId || `directory:${workspaceKey(session.workspace)}`
    if (!groups.has(id)) groups.set(id, {
      id, name: id === 'unassigned' ? '未归入项目' : shortWorkspace(session.workspace),
      roots: id === 'unassigned' || !session.workspace ? [] : [session.workspace], sessions: []
    })
    groups.get(id).sessions.push(session)
  }
  return [...groups.values()]
}

function SessionGroup({ group, expanded, selected, selectSession, toggle }) {
  return <div className="session-group">
    <button className="session-project" aria-expanded={expanded} onClick={toggle} title={group.roots.join('\n') || group.name}>
      {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
      {expanded ? <FolderOpen size={16}/> : <Folder size={16}/>}
      <strong>{group.name}</strong><small>{group.sessions.length}</small>
    </button>
    {expanded && (group.sessions.length ? group.sessions.map(session => <button key={session.key} className="session-row" aria-current={selected?.key === session.key ? 'true' : undefined} onClick={() => selectSession(session.key)}>
      <strong title={session.title}>{session.title}</strong>
      <span className="session-row-meta"><span title={session.workspace}>{session.providerName}{session.archived && ' · 已归档'}</span>
        {Number.isFinite(session.updatedAt) && <time dateTime={new Date(session.updatedAt).toISOString()}>{dateFormat.format(session.updatedAt)}</time>}
      </span>
    </button>) : <p className="session-group-empty">暂无会话</p>)}
  </div>
}

export function HarnessHistory() {
  const [catalog, setCatalog] = useState({ providers: [], projects: [] })
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [provider, setProvider] = useState('')
  const [opened, setOpened] = useState({})
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [finalOnly, setFinalOnly] = useState(() => localStorage.getItem('harnessDesk.finalMessages') !== 'false')

  useEffect(() => {
    let active = true
    api.list().then(result => { if (active) setCatalog(result) }).catch(failure => {
      if (active) setError(ipcMessage(failure))
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [revision])

  const sessions = catalog.providers.filter(entry => !provider || entry.id === provider).flatMap(entry => entry.sessions.map(session => ({
    ...session, provider: entry.id, providerName: entry.name, key: `${entry.id}:${session.id}`
  }))).sort((a, b) => b.updatedAt - a.updatedAt)
  const query = search.trim().toLocaleLowerCase()
  const groups = projectGroups(catalog.projects, sessions).flatMap(group => {
    if (!query) return provider === 'claude' && !group.sessions.length ? [] : [group]
    if ([group.name, ...group.roots].some(text => text.toLocaleLowerCase().includes(query))) return [group]
    const matches = group.sessions.filter(session => [session.title, session.workspace].some(text => text.toLocaleLowerCase().includes(query)))
    return matches.length ? [{ ...group, sessions: matches }] : []
  })
  const namedGroups = groups.filter(group => group.named)
  const directoryGroups = groups.filter(group => !group.named)
  const selected = groups.flatMap(group => group.sessions).find(session => session.key === selectedKey)
  const firstGroup = groups.find(group => group.sessions.length)

  function refresh() {
    setBusy(true)
    setError('')
    setRevision(value => value + 1)
  }

  function changeMode(value) {
    setFinalOnly(value)
    localStorage.setItem('harnessDesk.finalMessages', String(value))
  }

  function renderGroup(group) {
    const id = query ? `search:${group.id}` : group.id
    const expanded = opened[id] ?? (!!query || group.id === firstGroup?.id)
    return <SessionGroup key={group.id} group={group} expanded={expanded} selected={selected} selectSession={setSelectedKey}
      toggle={() => setOpened(previous => ({ ...previous, [id]: !expanded }))}/>
  }

  return <section className="harness-history" aria-label="本机会话">
    <div className="harness-overview">
      <div className="harness-heading"><h1>本机会话</h1><button className="secondary" onClick={refresh} disabled={busy}><RefreshCw size={14} className={busy ? 'spin' : ''}/>刷新</button></div>
      {catalog.providers.length > 0 && <div className="harness-providers" role="group" aria-label="按 Harness 筛选">
        <button className="harness-provider" aria-pressed={!provider} onClick={() => setProvider('')}><strong>全部</strong><small>{catalog.providers.reduce((count, entry) => count + entry.sessions.length, 0)} 个会话</small></button>
        {catalog.providers.map(entry => <button key={entry.id} className="harness-provider" aria-pressed={provider === entry.id} onClick={() => setProvider(entry.id)}>
          <strong><span className={entry.status === 'ready' ? 'dot active' : 'dot'}/>{entry.name}{entry.version && <span className="harness-version">{entry.version}</span>}</strong>
          <small>{entry.message || `${entry.sessions.length} 个会话`}</small>
        </button>)}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="harness-browser">
      <section className="session-list" aria-label="会话列表">
        <div className="session-filters">
          <h2>项目</h2>
          <label className="session-field session-search"><Search size={15}/><input type="search" aria-label="搜索项目和会话" placeholder="搜索项目、目录或会话" value={search} onChange={event => setSearch(event.target.value)}/></label>
        </div>
        <div className="session-list-scroll" aria-busy={busy}>
          {!groups.length && <p className="session-empty" role="status">{busy ? '正在检测 Harness 并读取项目…' : query ? '没有匹配的项目或会话。' : '暂无会话。'}</p>}
          {namedGroups.map(renderGroup)}
          {directoryGroups.length > 0 && <details key={query ? 'search-directories' : 'directories'} className="session-directories" open={!!query || !namedGroups.length}>
            <summary>其他工作目录 <small>{directoryGroups.length}</small></summary>
            {directoryGroups.map(renderGroup)}
          </details>}
        </div>
      </section>
      {selected ? <SessionReader key={`${selected.key}:${revision}`} session={selected} finalOnly={finalOnly} onModeChange={changeMode}/> : <div className="session-placeholder"><MessagesSquare size={24}/><p>选择一个会话以查看内容</p></div>}
    </div>
  </section>
}
