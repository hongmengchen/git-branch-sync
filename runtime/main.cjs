const {app,BrowserWindow,WebContentsView,ipcMain,nativeTheme,dialog,shell,clipboard,ClipboardItem,nativeImage,Tray,Menu,powerMonitor}=require('electron')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const semver=require('semver')
const {setTimeout:delay}=require('node:timers/promises')
const {autoUpdater}=require('electron-updater')
const {connect}=require('./service.cjs')
const {canAutoInstall,autoCandidate,transfer}=require('./update-policy.cjs')
const {trayEntries}=require('./tray-status.cjs')
const {validate,readManifest,discover,download,unpack}=require('./catalog.cjs')
const pkg=require('../package.json')
const desk=pkg.name==='harness-desk'
const {onStartup,loginItem}=require('./startup.cjs')
const smoke=!app.isPackaged && process.argv.includes('--smoke')
const testingStartup=smoke&&desk&&!!process.env.HD_BACKGROUND_ZIP
const login=loginItem(testingStartup?require('./smoke.cjs').loginFixture():app,
  testingStartup || (desk&&app.isPackaged&&process.platform==='win32'))
let autoStart
const testHome=smoke?fs.mkdtempSync(path.join(os.tmpdir(),'hmck-test-')):null
if(smoke){
  Object.assign(process.env,{USERPROFILE:testHome,HOME:testHome,LOCALAPPDATA:testHome,APPDATA:testHome,CODEX_HOME:path.join(testHome,'.codex'),CLAUDE_CONFIG_DIR:path.join(testHome,'.claude')})
  app.setPath('appData',testHome)
  app.setPath('userData',testHome)
  app.disableHardwareAcceleration()
}
const legacyDir=path.join(app.getPath('appData'),'Branch Sync')
const legacy=path.join(legacyDir,'settings.json')
if(desk){
  fs.mkdirSync(legacyDir,{recursive:true})
  app.setPath('userData',legacyDir)
}
const config=path.join(testHome||os.homedir(),'.config','hmck')
const cache=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'hmck')
const dir=path.join(config,pkg.name)
const pluginDir=path.join(cache,pkg.name,'plugins')
const resources=app.isPackaged?process.resourcesPath:path.dirname(__dirname)
const bundled=path.join(resources,'bundled')
const worker=app.isPackaged?path.join(resources,'worker.cjs'):path.join(__dirname,'worker.cjs')
const settingsFile=path.join(dir,desk?'settings.json':'desktop.json')
const inventory=path.join(dir,'plugins.json')
const community=require('./community.cjs')
const {activate}=require('./lifetime.cjs')
let scheduledId,installing=false
let win,tray,quitting=false,restarting=false,settings,installed,active,legacyMode,gitState={},working=''
let appTransfer=null,availableVersion='',appChecked=0,pluginJob='',checkingCatalog=false,catalogError='',catalogChecked=0
const previews=require('./update-policy.cjs').previews()
function announce(page,body,failed=false){
  if(!app.isPackaged||!win||win.isVisible())return
  try{
    const {Notification}=require('electron')
    if(!Notification.isSupported())return
    const notice=new Notification({title:'Harness Desk · '+(failed?'更新失败':'更新可用'),body:body.slice(0,180)+'\n'+(failed?'点击查看解决方法':'点击查看版本说明'),silent:true})
    notice.once('click',()=>{if(!quitting&&!win.isDestroyed()){show();select(page).then(()=>{if(page==='settings')win.webContents.send('settings-section','updates')}).catch(()=>{})}})
    notice.show()
  }catch{} // Notifications may be disabled. The tray menu retains the preview.
}
const pluginProgress=new Map()
let official=[]
let update='idle',updateText='',catalog=[],builtins=[]
const live=new Map(),errors=new Map()
const participants={session:'harness-sessions',git:'git-branch-manager'}
function participant(id){return Object.keys(participants).find(role=>participants[role]===id)}
const linked=require('./linked.cjs').createLinked({notify(){
  const status={scan:'review',protected:'waiting',ready:'waiting',error:'failed',running:'working',done:'success'}[linked.state?.phase]
  if(status)pet?.post('linked','关联清理',status,{page:'linked',plugin:'git-branch-manager'})
  notify()
},call:async(role,method,...args)=>{
  const id=participants[role],tool=live.get(id)
  if(!desk || !installed[id]?.enabled || installed[id].web || tool?.manifest.contributes?.linkedCleanup!==1 || !tool.service)
    throw Error('请在插件中心更新并启用会话 1.8+ 和分支 1.4+')
  return tool.service.call(method,...args)
}})
const pinned=new Set(['linked','plugins','settings','discover','terminal'])
const entries=require('./entries.cjs')
const {locals}=require('./local.cjs')
const {Terminals}=require('./terminals.cjs')
const terminals=new Terminals(msg=>{if(win&&!win.isDestroyed())win.webContents.send('terminal',msg)})
let control,pet,quick,petSelection=null
function launchers(){
  if(!desk)return []
  const result=[]
  for(const {id,name} of catalog){
    if(!installed[id]?.enabled||installed[id].web)continue
    try{if(readManifest(locationFor(id,installed[id]),id,installed[id].version).entries?.tui)result.push({id,name})}catch{}
  }
  return [...result,...entries.builtins,...locals(dir).filter(t=>t.enabled)].map(({id,name})=>({id,name}))
}
async function approved(message,detail){
 if(smoke)return true
 return (await dialog.showMessageBox(win,{title:'Harness Desk',message,detail,buttons:['取消','继续'],defaultId:0,cancelId:0})).response===1
}
async function openTerminal(id,project=settings.project,extra=[],fromAlert=false){
 const native=!fromAlert&&[...entries.builtins,...locals(dir).filter(t=>t.enabled)].find(e=>e.id===id)
 let name,spec
 if(native){
   name=native.name
   spec=entries.external(native,project,extra)
   if(!await approved('以当前用户权限运行 '+name+'？',spec.file+' '+JSON.stringify(spec.args)+'\n'+spec.cwd))return
 }else{
   const item=installed[id]
   if(!item?.enabled||item.web||!catalog.some(t=>t.id===id))throw Error('不可用的终端入口')
   const root=locationFor(id,item)
   const m=readManifest(root,id,item.version)
   spec=entries.nodeEntry(root,m,'tui',project)
   name=m.name
 }
 await select('terminal')
 if(fromAlert && terminals.focusTool(id))return
 return terminals.open(id,name,spec,!native)
}
function contextFor(id,ctx){
 const t=live.get(id)
 if(t&&!installed[id]?.web&&t.manifest.contributes?.events?.includes('project'))t.view?.webContents.send('tool:project',ctx)
}
async function route(e,kind,data){
 const from=[...live.values()].find(t=>t.view?.webContents===e.sender)
 if(!desk||!from||from.manifest.type==='web'||active!==from.manifest.id||e.senderFrame!==e.sender.mainFrame||!from.manifest.contributes?.links?.includes(kind))throw Error('未授权跳转')
 if(kind==='resume')return openTerminal(data.agent,data.project,entries.sessionArgs(data.agent,data.id))
 const target=catalog.find(x=>installed[x.id]?.enabled&&!installed[x.id]?.web&&x.contributes?.provides===kind)
 if(!target)throw Error('目标插件未安装或已停用')
 if(kind==='session')entries.sessionArgs(data.agent,data.id)
 const project=data.project?entries.project(data.project):''
 if(!await approved('打开 '+target.name+'？',project||data.id))return
 await select(target.id);contextFor(target.id,{project,id:data.id,agent:data.agent})
}

function read(file,fallback){
  try{return JSON.parse(fs.readFileSync(file,'utf8'))}
  catch(e){if(e.code==='ENOENT')return fallback;throw e}
}
function save(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2))
  fs.renameSync(file+'.tmp',file)
}
function jobs(){return Object.values(gitState.jobs||{})}
function inUse(){return linked.state?.busy||terminals.tabs.size>0||jobs().some(x=>x.busy)||[...live.values()].some(x=>x.service?.pending.size)}
function busy(){return !!pluginJob||inUse()}
const artwork=new Map()
function iconFor(id,current){
  if(!current?.version||current.web)return
  const key=id+'@'+current.version
  if(!artwork.has(key)){
    try{
      const root=locationFor(id,current)
      const {icon}=readManifest(root,id,current.version)
      if(!/\.(svg|png)$/i.test(icon))return
      const data=fs.readFileSync(path.join(root,icon))
      if(data.length<200000)artwork.set(key,'data:image/'+(icon.endsWith('.svg')?'svg+xml':'png')+';base64,'+data.toString('base64'))
    }catch{}
  }
  return artwork.get(key)
}
function snapshot(){
  return {desk,autoStart,pet:pet?.state(),linked:linked.state,project:settings.project,launchers:launchers(),name:pkg.productName,version:pkg.version,settings,active,working,update,updateText,appNotes,
    appTransfer,availableVersion,appChecked,pluginJob,checkingCatalog,catalogError,catalogChecked,
    running:jobs().filter(x=>x.running).length,
    tools:catalog.map(item=>{
      const current=installed[item.id]
      return {...item,progress:pluginProgress.get(item.id),art:iconFor(item.id,current),locked:current?.locked,grants:current?.grants,permissions:current?.permissions,current:current?.version,enabled:!!current?.enabled,error:errors.get(item.id),
        newer:current?.version && semver.gt(item.version,current.version)}
    })}
}
function notify(){
  if(win && !win.isDestroyed()) win.webContents.send('state',snapshot())
  quick?.refresh()
}
function show(){win.show();win.focus()}
function quickState(){
  const tools=catalog.filter(t=>installed[t.id]?.enabled).map(t=>({id:t.id,label:t.contributes?.label||t.name,description:t.description,
    art:iconFor(t.id,installed[t.id]),error:errors.has(t.id)}))
  const session=catalog.find(t=>installed[t.id]?.enabled && !installed[t.id].web && t.contributes?.provides==='session')
  const sessions=(session?live.get(session.id)?.preview||[]:[]).slice(0,5).map(s=>({tool:session.id,id:s.id,title:s.title,agent:s.agent,updatedAt:s.updatedAt}))
  const repos=(gitState.repos||[]).map(repo=>({id:repo.path,name:path.basename(repo.path),
    status:require('./tray-status.cjs').describeSync(gitState.jobs?.[repo.path]||{}),running:!!gitState.jobs?.[repo.path]?.running}))
  return {version:pkg.version,tools,sessions,repos,running:jobs().filter(j=>j.running).length,alerts:(pet?.state().items||[]).slice(0,5)}
}
async function quickAction(action,id,extra){
  if(quitting||installing)throw Error('应用正在退出或更新。')
  if(action==='show'){show();return}
  if(action==='settings'){await select('settings');show();return}
  if(action==='alert'){
    if(!pet?.state().items.some(item=>item.id===id))throw Error('提醒已更新，请重试。')
    return pet.action('open',id)
  }
  if(action==='repo'){
    const git=catalog.find(t=>installed[t.id]?.enabled&&!installed[t.id].web&&t.contributes?.provides==='git')
    if(!git || !(gitState.repos||[]).some(repo=>repo.path===id))throw Error('仓库已变化，请重试。')
    await select(git.id);contextFor(git.id,{project:id});show();return
  }
  const tool=catalog.find(t=>t.id===id&&installed[id]?.enabled)
  if(!tool)throw Error('插件已停用或卸载。')
  if(action==='session'){
    const item=(live.get(id)?.preview||[]).find(s=>s.id===extra?.id && s.agent===extra?.agent)
    if(tool.contributes?.provides!=='session'||!item)throw Error('会话已变化，请重试。')
    await select(id);contextFor(id,{id:item.id,agent:item.agent,fromTray:true});show();return
  }
  if(action==='tool'){
    if(tool.nativeTui&&!installed[id].web)await openTerminal(id,settings.project,[],true)
    else await select(id)
    show();return
  }
  throw Error('无效操作。')
}
function trayMenu(){
  const tools=catalog.filter(row=>installed[row.id]?.enabled && !installed[row.id].web).map(row=>{
    if(row.contributes?.provides!=='session')return row
    const tool=live.get(row.id)
    const current=installed[row.id]
    try {
      const manifest=tool?.manifest||readManifest(locationFor(row.id,current),row.id,current.version)
      return {...row,preview:tool?.preview,views:manifest.methods.includes('list-view')}
    }catch{return row}
  })
  const jobs=new Map(Object.entries(gitState.jobs||{}))
  const git=tools.find(t=>t.contributes?.provides==='git')
  const repos=trayEntries(gitState.repos||[],jobs,()=>git?open(git.id):show())
  async function open(id,view,session){
    show()
    try {
      await select(id)
      if(id==='settings'&&view==='updates')win.webContents.send('settings-section','updates')
      const tool=live.get(id)
      if(!tool || active!==id || tool.manifest.contributes?.provides!=='session')return
      const wc=tool.view.webContents
      if(view && tool.manifest.methods.includes('list-view'))wc.send('tool:session-view',view)
      if(session)wc.send('tool:project',{...session,fromTray:true})
    } catch(error) { dialog.showErrorBox(pkg.productName,error.message) }
  }
  const rows=require('./tray-panel.cjs').panel({
    product:pkg.productName,desk,show,open,tools,repos,
    running:[...jobs.values()].filter(job=>job.running).length,
    restart:()=>{restarting=true;app.quit()},quit:()=>app.quit()
  })
  if(pet)rows.splice(rows.length-4,0,{label:'桌面宠物',type:'checkbox',checked:pet.state().enabled,
    click:()=>host('pet','enabled',!pet.state().enabled).catch(()=>show())})
  if(catalog.some(t=>autoCandidate(t,installed[t.id])))
    rows.splice(1,0,{label:'查看插件更新说明',click:()=>open('plugins')})
  if(availableVersion)rows.splice(1,0,{label:'查看应用更新说明 · v'+availableVersion,click:()=>open('settings','updates')})
  return Menu.buildFromTemplate(rows)
}
function refreshTray(){
  if(!tray)return
  tray.setToolTip(pkg.productName)
  quick?.refresh()
  if(process.platform!=='win32')tray.setContextMenu(trayMenu())
}
function layout(){
  const [width,height]=win.getContentSize()
  const x=desk?72:0,y=44
  for(const [id,{view}] of live){
    if(!view)continue
    view.setBounds({x,y,width:Math.max(1,width-x),height:Math.max(1,height-y-26)})
    view.setVisible(active===id && !errors.has(id))
  }
}
function harden(wc){
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-attach-webview',e=>e.preventDefault())
  wc.session.setPermissionRequestHandler((_wc,_perm,done)=>done(false))
}
function native(manifest,action,value){
  if(manifest.id===participants.git && manifest.type!=='web' && (action==='linked-archive'||action==='linked-check'))return linked.gate(action,value)
  const permission={directory:'dialogs',confirm:'dialogs',trash:'trash',copy:'copy','copy-image':'copy',external:'external'}[action]
  if(!permission || !manifest.permissions.includes(permission)) throw Error('操作未授权')
  if(action==='directory')return dialog.showOpenDialog(win,value)
  if(action==='confirm')return dialog.showMessageBox(win,value)
  if(action==='trash')return shell.trashItem(value)
  if(action==='copy')return clipboard.writeText(value)
  if(action==='copy-image')return require('./image-clipboard.cjs').copyImage(value,{clipboard,ClipboardItem,nativeImage})
  if(action==='external' && /^https?:\/\//i.test(value))return shell.openExternal(value)
  throw Error('链接无效')
}
async function stop(id){
  const tool=live.get(id)
  if(!tool)return
  live.delete(id)
  pet?.stopped(id)
  await tool.lifetime.dispose()
  if(id===scheduledId){gitState={};refreshTray()}
}
function locationFor(id,item){
  if(!semver.valid(item.version)||semver.valid(item.version)!==item.version)throw Error('版本无效')
  return item.local?path.join(pluginDir,id,item.version):path.join(bundled,id)
}
const starting=new Map()
async function start(id,item=installed[id],background=false){
  const pending=starting.get(id)
  if(pending){await pending;return start(id,item,background)}
  if(live.get(id)?.view || (background && live.has(id)))return
  const task=activateTool(id,item,background)
  starting.set(id,task)
  try{await task}finally{starting.delete(id)}
}
async function activateTool(id,item,background){
  const root=locationFor(id,item)
  const existing=live.get(id)
  const manifest=existing?.manifest||readManifest(root,id,item.version,item.web)
  if(background&&!onStartup(item,manifest))return
  errors.delete(id)
  const lifetime=existing?.lifetime||await activate()
  const tool=existing||{manifest,lifetime}
  live.set(id,tool)
  function failed(message){
    if(live.get(id)!==tool)return
    errors.set(id,message)
    stop(id).finally(notify)
  }
  function attach(){
    const split=manifest.contributes?.split
    const view=new WebContentsView({webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,
      additionalArguments:[...(split?['--desk-split='+Number(split)]:[]),...(desk&&participant(id)&&manifest.contributes?.linkedCleanup===1?['--linked-cleanup']:[])],partition:item.web?'web-'+require('node:crypto').randomUUID():'persist:'+id,preload:path.join(__dirname,item.web?'web-preload.cjs':'plugin-preload.cjs')}})
    const wc=view.webContents
    tool.view=view
    harden(wc)
    view.setVisible(false)
    win.contentView.addChildView(view)
    lifetime.own(()=>{
      if(!win.isDestroyed())win.contentView.removeChildView(view)
      if(!wc.isDestroyed())wc.close()
    })
    const crash=()=>failed('页面意外退出')
    wc.on('render-process-gone',crash)
    lifetime.own(()=>wc.off('render-process-gone',crash))
    return wc
  }
  function event(name,value){
    if(live.get(id)!==tool)return
    if(name==='assistant' && !item.web && manifest.contributes?.events?.includes('assistant')){
      pet?.event(id,manifest.name,value)
      return
    }
    if(id===participants.git && name==='cleanup-progress'){
      linked.progress(value.items)
      if(!linked.state?.busy)pet?.tasks(id,value.items)
    }
    if(id===scheduledId && name==='state'){gitState=value;pet?.git(id,value);refreshTray();notify()}
    if(name==='notes-changed' && id===participants.session)void pet?.refreshNote(value,true)
    if(name==='pet-selection' && id===participants.session){
      if(active===id&&(smoke||win.isFocused())){petSelection=value;pet?.selection()}
      return
    }
    if(name==='session-tray' && manifest.contributes?.provides==='session'){
      tool.preview=value
      refreshTray()
      return
    }
    tool.view?.webContents.send('tool:'+name,value)
  }
  try{
    if(item.web){
      attach()
      await require('./web-view.cjs').mount(tool,root,item,win,()=>live.get(id)===tool&&active===id&&win.isFocused())
      return
    }
    if(!existing){
      tool.service=await connect({root,manifest,dir:path.join(config,id),cache:path.join(cache,id),legacy,worker,
        native:(action,value)=>native(manifest,action,value),event,failed})
      lifetime.own(()=>tool.service.close())
    }
    if(background)return
    const wc=attach()
    if(id===scheduledId)event('state',(await tool.service.call('initial')).state)
    if(manifest.contributes?.migrateMode && legacyMode!==null)await tool.service.call('mode',legacyMode!=='false',true)
    if(!smoke && id===participants.session && item.enabled && manifest.contributes?.linkedCleanup===1)
      await tool.service.call('codex-hooks','ensure').catch(()=>{})
    await wc.loadFile(path.join(root,manifest.ui))
    for(let tries=0;tries<60;tries++){
      if(await wc.executeJavaScript("!!window.desk && !!document.body.innerText.trim()")){if(settings.project)contextFor(id,{project:settings.project,initial:true});if(id===participants.session)pet?.session();return}
      await delay(100)
    }
    throw Error('页面未能启动')
  }catch(e){await stop(id);throw e}
}
async function select(id){
  if(pluginJob===id && ['applying','rollback'].includes(pluginProgress.get(id)?.phase))id='plugins'
  if(!pinned.has(id) && !installed[id]?.enabled)throw Error('请先启用插件')
  active=id
  if(id!==participants.session){petSelection=null;pet?.selection()}
  if(id==='settings')autoStart=login.read()
  if(!pinned.has(id)&&settings.lastTool!==id){
    settings.lastTool=id
    save(settingsFile,settings)
  }
  layout();notify()
  if(!pinned.has(id)){
    try{
      await start(id);layout();live.get(id)?.view.webContents.focus()
      if(id===participants.session)live.get(id)?.view.webContents.send('tool:pet-context-request')
    }
    catch(e){errors.set(id,e.message)}
  }
  notify()
}
function persist(){
  if(desk)save(inventory,{installed,catalog})
  pet?.session()
}
async function grant(entry){
  if(smoke)return false
  const result=await dialog.showMessageBox(win,{title:'网页插件权限',message:entry.name+' 请求写入剪贴板',
    detail:'每次复制都会显示内容并再次确认。暂不授权仍可使用其他功能。',buttons:['暂不授权','允许'],cancelId:0,defaultId:0})
  return result.response===1
}
async function manage(action,id,automatic=false){
  if(linked.state?.busy && participant(id))throw Error('请等待关联清理结束')
  const entry=catalog.find(x=>x.id===id)
  if(starting.has(id))throw Error('插件启动中，请稍后重试')
  if(!entry || !desk || pinned.has(id))throw Error('未知插件')
  const old=installed[id]
  if(action==='unlock'&&old?.version){old.locked=false;persist();return}
  if(action==='lock'&&old?.version){
    if(!old.local&&!old.locked){
      const copy=locationFor(id,{...old,local:true})
      fs.cpSync(locationFor(id,old),copy,{recursive:true})
      readManifest(copy,id,old.version)
      old.local=true
    }
    old.locked=!old.locked
    persist();return
  }
  if(action==='permission'&&old?.web&&old.permissions.includes('clipboard.write')){
    if(old.grants.length)old.grants=[]
    else if(await grant(entry))old.grants=['clipboard.write']
    persist();return
  }
  if(live.get(id)?.service?.pending.size || (id===scheduledId&&jobs().some(j=>j.busy)))throw Error('请等待操作完成')
  if(['disable','remove','install'].includes(action)&&[...terminals.tabs.values()].some(t=>t.tab.tool===id))throw Error('请先关闭此工具正在运行的终端')
  if(action==='disable'||action==='remove'){
    await stop(id);errors.delete(id)
    installed[id]=action==='remove'?{removed:true}:{...old,enabled:false}
    persist()
    pluginProgress.delete(id)
    if(action==='remove')fs.rmSync(path.join(pluginDir,id),{recursive:true,force:true})
    return
  }
  if(action==='enable'){
    const enabled={...old,enabled:true}
    const manifest=readManifest(locationFor(id,enabled),id,enabled.version,enabled.web)
    await start(id,enabled,active!==id&&onStartup(enabled,manifest))
    old.enabled=true
    persist();layout();return
  }
  if(old?.locked)throw Error('请先解除版本锁定')
  if(action!=='install')throw Error('不支持的操作')
  if(old?.version&&!semver.gt(entry.version,old.version))throw Error('已是最新版')
  const builtin=builtins.find(x=>x.id===id&&x.version===entry.version)
  const next={version:entry.version,enabled:old?.version?old.enabled:true,local:!builtin,web:!!entry.web,sha256:entry.sha256}
  if(old?.version){const {previous,...prev}=old;next.previous=prev}
  const target=locationFor(id,next)
  if(!builtin){
    const started=Date.now()
    let last=0
    const progress=(size,total)=>{
      const now=Date.now()
      if(now-last<150 && size!==total)return
      last=now
      pluginStatus(id,'downloading','正在下载',transfer(size,total,size*1000/Math.max(100,now-started)))
    }
    pluginStatus(id,'downloading','正在下载')
    const bytes=smoke?require('./smoke.cjs').download(entry):await (entry.web?community.download:download)(entry,progress)
    pluginStatus(id,'verifying','校验 SHA256 和兼容性')
    const stage=target+'.partial'
    try{
      fs.rmSync(stage,{recursive:true,force:true})
      const checked=unpack(bytes,entry,stage)
      if(automatic){
        const oldManifest=readManifest(locationFor(id,old),id,old.version)
        if(checked.permissions.some(p=>!oldManifest.permissions.includes(p)))throw Error('新版本申请额外权限，请手动更新')
      }
      if(entry.web){
        next.permissions=checked.permissions
        next.grants=(old?.grants||[]).filter(p=>checked.permissions.includes(p))
        if(checked.permissions.includes('clipboard.write')&&!old?.permissions?.includes('clipboard.write')&&await grant(entry)){
          next.grants=['clipboard.write']
        }
      }
      fs.rmSync(target,{recursive:true,force:true})
      fs.renameSync(stage,target)
    }finally{fs.rmSync(stage,{recursive:true,force:true})}
  }
  if(live.get(id)?.service?.pending.size || (id===scheduledId&&jobs().some(j=>j.busy)))throw Error('请等待操作完成后重试')
  if(quitting||installing||linked.state?.busy||[...terminals.tabs.values()].some(t=>t.tab.tool===id))throw Error('工具正在使用，请稍后重试')
  const loaded=live.has(id)
  if(loaded && !old?.web && live.get(id).service){
    const status=await live.get(id).service.call('$status')
    if(status.clients>1||status.busy){
      if(automatic)return false
      throw Error('另一窗口或后台任务正在使用插件，结束后再重试')
    }
  }
  if(automatic && !idleForPlugins())return false
  if(linked.state?.busy||[...terminals.tabs.values()].some(t=>t.tab.tool===id))throw Error('工具正在使用，请稍后重试')
  if(live.get(id)?.service?.pending.size || (id===scheduledId&&jobs().some(j=>j.busy)))throw Error('工具忙，请稍后重试')
  pluginStatus(id,'applying','正在切换版本')
  await stop(id)
  if(loaded&&!old?.web)await delay(2700)
  try{
    if(next.enabled)await start(id,next)
    installed[id]=next
    persist()
    layout()
  }catch(e){
    pluginStatus(id,'rollback','启动失败，正在恢复')
    await stop(id)
    installed[id]=old
    if(old?.enabled){
      if(!old.web)await delay(2700)
      try{await start(id);layout()}catch(err){errors.set(id,err.message)}
    }
    throw Error('未切换版本，已保留原配置。'+e.message)
  }
}

function pluginStatus(id,phase,text,transfer=null){
  pluginProgress.set(id,{phase,text,transfer,at:Date.now()})
  const status={error:'failed',done:'success',waiting:'done',verifying:'review'}[phase]||'working'
  pet?.post('plugin:'+id,'插件更新',status,{page:'plugins',plugin:id},{detail:id,progress:transfer?.percent})
  notify()
}
async function refreshCatalog(includeCommunity){
  if(checkingCatalog||pluginJob)return
  checkingCatalog=true
  official=[]
  catalogError=''
  notify()
  try{
    const rows=await discover()
    for(const [id,p] of pluginProgress)if(p.phase==='done'||p.phase==='error'&&rows.some(r=>r.id===id&&r.version!==catalog.find(c=>c.id===id)?.version))pluginProgress.delete(id)
    catalog=merge(catalog,rows)
    official=rows
    const fresh=rows.filter(row=>autoCandidate(row,installed[row.id])&&previews.record(row.id,row.version))
    if(fresh.length)announce('plugins',fresh.map(t=>t.name+' '+installed[t.id].version+' → '+t.version).join('\n'))
    refreshTray()
    catalogChecked=Date.now()
    persist()
    if(includeCommunity){
      catalog=merge(catalog,await community.discover())
      persist()
    }
  }catch{
    catalogError='目录刷新未完成，保留已验证的版本。请检查网络并重试。'
  }finally{checkingCatalog=false;notify()}
}
function idleForPlugins(){
  return desk && !quitting && !installing && !working && !checkingCatalog && !inUse() &&
    settings.updates.autoPlugins===true && !win.isVisible() && powerMonitor.getSystemIdleTime()>=300
}
async function installPlugin(id,automatic=false){
  if(pluginJob||checkingCatalog)throw Error('请等待当前更新完成')
  pluginJob=id
  pluginStatus(id,'preparing','正在准备')
  try{
    const changed=await manage('install',id,automatic)
    if(changed===false)pluginStatus(id,'waiting','等待托盘空闲或其他窗口退出')
    else pluginStatus(id,'done','已安装 v'+installed[id].version)
  }catch(e){
    pluginStatus(id,'error',e.message || '更新失败，请重试')
    if(!automatic)throw e
  }finally{pluginJob='';notify()}
}
async function updateOnePlugin(rows=official){
  if(pluginJob||!idleForPlugins())return
  const item=rows.find(row=>{
    const prior=pluginProgress.get(row.id)
    if(prior?.phase==='waiting' && Date.now()-prior.at<300000)return false
    const entry=catalog.find(t=>t.id===row.id)
    return entry && !entry.web && row.sha256===entry.sha256 && row.version===entry.version &&
      autoCandidate(row,installed[row.id]) && pluginProgress.get(row.id)?.phase!=='error'
  })
  if(!item || !previews.ready(item.id,item.version))return
  // A standalone Git client can have a cleanup running outside the visible schedule.
  const scheduler=live.get(scheduledId)?.service
  if(scheduler && (await scheduler.call('$status')).busy)return
  if(!pluginJob && idleForPlugins() && catalog.some(t=>t.id===item.id && t.sha256===item.sha256) && autoCandidate(item,installed[item.id]))await installPlugin(item.id,true)
}
function setUpdate(state,text,progress=null){
  if(desk && state==='error' && update!=='error')announce('settings','更新失败，可在 GitHub 下载最新安装包。',true)
  update=state;updateText=text;appTransfer=progress
  const status={ready:'waiting',error:'failed',available:'waiting',downloading:'working',applying:'working'}[state]
  if(status)pet?.post('desk','应用更新',status,{page:'settings'},{progress:progress?.percent})
  if(state==='checking')availableVersion=''
  if(['latest','available','ready'].includes(state))appChecked=Date.now()
  notify()
}
async function installUpdate(restart=true){
  if(installing||quitting)return
  if(busy()||working||update!=='ready')throw Error('任务完成后再重试')
  installing=true
  setUpdate('applying','正在准备重启…')
  try{
    for(const {service} of live.values()){
      if(!service||!service.close)continue
      const status=await service.call('$status')
      if(status.busy||status.clients>1)throw Error('另一窗口仍在使用工具，请等待任务完成并退出另一应用')
    }
    if(busy()||working)throw Error('任务完成后再重试')
    quitting=true
    await Promise.all([...live.keys()].map(stop))
    await delay(800)
    autoUpdater.quitAndInstall(true,restart)
  }catch(error){
    quitting=false
    setUpdate('error',error.message || '更新失败')
    throw error
  }finally{installing=false}
}
const appRepo='harness-desk'
let appNotes=''
async function getNotes(info){
  const fallback=typeof info.releaseNotes==='string'?info.releaseNotes:''
  appNotes=fallback.replace(/<\/(p|li|h\d)>/gi,'\n').replace(/<[^>]*>/g,'').trim().slice(0,6000)
  try{
    const tag='v'+info.version
    const res=await fetch('https://api.github.com/repos/hongmengchen/'+appRepo+'/releases/tags/'+encodeURIComponent(tag),{signal:AbortSignal.timeout(8000)})
    if(!res.ok)return
    const release=await res.json()
    if(release.tag_name===tag && info.version===availableVersion && release.body){
      appNotes=release.body.trim().slice(0,6000)
      notify()
    }
  }catch{} // Keep the updater's feed summary when the API is offline.
}
function initUpdates(){
  autoUpdater.autoDownload=settings.updates.autoDownload
  autoUpdater.autoInstallOnAppQuit=false
  autoUpdater.on('checking-for-update',()=>setUpdate('checking','正在检查更新…'))
  autoUpdater.on('update-available',info=>{
    availableVersion=info.version
    getNotes(info)
    if(previews.record('app:desk',info.version))announce('settings',pkg.productName+' '+pkg.version+' → '+info.version)
    refreshTray()
    setUpdate(autoUpdater.autoDownload?'downloading':'available',autoUpdater.autoDownload?'正在下载':'有新版本可用')
  })
  autoUpdater.on('update-not-available',()=>setUpdate('latest','已是最新版本'))
  autoUpdater.on('download-progress',info=>setUpdate('downloading','正在下载',transfer(info.transferred,info.total,info.bytesPerSecond)))
  autoUpdater.on('update-downloaded',()=>setUpdate('ready','更新已就绪'))
  autoUpdater.on('error',()=>{
    if(quitting){
      quitting=false
      select(active).catch(()=>{})
      show()
    }
    setUpdate('error','更新失败，当前版本仍可使用，请检查网络后重试')
  })
  if(!app.isPackaged)return
  const check=()=>{
    if(desk && !quitting)refreshCatalog(false)
    if(['idle','error','latest'].includes(update))autoUpdater.checkForUpdates().catch(()=>{})
  }
  check()
  setInterval(check,4*3600000).unref()
  setInterval(()=>{
    if(!installing&&!working&&!busy()&&canAutoInstall({platform:process.platform,packaged:true,downloaded:update==='ready',
      enabled:settings.updates.autoInstall&&previews.ready('app:desk',availableVersion),windowVisible:win.isVisible(),idleSeconds:powerMonitor.getSystemIdleTime(),
      jobs:jobs(),settingsWriting:0,quitting}))installUpdate().catch(()=>{})
    else updateOnePlugin().catch(()=>{})
  },60000).unref()
}
async function host(action,id,value){
  if(action==='state')return snapshot()
  if(action==='update-download' && desk)return shell.openExternal('https://github.com/hongmengchen/harness-desk/releases/latest')
  if(action==='release'){
    const target=id===appRepo?availableVersion:catalog.find(t=>!t.web&&t.id===id&&/^[a-z][a-z0-9-]{1,55}$/.test(id))?.version
    if(!target||value!==target)throw Error('版本已变化，请重新检查')
    return shell.openExternal('https://github.com/hongmengchen/'+id+'/releases/tag/v'+encodeURIComponent(target))
  }
  if(pet && !quitting && !installing){
    if(action==='pet-action')return pet.action(id,value)
    if(action==='pet'){
      await pet.change(id,value)
      refreshTray()
      return
    }
  }
  if(desk && action==='linked-run' && active==='linked')return linked.execute(value)
  if(action==='copy'&&typeof value==='string'&&value.length<=1e6)return clipboard.writeText(value)
  if(action==='paste')return clipboard.readText().slice(0,1e6)
  if(action==='close-terminal'){
    if(!terminals.tabs.has(id))return true
    if(!await approved('关闭终端？','正在运行的任务将被终止。'))return false
    await terminals.close(id);return true
  }
  if(working||installing||quitting)throw Error('请等待当前操作完成')
  if(desk && action==='discover')return refreshCatalog(true)
  if(desk && action==='install')return installPlugin(id)
  if(pluginJob && !['select','setting','copy','paste'].includes(action))throw Error('请等待插件更新完成')
  if(action==='update'){
    if(!app.isPackaged)throw Error('安装版支持应用内更新')
    if(['checking','downloading','applying'].includes(update))return
    if(update==='ready')await installUpdate()
    else try{
      if(update==='available'){
        setUpdate('downloading','正在下载')
        await autoUpdater.downloadUpdate()
      }else await autoUpdater.checkForUpdates()
    }catch{setUpdate('error','更新失败，请检查网络后重试')}
    return
  }
  working=action;notify()
  try{
    if(action==='select')await select(id)
    else if(desk&&action==='terminal')return await openTerminal(id)
    else if(desk&&action==='project'){
      const result=id==='clear'?{filePaths:['']} : await dialog.showOpenDialog(win,{properties:['openDirectory']})
      if(result.canceled)return
      settings.project=result.filePaths[0]
      save(settingsFile,settings)
      for(const key of live.keys())contextFor(key,{project:settings.project,initial:false})
    }
    else if(action==='setting'){
      if(id==='autoStart'){
        try{login.set(value)}finally{autoStart=login.read()}
        return
      }
      if(id==='theme'&&['system','dark','light'].includes(value))settings.theme=nativeTheme.themeSource=value
      if(['autoDownload','autoInstall','onExit','autoPlugins'].includes(id)&&typeof value==='boolean')settings.updates[id]=value
      autoUpdater.autoDownload=settings.updates.autoDownload
      save(settingsFile,settings)
    }else await manage(action,id)
  }finally{working='';notify()}
}
function merge(base,extra){
  const rows=new Map(base.map(x=>[x.id,x]))
  for(const item of validate(extra)){
    if(rows.has(item.id)&&!!rows.get(item.id).web!==!!item.web)continue
    if(!pinned.has(item.id)&&(!rows.has(item.id)||semver.gte(item.version,rows.get(item.id).version)))rows.set(item.id,item)
  }
  return [...rows.values()]
}
async function init(){
  if(smoke)require('./smoke.cjs').seed(legacy)
  autoStart=login.read()
  const old=desk&&!fs.existsSync(settingsFile)?read(legacy,{}):{}
  settings=read(settingsFile,{theme:'system',updates:{autoDownload:old.updates?.autoDownload!==false,autoInstall:old.updates?.autoInstall===true}})
  settings.updates={autoDownload:true,autoInstall:false,onExit:true,autoPlugins:false,...settings.updates}
  save(settingsFile,settings)
  nativeTheme.themeSource=settings.theme
  builtins=desk?validate(require('../plugins/index.json')).filter(x=>x.builtin):[read(path.join(bundled,pkg.name,'plugin.json'))]
  scheduledId=builtins.find(x=>x.contributes?.schedule)?.id
  const local=desk?read(inventory,{}):{}
  catalog=desk?merge(merge(require('../plugins/index.json'),community.select(require('../plugins/community.json'))),local.catalog||[]):builtins
  installed=local.installed||{}
  for(const item of builtins){
    const prev=installed[item.id]
    if(prev?.locked&&prev.local)continue
    if(!prev || (!prev.removed&&(!prev.local||semver.gte(item.version,prev.version))))installed[item.id]={version:item.version,enabled:prev?.enabled??true}
  }
  if(testingStartup){
    require('./smoke.cjs').seedBackground({catalog,installed,pluginDir,config})
  }
  persist()
  Menu.setApplicationMenu(null)
  win=new BrowserWindow({width:1240,height:812,minWidth:desk?970:880,minHeight:620,title:pkg.productName,
    show:false,icon:path.join(__dirname,'../assets/icon.png'),
    webPreferences:{backgroundThrottling:!smoke,sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}})
  harden(win.webContents)
  ipcMain.on('terminal-input',(e,id,data)=>{
    if(e.sender===win.webContents&&e.senderFrame===e.sender.mainFrame&&active==='terminal'&&data)terminals.send(id,data)
  })
  ipcMain.handle('route',route)
  ipcMain.handle('linked',async(e,action,data)=>{
    const source=participant(active),tool=live.get(active)
    if(!desk || !source || !tool || e.sender!==tool.view?.webContents || e.senderFrame!==e.sender.mainFrame ||
       tool.manifest.type==='web'||tool.manifest.contributes?.linkedCleanup!==1 || installing || quitting)throw Error('未授权的清理入口')
    if(action==='counts' && source==='git')return linked.counts(data.folder)
    if(action!=='review'||linked.state?.busy)throw Error('请等待当前关联任务结束')
    if(!Object.values(participants).every(id=>installed[id]?.enabled && !installed[id].web && live.get(id)?.manifest.contributes?.linkedCleanup===1))
      throw Error('请在插件中心启用会话 1.8+ 和分支 1.4+')
    await select('linked')
    await linked.review(source,data)
  })
  ipcMain.handle('host',(e,...args)=>{
    if(e.sender!==win.webContents||e.senderFrame!==e.sender.mainFrame)throw Error('无效窗口')
    return host(...args)
  })
  ipcMain.handle('web-ready',e=>{
    const tool=[...live.values()].find(x=>x.view?.webContents===e.sender)
    if(tool?.ready&&e.senderFrame===e.sender.mainFrame)tool.ready()
  })
  ipcMain.handle('plugin',(e,method,...args)=>{
    const tool=[...live.values()].find(x=>x.view?.webContents===e.sender)
    if(quitting||installing)throw Error('正在更新')
    if(!tool)return // A renderer may send its final request while being detached.
    if(e.senderFrame!==e.sender.mainFrame||!tool.manifest.methods.includes(method)||/^(git\.cleanup\.|session\.)/.test(method)|| (method==='codex-hooks'&&args[0]==='ensure'))throw Error('未授权的方法')
    return tool.service.call(method,...args)
  })
  win.on('resize',layout)
  win.on('focus',()=>{if(active===participants.session)live.get(active)?.view?.webContents.send('tool:pet-context-request')})
  win.on('close',e=>{
    if(quitting)return
    e.preventDefault()
    if(tray)win.hide()
    else app.quit()
  })
  if(desk){
    pet=require('./pet.cjs').createPet({root:config,cache,read,save,notify,win,smoke,harden,
      canReadSessions:()=>installed[participants.session]?.enabled&&!installed[participants.session].web,
      canConfigurePlugin:id=>!!installed[id]?.version&&!installed[id].web,
      announced:(provider,id,revision)=>{
        const tool=live.get(participants.session)
        if(tool?.manifest.methods?.includes('session.announced'))return tool.service?.call('session.announced',provider,id,revision)
      },
      reminder:(provider,id)=>{
        const tool=live.get(participants.session)
        if(tool?.manifest.methods?.includes('session.reminder'))return tool.service?.call('session.reminder',provider,id)
      },
      signals:since=>{
        const tool=live.get(participants.session)
        if(tool?.manifest.methods?.includes('session.signals'))return tool.service?.call('session.signals',since)
      },
      sessionTitle:(agent,id)=>live.get(participants.session)?.preview?.find(s=>s.agent===agent&&s.id===id)?.title?.slice(0,80),
      selectedSession:()=>active===participants.session&&(smoke||win.isFocused())?petSelection:null,
      contextSearch:(query,provider)=>{
        const tool=live.get(participants.session)
        if(!installed[participants.session]?.enabled||installed[participants.session]?.web||!tool?.manifest.methods?.includes('session.context'))throw Error('请更新并启用会话插件')
        return tool.service.call('session.context','search',{query,provider})
      },
      contextSummary:(provider,id)=>{
        const tool=live.get(participants.session)
        if(!installed[participants.session]?.enabled||installed[participants.session]?.web||!tool?.manifest.methods?.includes('session.context'))throw Error('请更新并启用会话插件')
        return tool.service.call('session.context','summary',{provider,id})
      },
      open:async({page,session,agent,project,pluginAlert,focusNote,section})=>{
        if(quitting||installing)return
        if(!smoke)show()
        if(!pinned.has(page)&&!installed[page]?.enabled)return select('plugins')
        // The source is determined by the worker connection, never by the event payload.
        if(pluginAlert && !installed[page]?.web && catalog.some(t=>t.id===page&&t.nativeTui)
          && live.get(page)?.manifest.entries?.tui){
          return openTerminal(page,'',[],true)
        }
        await select(page)
        if(page==='settings'&&section==='personalization')win.webContents.send('settings-section',section)
        if(agent){
          if(!live.get(page)?.service)throw Error('会话插件尚未就绪')
          contextFor(page,{agent,id:session,fromTray:true,fromPet:true,...(focusNote && {focusNote:true})})
        }
        if(project)contextFor(page,{project})
      }
    })
    await pet.init()
  }
  if((!smoke||process.env.HD_TRAY_SMOKE==='1') && (desk||pkg.name===scheduledId)){
    tray=new Tray(path.join(__dirname,'../assets/icon.ico'))
    if(desk){
      quick=require('./tray-quick.cjs').createQuickPanel({tray,state:quickState,action:quickAction,harden})
      tray.on('click',()=>quick.toggle())
    }else tray.on('click',show)
    if(process.platform==='win32')tray.on('right-click',()=>{quick?.hide();tray.popUpContextMenu(trayMenu())})
    refreshTray()
  }
  await win.loadFile(path.join(__dirname,'../shell/index.html'))
  legacyMode=desk?await win.webContents.executeJavaScript("localStorage.getItem('harnessDesk.finalMessages')"):null
  if(!smoke && !(tray && desk && process.argv.includes('--start-in-tray')))show()
  if(scheduledId&&installed[scheduledId]?.enabled){
    try{await start(scheduledId)}catch(e){errors.set(scheduledId,e.message)}
  }
  await host('select',installed[settings.lastTool]?.enabled?settings.lastTool:catalog.find(x=>installed[x.id]?.enabled)?.id||'plugins')
  if(desk && installed[participants.session]?.enabled && !installed[participants.session].web){
    try{await start(participants.session)}catch(e){errors.set(participants.session,e.message)}
  }
  if(desk){
    // Read installed manifests, never grant activation based on a newer catalog version.
    await Promise.all(catalog.map(async ({id,web})=>{
      const item=installed[id]
      if(web||!item?.enabled||item.web||live.has(id)||errors.has(id))return
      try{await start(id,item,true)}catch(err){errors.set(id,err.message)}
    }))
    notify()
  }
  if(desk&&!smoke)control=require('./bridge.cjs').serve(dir,async(action,id)=>{
    if(action==='refresh-local'){if(!locals(dir).find(e=>e.id===id)?.enabled)await terminals.shutdown(id);notify();return}
    if(action==='lock'&&installed[id]?.locked)return
    if(action==='disable'||action==='remove'){if(active===id)await host('select','plugins')}
    await host(action,id)
  })
  initUpdates()
  if(smoke){
    const labels=trayMenu().items.map(item=>item.label)
    if(process.env.HD_TRAY_SMOKE==='1'){
      if(!tray || !quick || !tray.listenerCount('right-click'))throw Error('托盘入口不可用')
      tray.emit('click')
      for(let i=0;i<100&&!quick.window()?.isVisible();i++)await delay(50)
      if(!quick.window()?.isVisible())throw Error('快捷面板未显示')
      for(let i=0;i<100&&!await quick.window().webContents.executeJavaScript("document.querySelector('#status')?.textContent");i++)await delay(50)
      if(!await quick.window().webContents.executeJavaScript("document.querySelector('#status')?.textContent.includes('插件')"))throw Error('快捷面板未加载')
      quick.hide()
    }
    if(!labels.includes('设置') || !labels.includes('重启') || !labels.includes('退出 '+pkg.productName))throw Error('托盘菜单不完整')
    if(builtins.some(x=>x.contributes?.provides==='session' && x.methods?.includes('list-view')) && !labels.includes('会话 · 最近更新'))throw Error('托盘缺少会话视图')
    if(testingStartup)await require('./smoke.cjs').checkBackground({win,live,host,pet,terminals})
    else await require('./smoke.cjs').run({win,live,host,catalog,desk,dir,config,legacy,select,installed,updateOnePlugin,previews,pet})
    app.exit(0)
  }
}
if(!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>{if(win)show()})
  app.on('before-quit',e=>{
    if(!quitting && update==='ready' && settings.updates.onExit!==false && !working && !busy()){
      e.preventDefault()
      installUpdate(restarting).catch(()=>{
        // Leave the shared worker alive. The other client still owns it.
        quitting=true
        app.quit()
      })
      return
    }
    if(!quitting && (pluginJob || linked.state?.busy || jobs().some(j=>j.busy))){
      e.preventDefault()
      restarting=false
      dialog.showMessageBox(win,{message:'正在更新插件或执行任务，请在操作完成后退出。'})
      return
    }
    if(!quitting&&terminals.tabs.size){
      e.preventDefault()
      approved(restarting?'重启 Harness Desk？':'退出 Harness Desk？','所有活动终端将关闭。').then(async ok=>{
        if(ok){quitting=true;await terminals.shutdown();app.quit()}else restarting=false
      })
      return
    }
    if(restarting){restarting=false;app.relaunch()}
    quick?.dispose()
    pet?.dispose()
    control?.close()
    quitting=true
    for(const id of live.keys())stop(id).catch(()=>{})
  })
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(init).catch(e=>{
    console.error(e)
    if(!smoke)dialog.showErrorBox(pkg.productName,e.message)
    app.exit(1)
  })
}
