import React,{useState,useRef,useEffect} from 'react'
import {Terminal} from '@xterm/xterm'
import {FitAddon} from '@xterm/addon-fit'
import {X,TerminalSquare,FolderOpen} from 'lucide-react'
import '@xterm/xterm/css/xterm.css'
import './console.css'

type Frame = {data:string; seq?:number}
type Info = {id:string; name:string; cwd:string}
type Tab = Info & {queue:Frame[]; done?:boolean; write?:(frame:Frame)=>void}
type Event = {tab:Info} | {id:string; focus?:boolean; exit?:number; data?:string; seq?:number}
interface ConsoleProps {
 s:{active:string; project?:string; launchers?:{id:string; name:string; error?:string}[]}
 run:(action:'terminal'|'project', id?:string)=>void
}
declare global {
 interface Window {
  host:{
   send(id:string, change:{input:string}|{size:[number,number]}):void
   ack(id:string, seq:number):void
   listen(listener:(event:Event)=>void):()=>void
   invoke(action:'paste'):Promise<string>
   invoke(action:'copy', id:null, text:string):Promise<void>
   invoke(action:'close-terminal',id:string):Promise<boolean>
  }
 }
}
function Pane({tab,active,close}:{tab:Tab;active:boolean;close:(tab:Tab)=>void}){
 const container=useRef<HTMLDivElement>(null)
 useEffect(()=>{
 const el=container.current
 if(!el)return
 const t=new Terminal({fontFamily:'Cascadia Mono, Consolas, "Microsoft YaHei UI", monospace',fontSize:14,scrollback:4000,cursorBlink:true,
  theme:{background:'#15171c',foreground:'#e7e9ee',selectionBackground:'#425d82',cursor:'#78d5bb'},allowProposedApi:false,allowTransparency:false})
 const fit=new FitAddon()
 t.loadAddon(fit);t.open(el)
 for(const n of [8,9,52,777,1337])t.parser.registerOscHandler(n,()=>true)
 t.onData(input=>window.host.send(tab.id,{input}))
 t.onResize(({cols,rows})=>window.host.send(tab.id,{size:[cols,rows]}))
 t.attachCustomKeyEventHandler(e=>{
 if(e.type!=='keydown'||!e.ctrlKey||!e.shiftKey)return true
 const k=e.key.toLowerCase()
 if(k==='c'&&t.hasSelection())window.host.invoke('copy',null,t.getSelection())
 else if(k==='v')window.host.invoke('paste').then(v=>t.paste(v))
 else if(k==='w')close(tab)
 else if(['+','=','-','_','0'].includes(k)){t.options.fontSize=k==='0'?14:Math.min(28,Math.max(10,(t.options.fontSize??14)+('+-'.includes(k)?(k==='+'?1:-1):k==='='?1:-1)));fit.fit()}
 else return true
 e.preventDefault();return false
 })
 tab.write=({data,seq})=>t.write(data,seq===undefined?undefined:()=>window.host.ack(tab.id,seq))
 for(const frame of tab.queue)tab.write(frame)
 tab.queue=[]
 const observer=new ResizeObserver(()=>{if(el.clientWidth&&el.clientHeight){fit.fit();t.focus()}})
 observer.observe(el)
 return ()=>{observer.disconnect();delete tab.write;t.dispose()}
 },[])
 return <div className="terminal-pane" hidden={!active} ref={container}/>
}
export default function Console({s,run}:ConsoleProps){
 const [tabs,render]=useState<Tab[]>([]),[selected,pick]=useState('')
 const cache=useRef(new Map<string,Tab>())
 const visible=s.active==='terminal'
 useEffect(()=>window.host.listen(msg=>{
 if('tab' in msg){
 cache.current.set(msg.tab.id,{...msg.tab,queue:[]})
 render([...cache.current.values()]);pick(msg.tab.id)
 return
 }
 const tab=cache.current.get(msg.id)
 if(!tab)return
 if(msg.focus){pick(msg.id);return}
 const data=msg.data??'\r\n\x1b[90m[已退出 · '+msg.exit+']\x1b[0m\r\n'
 const frame={data,seq:msg.seq}
 if(tab.write)tab.write(frame);else tab.queue.push(frame)
 if(msg.exit!=null){tab.done=true;render([...cache.current.values()])}
 }),[])
 async function close(tab:Tab){
 if(!tab.done&&!await window.host.invoke('close-terminal',tab.id))return
 cache.current.delete(tab.id)
 const left=[...cache.current.values()];render(left)
 pick(prev=>prev===tab.id?left.at(-1)?.id||'':prev)
 }
 const launch=s.launchers||[]
 const current=tabs.find(t=>t.id===selected)
 return <div className="console" hidden={!visible}>
 <div className="terminal-tabs">{tabs.map(t=><div key={t.id} className="term-tab" data-on={selected===t.id}>
 <button title={t.cwd} onClick={()=>pick(t.id)}><TerminalSquare size={15}/>{t.name}{t.done?' · 已退出':''}</button>
 <button title="关闭终端" aria-label={'关闭 '+t.name} onClick={()=>close(t)}><X size={13}/></button></div>)}</div>
 <div className="terminal-actions">
 <button onClick={()=>run('project')} title={s.project}><FolderOpen size={15}/>{s.project?.split(/[\\/]/).pop()||'项目目录'}</button>
 <span>新建</span>{launch.map(t=><button key={t.id} title={t.error||t.name} onClick={()=>run('terminal',t.id)}>{t.name}</button>)}
 </div>
 <div className="terminal-body">
 {!tabs.length&&<div className="term-intro"><TerminalSquare size={33}/><h1>终端</h1><p>从上方选择工具。在不同页面之间切换时，终端会继续运行。</p><small>Ctrl + Shift + C / V 复制粘贴　·　Ctrl + Shift + W 关闭</small></div>}
 {tabs.map(t=><Pane key={t.id} tab={t} active={selected===t.id} close={close}/>)}
 </div>
 {current&&<div className="term-path" title={current.cwd}>{current.cwd}</div>}
 </div>
}
