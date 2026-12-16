const { test } = require('node:test')
const assert = require('node:assert/strict')
const { canAutoInstall } = require('./update-policy.cjs')
test('installs only with an enabled update, idle system, hidden window and no ongoing operations', () => {
  const ready = { platform: 'win32', packaged: true, downloaded: true, enabled: true, windowVisible: false, idleSeconds: 300, jobs: [], settingsWriting: 0, quitting: false }
  assert.equal(canAutoInstall(ready), true)
  for (const change of [{platform:'darwin'}, {packaged:false}, {downloaded:false}, {enabled:false}, {windowVisible:true}, {idleSeconds:299}, {jobs:[{busy:true}]}, {jobs:[{pending:true}]}, {settingsWriting:1}, {quitting:true}]) assert.equal(canAutoInstall({...ready, ...change}), false, JSON.stringify(change))
})

const {autoCandidate,transfer}=require('./update-policy.cjs')
const {readBytes}=require('./catalog.cjs')
test('auto updates require an installed, enabled, unlocked official stable upgrade',()=>{
 const entry={id:'official',version:'1.3.0'}
 const current={enabled:true,version:'1.2.0'}
 assert.equal(autoCandidate(entry,current),true)
 for(const x of [undefined,{enabled:false},{...current,locked:true},{...current,enabled:false},{...current,web:true},{...current,version:'1.3.0'}])
   assert.equal(autoCandidate(entry,x),false)
 for(const x of [{web:true},{version:'1.4.0-beta.1'},{version:'bad'},{version:'1.0.0'}])
   assert.equal(autoCandidate({...entry,...x},current),false)
})
test('real streamed bytes drive determinate and unknown length progress with size limits',async()=>{
 const parts=[Buffer.alloc(3),Buffer.alloc(7)]
 const response=headers=>({headers:new Headers(headers),body:parts})
 const track=[]
 const bytes=await readBytes(response({'Content-Length':10}),10,(n,t)=>track.push(transfer(n,t,10).percent))
 assert.deepEqual(track,[30,100])
 assert.equal(bytes.length,10)
 for(const headers of [{},{'content-encoding':'gzip','content-length':3}]){
    await readBytes(response(headers),10,(n,t)=>assert.equal(transfer(n,t).percent,null))
 }
 await assert.rejects(readBytes(response({}),9),/大小/)
 await assert.rejects(readBytes(response({'content-length':11}),10),/大小/)
})

test('automatic installation waits after each newly discovered version',()=>{
 let now=1
 const p=require('./update-policy.cjs').previews(()=>now)
 assert.equal(p.record('app','1'),true)
 assert.equal(p.ready('app','1'),false)
 now+=299999
 assert.equal(p.record('app','1'),false)
 assert.equal(p.ready('app','1'),false)
 now++
 assert.equal(p.ready('app','1'),true)
 assert.equal(p.ready('other','1'),false)
 assert.equal(p.record('app','2'),true)
 assert.equal(p.ready('app','2'),false)
})
