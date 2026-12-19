const fs=require('node:fs')
const path=require('node:path')
const {app,BrowserWindow,screen,ipcMain,dialog,powerMonitor,shell}=require('electron')
const {Inbox,watchSessions}=require('./pet-events.cjs')
const {loadPack}=require('./pet-pack.cjs')
const defaults={enabled:false,size:112,look:true,fixed:false,reduced:false,private:true,
  waiting:true,failed:true,completed:true,mutedUntil:0,awareness:false,codexDebug:false}
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))

exports.createPet=({root,cache,read,save,notify,open,win,smoke,canReadSessions,signals,reminder,announced,sessionTitle,harden,contextSearch,contextSummary,selectedSession,canConfigurePlugin=()=>false})=>{
  const prefs=path.join(root,'assistant','settings.json')
  const builtin=path.join(__dirname,'../assets/pet/manifest.json')
  const folder=path.join(cache,'assistants')
  const hooks=path.join(cache,'harness-sessions')
  const opts={...defaults,pluginAlerts:{}}
  try {
    const saved=read(prefs,{})
    for(const k of Object.keys(defaults))if(typeof saved[k]===typeof defaults[k])opts[k]=saved[k]
    if(saved.pluginAlerts && typeof saved.pluginAlerts==='object' && !Array.isArray(saved.pluginAlerts))
      opts.pluginAlerts=Object.fromEntries(Object.entries(saved.pluginAlerts).filter(([id,value])=>/^[a-z][a-z0-9-]{1,55}$/.test(id)&&value===false))
    if(![80,112,144].includes(opts.size))opts.size=defaults.size
    if(Number.isInteger(saved.pos?.x)&&Number.isInteger(saved.pos?.y))opts.pos=saved.pos
    if(/^[a-f0-9]{64}$/.test(saved.custom)){
      opts.custom=saved.custom
      opts.name=String(saved.name||'自定义角色').slice(0,40)
    }
  }catch{} // Broken assistant preferences must not block the main window.
  const inbox=new Inbox(id=>opts.pluginAlerts[id]!==false)
  const syncTimes=new Map()
  const began=Date.now()
  let pet,pack,cleanupWatch,timer,context,locked=false,drag,ready=false,notice='',last='',ignored,testWindow=null
  let pickerFocused=false,pickerExpanded=false,pickerError='',nativeObserver
  function load(){
    try{
      if(/^[a-f0-9]{64}$/.test(opts.custom)){
        const item=loadPack(path.join(folder,opts.custom,'manifest.json'))
        if(item.hash!==opts.custom)throw Error()
        return item
      }
    }catch{notice='导入的角色文件不可用，已切换回砚青';delete opts.custom}
    return loadPack(builtin)
  }
  function state(){
    const view=context?.view(opts.private)
    if(view)view.pickerError=pickerError
    const target=context?.target()
    const signal=target&&inbox.items.get(target.agent+':'+target.session)
    if(view?.match)view.match.live=signal&&Date.now()-signal.at<15*60*1000?signal.status:'unknown'
    if(view&&opts.mutedUntil>Date.now())view.bubble=false
    return {...opts,sessions:!!canReadSessions(),name:pack?.name||opts.name||'砚青',notice,context:view||null,items:opts.enabled?inbox.view(opts):[]}
  }
  function render(force=false){
    if(!ready||!pet||pet.isDestroyed())return
    const s=state()
    const expand=!!s.context?.choosing
    if(expand!==pickerExpanded){pickerExpanded=expand;relocate()}
    if(pickerFocused&&!expand)pickerFocus(false)
    const value=JSON.stringify(s)
    if(force||value!==last){
      last=value
      pet.webContents.send('pet-state',s)
      notify()
    }
  }
  function post(...args){if(opts.enabled && inbox.post(...args))render()}
  async function refreshNote({provider,id},update=false){
    const target=context?.target()
    if(target?.agent===provider&&target.session===id)void context.refresh()
    const key=provider+':'+id, item=inbox.items.get(key)
    if(item?.status!=='done'||(update&&!item.target.focusNote))return
    const seq=item.check=(item.check||0)+1
    try{
      const note=await reminder(provider,id)
      if(inbox.items.get(key)===item && item.check===seq && canReadSessions()){
        inbox.annotate(item,note)
        render()
        if(!update && note?.count===0 && note.revision && !locked && ready && state().items.find(x=>x.bubble)?.id===item.id){
          await announced(provider,id,note.revision)
        }
      }
    }catch{} // Keep ordinary completion notices with older or offline plugins.
  }
  function session(){
    if(opts.enabled && canReadSessions()){
      if(!cleanupWatch)try{
        cleanupWatch=watchSessions(hooks,(agent,id,data)=>{
          if(!canReadSessions())return
          const detail=opts.private?undefined:sessionTitle(agent,id)
          if(inbox.session(agent,id,data,Date.now(),detail)){
            if(data.live==='done')void refreshNote({provider:agent,id})
            render()
          }
        },signals)
      }catch{notice='无法读取会话状态'}
    }else{
      cleanupWatch?.();cleanupWatch=null
      inbox.remove(x=>x.target.session)
      render()
    }
  }
  function setupContext(){
    context?.stop();context=null
    nativeObserver?.stop();nativeObserver=null
    if(!opts.enabled||!opts.awareness)return
    const {createContext,windowInfo,providerFor}=require('./pet-context.cjs')
    if(process.platform==='win32'&&!smoke){
      const script=app.isPackaged?path.join(process.resourcesPath,'pet-uia.ps1'):path.join(__dirname,'pet-uia.ps1')
      nativeObserver=require('./pet-uia.cjs').createNativeObserver({script})
    }
    context=createContext({
      readWindow:()=>{
        if(smoke)return testWindow
        if(process.platform!=='win32')throw Error('unsupported')
        const current=require('@cycatz/wininfo').active(),window=windowInfo(current)
        if(nativeObserver&&(!window||providerFor(window)!=='codex'))nativeObserver.stop()
        return current
      },
      search:(query,provider)=>contextSearch(query,provider),
      summary:(provider,id)=>contextSummary(provider,id),
      selected:()=>selectedSession(),
      native:nativeObserver?.current,
      debug:opts.codexDebug?require('./pet-codex.cjs').currentCodex:null,
      ownPid:process.pid,notify:()=>{render();notify()}
    })
    void context.poll()
  }
  function position(point){
    if(!pet)return
    const d=point?screen.getDisplayNearestPoint(point):screen.getPrimaryDisplay()
    const {x,y,width,height}=d.workArea
    const w=Math.min(width,pickerExpanded?420:344),h=Math.min(height,pickerExpanded?600:432)
    const size=opts.size
    const cx=clamp(point?.x??x+width-size,x+size/2+4,x+width-size/2-4)
    const cy=clamp(point?.y??y+height-size,y+size*.55+4,y+height-size*.55-4)
    const left=Math.round(clamp(cx-w/2,x,x+width-w))
    const top=Math.round(clamp(cy-h/2,y,y+height-h))
    pet.setBounds({x:left,y:top,width:w,height:h})
    opts.pos={x:Math.round(cx),y:Math.round(cy)}
    pet.webContents.send('pet-place',{x:cx-left,y:cy-top,direction:drag?.direction})
  }
  function relocate(){position(opts.pos)}
  function pickerFocus(value){
    if(!pet||pet.isDestroyed()||pickerFocused===value)return
    pickerFocused=value
    pet.setFocusable(value)
    if(value&&!smoke){pet.show();pet.focus()}
  }
  function hide(){locked=true;context?.pause();nativeObserver?.stop();pet?.hide()}
  function reveal(){locked=false;if(!smoke&&ready)pet?.showInactive()}
  function pass(value){
    if(!pet||ignored===value)return
    ignored=value
    pet.setIgnoreMouseEvents(value,value?{forward:true}:undefined)
  }
  function destroy(){
    ready=false
    clearInterval(timer)
    cleanupWatch?.();cleanupWatch=null
    context?.stop();context=null
    nativeObserver?.stop();nativeObserver=null
    for(const type of ['display-removed','display-metrics-changed'])screen.off(type,relocate)
    powerMonitor.off('lock-screen',hide);powerMonitor.off('unlock-screen',reveal)
    const previous=pet
    pet=drag=pack=ignored=null
    pickerFocused=pickerExpanded=false;pickerError=''
    previous?.destroy()
  }
  async function start(){
    destroy()
    if(!opts.enabled)return
    pack=load()
    opts.name=pack.name
    const w=pet=new BrowserWindow({width:344,height:432,frame:false,transparent:true,
      show:false,skipTaskbar:true,alwaysOnTop:true,focusable:false,resizable:false,hasShadow:false,
      webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,
        backgroundThrottling:!smoke,preload:path.join(__dirname,'pet-preload.cjs')}})
    harden(w.webContents)
    pass(true)
    w.on('closed',()=>{if(pet===w){pet=null;destroy();opts.enabled=false;notify()}})
    w.webContents.on('render-process-gone',()=>{if(pet===w){notice='助手窗口已退出，请重新开启';w.destroy()}})
    await w.loadFile(path.join(__dirname,'../assets/companion/index.html'))
    if(w!==pet)return
    const {image,...meta}=pack
    w.webContents.send('pet-pack',{...meta,url:'data:image/'+pack.format+';base64,'+image.toString('base64')})
    for(const type of ['display-removed','display-metrics-changed'])screen.on(type,relocate)
    powerMonitor.on('lock-screen',hide);powerMonitor.on('unlock-screen',reveal)
    relocate()
    session()
    setupContext()
    timer=setInterval(()=>{
      if(opts.mutedUntil && opts.mutedUntil<=Date.now())opts.mutedUntil=0
      if(!locked){void context?.poll();render()}
    },1000)
    ready=true
    render(true)
    if(!smoke&&!locked)w.showInactive()
  }
  async function init(){
    try{await start()}catch{destroy();opts.enabled=false;notice='桌面助手启动失败，请检查角色包后重试'}
  }
  let changing=false
  async function change(key,value){
    if(changing)throw Error('正在切换角色，请稍候')
    changing=true
    try{await apply(key,value)}finally{changing=false}
  }
  async function apply(key,value){
    if(key==='import'){
      const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'角色清单 manifest.json 或 pet.json',extensions:['json']}]})
      if(result.canceled)return
      const file=result.filePaths[0]
      const data=loadPack(file)
      const dest=path.join(folder,data.hash)
      fs.mkdirSync(dest,{recursive:true})
      const meta=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
      const field=meta.spritesheetPath?'spritesheetPath':'atlas'
      meta[field]='atlas.'+data.format
      const target=path.join(dest,meta[field])
      fs.writeFileSync(target+'.tmp',data.image)
      fs.renameSync(target+'.tmp',target)
      save(path.join(dest,'manifest.json'),meta)
      opts.custom=data.hash;opts.name=data.name;notice=''
    }else if(key==='context-search'){
      if(!context)throw Error('请先开启当前应用识别')
      await context.find(value)
      return
    }else if(key==='context-bind'){
      if(!context)throw Error('请先开启当前应用识别')
      await context.bind(value)
      return
    }else if(key==='context-cancel'){
      context?.cancel();return
    }else if(key==='plugin-alert'){
      const id=value?.id
      if(typeof id!=='string'||!/^[a-z][a-z0-9-]{1,55}$/.test(id)||typeof value.enabled!=='boolean'||!canConfigurePlugin(id))throw Error('无效的插件提醒设置')
      if(value.enabled)delete opts.pluginAlerts[id]
      else {opts.pluginAlerts[id]=false;inbox.remove(item=>(item.target.plugin||item.target.page)===id)}
    }else if(key==='reset'){
      delete opts.custom;delete opts.name;notice=''
    }else if(key==='home')delete opts.pos
    else if(key==='size' && [80,112,144].includes(value))opts.size=value
    else if(key==='mute')opts.mutedUntil=value?Date.now()+3600000:0
    else if(key==='source')return shell.openExternal('https://github.com/hongmengchen/harness-pets')
    else if(typeof value==='boolean' && typeof defaults[key]==='boolean')opts[key]=value
    else throw Error('无效的助手设置')
    if(['enabled','import','reset'].includes(key)){
      if(key==='enabled')notice=''
      await init()
      if(!opts.enabled){inbox.items.clear();syncTimes.clear()}
    }
    if(['awareness','codexDebug'].includes(key))setupContext()
    if(['home','size'].includes(key))relocate()
    save(prefs,opts)
    render();notify()
  }
  async function action(key,id){
    if(key==='settings')return open({page:'settings',section:'personalization'})
    if(key==='configure'&&['claude','codex','antigravity'].includes(id))return open({page:'harness-sessions',agent:id})
    if(key==='mute')return change('mute',opts.mutedUntil<=Date.now())
    if(key==='disable')return change('enabled',false)
    if(key==='context-choose'){
      if(!context||!canReadSessions())throw Error('请启用会话插件和当前应用识别')
      pickerError=''
      await context.choose()
      if(context?.view().choosing)pickerFocus(true)
      return
    }
    if(key==='context-search'){
      if(!context||id?.token!==context.view().token)return
      pickerError='';await context.find(id.query);return
    }
    if(key==='context-bind'){
      if(!context)throw Error('请先开启当前应用识别')
      pickerError='';await context.bind(id);return
    }
    if(key==='context-cancel'){pickerError='';context?.cancel();pickerFocus(false);return}
    if(key==='context-open'){
      const target=await context?.checkedTarget()
      context?.dismiss()
      if(target)return open(target)
      void context?.refresh()
      return
    }
    if(key==='context-dismiss'){context?.dismiss();return}
    if(key==='clear')inbox.remove(x=>!['working','review','waiting'].includes(x.status))
    const item=[...inbox.items.values()].find(x=>x.id===id)
    if(item && key==='open'){await open(item.target);item.read=true}
    if(item && key==='read')item.read=true
    render(true)
  }
  function message(e,key,id){
    if(!pet||e.sender!==pet.webContents||e.senderFrame!==e.sender.mainFrame||typeof key!=='string')return
    if(key==='pass'){if(!drag)pass(!!id);return}
    if(key==='image-error'){
      notice='角色图片解码失败，请恢复内置角色';opts.enabled=false;destroy();notify();return
    }
    if(key==='grab'&&!opts.fixed)drag={origin:screen.getCursorScreenPoint(),pos:opts.pos}
    else if(key==='drag'&&drag){
      const p=screen.getCursorScreenPoint()
      const x=drag.pos.x+p.x-drag.origin.x
      drag.direction=x<opts.pos.x?'running-left':'running-right'
      position({x,y:drag.pos.y+p.y-drag.origin.y})
    }else if(key==='drop'&&drag){
      drag=null;relocate();save(prefs,opts)
    }else action(key,id).catch(()=>{
      if(key.startsWith('context-'))pickerError=key==='context-bind'?'关联失败，应用或会话可能已变化，请重新选择。':'无法选择会话，请确认目标应用和会话插件可用。'
      else notice='请从主窗口检查目标工具是否已启用'
      render(true)
    })
  }
  ipcMain.on('pet-action',message)
  function git(id,value){
    if(!opts.enabled)return
    for(const [project,job] of Object.entries(value.jobs||{})){
      const key='sync:'+project
      const stamp=job.syncResult?.time
      if(job.syncing)post(key,'Git 同步','working',{page:id,project},{detail:path.basename(project)})
      else if(stamp && syncTimes.get(project)!==stamp && Date.parse(stamp)>=began){
        const msg=job.syncResult.message||''
        const status=/失败/.test(msg)?'failed':/^(已是最新|同步成功)/.test(msg)?'success':'done'
        post(key,'Git 同步',status,{page:id,project},{detail:path.basename(project)})
      }
      syncTimes.set(project,stamp)
    }
  }
  return {state,init,change,post,session,action,git,refreshNote,
    selection(){void context?.refresh()},
    testForeground(value){if(smoke){testWindow=value;return context?.refresh()}},
    window:()=>pet,
    event(id,label,data){if(opts.enabled&&inbox.plugin(id,label,data))render()},
    tasks(id,items){
      for(const t of items||[]){
        if(t.ended && t.ended<began)continue
        post('cleanup:'+t.id,'Git 清理',!t.ended?'working':t.failed?'failed':t.interrupted?'cancelled':'success',
          {page:id,project:t.repo},{detail:path.basename(t.repo),progress:t.processed*100/t.total})
      }
    },
    stopped(id){if(id==='harness-sessions'){cleanupWatch?.();cleanupWatch=null;context?.pause()}inbox.remove(x=>x.target.page===id);render()},
    dispose(){destroy();ipcMain.off('pet-action',message)}
  }
}
