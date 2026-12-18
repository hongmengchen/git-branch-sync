// Optional, read-only integration with an already enabled Codex Usage Monitor.
// Never launches Codex, opens a debugging port, or sends user-controlled code.
const fs=require('node:fs/promises')
const path=require('node:path')
const http=require('node:http')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const expression=`(()=>{
  const ids=new Set()
  let auxiliary=false
  for(const attr of ['data-above-composer-conversation-id','data-conversation-id','data-thread-id']){
    for(const node of document.querySelectorAll('['+attr+']')){
      if(node.closest('[data-app-shell-active-page="false"],[aria-hidden="true"],[inert]'))continue
      const value=(node.getAttribute(attr)||'').trim()
      if(/^chatgpt\\s*:/i.test(value)){auxiliary=true;continue}
      const match=value.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i)
      if(match)ids.add(match[0].toLowerCase())
    }
  }
  return !auxiliary&&ids.size===1?[...ids][0]:null
})()`

function targets(port){
  return new Promise((resolve,reject)=>{
    const req=http.get({host:'127.0.0.1',port,path:'/json/list',timeout:1800},res=>{
      if(res.statusCode!==200){res.resume();return reject(Error('unavailable'))}
      let text=''
      res.setEncoding('utf8')
      res.on('data',chunk=>{text+=chunk;if(text.length>1024*1024)req.destroy(Error('oversize'))})
      res.on('end',()=>{try{resolve(JSON.parse(text))}catch{reject(Error('invalid'))}})
    })
    req.on('timeout',()=>req.destroy(Error('timeout')))
    req.on('error',reject)
  })
}
function evaluate(url){
  return new Promise((resolve,reject)=>{
    const socket=new WebSocket(url), timer=setTimeout(()=>finish(Error('timeout')),2000)
    let finished=false
    function finish(error,value){
      if(finished)return
      finished=true;clearTimeout(timer)
      try{socket.close()}catch{}
      error?reject(error):resolve(value)
    }
    socket.onopen=()=>socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))
    socket.onerror=()=>finish(Error('unavailable'))
    socket.onmessage=event=>{
      try{
        if(typeof event.data!=='string'||event.data.length>8192)return finish(Error('invalid'))
        const msg=JSON.parse(event.data)
        if(msg.id!==1)return
        if(msg.error||msg.result?.exceptionDetails)return finish(Error('invalid'))
        finish(null,msg.result?.result?.value)
      }catch{finish(Error('invalid'))}
    }
  })
}
async function currentCodex(foreground,{readState,readTargets=targets,readValue=evaluate}={}){
  try{
    if(!foreground||!Number.isSafeInteger(foreground.pid))return null
    if(!readState){
      if(!process.env.LOCALAPPDATA)return null
      const file=path.join(process.env.LOCALAPPDATA,'CodexUsageMonitor','state.json')
      readState=async()=>{
        const stat=await fs.lstat(file)
        if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('invalid')
        return JSON.parse(await fs.readFile(file,'utf8'))
      }
    }
    const state=await readState(),port=state?.port
    // The monitor only records a verified Desktop PID for supported Store builds.
    if(!Number.isInteger(port)||port<1024||port>65535||state?.desktop?.processId!==foreground.pid)return null
    const pages=await readTargets(port)
    if(!Array.isArray(pages))return null
    const eligible=pages.filter(page=>{
      try{
        const u=new URL(page.url),route=u.searchParams.get('initialRoute')
        return page.type==='page'&&u.protocol==='app:'&&u.hostname==='-'&&u.pathname==='/index.html'&&
          (route===null||/^\/local\/[0-9a-f-]{36}\/?$/i.test(route))
      }catch{return false}
    })
    // Without a supported mapping between HWND and a CDP target, multiple
    // windows are ambiguous. Do not guess from geometry or recency.
    if(eligible.length!==1)return null
    const ws=new URL(eligible[0].webSocketDebuggerUrl)
    if(ws.protocol!=='ws:'||ws.hostname!=='127.0.0.1'||Number(ws.port)!==port||ws.username||ws.password||
      !/^\/devtools\/page\/[a-z0-9-]+$/i.test(ws.pathname)||ws.search||ws.hash)return null
    const id=await readValue(ws.href)
    return typeof id==='string'&&uuid.test(id)?id.toLowerCase():null
  }catch{return null}
}
module.exports={currentCodex,expression}
