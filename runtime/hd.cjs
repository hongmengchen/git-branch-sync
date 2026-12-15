#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),{parseArgs}=require('node:util')
const semver=require('semver')
const {readManifest,download,unpack,discover,validate}=require('./catalog.cjs')
const community=require('./community.cjs'),{nodeEntry,external,builtins}=require('./entries.cjs')
const {locals,localAction,read,write}=require('./local.cjs'),{request}=require('./bridge.cjs')
const pkg=require('../package.json')
const config=path.join(os.homedir(),'.config','hmck','harness-desk')
const data=process.env.LOCALAPPDATA||process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config')
const store=path.join(data,'hmck','harness-desk','plugins')
const inventory=path.join(config,'plugins.json')
const bundle=path.join(__dirname,'../bundled')
const base=validate(require('../plugins/index.json'))
const summary='hd list | discover | install | enable | disable | upgrade | lock | unlock | remove | rollback ID | local DIR --sha256 HASH --yes | run ID [--project DIR] [--tui] [-- TOOL_ARGS] [--json]'
function usage(msg){throw Object.assign(Error(msg),{code:2})}
function load(){
 const state=read(inventory,{installed:{}})
 const rows=new Map()
 for(const entry of [...base,...community.select(require('../plugins/community.json')),...validate(state.catalog||[])]){
 const old=rows.get(entry.id)
 if(!old||!!entry.web===!!old.web&&semver.gt(entry.version,old.version))rows.set(entry.id,entry)
 }
 for(const e of base.filter(x=>x.builtin&&fs.existsSync(path.join(bundle,x.id,"plugin.json")))){
 const old=state.installed[e.id]
 if(!old||!old.removed&&!old.locked&&(!old.local||semver.gte(e.version,old.version)))state.installed[e.id]={version:e.version,enabled:old?.enabled??true}
 }
 return {installed:state.installed,catalog:[...rows.values()]}
}
function root(id,item){return item.local?path.join(store,id,item.version):path.join(bundle,id)}
async function offline(action,id){
 const state=load(),{installed,catalog}=state
 if(action==='discover'){
 for(const entry of [...await discover(),...await community.discover()]){
 const old=catalog.find(x=>x.id===entry.id)
 if(!old)catalog.push(entry)
 else if(!!entry.web===!!old.web&&semver.gt(entry.version,old.version))Object.assign(old,entry)
 }
 }else{
 const e=catalog.find(x=>x.id===id),old=installed[id]
 if(!e)throw Error('未知插件')
 if(action==='install'){
 if(old?.locked)throw Error('版本已锁定')
 if(old?.version&&!semver.gt(e.version,old.version))throw Error('已是最新版')
 const local=!base.some(x=>x.id===id&&x.version===e.version&&x.builtin&&fs.existsSync(path.join(bundle,x.id,"plugin.json")))
 const next={version:e.version,enabled:old?.enabled??true,local,web:!!e.web,sha256:e.sha256}
 const target=root(id,next)
 if(local){
 const bytes=await (e.web?community.download(e):download(e))
 const stage=target+'.partial-'+require('node:crypto').randomUUID()
 try{
 const m=unpack(bytes,e,stage)
 if(e.web){next.permissions=m.permissions;next.grants=(old?.grants||[]).filter(p=>m.permissions.includes(p))}
 fs.rmSync(target,{recursive:true,force:true});fs.renameSync(stage,target)
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
 }else readManifest(target,id,e.version)
 if(old?.version){const {previous,...prev}=old;next.previous=prev}
 installed[id]=next
 }else{
 if(!old?.version)throw Error('尚未安装')
 if(action==='remove')installed[id]={removed:true}
 else if(action==='enable'||action==='disable')old.enabled=action==='enable'
 else if(action==='lock'||action==='unlock'){
 if(!old.local&&action==='lock'){
 const target=root(id,{...old,local:true})
 fs.cpSync(root(id,old),target,{recursive:true});readManifest(target,id,old.version);old.local=true
 }
 old.locked=action==='lock'
 }else if(action==='rollback'&&old.previous&&!old.locked){
 const prev=old.previous
 readManifest(root(id,prev),id,prev.version,prev.web)
 installed[id]={...prev,locked:true}
 }else throw Error('没有可回退的版本，或版本已锁定')
 }
 }
 write(inventory,state)
 if(action==='remove')fs.rmSync(path.join(store,id),{recursive:true,force:true})
}
async function main(){
 const args=process.argv.slice(2),i=args.indexOf('--'),extra=i<0?[]:args.splice(i).slice(1)
 let result
 try{result=parseArgs({args,allowPositionals:true,options:{help:{type:'boolean'},version:{type:'boolean'},json:{type:'boolean'},yes:{type:'boolean'},tui:{type:'boolean'},sha256:{type:'string'},project:{type:'string'}}})}catch(e){usage(e.message)}
 const {values:o,positionals:[cmd='list',id='',...rest]}=result
 const log=v=>console.log(o.json?JSON.stringify(v):typeof v==='string'?v:JSON.stringify(v,null,2))
 if(o.help)return log(summary)
 if(o.version)return log(o.json?{version:pkg.version}:'hd '+pkg.version)
 if(rest.length||(!id&&!['discover','list'].includes(cmd)))usage(summary)
 const {installed,catalog}=load(),local=locals(config)
 if(cmd==='list')return log([...catalog.map(e=>({id:e.id,version:installed[e.id]?.version,enabled:!!installed[e.id]?.enabled,locked:!!installed[e.id]?.locked,latest:e.version})),...local.map(({id,enabled,version,locked})=>({id,enabled,version,locked}))])
 if(cmd==='run'){
 let spec
 const native=[...local,...builtins].find(e=>e.id===id)
 if(native){
 if(native.enabled===false)throw Error('插件已停用')
 if(o.json)usage('交互工具不能使用 --json')
 spec=external(native,o.project,extra)
 }else{
 const item=installed[id]
 if(!catalog.some(e=>e.id===id)||!item?.enabled||item.web)throw Error('请启用可信工具')
 let folder=root(id,item)
 if(!item.local&&!fs.existsSync(folder)){
 const cache=path.join(store,id,item.version)
 const row=base.find(x=>x.id===id&&x.version===item.version)
 if(!row)throw Error('Desk 内置版本不同，请使用桌面版随附的 hd.cmd')
 if(!fs.existsSync(cache)){
 const stage=cache+'.partial-'+require('node:crypto').randomUUID()
 try{unpack(await download(row),row,stage);fs.renameSync(stage,cache)}
 finally{fs.rmSync(stage,{recursive:true,force:true})}
 }
 folder=cache
 }
 spec=nodeEntry(folder,readManifest(folder,id,item.version),o.tui?'tui':'cli',o.project,[...extra,...(o.json?['--json']:[])])
 }
 process.exitCode=await new Promise((resolve,reject)=>{
 const child=spawn(spec.file,spec.args,{stdio:'inherit',env:spec.env,cwd:spec.cwd,shell:false})
 child.on('error',reject);child.on('exit',(code,signal)=>resolve(signal?130:code??1))
 })
 return
 }
 if(['install','upgrade','remove'].includes(cmd)&&!o.yes)usage('请审查来源及本机权限，并明确指定 --yes')
 if(cmd==='local'||local.some(e=>e.id===id)){
 const res=localAction(config,cmd,id,o)
 await request(config,'refresh-local',res.id)
 return log(res)
 }
 if(!['discover','install','upgrade','enable','disable','remove','lock','unlock','rollback'].includes(cmd))usage(summary)
 if(cmd!=='discover'&&!catalog.some(e=>e.id===id))usage('未知工具')
 if(cmd==='upgrade'||cmd==='discover'){
 if(!await request(config,'discover',''))await offline('discover','')
 if(cmd==='discover')return log(load().catalog)
 }
 const op=cmd==='upgrade'?'install':cmd
 if(!await request(config,op,id))await offline(op,id)
 log({id,action:cmd,ok:true})
}
main().catch(e=>{const code=e.code===2?2:1;console.error(process.argv.includes('--json')?JSON.stringify({code,error:e.message}):e.message);process.exitCode=code})
