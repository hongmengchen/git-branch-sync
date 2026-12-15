const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto')
function address(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const file=path.join(dir,'control')
 try{fs.writeFileSync(file,crypto.randomUUID(),{mode:0o600,flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e}
 const token=fs.readFileSync(file,'utf8')
 if(!/^[a-f0-9-]{36}$/.test(token))throw Error('控制标识无效')
 return process.platform==='win32'?'\\\\.\\pipe\\hd-'+token:path.join(dir,token+'.sock')
}
function receive(s,onMessage){
 let buffer=''
 s.setEncoding('utf8')
 s.on('data',data=>{
 buffer+=data
 if(buffer.length>65536)return s.destroy()
 if(buffer.includes('\n')){
 s.pause()
 try{onMessage(JSON.parse(buffer))}catch{s.destroy()}
 }
 })
}
function serve(dir,manage){
 const addr=address(dir)
 const server=net.createServer(s=>{
 s.on('error',()=>s.destroy());s.setTimeout(150000,()=>s.destroy())
 receive(s,async({protocol,action,id})=>{
 try{
 if(protocol!==1||!['enable','disable','install','remove','lock','unlock','discover','refresh-local'].includes(action)||typeof id!=='string')throw Error('无效请求')
 await manage(action,id)
 s.end('{"ok":true}\n')
 }catch(e){s.end(JSON.stringify({error:e.message})+'\n')}
 })
 })
 server.on('error',e=>console.error('control',e.code))
 server.listen(addr)
 return server
}
function request(dir,action,id){
 return new Promise((resolve,reject)=>{
 const s=net.connect(address(dir))
 let sent=false
 s.setTimeout(150000,()=>s.destroy(Error('管理操作超时')))
 s.once('connect',()=>{sent=true;s.write(JSON.stringify({protocol:1,action,id})+'\n')})
 s.once('error',e=>!sent&&['ENOENT','ECONNREFUSED'].includes(e.code)?resolve(false):reject(e))
 s.once('close',()=>{if(sent)reject(Error('管理连接中断'))})
 receive(s,data=>{s.destroy();if(data.ok)resolve(true);else reject(Error(data.error||'管理失败'))})
 })
}
module.exports={request,serve}
