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
