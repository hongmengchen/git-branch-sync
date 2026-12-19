'use strict'
// A coordinator can only talk to the two participants resolved by the native host.
const {createInterface}=require('node:readline')
const {randomUUID}=require('node:crypto')
const path=require('node:path')
const send=msg=>process.stdout.write(JSON.stringify(msg)+'\n')
const requests=new Map(),peers=new Map()
const coordinator=require('./linked.cjs').createLinked({
  notify(){send({event:'linked',value:coordinator.state})},
  call(source,method,...args){return peers.get(source).call(method,...args)}
})
async function init(roots){
  if (peers.size) throw Error('重复初始化')
  for(const source of ['git','session']){
    const root=roots[source], manifest=require(path.join(root,'plugin.json'))
    const expected=source==='git'?'git-branch-manager':'harness-sessions'
    if(manifest.id!==expected||manifest.protocol!==2||manifest.contributes.linkedCleanup!==1)throw Error('不支持关联审查')
    peers.set(source,await require(path.join(root,'runtime/service.cjs')).connect({
      root,manifest,worker:path.join(root,'runtime/worker.cjs'),
      event(name,value){if(source==='git'&&name==='cleanup-progress')coordinator.progress(value.items)},
      failed:()=>process.exit(1),
      native(action,value){
        if(source==='git'&&['linked-archive','linked-check'].includes(action))return coordinator.gate(action,value)
        if(action!=='confirm')throw Error('关联任务无权执行该操作')
        return new Promise((resolve,reject)=>{
          const id=randomUUID()
          const timer=setTimeout(()=>{requests.delete(id);reject(Error('等待确认超时'))},120000)
          requests.set(id,{resolve,reject,timer})
          send({id,action,value})
        })
      }
    }))
  }
}
const lines=createInterface({input:process.stdin,crlfDelay:Infinity})
lines.on('close',()=>{for(const p of peers.values())p.close();process.exit(0)})
lines.on('line',async line=>{
 let id
 try{
   const msg=JSON.parse(line)
   id=msg.id
   if(msg.protocol!==2||typeof id!=='string')throw Error('协议错误')
   if(!msg.method){
     const job=requests.get(id)
     if(!job)return
     clearTimeout(job.timer);requests.delete(id)
     return msg.error?job.reject(Error(msg.error)):job.resolve(msg.value)
   }
   const [data,source]=msg.args
   let value
   switch(msg.method){
   case '$hello':value={protocol:2,id:'harness-desk'};break
   case 'init':await init(data);break
   case 'state':value=coordinator.state;break
   case 'counts':value=await coordinator.counts(data.folder);break
   case 'review':await coordinator.review(source,data);break
   case 'execute':await coordinator.execute(data);break
   default:throw Error('不支持的操作')
   }
   send({id,value:value??null})
 }catch(e){send({id,error:e.message})}
})
