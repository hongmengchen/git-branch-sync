const test=require('node:test')
const assert=require('node:assert/strict')
const {spawn,spawnSync}=require('node:child_process')
const path=require('node:path')
const {createNativeObserver}=require('./pet-uia.cjs')
const id='12345678-1234-1234-1234-123456789abc'

test('native observer accepts only valid window identities and explicit session identifiers',async t=>{
  let starts=0
  const script=`const r=require('node:readline').createInterface({input:process.stdin});r.on('line',s=>{const q=JSON.parse(s);process.stdout.write(JSON.stringify({seq:q.seq,id:q.pid===42?'${id}':'invalid'})+'\\n')})`
  const observer=createNativeObserver({start:()=>{starts++;return spawn(process.execPath,['-e',script],{stdio:['pipe','pipe','ignore'],windowsHide:true})}})
  t.after(()=>observer.stop())
  assert.equal(await observer.current({id:'not-a-handle',pid:42}),null)
  assert.equal(starts,0)
  assert.equal(await observer.current({id:'0x100',pid:42}),id)
  assert.equal(await observer.current({id:'0x100',pid:43}),null)
  assert.equal(starts,1)
})
test('an unresponsive native observer is stopped and fails closed',async t=>{
  let starts=0
  const observer=createNativeObserver({timeout:80,start:()=>{starts++;return spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['pipe','pipe','ignore'],windowsHide:true})}})
  t.after(()=>observer.stop())
  assert.equal(await observer.current({id:'0x100',pid:42}),null)
  assert.equal(await observer.current({id:'0x100',pid:42}),null)
  assert.equal(starts,1,'a stalled provider must not be restarted continuously')
})
test('Windows helper rejects an invalid handle without inspecting any window', {skip:process.platform!=='win32'},()=>{
  const executable=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  const result=spawnSync(executable,['-NoLogo','-NoProfile','-NonInteractive','-Mta','-File',path.join(__dirname,'pet-uia.ps1')],
    {input:JSON.stringify({seq:7,window:'invalid',pid:42})+'\n',encoding:'utf8',windowsHide:true,timeout:10000})
  assert.equal(result.status,0)
  assert.deepEqual(JSON.parse(result.stdout),{seq:7,id:null})
})
