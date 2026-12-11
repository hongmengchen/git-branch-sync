import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GitBranch, FolderOpen, RefreshCw, Clock3, ShieldCheck, CircleCheck, ArrowUpRight, Square, Play, FolderGit2, AlertCircle, Download, ChevronDown } from 'lucide-react'
import './style.css'

const api = window.branchSync
function App() {
  const [config, setConfig] = useState({ path: '', branch: '', minutes: 15 })
  const [branches, setBranches] = useState([])
  const [state, setState] = useState({ history: [], message: '选择一个 Git 仓库开始。', update: 'idle' })
  const [error, setError] = useState('')
  const locked = state.running || state.busy
  useEffect(() => {
    const unsubscribe = api.onState(setState)
    api.initial().then(async data => { setConfig(data.config); setState(data.state); if (data.config.path) { try { const repo = await api.inspect(); setBranches(repo.branches) } catch (e) { setError('无法打开上次的仓库：' + e.message) } } })
    return unsubscribe
  }, [])
  async function action(fn) { setError(''); try { await fn() } catch (e) { setError(e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')) } }
  async function choose() { await action(async () => { const repo = await api.choose(); if (repo) { setConfig(repo.config); setBranches(repo.branches) } }) }
  async function save(next) { setConfig(next); await action(async () => { setConfig(await api.configure(next)) }) }
  const name = config.path ? config.path.split(/[\\/]/).filter(Boolean).pop() : ''
  const updateText = { idle: `版本 ${state.version || ''}`, checking: '正在检查更新…', latest: '已是最新版本', downloading: `正在下载 ${state.updateVersion || '新版本'}…`, downloaded: `版本 ${state.updateVersion} 已就绪`, error: '检查更新失败', dev: '开发模式' }[state.update]
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><GitBranch size={20}/></div><span>Branch Sync<small>你的分支同步助手</small></span></div>
      <div className="nav-title">工作区</div><div className="nav-active"><FolderGit2 size={17}/> 仓库同步</div>
      <div className="sidebar-bottom"><div className="side-status"><span className={state.running ? 'dot active' : 'dot'}/>{state.running ? '定时同步运行中' : '定时同步已停止'}</div><div className="side-caption">窗口打开时自动检查</div></div>
    </aside>
    <main>
      <header><div className="breadcrumb">工作区 <span>/</span> 仓库同步</div><button className="update" onClick={() => action(() => state.update === 'downloaded' ? api.installUpdate() : api.checkUpdate())} title={state.updateMessage || ''}>{state.update === 'downloaded' ? <Download size={15}/> : <RefreshCw size={14}/>} {state.update === 'downloaded' ? '重启并安装更新' : updateText}</button></header>
      <div className="content">
        <div className="heading"><div><div className="eyebrow">BRANCH SYNC</div><h1>让主分支保持最新</h1><p>专注当前工作，分支更新交给它。</p></div><div className="mark"><GitBranch size={36} strokeWidth={1.45}/><span className="mark-dot"/></div></div>
        <section className="panel repository"><div className="section-top"><div><h2>同步设置</h2><p>选择仓库和需要保持更新的分支。</p></div><span className={'pill ' + (state.running ? 'on' : '')}><span className="dot"/>{state.running ? '运行中' : '未启动'}</span></div>
          <label>仓库文件夹</label><div className="repo-select"><div className="folder-icon"><FolderGit2 size={21}/></div><div className="repo-text"><strong>{name || '选择一个本地仓库'}</strong><span title={config.path}>{config.path || '支持包含 Git 仓库的文件夹'}</span></div><button className="secondary" disabled={locked} onClick={choose}><FolderOpen size={16}/> {name ? '更换' : '选择文件夹'}</button></div>
          <div className="fields"><div><label htmlFor="branch">目标分支</label><div className="select-wrap"><GitBranch size={16}/><select id="branch" disabled={!config.path || locked} value={config.branch} onChange={e => save({...config, branch:e.target.value})}>{branches.length === 0 && <option value="">选择仓库后显示</option>}{branches.map(b => <option key={b} value={b}>{b}</option>)}</select><ChevronDown size={15}/></div></div><div><label htmlFor="interval">检查间隔</label><div className="select-wrap"><Clock3 size={16}/><select id="interval" disabled={!config.path || locked} value={config.minutes} onChange={e => save({...config, minutes:Number(e.target.value)})}>{[1,5,15,30,60,120,360,720,1440].map(n => <option value={n} key={n}>{n < 60 ? `${n} 分钟` : `${n/60} 小时`}</option>)}</select><ChevronDown size={15}/></div></div></div>
          <div className="actions"><button className="primary" disabled={!config.path || (state.busy && !state.running)} onClick={() => action(() => api.toggle())}>{state.running ? <Square size={15} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}{state.running ? '停止定时同步' : '开始定时同步'}</button><button className="secondary" disabled={!config.path || state.busy} onClick={() => action(() => api.sync())}><RefreshCw size={16} className={state.busy ? 'spin' : ''}/>立即检查</button><span className="action-hint">{state.running ? `每 ${config.minutes} 分钟检查一次` : '开始后立即检查一次'}</span></div>
        </section>
        {error && <div className="error"><AlertCircle size={16}/>{error}</div>}
        <section className="activity"><div className="activity-heading"><div><h2>最近活动</h2><p>同步状态和检查结果会显示在这里。</p></div><span>{state.history.length ? `${state.history.length} 条记录` : '暂无记录'}</span></div>{state.history.length ? <div className="timeline">{state.history.map((item,i) => <div className="event" key={item.time+i}><div className={'event-icon ' + (item.message.includes('失败') ? 'failed' : '')}>{item.message.includes('失败') ? <AlertCircle size={15}/> : <CircleCheck size={15}/>}</div><div><strong>{item.message}</strong><span>{new Date(item.time).toLocaleString('zh-CN', {hour12:false})}</span></div></div>)}</div> : <div className="empty"><Clock3 size={19}/><span>还没有同步记录</span></div>}</section>
        <div className="safety"><ShieldCheck size={17}/><span>只快进更新。存在本地改动或本地领先时会跳过。</span><ArrowUpRight size={15}/></div>
      </div>
    </main>
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
