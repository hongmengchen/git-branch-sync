import React,{useState} from 'react'
import {ArrowLeft,FolderGit2,GitBranch,ShieldCheck,LoaderCircle,AlertCircle,Check} from 'lucide-react'
import './linked.css'

function toggle(list,id){return list.includes(id)?list.filter(v=>v!==id):[...list,id]}
export default function Linked({task:t,back,run}){
  const [ids,pick]=useState(t.selected||[])
  const [remotes,setRemotes]=useState([])
  const [permanent,setPermanent]=useState(false)
  const all=ids.length===t.rows?.length
  return <article className="linked">
    <div className="row"><button onClick={()=>run('select',back||'plugins')}><ArrowLeft size={15}/>{t.busy?'转入后台':'返回'}</button><div className="space"/>
      <span>会话 / 分支</span></div>
    <h1>关联清理</h1>
    {t.main&&<div className="row"><FolderGit2 size={16}/><code>{t.main}</code></div>}
    <div className={'row linked-state '+t.phase} role="status">{t.busy?<LoaderCircle size={17}/>:t.phase==='error'?<AlertCircle size={17}/>:<ShieldCheck size={17}/>}{t.text}</div>
    {t.phase==='protected'&&<>
      <h2>已保护 · {t.rows.length} 个关联会话</h2>
      {t.rows.map(s=><div className="row" key={s.key}><small>{s.provider}</small><strong>{s.title}</strong><span>{s.historical?'历史关联':s.archived?'已归档':s.live||'未归档'}</span></div>)}
    </>}
    {t.phase==='ready'&&<>
      <div className="row"><h2>关联会话 · {ids.length} / {t.rows.length}</h2><div className="space"/>
        {!!t.rows.length&&<button onClick={()=>pick(all?[]:t.rows.map(s=>s.key))}>{all?'取消全选':'整组选择'}</button>}</div>
      {t.rows.map(s=><label key={s.key} title={s.workspace+' · '+s.id}>
        <input type="checkbox" checked={ids.includes(s.key)} onChange={()=>pick(toggle(ids,s.key))}/>
        <small>{s.provider}</small><strong>{s.title}</strong><span>{s.historical?'历史关联':s.archived?'已归档':s.live||'未归档'}</span></label>)}
      {!!t.rows.length&&<div className="row"><label><input type="radio" checked={!permanent} onChange={()=>setPermanent(false)}/>归档会话</label>
        <label><input type="radio" checked={permanent} onChange={()=>setPermanent(true)}/>永久删除</label></div>}
      <h2>Git 资源</h2>
      <div className="row"><GitBranch size={15}/><strong>{t.name}</strong><span>{!all||t.block?'保留':t.local?'已合并 · 清理本地':'仅远端'}</span></div>
      {t.local?.worktree&&<div className="row"><FolderGit2 size={15}/><code>{t.local.worktree}</code></div>}
      {t.remotes.map(r=><label key={r}><input type="checkbox" disabled={!all||!!t.block}
        checked={all&&remotes.includes(r)} onChange={()=>setRemotes(toggle(remotes,r))}/>删除远端 {r}/{t.name}</label>)}
      <p>{t.block||(!all?'共享资源已保护。需选中全部关联会话才能清理。': '执行前将再次核对工作树和提交。Codex 归档可能同时移除托管工作树。')}</p>
      {permanent&&<p className="danger">Git 清理成功后将逐条确认永久删除，关联子会话也可能被删除，无法撤销。</p>}
      <button className="primary" disabled={!all||!!t.block||(!t.local&&!remotes.length)}
        onClick={()=>run('linked-run',null,{reviewId:t.reviewId,ids,remotes,permanent})}>确认清理 · {ids.length} 个会话 / {remotes.length} 个远端</button>
    </>}
    {t.phase==='running'&&<progress aria-label="清理进度" value={t.steps.length} max={2+t.rows.filter(s=>!s.archived).length+(t.permanent?t.rows.length:0)}/>}
    {t.steps.map((text,i)=><div className="row" key={i}><Check size={15}/>{text}</div>)}
    {t.current&&<pre>{t.current.cwd}{'\n'}{t.current.command}</pre>}
    {t.phase==='error'&&<p>已停止后续操作，已完成的步骤不会自动撤销。请返回原工具核对后重新审查。</p>}
  </article>
}
