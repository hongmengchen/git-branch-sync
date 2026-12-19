const {randomUUID}=require('node:crypto')
const uuid='[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const exactId=new RegExp('^'+uuid+'$','i')
const marker=new RegExp('(?:codex://threads/|/local/|\\bthread/|[?&]threadId=)('+uuid+')(?:\\b|$)','gi')
const same=(a,b)=>!!a&&!!b&&a.id===b.id&&a.pid===b.pid&&a.title===b.title
function windowInfo(raw){
  if(!raw||typeof raw.id!=='string'||!raw.id||!Number.isSafeInteger(raw.pid)||raw.pid<=0)return null
  const app=String(raw.appName||raw.appId||'未知应用').slice(0,80)
  return {id:raw.id,pid:raw.pid,app,title:String(raw.title||'').slice(0,512)}
}
function providerFor(win){
  const app=win.app.toLowerCase().replace(/\.exe$/,'')
  if(app==='codex'||app==='chatgpt')return 'codex'
  if(app==='claude'||app==='claude code')return 'claude'
  if(app==='antigravity')return 'antigravity'
  return ''
}
function titleCandidate(win){
  const title=win.title.replace(/\s+[-–—|]\s+(codex|chatgpt|claude(?: code)?)\s*$/i,'').trim()
  return title&&!/^(codex|chatgpt|claude(?: code)?)$/i.test(title)?title:''
}

// This controller only keeps current window metadata and transient bindings in
// memory. Async results are discarded if the observed window changes.
function createContext({readWindow,search,summary,selected,native,debug,notify,ownPid,clock=Date.now}){
  let foreground=null,current=null,binding=null,pending=null,notice=null,choices=[],searchMore=false,searching=false,searchQuery='',queryError='',unavailable=false
  const summaries=new Map()
  const notified=new Map()
  let generation=0,searchSeq=0,busy=false,closed=false,lastKey='',lastRefresh=0
  const changed=()=>{if(!closed)notify()}
  const identity=s=>s&&['codex','claude','antigravity'].includes(s.provider)&&typeof s.id==='string'&&s.id.length>0&&s.id.length<=512
  async function nativeId(win){try{return native?await native(win):null}catch{return null}}
  async function still(win,seq){
    if(closed||seq!==generation)return false
    try{return same(windowInfo(await readWindow()),win)}catch{return false}
  }
  async function poll(force=false){
    if(closed||busy)return
    busy=true
    try{
      let win
      const wasUnavailable=unavailable
      try{win=windowInfo(await readWindow());unavailable=false}catch{win=null;unavailable=true}
      if(closed)return
      if(!win){
        if(foreground||current||binding||pending||wasUnavailable!==unavailable){
          generation++;foreground=current=binding=pending=notice=null;choices=[];searching=false;summaries.clear();lastKey='';changed()
        }
        return
      }
      const own=win.pid===ownPid
      if(pending&&clock()-pending.at>120000){pending=null;choices=[];searching=false;changed()}
      if(binding&&clock()-binding.at>600000)binding=null
      if(pending&&!own&&!same(win,pending.window)){pending=null;choices=[];searching=false;changed()}
      if(binding&&!own&&!same(win,binding.window))binding=null
      const sel=own?selected():null
      const key=JSON.stringify([win.id,win.pid,win.title,own&&sel?.provider,own&&sel?.id,binding?.token])
      foreground=win
      if(!force&&key===lastKey&&clock()-lastRefresh<((native||debug)&&providerFor(win)==='codex'?5000:15000))return
      lastKey=key;lastRefresh=clock()
      const seq=++generation
      current={app:win.app,provider:providerFor(win),match:null,suggestion:null}
      changed()
      let candidate=null,source='',method=''
      if(own&&identity(sel)){candidate=sel;source='desk'}
      else if(!own&&binding&&same(win,binding.window)){
        if(binding.nativeGuard){
          const observed=await nativeId(win)
          if(!await still(win,seq))return
          if(observed!==binding.session.id){binding=pending=null;lastKey='';changed();return}
        }
        candidate=binding.session;source='manual'
      }
      else if(!own&&providerFor(win)==='codex'){
        const ids=new Set([...win.title.matchAll(marker)].map(match=>match[1].toLowerCase()))
        if(ids.size>1)return
        let id=ids.size===1?[...ids][0]:null
        if(id)method='window'
        if(!id&&native){const value=await nativeId(win);if(typeof value==='string'&&exactId.test(value)){id=value.toLowerCase();method='native'}}
        if(!id&&debug){id=await debug(win);if(id)method='debug'}
        if(id){candidate={provider:'codex',id};source='automatic'}
      }
      if(candidate){
        try{
          const cacheKey=candidate.provider+':'+candidate.id,cached=summaries.get(cacheKey)
          const data=cached&&clock()-cached.at<15000?cached.data:await summary(candidate.provider,candidate.id)
          if(!identity(data)||data.provider!==candidate.provider||data.id!==candidate.id)throw Error('invalid')
          if(!await still(win,seq))return
          if(source==='desk'&&(selected()?.provider!==candidate.provider||selected()?.id!==candidate.id))return
          if(method==='native'&&(await nativeId(win)!==candidate.id||!await still(win,seq)))return
          summaries.set(cacheKey,{at:clock(),data})
          if(summaries.size>20)summaries.delete(summaries.keys().next().value)
          current.match={provider:data.provider,id:data.id,title:String(data.title||'未命名会话').slice(0,240),
            hasNote:!!data.hasNote,todoCount:Number.isSafeInteger(data.todoCount)?data.todoCount:null,source,method}
          const noticeKey=data.provider+':'+data.id,last=notified.get(noticeKey)
          if(data.hasNote&&data.todoCount>0&&(last==null||clock()-last>=300000)){
            notice={key:noticeKey,at:clock()};notified.set(noticeKey,clock())
            if(notified.size>50)notified.delete(notified.keys().next().value)
          }
        }catch{if(!await still(win,seq))return;current.match=null}
      }else if(!own&&providerFor(win)==='codex'){
        const title=titleCandidate(win)
        if(title)try{
          const data=await search(title,'codex')
          const exact=(data.items||[]).filter(s=>s.title?.trim().toLocaleLowerCase()===title.toLocaleLowerCase())
          if(!await still(win,seq))return
          if(exact.length===1&&!data.incomplete&&!data.more&&identity(exact[0]))current.suggestion=exact[0]
        }catch{}
      }
      if(seq===generation)changed()
    } finally {busy=false}
  }
  async function choose(){
    let observed
    try{observed=windowInfo(await readWindow())}catch{}
    if(!observed||observed.pid===ownPid)throw Error('请切换到需要关联的应用，再从宠物面板选择会话')
    foreground=observed
    pending={window:{...foreground},token:randomUUID(),at:clock(),bound:false}
    binding=null
    choices=[];queryError='';searchMore=false;searchQuery=''
    changed()
    void find('')
  }
  async function find(query){
    if(!pending||pending.bound)throw Error('请重新选择需要关联的应用')
    if(typeof query!=='string'||query.length>256)throw Error('搜索内容过长')
    const token=pending.token,seq=++searchSeq
    searchQuery=query;searching=true;changed()
    try{
      const result=await search(query,'')
      if(!pending||pending.token!==token||seq!==searchSeq)return
      choices=(result.items||[]).filter(identity).slice(0,50)
      searchMore=!!(result.more||result.incomplete);queryError=''
    }catch{
      if(!pending||pending.token!==token||seq!==searchSeq)return
      choices=[];queryError='会话列表暂不可用，请检查会话插件';searchMore=false
    }
    searching=false;changed()
  }
  async function bind(value){
    if(!pending||pending.bound||value?.token!==pending.token||clock()-pending.at>120000||!identity(value))throw Error('关联已过期，请重新选择应用')
    if(!choices.some(s=>s.provider===value.provider&&s.id===value.id))throw Error('请从当前搜索结果选择会话')
    let observed
    try{observed=windowInfo(await readWindow())}catch{}
    if(!observed||(observed.pid!==ownPid&&!same(observed,pending.window)))throw Error('前台应用已变化，请重新选择')
    const token=pending.token,targetWindow=pending.window
    const nativeSelection=value.provider==='codex'&&providerFor(targetWindow)==='codex'?await nativeId(targetWindow):null
    if(nativeSelection&&nativeSelection!==value.id)throw Error('当前会话已变化，请重新选择')
    try{observed=windowInfo(await readWindow())}catch{observed=null}
    if(!pending||pending.token!==token||!observed||(observed.pid!==ownPid&&!same(observed,targetWindow)))throw Error('前台应用已变化，请重新选择')
    const checked=await summary(value.provider,value.id)
    if(!pending||pending.token!==token||checked?.provider!==value.provider||checked?.id!==value.id)throw Error('会话已变化，请重试')
    binding={token,at:clock(),window:pending.window,session:{provider:value.provider,id:value.id},nativeGuard:!!nativeSelection}
    pending.bound=true;choices=[];lastKey='';generation++;changed()
  }
  function cancel(){pending=null;choices=[];searching=false;binding=null;lastKey='';generation++;changed()}
  function view(privateDetails=true){
    const match=current?.match
    return {unavailable,app:pending?.window.app||current?.app||'',provider:current?.provider||'',canChoose:!!foreground&&foreground.pid!==ownPid&&(!pending||pending.bound),
      match:match?{provider:match.provider,title:privateDetails?'':match.title,source:match.source,
        hasNote:match.hasNote,todoCount:match.todoCount}:null,
      bubble:!!match&&notice?.key===match.provider+':'+match.id&&clock()-notice.at<6500,
      suggestion:current?.suggestion?{title:privateDetails?'':current.suggestion.title,provider:current.suggestion.provider}:null,
      choosing:!!pending&&!pending.bound,bound:!!binding,token:pending?.token||'',choices,searchMore,searching,searchQuery,queryError}
  }
  function target(){return current?.match?{page:'harness-sessions',agent:current.match.provider,session:current.match.id,focusNote:true}:null}
  async function checkedTarget(){
    const win=foreground,match=current?.match,seq=generation
    if(!win||!match||!await still(win,seq))return null
    if(match.source==='desk'&&(selected()?.provider!==match.provider||selected()?.id!==match.id))return null
    if(match.source==='manual'&&(!binding||!same(win,binding.window)||clock()-binding.at>600000))return null
    if(match.source==='manual'&&binding?.nativeGuard&&(await nativeId(win)!==match.id||!await still(win,seq)))return null
    if(match.method==='native'&&(await nativeId(win)!==match.id||!await still(win,seq)))return null
    if(match.method==='debug'&&(!debug||await debug(win)!==match.id||!await still(win,seq)))return null
    return target()
  }
  function refresh(){lastKey='';summaries.clear();return poll(true)}
  function dismiss(){notice=null;changed()}
  function pause(){generation++;foreground=current=binding=pending=notice=null;choices=[];searching=false;summaries.clear();notified.clear();lastKey='';changed()}
  function stop(){closed=true;generation++;foreground=current=binding=pending=notice=null;choices=[];searching=false;summaries.clear();notified.clear()}
  return {poll,refresh,choose,find,bind,cancel,view,target,checkedTarget,dismiss,pause,stop}
}
module.exports={createContext,windowInfo,providerFor,titleCandidate}
