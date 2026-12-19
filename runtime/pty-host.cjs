// Each broker owns exactly one ConPTY and never accepts a new executable after start.
const pty=require(require.resolve('node-pty').replace('app.asar\\','app.asar.unpacked\\'))
let terminal,flow,closed=false
const send=msg=>{if(process.connected)process.send(msg)}
function finish(code){
 if(closed)return
 closed=true
 try{terminal?.kill()}catch{}
 if(process.connected)process.send({exit:code},()=>process.exit(0))
 setTimeout(()=>process.exit(0),600)
}
process.on('disconnect',()=>finish(130))
process.on('message',msg=>{
 if(closed)return
 try{
 if(!terminal&&msg.start){
 const {file,args,cwd,env}=msg.start
 terminal=pty.spawn(file,args,{cols:100,rows:30,cwd,env,name:'xterm-256color',useConpty:true})
 flow=require('./pty-flow.cjs').outputFlow(terminal,send)
 terminal.onData(flow.write)
 terminal.onExit(({exitCode})=>finish(exitCode))
 send({pid:terminal.pid})
 }else if(msg.close)finish(130)
 else if(msg.ack!==undefined)flow?.ack(msg.ack)
 else if(msg.size)terminal.resize(...msg.size)
 else if(typeof msg.input==='string')terminal.write(msg.input)
 }catch(e){send({data:'\r\n'+e.message+'\r\n'});finish(1)}
})
