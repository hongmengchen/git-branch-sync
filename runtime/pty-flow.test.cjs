const test=require('node:test')
const assert=require('node:assert/strict')
const {outputFlow}=require('./pty-flow.cjs')
test('flow control counts wide characters, ignores invalid acks and preserves the stream',()=>{
  const log=[], frames=[]
  const flow=outputFlow({pause:()=>log.push('pause'),resume:()=>log.push('resume')},f=>frames.push(f),6,2)
  flow.write('终端');flow.write('🐉OK');flow.write('后')
  for(const n of [NaN,-1,8,2,2,1,3.5])flow.ack(n)
  assert.deepEqual(log,['pause'])
  flow.ack(6);flow.ack(7)
  assert.deepEqual(log,['pause','resume'])
  assert.deepEqual(frames.map(f=>f.seq),[2,6,7])
  assert.equal(frames.map(f=>f.data).join(''),'终端🐉OK后')
})
test('small writes share a receipt; draining a paused stream cannot deadlock',()=>{
  const frames=[]
  let paused=false
  const flow=outputFlow({pause(){paused=true},resume(){paused=false}},f=>frames.push(f))
  for(let i=0;i<256;i++)flow.write('x'.repeat(1024))
  assert.equal(paused,true)
  const requests=frames.filter(f=>f.seq)
  assert.equal(requests.length,8)
  flow.ack(requests.at(-1).seq)
  assert.equal(paused,false)
})
