const {fork}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {envFor}=require('./entries.cjs')
const path=require('node:path')
class Terminals{
 constructor(publish){this.publish=publish;this.tabs=new Map()}
 focusTool(tool){
 const existing=[...this.tabs.values()].find(r=>r.plugin && !r.closing && r.tab.tool===tool)
 if(!existing)return false
 this.publish({id:existing.tab.id,focus:true})
 return true
 }
 open(tool,name,spec,plugin=false){
 if(this.tabs.size>=12)throw Error('请先关闭不用的终端')
 const id=randomUUID()
 const broker=fork(path.join(__dirname,'pty-host.cjs'),[],{silent:true,windowsHide:true,execArgv:[],env:{...envFor(),ELECTRON_RUN_AS_NODE:'1'}})
 const tab={id,name,tool,cwd:spec.cwd},record={broker,tab,plugin}
 this.tabs.set(id,record)
 this.publish({tab})
 let ended=false
 function exited(code){
 if(ended)return
 ended=true
 this.publish({id,exit:code})
 this.tabs.delete(id)
 }
 const end=exited.bind(this)
 broker.on('message',msg=>{
 if(ended)return
 if(msg.pid)record.pid=msg.pid
 if(msg.data)this.publish({id,data:msg.data,seq:msg.seq})
 if(msg.exit!=null)end(msg.exit)
 })
 broker.once('error',()=>end(1))
 broker.once('exit',code=>end(code??1))
 broker.send({start:spec})
 return id
 }
 ack(id,seq){
 const broker=this.tabs.get(id)?.broker
 if(broker?.connected && Number.isSafeInteger(seq) && seq>0)broker.send({ack:seq})
 }
 send(id,msg){
 const entry=this.tabs.get(id)
 if(!entry?.broker.connected)return
 if(typeof msg.input==='string'&&msg.input.length<=1048576)entry.broker.send({input:msg.input})
 else if(Array.isArray(msg.size)&&msg.size.length===2&&msg.size.every(n=>Number.isInteger(n)&&n>=2&&n<=1000))entry.broker.send({size:msg.size})
 }
 async close(id){
 const r=this.tabs.get(id)
 if(!r)return
 if(!r.closing)r.closing=new Promise(resolve=>{
 const timer=setTimeout(()=>{r.broker.kill()},3000)
 r.broker.once('exit',()=>{clearTimeout(timer);resolve()})
 if(r.broker.connected)r.broker.send({close:true})
 })
 return r.closing
 }
 async shutdown(tool){await Promise.all([...this.tabs.values()].filter(r=>!tool||tool===r.tab.tool).map(r=>this.close(r.tab.id)))}
}
module.exports={Terminals}
