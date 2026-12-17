// Only bounded status codes and timestamps cross the credential checker boundary.
const {execFile}=require('node:child_process')
const {watchFile}=require('node:fs')
const {homedir}=require('node:os')
const path=require('node:path')

const stages=[
  [300,'5 分钟'], [900,'15 分钟'], [3600,'1 小时'], [86400,'1 天'],
  [604800,'7 天'], [1209600,'14 天']
]
function notice(snapshot, now=Math.floor(Date.now()/1000)){
  const {expiresAt, issuedAt, problem}=snapshot
  if(Number.isSafeInteger(expiresAt) && expiresAt<=now)return ['failed','凭据已过期，请更新']
  if(problem==='invalid')return ['failed','服务器拒绝了凭据，请检查登录状态']
  if(problem==='denied')return ['failed','访问权限不足，请核对授权']
  if(Number.isSafeInteger(expiresAt)){
    // Short-lived tokens should not generate a warning immediately after issue.
    const life=Number.isSafeInteger(issuedAt)&&issuedAt<expiresAt ? expiresAt-issuedAt : Infinity
    const stage=stages.find(([seconds])=>expiresAt-now<=seconds && seconds<=life/2)
    if(stage)return ['waiting','凭据将在 '+stage[1]+'内到期']
    if(life<600 && expiresAt-now<=life/2)return ['waiting','凭据即将到期']
  }
  if(problem==='unreadable')return ['review','暂时无法读取凭据配置']
  if(problem==='offline')return ['review','暂时无法在线核实凭据']
}
exports.notice=notice

exports.start=(verify,emit,options)=>{
  const home=homedir()
  let snapshot,child,pending=false,timer
  const active=new Set()
  function deliver(){
    if(!snapshot)return
    for(const [taskId,entry] of [['credential',snapshot],['credential.other',snapshot.other]]){
      const next=entry&&notice(entry)
      if(!next&&!active.has(taskId))continue
      const [status,title]=next||['cancelled','提醒已解除']
      if(next)active.add(taskId)
      else active.delete(taskId)
      emit('assistant',{taskId,status,title:taskId==='credential.other'?'其他'+title:title})
    }
  }
  function refresh(){
    if(child){pending=true;return}
    let file
    try{file=verify()}catch{snapshot={problem:'unreadable'};deliver();return}
    // Never forward unrelated CLI credentials or custom kubeconfig paths from the host.
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
      /^(USERPROFILE|APPDATA|LOCALAPPDATA|HOME|SYSTEMROOT|WINDIR|TEMP|TMP|HTTPS_PROXY|NO_PROXY)$/i.test(k)))
    child=execFile(file,['alerts','--json'],{env,cwd:home,timeout:30000,windowsHide:true,maxBuffer:2048},(err,out)=>{
      child=null
      if(pending){pending=false;refresh();return}
      try{
        const data=JSON.parse(out)
        if(err||!data||typeof data!=='object'||Array.isArray(data))throw Error()
        snapshot=data
      }catch{snapshot={...snapshot,problem:'offline'}}
      deliver()
    })
  }
  function changed(){
    clearTimeout(timer)
    timer=setTimeout(refresh,1200)
  }
  for(const relative of options.watch){
    const [base,...parts]=relative.split('/')
    const dir=base==='home'?home:process.env.APPDATA
    if(dir)watchFile(path.join(dir,...parts),{interval:5000,persistent:false},changed)
  }
  process.once('exit',()=>child?.kill())
  changed()
  setInterval(refresh,15*60*1000).unref()
  // Re-evaluate deadlines locally and replay for a newly enabled pet. Inbox deduplicates.
  setInterval(deliver,30000).unref()
}
