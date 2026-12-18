import React from 'react'
import {ArrowDownToLine,Check,Clock3,RefreshCw,AlertCircle,RotateCw,LoaderCircle} from 'lucide-react'
import logo from '../assets/icon.svg'
import {parseReleaseNotes} from './release-notes.mjs'
import './updates.css'

const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.round(n/1024)+' KB':n+' B'
export const time=n=>new Date(n).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const running=['preparing','checking','downloading','verifying','applying','rollback']

export function Progress({phase,text,transfer,label}){
  const pending=running.includes(phase)
  const Icon=pending?LoaderCircle:phase==='error'?AlertCircle:phase==='waiting'?Clock3:phase==='available'?ArrowDownToLine:Check
  const percent=transfer?.percent
  return <div className={'transfer '+phase}>
    <div className="transfer-line">
      <Icon size={14} className={pending?'turning':''}/>
      <span role={phase==='error'?'alert':'status'}>{text}</span>
      {transfer&&<small>{size(transfer.received)}{transfer.total>0?' / '+size(transfer.total):''}
        {transfer.speed>0?' · '+size(transfer.speed)+'/s':''}</small>}
      {percent!=null&&<strong>{percent}%</strong>}
    </div>
    {pending&&<div className="track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent??undefined}>
      <div className={percent==null?'indeterminate':''} style={{width:percent==null?'34%':percent+'%'}}/>
    </div>}
  </div>
}

const policies=[
  ['autoDownload','自动下载应用更新','发现新版本时在后台下载，完成后可选择重启。'],
  ['onExit','退出时安装','仅在真正退出应用时安装，关闭窗口到托盘不会触发。'],
  ['autoInstall','空闲时自动重启更新','已下载完成、窗口隐藏且系统空闲 5 分钟后安装。有任务或终端时延后。'],
  ['autoPlugins','自动升级官方插件','每 4 小时检查一次。发现新版本至少 5 分钟后，托盘空闲满 5 分钟才逐个更新，跳过停用、锁定及第三方插件。']
]
function inlineNote(text){
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part,i)=>
    part.startsWith('`')&&part.endsWith('`')?<code key={i}>{part.slice(1,-1)}</code>:
    part.startsWith('**')&&part.endsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:part)
}
export function ReleaseNotes({notes,open}){
  const groups=parseReleaseNotes(notes)
  return <div className="release-notes" aria-label="版本更新说明">
    {groups.length?groups.map((group,i)=><div className={'release-group'+(group.title?'':' untitled')} key={i}>
      {group.title&&<h3>{group.title}</h3>}
      <div className="release-copy">{group.blocks.map((block,j)=>block.type==='list'?
        <ul key={j}>{block.items.map((item,k)=><li key={k}>{inlineNote(item)}</li>)}</ul>:
        <p key={j}>{inlineNote(block.text)}</p>)}</div>
    </div>):<p className="release-empty">暂未获取到此版本的说明，可联网查看完整发布页。</p>}
    {open&&<button className="release-link" onClick={open}>完整发布说明 ↗</button>}
  </div>
}
export function AppUpdates({s,run}){
  const phase=s.update, pending=running.includes(phase)
  const action={ready:'重启更新',available:'下载更新',checking:'检查中',downloading:'下载中',applying:'正在重启',error:'重试'}[phase]||'检查更新'
  const Icon=phase==='ready'?RotateCw:phase==='available'?ArrowDownToLine:RefreshCw
  return <div className="app-updates">
    <h2>应用更新</h2>
    <section className="app-update-row">
      <img src={logo} width="38" height="38" alt=""/>
      <div className="text">
        <strong>{s.name}</strong><code>v{s.version}{s.availableVersion?' → v'+s.availableVersion:''}</code>
        <Progress phase={phase} text={s.updateText||'通过 GitHub Releases 获取更新'} transfer={s.appTransfer} label="应用更新进度"/>
        {s.desk&&phase==='error'&&<div className="update-recovery">
          <p>也可以从 GitHub 下载最新安装包，运行安装后重新打开。</p>
          <button data-update-recovery onClick={()=>run('update-download')}>前往 GitHub 下载安装包 ↗</button>
        </div>}
        {s.availableVersion&&<ReleaseNotes notes={s.appNotes} open={()=>run('release','harness-desk',s.availableVersion)}/>}
      </div>
      <button className="primary update-action" disabled={pending||!!s.pluginJob} onClick={()=>run('update')}>
        <Icon size={15} aria-hidden="true"/>{action}
      </button>
    </section>
    {s.appChecked>0&&<small>上次检查 · {time(s.appChecked)}</small>}
    <h2>后台更新</h2>
    {policies.filter(([key])=>key!=='autoPlugins'||s.desk).map(([key,title,note])=>
      <section key={key}><label className="policy">
        <div className="text"><strong>{title}</strong><p>{note}</p></div>
        <input type="checkbox" role="switch" aria-label={title} checked={s.settings.updates[key]??(key==='onExit')}
          onChange={e=>run('setting',key,e.target.checked)}/>
      </label></section>)}
  </div>
}

export function UpdateDock({s,run}){
  const p=s.tools.find(t=>t.id===s.pluginJob)
  const pending=p?.progress
  const app=['checking','available','ready','downloading','applying','error'].includes(s.update)
  if(!p&&!app)return null
  const phase=pending?.phase||s.update
  const count=(pending?.transfer||(!p&&s.appTransfer))?.percent
  const text=p?p.name+' · '+pending?.text:phase==='error'?'应用更新失败':s.updateText
  return <button className={'update-dock '+phase} onClick={()=>run('select',p?'plugins':'settings')} title={text}>
    {phase==='ready'?<Check size={13}/>:<ArrowDownToLine size={13}/>}
    <span>{text}</span>{count!=null&&<strong>{count}%</strong>}
  </button>
}
