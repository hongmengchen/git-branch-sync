import React,{useEffect,useState} from 'react'
import {ArrowUpRight, RotateCcw, FolderOpen} from 'lucide-react'
import idle from '../assets/pet/idle.png'
import './pet-settings.css'

export default function PetSettings({pet:p,run,tools=[]}){
  const [query,setQuery]=useState('')
  const set=(k,v)=>run('pet',k,v)
  const act=(k,id)=>run('pet-action',k,id)
  useEffect(()=>{setQuery('')},[p.context?.token])
  useEffect(()=>{
    if(!p.context?.choosing)return
    const timer=setTimeout(()=>run('pet','context-search',query),300)
    return ()=>clearTimeout(timer)
  },[query,p.context?.choosing,p.context?.token])
  const toggle=(k,title)=><label key={k}>{title}<input type="checkbox" role="switch"
    checked={p[k]} onChange={e=>set(k,e.target.checked)} /></label>
  return <div className="pet-settings">
    <h2>桌面助手</h2>
    <section className="pet-intro">
      {!p.custom&&<img src={idle} width="56" alt=""/>}
      <div><strong>{p.name}</strong>
        <p>在桌面查看会话、清理和更新进展。点击消息返回对应工具。</p></div>
      <div className="space"/>{toggle('enabled','桌面宠物')}
    </section>
    {p.notice&&<p role="alert">{p.notice}</p>}
    {p.enabled&&<>
      <section><strong>大小</strong>
        {[80,112,144].map((n,i)=><button key={n} aria-pressed={p.size===n} onClick={()=>set('size',n)}>{['小','中','大'][i]}</button>)}
        <div className="space"/><button onClick={()=>set('home')}><RotateCcw size={14}/>重置位置</button>
      </section>
      <section className="pet-switches">{toggle('fixed','固定位置')}{toggle('look','视线跟随')}{toggle('reduced','减少动画')}</section>
      <section className="pet-switches">{toggle('waiting','等待确认')}{toggle('failed','执行失败')}{toggle('completed','任务完成')}</section>
      <section className="pet-context-settings">
        <div className="text"><strong>当前应用与会话</strong><p>仅在本机识别前台窗口；未确认时可手动关联，发现待办会短暂提醒。</p></div>
        <div className="space"/>{toggle('awareness','识别当前应用')}
      </section>
      {p.awareness&&<section className="pet-context-settings">
        <div className="text"><strong>Codex 增强识别</strong><p>可选：读取已开启的 Codex Usage Monitor 调试通道。不会启动或重启 Codex，多窗口或状态不明时仍需手动选择。</p></div>
        <div className="space"/>{toggle('codexDebug','启用增强识别')}
      </section>}
      {p.context?.choosing&&<div className="pet-context-picker">
        <strong>为 {p.context.app} 选择会话</strong>
        <p>这是手动关联；在应用中切换会话后，请重新选择。</p>
        <input aria-label="搜索要关联的会话" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索会话或项目"/>
        {p.context.queryError&&<p role="alert">{p.context.queryError}</p>}
        <div className="pet-context-results">{p.context.choices.map(s=><button key={s.provider+':'+s.id} onClick={()=>set('context-bind',{token:p.context.token,provider:s.provider,id:s.id})}>
          <span><strong>{s.title}</strong><small>{s.provider} · {s.workspace||'未知项目'}</small></span>
        </button>)}</div>
        {p.context.searchMore&&<p>结果未全部显示，可输入更具体的名称。</p>}
        {!p.context.choices.length&&!p.context.queryError&&<p>没有匹配的会话。</p>}
        <button onClick={()=>set('context-cancel')}>取消关联</button>
      </div>}
      {p.context?.bound&&<section><div className="text"><strong>会话已手动关联</strong><p>返回原应用后生效；切换会话请重新关联。</p></div><button onClick={()=>set('context-cancel')}>解除关联</button></section>}
      <div className="pet-plugins"><div className="pet-plugins-heading"><strong>插件提醒</strong><p>分别控制砚青接收哪些插件的消息。关闭后不会影响插件运行。</p></div>
        {tools.filter(tool=>tool.current&&!tool.web).map(tool=><label key={tool.id} className="pet-plugin">
          {tool.art&&<img src={tool.art} alt="" width="26" height="26"/>}<span className="pet-plugin-name"><strong title={tool.name}>{tool.name}</strong><small>{tool.enabled?'插件已启用':'插件已停用'}</small></span>
          <input type="checkbox" role="switch" aria-label={'接收 '+tool.name+' 的提醒'} checked={p.pluginAlerts?.[tool.id]!==false}
            onChange={event=>set('plugin-alert',{id:tool.id,enabled:event.target.checked})}/>
        </label>)}
      </div>
      <section>
        <div className="text"><strong>会话提醒</strong>
          <p>{p.sessions?'点击气泡打开对应会话。审批和回复仍在原应用中进行。':'请先安装并启用会话插件。'}</p>
          {p.sessions&&<p>在会话侧栏安装状态 Hook。任务结束时，有未完成项的提醒会直达笔记。</p>}
        </div><div className="space"/>
        {p.sessions&&['codex','claude','antigravity'].map(id=><button key={id} onClick={()=>act('configure',id)}>
          {{codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'}[id]}<ArrowUpRight size={14}/></button>)}
      </section>
      <section>{toggle('private','隐藏任务详情')}<div className="space"/>
        <button onClick={()=>act('mute')}>{p.mutedUntil>Date.now()?'恢复提醒':'暂停提醒一小时'}</button>
        <button onClick={()=>act('clear')}>清除已结束</button>
      </section>
      {!!p.items.length&&<div className="pet-history" aria-label="助手消息">
        {p.items.map(x=><button key={x.id} onClick={()=>act('open',x.id)}>
          <span>{[x.source,x.detail].filter(Boolean).join(' · ')}</span>
          <small>{new Date(x.at).toLocaleTimeString()}</small>
          <strong>{x.label} {x.progress!=null&&x.progress+'%'}</strong><ArrowUpRight size={14}/>
        </button>)}
      </div>}
    </>}
    <section><button onClick={()=>set('import')}><FolderOpen size={15}/>导入角色</button>
      {p.custom&&<button onClick={()=>set('reset')}>恢复砚青</button>}
      <div className="space"/>
      <button className="pet-credit" onClick={()=>set('source')}>砚青 · hongmengchen · CC BY 4.0 <ArrowUpRight size={14}/></button>
    </section>
  </div>
}
