const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const [id,version,channel,dir]=process.argv.slice(2)
const tag=channel==='beta'?'beta':'latest'
const registry='https://registry.npmjs.org/'
const npm=(...args)=>execFileSync('npm',[...args,'--registry='+registry],{encoding:'utf8'})
const pinned=id==='harness-desk'?['hd-sdk','create-hd-plugin','harness-desk']:[id]
// Submitting a version and reading it through npm's public index are separate
// operations. Only retry reads. A failed upload is reconciled by a new retry run.
async function distribute(plan, publish, read, wait){
 for(const item of plan){
  if(item.missing)await publish(item)
  else console.log(item.scoped,'already published, SHA512 matched')
 }
 const pending=new Set(plan)
 for(let i=0;pending.size;i++){
  for(const item of pending){
   const result=await read(item)
   if(!result)continue
   assert.equal(result.integrity,item.integrity,'Published bytes differ for '+item.scoped)
   if(result.version!==item.version)continue
   console.log(item.scoped,item.tag,item.version,'verified')
   pending.delete(item)
  }
  if(!pending.size)return
  const names=Array.from(pending,x=>x.scoped).join(', ')
  if(i===32)throw Error('Registry did not converge: '+names)
  console.log('Waiting for registry:',names)
  await wait(15000)
 }
}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'hongmengchen/'+id)
 assert.equal(process.env.GITHUB_REF,'refs/heads/main')
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch')
 const [major,minor]=npm('--version').trim().split('.').map(Number)
 assert(major>11||major===11&&minor>=6)
 const plan=[]
 for(const name of pinned){
  const file=path.resolve(dir,'hongmengchen-'+name+'-'+version+'.tgz')
  const meta=JSON.parse(execFileSync('tar',['-xOf',file,'package/package.json'],{encoding:'utf8'}))
  const scoped='@hongmengchen/'+name
  assert.equal(meta.name,scoped);assert.equal(meta.version,version);assert(!meta.scripts)
  assert.equal(meta.repository.url,'git+https://github.com/hongmengchen/'+id+'.git')
  const integrity='sha512-'+crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64')
  const existing=await fetch(registry+encodeURIComponent(scoped)+'/'+version)
  const missing=existing.status===404
  if(!missing){assert(existing.ok);assert.equal((await existing.json()).dist.integrity,integrity)}
  plan.push({scoped,version,tag,file,integrity,missing})
 }
 await distribute(plan,({file})=>{
  npm('publish',file,'--ignore-scripts','--tag',tag,'--provenance','--access','public')
 },async({scoped})=>{
  const resp=await fetch(registry+scoped.replace('/','%2f'),{cache:'no-store',signal:AbortSignal.timeout(15000)}).catch(()=>null)
  if(!resp||resp.status===404||resp.status===429||resp.status>=500)return null
  assert(resp.ok,'Unexpected registry response: '+resp.status)
  const pack=await resp.json()
  if(!pack.versions?.[version])return null
  return {integrity:pack.versions[version].dist.integrity,version:pack['dist-tags']?.[tag]}
 },ms=>new Promise(resolve=>setTimeout(resolve,ms)))
}
module.exports={distribute}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
