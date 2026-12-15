const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const [id,version,channel,dir]=process.argv.slice(2)
const tag=channel==='beta'?'beta':'latest'
const registry='https://registry.npmjs.org/'
const npm=(...args)=>execFileSync('npm',[...args,'--registry='+registry],{encoding:'utf8'})
const pinned=id==='harness-desk'?['hd-sdk','create-hd-plugin','harness-desk']:[id]
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'hongmengchen/'+id)
 assert.equal(process.env.GITHUB_REF,'refs/heads/main')
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch')
 const [major,minor]=npm('--version').trim().split('.').map(Number)
 assert(major>11||major===11&&minor>=6)
 for(const name of pinned){
  const file=path.resolve(dir,'hongmengchen-'+name+'-'+version+'.tgz')
  const meta=JSON.parse(execFileSync('tar',['-xOf',file,'package/package.json'],{encoding:'utf8'}))
  const scoped='@hongmengchen/'+name
  assert.equal(meta.name,scoped);assert.equal(meta.version,version);assert(!meta.scripts)
  assert.equal(meta.repository.url,'git+https://github.com/hongmengchen/'+id+'.git')
  const integrity='sha512-'+crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64')
  const existing=await fetch(registry+encodeURIComponent(scoped)+'/'+version)
  if(existing.status===404)npm('publish',file,'--ignore-scripts','--tag',tag,'--provenance','--access','public')
  else {assert(existing.ok);assert.equal((await existing.json()).dist.integrity,integrity)}
  for(let i=0;i<6;i++){
   try{
    assert.equal(npm('view',scoped+'@'+version,'dist.integrity','--prefer-online').trim(),integrity)
    assert.equal(npm('view',scoped+'@'+tag,'version','--prefer-online').trim(),version)
    break
   }catch(e){if(i===5)throw e;await new Promise(resolve=>setTimeout(resolve,10000))}
  }
  console.log(scoped,tag,version,'verified')
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
