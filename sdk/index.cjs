const {createHash}=require('node:crypto')
function defineTerminal({id,name,command,args=[],version='1.0.0',platforms=['win32-x64']}){
 if(!/^local-[a-z0-9-]{1,48}$/.test(id)||!name||name.length>64||!command||typeof command!=='string'||!/^\d+\.\d+\.\d+$/.test(version)||
 !Array.isArray(args)||args.some(v=>typeof v!=='string'||/[\r\n\0]/.test(v)))throw Error('Invalid local terminal extension')
 return {id,name,protocol:1,version,engines:{harnessDesk:'^1.2.0'},platforms,permissions:['terminal'],entries:{tui:{runtime:'external',command,args}}}
}
const serialize=manifest=>JSON.stringify(manifest,null,2)+'\n'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
module.exports={defineTerminal,digest,serialize}
