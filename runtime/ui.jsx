import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Ellipsis,Blocks,Settings2,Package,RefreshCw,Monitor,Sun,Moon,Check} from 'lucide-react'
import logo from '../assets/icon.svg'
import './ui.css'
import PetSettings from './pet-settings.jsx'
import Linked from './linked.jsx'
import {ReleaseNotes,AppUpdates,Progress,UpdateDock,time} from './updates.jsx'
import Console from './console.tsx'
import {TerminalSquare,FolderOpen} from 'lucide-react'

const icons={terminal:TerminalSquare,plugins:Blocks,settings:Settings2}
const titles={terminal:"终端",plugins:'插件',settings:'设置'}
function Icon({id,tool}){
  const C=icons[id]||Package
  return tool?.art ? <img src={tool.art} alt="" width="26" height="26"/>:<C size={21} strokeWidth={1.7}/>
}
function App(){
  const [s,set]=useState()
  const [menu,setMenu]=useState(null)
  const [menuUp,setMenuUp]=useState(false)
  const [settingsPage,setSettingsPage]=useState('general')
  useEffect(()=>window.host.settings?.(value=>{if(['general','personalization','updates'].includes(value))setSettingsPage(value)}),[])
  useEffect(()=>{
    const dismiss=e=>{if(e.key==='Escape'||e.type==='pointerdown'&&!e.target.closest('.options'))setMenu(null)}
    document.addEventListener('keydown',dismiss)
    document.addEventListener('pointerdown',dismiss)
    return ()=>{document.removeEventListener('keydown',dismiss);document.removeEventListener('pointerdown',dismiss)}
  },[])
  const [error,fail]=useState('')
  useEffect(()=>{
    window.host.watch(set)
    window.host.invoke('state').then(set)
  },[])
  if(!s)return null
  document.title=s.name
  const {desk,active,tools,settings,working}=s
  const enabled=tools.filter(t=>t.enabled)
  const newer=tools.filter(t=>t.current&&t.newer&&!t.locked).length
  const pluginBusy=!!working||!!s.pluginJob||s.checkingCatalog
  const current=tools.find(t=>t.id===active)
  const center=['discover','plugins'].includes(active)
  async function run(action,id,value){
    setMenu(null)
    fail('')
    try{await window.host.invoke(action,id,value)}
    catch(e){if(action!=='install')fail(e.message.split('Error: ').pop())}
  }
  function nav(id,title){
    const tool=tools.find(t=>t.id===id)
    const on=active===id || (id==='plugins'&&center)
    return <button key={id} disabled={!!working} aria-pressed={on} title={title||titles[id]} onClick={()=>run('select',id)}>
      <Icon id={id} tool={tool}/><span>{titles[id]||tool?.contributes?.label||title}</span>{((id==='settings'&&['ready','available'].includes(s.update))||(id==='plugins'&&newer>0))&&<i/>}</button>
  }
  return <div className={desk?'desk':'solo'}>
    {desk?<nav><img className="product" src={logo} title={s.name} alt={s.name}/><hr/>{enabled.map(t=>nav(t.id,t.name))}{nav("terminal")}<div className="space"/>{nav('plugins')}{nav('settings')}</nav>:
      <header><img src={logo} width="22" alt=""/><strong>{s.name}</strong><div className="space"/><button onClick={()=>run('select',current?'settings':tools[0].id)}><Settings2 size={16}/>{current?'设置':'返回工具'}</button></header>}
    <main className={center?'plugin-center':active==='settings'?'settings-center':undefined}>
      {desk&&current&&<div className="desk-bar">
        <button className="directory" title={s.project} onClick={()=>run('project')}><FolderOpen size={14}/> {s.project||'选择项目'}</button>
        {s.project&&<button onClick={()=>run('project','clear')}>全部</button>}
        <div className="space"/>
        {s.launchers?.some(t=>t.id===active)&&<button onClick={()=>run('terminal',active)}><TerminalSquare size={15}/>在终端打开</button>}
      </div>}
      {active==='linked'&&s.linked&&<Linked key={s.linked.reviewId||'scan'} task={s.linked} run={run} back={settings.lastTool}/>}
      {desk&&<Console s={s} run={run}/>}
      {center&&<article className="plugin-list">
        <div className="row"><h1>插件管理</h1><div className="space"/><button className="update-action" disabled={pluginBusy} onClick={()=>run('discover')}><RefreshCw className={s.checkingCatalog?'turning':''} size={15}/>{s.checkingCatalog?'检查中':'检查更新'}</button></div>
        <div className="catalog-summary"><span className="catalog-count">{newer?newer+' 个插件可更新':'已安装 '+tools.filter(t=>t.current).length+' 个插件'}</span>
          {s.catalogError?<span role="alert">{s.catalogError}</span>:<span role="status">{s.checkingCatalog?'正在刷新目录…':s.catalogChecked?'上次检查 · '+time(s.catalogChecked):'启动时自动检查官方目录'}</span>}
        </div>
        <div className="tabs">{['plugins','discover'].map((id,i)=><button key={id} aria-pressed={active===id} disabled={!!working} onClick={async()=>{await run('select',id);if(i)run('discover')}}>{i?'发现':'已安装'}</button>)}</div>
        <div className="plugin-scroll" role="region" aria-label="插件列表" tabIndex={0}>
        {tools.filter(t=>active==='discover'||t.current).map(t=><section key={t.id}>
          <b className="app-icon"><Icon id={t.id} tool={t}/></b><div className="text"><strong>{t.name}</strong> <code className="version">v{t.current||t.version}{t.newer?' → v'+t.version:''}</code>
          <div className="progress-slot">{t.progress?<Progress {...t.progress} label={t.name+' 更新进度'}/>:<p>{t.description}</p>}</div>
          {t.newer&&<ReleaseNotes notes={typeof t.notes==='string'?t.notes:''} open={t.web?null:()=>run('release',t.id,t.version)}/>}
          {t.web&&<p>受限网页 · {t.source.kind==='git'?t.source.repo:t.source.package}</p>}
          {t.web&&t.permissions?.includes('clipboard.write')&&<button className="grant" disabled={pluginBusy} onClick={()=>run('permission',t.id)}>{t.grants?.length?'撤销剪贴板权限':'授权写入剪贴板'}</button>}{t.error&&<p role="alert">{t.error}</p>}</div>
          <div className="plugin-controls">
          {t.current&&<small>{t.locked?'版本已锁定 · ':''}{t.error?'启动异常':t.enabled?'已启用':'已停用'}</small>}
          {(!t.current||t.newer&&!t.locked)&&<button disabled={pluginBusy} className="primary update-action" onClick={()=>run('install',t.id)}>{s.pluginJob===t.id?'处理中':t.progress?.phase==='error'?'重试':t.current?'更新':'安装'}</button>}
          {t.current&&<>
            <label><input type="checkbox" role="switch" checked={t.enabled} disabled={pluginBusy} aria-label={'启用 '+t.name}
              onChange={()=>run(t.enabled?'disable':'enable',t.id)}/></label>
            <div className="options">
              <button disabled={pluginBusy} aria-label={t.name+' 更多操作'} aria-expanded={menu===t.id} onClick={e=>{
                const button=e.currentTarget.getBoundingClientRect(), list=e.currentTarget.closest('.plugin-scroll').getBoundingClientRect()
                setMenuUp(list.bottom-button.bottom<105&&button.top-list.top>105)
                setMenu(menu===t.id?null:t.id)
              }}><Ellipsis size={18}/></button>
              {menu===t.id&&<div className={'popup'+(menuUp?' above':'')}>
                <button disabled={!!working} onClick={()=>run('lock',t.id)}>{t.locked?'解除锁定':'锁定当前版本'}</button>
                <button disabled={!!working} onClick={()=>confirm('卸载 '+t.name+'？保留工具配置和本地数据。')&&run('remove',t.id)}>卸载插件</button>
              </div>}
            </div>
          </>}
          </div>
        </section>)}
        {active==='plugins'&&!tools.some(t=>t.current)&&<p>还没有安装插件，请前往「发现」添加工具。</p>}
        <p>{settings.updates.autoPlugins?'官方插件将在托盘空闲时升级，已锁定和第三方插件除外。':'自动升级已关闭，可在设置中开启。'}</p>
        </div>
      </article>}
      {active==='settings'&&<article className="settings-page">
        <h1>设置</h1>
        <div className="settings-layout">
          <div className="settings-tabs" role="tablist" aria-label="设置分类" aria-orientation="vertical">
            {[["general","通用"],["personalization","个性化"],["updates","应用更新"]].map(([id,label],index,all)=><button key={id} type="button" role="tab" data-settings={id}
              id={'settings-tab-'+id} aria-selected={settingsPage===id} aria-controls={'settings-panel-'+id} tabIndex={settingsPage===id?0:-1}
              onClick={()=>setSettingsPage(id)} onKeyDown={event=>{let next=index;if(event.key==='ArrowDown')next=(index+1)%all.length;else if(event.key==='ArrowUp')next=(index+all.length-1)%all.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=all.length-1;else return;event.preventDefault();setSettingsPage(all[next][0]);event.currentTarget.parentElement.querySelector('[data-settings="'+all[next][0]+'"]')?.focus()}}>{label}</button>)}
          </div>
          <div className="settings-content">
            <div role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general" hidden={settingsPage!=='general'} tabIndex={0}>
              <h2>通用</h2>
              {desk&&s.autoStart!=null&&<section><div><strong>开机自启</strong><p>登录 Windows 后在系统托盘启动，自动运行已启用的后台插件。</p></div>
                <div className="space"/><label><input type="checkbox" role="switch" aria-label="开机自启" checked={s.autoStart}
                  disabled={!!s.working} onChange={e=>run('setting','autoStart',e.target.checked)}/></label></section>}
              {!desk&&<p>可在个性化与应用更新中调整设置。</p>}
            </div>
            <div role="tabpanel" id="settings-panel-personalization" aria-labelledby="settings-tab-personalization" hidden={settingsPage!=='personalization'} tabIndex={0}>
              <h2>个性化</h2>
              <section><strong>外观</strong><div className="space"/>
                {[[Monitor,'system','跟随系统'],[Sun,'light','浅色'],[Moon,'dark','深色']].map(([C,key,label])=>
                  <button key={key} aria-pressed={settings.theme===key} onClick={()=>run('setting','theme',key)}><C size={16}/>{label}</button>)}</section>
              {desk&&s.pet&&<PetSettings pet={s.pet} tools={tools} run={run}/>}
            </div>
            <div role="tabpanel" id="settings-panel-updates" aria-labelledby="settings-tab-updates" hidden={settingsPage!=='updates'} tabIndex={0}>
              <AppUpdates s={s} run={run}/>
            </div>
          </div>
        </div>
      </article>}
      {!center&&active!=='linked'&&active!=='terminal'&&active!=='settings'&&<div className="empty"><Icon id={active}/>{current?.error||'正在加载…'}{current?.error&&<button onClick={()=>run('select',active)}>重试</button>}</div>}
      {error&&<button style={{position:'fixed',top:3,right:10,zIndex:100}} role='alert' onClick={()=>fail('')}>{error} ×</button>}
    </main>
    <footer>{s.linked&&<button className="linked-task" onClick={()=>run('select','linked')}>关联清理 · {s.linked.busy?'进行中':s.linked.phase==='error'?'待核对':s.linked.text}</button>}<Check size={13}/>{desk?enabled.length+' 个插件已启用':s.name+'  v'+s.version}<div className="space"/><UpdateDock s={s} run={(action,id,value)=>{if(action==='select'&&id==='settings')setSettingsPage('updates');return run(action,id,value)}}/>{enabled.some(t=>t.contributes?.schedule)&&s.running+' 个定时任务运行中'}</footer>
  </div>
}
createRoot(document.getElementById('root')).render(<App/>)
