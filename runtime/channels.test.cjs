const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createHash}=require('node:crypto'),{spawnSync}=require('node:child_process')
test('release metadata rejects beta/stable crossover and corrupt assets',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'channels-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const verify=(version,channel)=>spawnSync(process.execPath,[path.join(__dirname,'../distribution/verify.cjs'),'harness-desk',version,channel,dir],{encoding:'utf8',windowsHide:true})
 function fixtures(v,channel){
 const setup='Harness-Desk-Setup-'+v+'.exe'
 const data=Buffer.from('fixture')
 const files={[setup]:data,[setup+'.blockmap']:data,[channel+'.yml']:'version: '+v+'\npath: '+setup+'\nsha512: '+createHash('sha512').update(data).digest('base64')+'\n'}
 const lines=[]
 for(const [name,bytes] of Object.entries(files)){
 fs.writeFileSync(path.join(dir,name),bytes)
 lines.push(createHash('sha256').update(bytes).digest('hex')+'  '+name)
 }
 fs.writeFileSync(path.join(dir,'SHA256SUMS.txt'),lines.join('\n'))
 return path.join(dir,setup)
 }
 const beta='1.3.0-beta.1'
 fixtures(beta,'beta')
 assert.equal(verify(beta,'beta').status,0)
 assert.notEqual(verify(beta,'stable').status,0)
 const file=fixtures('1.3.0','latest')
 assert.equal(verify('1.3.0','stable').status,0)
 assert.notEqual(verify('1.3.0','beta').status,0)
 fs.appendFileSync(file,'changed')
 assert.notEqual(verify('1.3.0','stable').status,0)
})

test('OIDC check fails closed on unauthenticated dry runs or untrusted workflows',()=>{
 const {inspect,check,names}=require('../distribution/check-oidc.cjs')
 const success='npm verbose oidc Successfully retrieved and set token\nnpm notice Publishing (dry-run)'
 assert.equal(inspect({status:0,stderr:success}),true)
 assert.equal(inspect({status:1,stderr:success}),false)
 assert.equal(inspect({status:0,stderr:'npm warn login required (dry-run)'}),false)
 assert.equal(inspect({status:0,stderr:'oidc Successfully retrieved and set token'}),false)
 assert.deepEqual(names['harness-desk'],['harness-desk','hd-sdk','create-hd-plugin'])
 assert.equal(new Set(Object.values(names).flat()).size,6)
 const env={GITHUB_REPOSITORY:'hongmengchen/harness-desk',GITHUB_REF:'refs/heads/main',
   GITHUB_WORKFLOW_REF:'hongmengchen/harness-desk/.github/workflows/release.yml@refs/heads/main',
   GITHUB_EVENT_NAME:'workflow_dispatch',RUNNER_ENVIRONMENT:'github-hosted'}
 for(const [key,value] of Object.entries({GITHUB_REPOSITORY:'other/harness-desk',GITHUB_REF:'refs/heads/dev',
   GITHUB_WORKFLOW_REF:'channels.yml',GITHUB_EVENT_NAME:'pull_request',RUNNER_ENVIRONMENT:'self-hosted'})){
   assert.throws(()=>check({...env,[key]:value}),assert.AssertionError)
 }
})

test('npm checkout text uses LF on Windows without rewriting plugin release bytes',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'npm-checkout-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const plugin=path.join(root,'portable'),out=path.join(root,'packages')
 const put=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes)}
 const manifest='{"id":"skill-stats","version":"0.4.0"}\r\n'
 put(path.join(root,'LICENSE'),'MIT\r\n')
 put(path.join(root,'plugin.json'),manifest)
 put(path.join(plugin,'plugin.json'),manifest)
 const binary=Buffer.from([0xff,0,13,10,0])
 put(path.join(plugin,'stats-worker.exe'),binary)
 for(const f of ['cli.cjs','backend.cjs','runtime/terminal.cjs'])put(path.join(plugin,f),'#!/usr/bin/env node\r\n')
 const p=spawnSync(process.execPath,[path.join(__dirname,'../distribution/pack.cjs'),'skill-stats','0.4.0',root,plugin,out],{encoding:'utf8',windowsHide:true})
 assert.equal(p.status,0,p.stderr)
 const read=file=>fs.readFileSync(path.join(out,'skill-stats',file))
 assert.equal(read('LICENSE').toString(),'MIT\n')
 assert.equal(read('plugin.json').toString(),manifest)
 assert.deepEqual(read('stats-worker.exe'),binary)
})

test('Desk npm uses only the installer CLI, never a stale dist copy',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hd-parity-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const put=(name,bytes)=>{
  const target=path.join(root,name)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.writeFileSync(target,bytes)
 }
 put('package.json',JSON.stringify({name:'harness-desk',version:'1.2.1'}))
 for(const f of ['LICENSE','sdk/index.cjs','sdk/index.d.ts','sdk/create.cjs','plugin-api.ts'])put(f,'#!/usr/bin/env node\n')
 put('dist/runtime/hd.cjs','#!/usr/bin/env node\n// stale\n')
 const pack=out=>spawnSync(process.execPath,[path.join(__dirname,'../distribution/pack.cjs'),
  'harness-desk','1.2.1',root,path.join(root,'portable'),path.join(root,out)],{encoding:'utf8',windowsHide:true})
 assert.notEqual(pack('missing').status,0)
 const original=Buffer.from('#!/usr/bin/env node\r\n// shipped\r\n')
 put('portable/resources/runtime/hd.cjs',original)
 const result=pack('out')
 assert.equal(result.status,0,result.stderr)
 assert.deepEqual(fs.readFileSync(path.join(root,'out/harness-desk/runtime/hd.cjs')),original)
})

test('npm retry skips an existing SDK and tolerates delayed indexing without republishing',async()=>{
 const {distribute}=require('../distribution/npm.cjs')
 const plan=['sdk','generator','cli'].map((scoped,i)=>({scoped,tag:'latest',version:'1.2.1',integrity:scoped,missing:i!==0}))
 const uploads=[]
 let waits=0
 await distribute(plan,x=>uploads.push(x.scoped),item=>{
  if(item.missing&&waits<7)return null
  return {version:item.version,integrity:item.integrity}
 },async()=>{waits++})
 assert.equal(waits,7)
 assert.deepEqual(uploads,['generator','cli'])
 await assert.rejects(distribute(plan.slice(0,1),assert.fail,()=>({integrity:'wrong'}),assert.fail),/Published bytes differ/)
 await assert.rejects(distribute(plan.slice(0,1),assert.fail,()=>null,async()=>{}),/did not converge/)
})
