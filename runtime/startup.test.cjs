const {test}=require('node:test')
const assert=require('node:assert/strict')
const {loginItem,onStartup}=require('./startup.cjs')

test('background activation follows the installed official plugin and respects opt-out',()=>{
  const item={enabled:true,locked:true},manifest={backend:'worker.cjs',contributes:{events:['assistant']}}
  assert.ok(onStartup(item,manifest))
  assert.ok(!onStartup({...item,web:true},manifest))
  assert.ok(!onStartup({...item,enabled:false},manifest))
  assert.ok(!onStartup(item,{...manifest,type:'web'}))
  manifest.contributes.background=false
  assert.ok(!onStartup(item,manifest))
  manifest.contributes={background:true}
  assert.ok(onStartup(item,manifest))
  assert.ok(!onStartup(item,{...manifest,backend:null}))
  manifest.contributes={}
  assert.ok(!onStartup(item,manifest))
})
test('login item is opt-in, tray-only, and verifies OS readback',()=>{
  let state={openAtLogin:false},writes=0
  const app={setLoginItemSettings(options){
    assert.equal(options.enabled,options.openAtLogin)
    writes++;state=options
  },getLoginItemSettings({path,args}){
    assert.equal(path,process.execPath)
    assert.deepEqual(args,['--start-in-tray'])
    return state
  }}
  const item=loginItem(app,true)
  assert.equal(item.read(),false)
  assert.equal(writes,0)
  item.set(true)
  assert.equal(item.read(),true)
  state.executableWillLaunchAtLogin=false
  assert.equal(item.read(),false)
  item.set(false)
  assert.equal(item.read(),false)
  assert.throws(()=>item.set(1))
  assert.throws(()=>loginItem(app,false).set(true))
  assert.equal(writes,2)
  app.setLoginItemSettings=()=>{}
  assert.throws(()=>item.set(true),/Windows/)
})
