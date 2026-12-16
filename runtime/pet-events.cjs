const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const priority=['waiting','failed','review','working','done','success','cancelled']
const words={waiting:'等待确认',failed:'执行失败',review:'正在复核',working:'进行中',done:'本轮结束',success:'已完成',cancelled:'已中断'}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const ttl=15*60*1000
const percent=n=>Number.isFinite(n)?Math.min(100,Math.max(0,Math.floor(n))):undefined

class Inbox {
  items=new Map()
  post(key,source,status,target,extra={}){
    if(!priority.includes(status))return
    const old=this.items.get(key)
    const at=extra.at??Date.now()
    const progress=percent(extra.progress)
    if(old && (old.at>at || (old.status===status && old.progress===progress && old.detail===extra.detail && old.turn===extra.turn))){
      if(at>old.at)old.at=at
      return
    }
    this.items.set(key,{id:old?.id??randomUUID(),source,status,target,at,progress,
      detail:extra.detail,turn:extra.turn,expires:extra.expires,changed:Date.now()})
    if(this.items.size>60)this.items.delete(this.sorted().at(-1)[0])
    return true
  }
  sorted(){
    return [...this.items].sort(([,a],[,b])=>priority.indexOf(a.status)-priority.indexOf(b.status)||b.changed-a.changed)
  }
  remove(predicate){
    for(const [k,item] of this.items)if(predicate(item))this.items.delete(k)
  }
  view(opts,now=Date.now()){
    this.remove(x=>x.expires && x.at+ttl<now)
    return this.sorted().map(([,x])=>({
      id:x.id,source:x.source,status:x.status,at:x.changed,progress:x.progress,
      label:words[x.status],detail:opts.private?'':x.detail,
      bubble:!x.read && opts.mutedUntil<=now && (x.status==='waiting'?opts.waiting:
        x.status==='failed'?opts.failed:['done','success'].includes(x.status)?opts.completed && now-x.changed<6500:false)
    }))
  }
  codex(id,data,now=Date.now()){
    if(!uuid.test(id)||!Number.isSafeInteger(data?.at)||data.at>now||now-data.at>=ttl)return
    const status={working:'working',waiting:'waiting',done:'done',stopped:'cancelled'}[data.live]
    return this.post('codex:'+id,'Codex',status,{page:'harness-sessions',session:id},
      {at:data.at,turn:data.turnId,expires:['working','waiting'].includes(status)})
  }
  plugin(id,label,data){
    if(typeof data?.taskId!=='string'||!/^[\w.-]{1,80}$/.test(data.taskId))return
    return this.post('tool:'+id+':'+data.taskId,label,data.status,{page:id},{
      progress:data.progress,detail:typeof data.title==='string'?data.title.slice(0,80):undefined})
  }
}

function watchCodex(folder,onEvent){
  fs.mkdirSync(folder,{recursive:true})
  const since=Date.now()
  let closed=false,watcher
  const pending=new Map()
  async function read(file,initial){
    if(!file?.endsWith('.json')||!uuid.test(file.slice(0,-5)))return
    const full=path.join(folder,file)
    try{
      const stat=await fs.promises.lstat(full)
      if(closed||!stat.isFile()||stat.size>4096||stat.mtimeMs<since-ttl)return
      const data=JSON.parse(await fs.promises.readFile(full,'utf8'))
      if(closed)return
      if(initial && data.at<since && !['working','waiting'].includes(data.live))return
      onEvent(file.slice(0,-5),data)
    }catch{} // Hook replaces the previous snapshot atomically.
  }
  function scan(){
    fs.readdir(folder,async (err,files)=>{
      if(closed||err)return
      for(let i=0;i<files.length&&!closed;i+=16)await Promise.all(files.slice(i,i+16).map(file=>read(file,true)))
    })
  }
  function listen(){
    try{
      watcher=fs.watch(folder,(_,file)=>{
        if(closed||!file?.endsWith('.json'))return
        clearTimeout(pending.get(file))
        pending.set(file,setTimeout(()=>{pending.delete(file);read(file,false)},60))
      })
      watcher.on('error',()=>{watcher?.close();watcher=null})
    }catch{}
  }
  listen()
  scan()
  const retry=setInterval(()=>{if(!watcher){listen();scan()}},10000)
  return ()=>{
    closed=true
    clearInterval(retry)
    watcher?.close()
    for(const timer of pending.values())clearTimeout(timer)
  }
}
module.exports={Inbox,watchCodex,priority}
