const {test}=require('node:test')
const assert=require('node:assert/strict')
const {notice}=require('../sdk/terminal-package/alerts.cjs')
const {Inbox}=require('./pet-events.cjs')

test('credential alerts distinguish expiry, rejection, offline and short lifetimes',()=>{
  const now=1800000000
  const check=(seconds,lifetime)=>notice({expiresAt:now+seconds,issuedAt:lifetime?now+seconds-lifetime:undefined},now)
  assert.equal(check(15*86400),undefined)
  for(const [s,label] of [[14*86400,'14 天'],[7*86400,'7 天'],[86400,'1 天'],[3600,'1 小时'],[900,'15 分钟'],[300,'5 分钟']]){
    assert.deepEqual(check(s),['waiting','凭据将在 '+label+'内到期'])
  }
  assert.equal(check(3599,3600),undefined)
  assert.equal(check(90,200)[0],'waiting')
  assert.equal(check(0)[0],'failed')
  assert.equal(notice({problem:'offline'})[0],'review')
  assert.equal(notice({problem:'invalid'})[0],'failed')
  assert.equal(notice({problem:'denied'})[0],'failed')
  assert.equal(notice({problem:'unknown secret'}),undefined)
  assert.equal(notice({problem:'offline',expiresAt:now+4},now)[0],'waiting')
})

test('same alert key is isolated per source and replay does not reset read state',()=>{
  const box=new Inbox()
  const data={taskId:'credential',status:'waiting',title:'即将到期'}
  box.plugin('a','A',data)
  const item=box.items.get('tool:a:credential')
  item.read=true
  box.plugin('b','B',data)
  assert.equal(box.plugin('a','A',data),undefined)
  assert.equal(box.items.size,2)
  assert.equal(box.items.get('tool:a:credential').read,true)
  box.plugin('a','A',{...data,status:'failed'})
  assert.ok(!box.items.get('tool:a:credential').read)
  assert.deepEqual(box.view({private:true}).map(x=>x.label),['凭据即将到期','凭据异常'])
  assert.ok(box.plugin('a','A',{...data,status:'cancelled'}))
  assert.equal(box.items.size,1)
})

test('notification focuses only the running plugin, never a same-id local tab',()=>{
  const {Terminals}=require('./terminals.cjs')
  const messages=[]
  const terminals=new Terminals(msg=>messages.push(msg))
  for(const [id,plugin,closing] of [['local',false,false],['closed',true,true],['running',true,false]]){
    terminals.tabs.set(id,{tab:{id,tool:'example'},plugin,closing})
  }
  assert.equal(terminals.focusTool('absent'),false)
  assert.equal(terminals.focusTool('example'),true)
  assert.deepEqual(messages,[{id:'running',focus:true}])
})
