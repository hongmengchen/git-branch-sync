#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path')
const {defineTerminal,digest,serialize}=require('./index.cjs')
const [id,command='git',...args]=process.argv.slice(2)
if(id==='--version')console.log(require('./package.json').version)
else if(!id||id==='--help')console.log('create-hd-plugin local-example [command] [args...]')
else try{
 const data=serialize(defineTerminal({id,name:id.slice(6),command,args:process.argv[3]?args:['status','--short','--branch']}))
 fs.mkdirSync(id)
 fs.writeFileSync(path.join(id,'plugin.json'),data,{flag:'wx'})
 console.log('Review plugin.json and the executable, then run:\nhd local '+id+' --sha256 '+digest(data)+' --yes')
}catch(e){console.error(e.message);process.exitCode=2}
