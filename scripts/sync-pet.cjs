const fs=require('node:fs')
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const source=process.argv[2]||'../harness-pets'
const commit='3aca4505a745fe8aed4f6e8c48e54208f13528af'
const target=path.join(__dirname,'../assets/pet')
fs.mkdirSync(target,{recursive:true})
for(const file of ['character/manifest.json','character/yanqing-v2.png','character/idle.png','ATTRIBUTION.md','LICENSE.txt']){
  const bytes=execFileSync('git',['-C',source,'show',commit+':pets/yanqing/'+file],{maxBuffer:16*1024*1024})
  fs.writeFileSync(path.join(target,path.basename(file)),bytes)
}
console.log(require('../runtime/pet-pack.cjs').loadPack(path.join(target,'manifest.json')).hash)
