const {spawn}=require('node:child_process')
const path=require('node:path')
const readline=require('node:readline')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

// A separate, bounded worker prevents an unresponsive accessibility provider
// from blocking Electron. It receives only an HWND and PID and returns an ID.
function createNativeObserver({script,start,timeout=4000,clock=Date.now}={}){
  let child,reader,seq=0,retryAt=0
  const pending=new Map()
  function finishWorker(proc,backoff){
    if(!proc||child!==proc)return
    child=null
    reader?.close();reader=null
    for(const request of pending.values()){clearTimeout(request.timer);request.resolve(null)}
    pending.clear()
    if(backoff)retryAt=clock()+30000
    try{proc.kill()}catch{}
  }
  function ensure(){
    if(child)return child
    if(clock()<retryAt)return null
    try{
      const system=process.env.SystemRoot||'C:\\Windows'
      const powershell=path.join(system,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const proc=child=(start?start():spawn(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Mta','-File',script],
        {windowsHide:true,stdio:['pipe','pipe','ignore']}))
      reader=readline.createInterface({input:proc.stdout})
      reader.on('line',line=>{
        if(line.length>256)return finishWorker(proc,true)
        let value
        try{value=JSON.parse(line)}catch{return finishWorker(proc,true)}
        const request=pending.get(value.seq)
        if(!request)return
        pending.delete(value.seq);clearTimeout(request.timer)
        request.resolve(typeof value.id==='string'&&uuid.test(value.id)?value.id.toLowerCase():null)
      })
      proc.on('error',()=>finishWorker(proc,true))
      proc.on('exit',()=>finishWorker(proc,true))
      proc.stdin.on('error',()=>finishWorker(proc,true))
      return proc
    }catch{retryAt=clock()+30000;return null}
  }
  function current(win){
    if(!win||!/^0x[0-9a-f]{1,15}$/i.test(win.id)||!Number.isSafeInteger(win.pid)||win.pid<=0)return Promise.resolve(null)
    const proc=ensure()
    if(!proc)return Promise.resolve(null)
    const id=++seq
    return new Promise(resolve=>{
      const timer=setTimeout(()=>finishWorker(proc,true),timeout)
      pending.set(id,{resolve,timer})
      try{proc.stdin.write(JSON.stringify({seq:id,window:win.id,pid:win.pid})+'\n')}
      catch{finishWorker(proc,true)}
    })
  }
  function stop(){finishWorker(child,false);retryAt=0}
  return {current,stop}
}
module.exports={createNativeObserver}
