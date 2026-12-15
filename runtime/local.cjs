const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const semver=require('semver')
const {localManifest}=require('./entries.cjs')
const read=(file,fallback)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return fallback;throw e}}
function write(file,data){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
 const tmp=file+'.'+crypto.randomUUID()
 fs.writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600,flag:'wx'})
 try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
}
function locals(dir){return read(path.join(dir,'terminals.json'),[])}
function localAction(dir,action,id,opts){
 const list=locals(dir)
 let next
 if(action==='local'){
 if(!opts.yes||!opts.sha256)throw Error('请审查本机程序和参数，确认 --sha256 HASH --yes')
 const bytes=fs.readFileSync(path.join(path.resolve(id),'plugin.json'))
 next=localManifest(bytes)
 if(next.sha256!==opts.sha256.toLowerCase())throw Error('本地清单校验失败')
 id=next.id
 }
 const old=list.find(e=>e.id===id)
 if(next){
 if(old?.locked)throw Error('版本已锁定')
 if(old&&!semver.gt(next.version,old.version))throw Error('需要更高版本')
 next.enabled=old?.enabled??true
 if(old){const {previous,...prev}=old;next.previous=prev}
 }else{
 if(!old)throw Error('未知本地插件')
 next={...old}
 if(action==='lock'||action==='unlock')next.locked=action==='lock'
 else if(action==='enable'||action==='disable')next.enabled=action==='enable'
 else if(action==='rollback'&&old.previous&&!old.locked)next=old.previous
 else if(action==='remove')next=null
 else throw Error('请检查操作或版本锁定')
 }
 write(path.join(dir,'terminals.json'),[...list.filter(e=>e.id!==id),...(next?[next]:[])])
 return {id,version:next?.version,enabled:next?.enabled,locked:next?.locked,removed:!next}
}
module.exports={localAction,locals,read,write}
