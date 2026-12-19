const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {createContext}=require('./pet-context.cjs')
const {currentCodex,expression}=require('./pet-codex.cjs')
const id='12345678-1234-1234-1234-123456789abc',other='12345678-1234-1234-1234-123456789def'
const row={provider:'codex',id,title:'项目甲',workspace:'C:/fixture'}
const makeWindow=(title='Codex')=>({id:'0x100',pid:42,appName:'Codex',title})
function fixture(){
  let win=makeWindow(),selection=null,time=1000,results={items:[row],more:false,incomplete:false}
  let calls=0
  const context=createContext({readWindow:()=>win,ownPid:99,selected:()=>selection,clock:()=>time,notify:()=>calls++,
    search:async()=>results,summary:async(provider,id)=>({provider,id,title:'私密会话',hasNote:true,todoCount:2})})
  return {context,get win(){return win},set win(value){win=value},set selection(value){selection=value},
    set time(value){time=value},set results(value){results=value},get calls(){return calls}}
}
test('an explicit thread id and a verified HD selection associate without leaking titles or note text',async()=>{
  const f=fixture(),c=f.context
  f.win=makeWindow('codex://threads/'+id)
  await c.poll()
  assert.deepEqual(c.target(),{page:'harness-sessions',agent:'codex',session:id,focusNote:true})
  assert.equal(c.view().match.source,'automatic')
  assert.equal(c.view().match.todoCount,2)
  assert.equal(c.view().bubble,true)
  c.dismiss();await c.refresh()
  assert.equal(c.view().bubble,false,'a dismissed suggestion does not immediately recur')
  f.time=301001
  await c.refresh()
  assert.equal(c.view().bubble,true,'a later return may suggest the note again')
  assert(!JSON.stringify(c.view()).includes('私密会话'))
  assert(!JSON.stringify(c.view()).includes(id))
  f.win={id:'hd',pid:99,appName:'Harness Desk',title:'Harness Desk'}
  f.selection={provider:'codex',id:other}
  await c.poll()
  assert.equal(c.view(false).match.source,'desk')
  assert.equal(c.target().session,other)
  f.selection=null
  await c.poll()
  assert.equal(c.target(),null)
  c.stop()
})
test('a unique matching title is a suggestion, never an automatic association',async()=>{
  const f=fixture(),c=f.context
  f.win=makeWindow('项目甲 - Codex')
  await c.poll()
  assert.equal(c.target(),null)
  assert.equal(c.view(false).suggestion.title,'项目甲')
  f.results={items:[row,{...row,id:other}],more:false,incomplete:false}
  await c.refresh()
  assert.equal(c.view().suggestion,null)
  f.results={items:[row],more:false,incomplete:true}
  await c.refresh()
  assert.equal(c.view().suggestion,null)
  f.win=makeWindow('thread/'+id+' thread/'+other)
  await c.poll()
  assert.equal(c.target(),null)
  c.stop()
})
test('native Codex identity is rechecked before display and before opening the note',async()=>{
  let observed=id,reads=0
  const c=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},
    native:async()=>{reads++;return observed},search:async()=>({items:[]}),
    summary:async(provider,id)=>({provider,id,title:'Fixture',hasNote:true,todoCount:1})})
  await c.poll()
  assert.equal(c.view().match.source,'automatic')
  assert.equal((await c.checkedTarget()).session,id)
  assert.ok(reads>=3,'identity must be checked after lookup and on navigation')
  observed=other
  assert.equal(await c.checkedTarget(),null)
  await c.refresh()
  assert.equal(c.target().session,other)
  observed=null
  await c.refresh()
  assert.equal(c.target(),null)
  c.stop()
})
test('a changing or unavailable native identity is never attributed to the previous session',async()=>{
  let calls=0
  const c=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},
    native:async()=>++calls===1?id:other,search:async()=>({items:[]}),
    summary:async(provider,id)=>({provider,id,title:'Fixture',hasNote:true,todoCount:1})})
  await c.poll()
  assert.equal(c.target(),null)
  c.stop()
  const unavailable=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},
    native:async()=>{throw Error('unavailable')},search:async()=>({items:[]}),summary:async()=>null})
  await unavailable.poll()
  assert.equal(unavailable.target(),null)
  unavailable.stop()
})
test('a manual association can be changed from the pet without opening settings',async()=>{
  const f=fixture(),c=f.context
  await c.poll();await c.choose();await c.find('')
  await c.bind({token:c.view().token,provider:'codex',id})
  await c.poll()
  assert.equal(c.view().bound,true)
  assert.equal(c.view().canChoose,true)
  f.results={items:[{...row,id:other}],more:false,incomplete:false}
  await c.choose();await c.find('')
  assert.equal(c.view().bound,false)
  await c.bind({token:c.view().token,provider:'codex',id:other})
  await c.poll()
  assert.equal(c.target().session,other)
  c.stop()
})
test('a manually selected Codex session is cleared when a verified native selection changes',async()=>{
  let observed=id
  const c=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},native:async()=>observed,
    search:async()=>({items:[row]}),summary:async(provider,id)=>({provider,id,title:'Fixture',hasNote:true,todoCount:1})})
  await c.poll();await c.choose();await c.find('')
  await c.bind({token:c.view().token,provider:'codex',id})
  await c.poll()
  assert.equal(c.view().match.source,'manual')
  observed=other
  assert.equal(await c.checkedTarget(),null)
  await c.refresh()
  assert.equal(c.view().bound,false)
  assert.equal(c.target(),null)
  await c.poll()
  assert.equal(c.target().session,other)
  c.stop()
})
test('manual selection binds only the captured window and is invalidated on title, window or lock changes',async()=>{
  const f=fixture(),c=f.context
  await c.poll();await c.choose()
  const token=c.view().token
  assert.equal(c.view().choosing,true)
  await assert.rejects(c.bind({token,provider:'codex',id:other}),/当前搜索结果/)
  f.win={id:'hd',pid:99,appName:'Harness Desk',title:'设置'}
  await c.poll()
  await c.bind({token,provider:'codex',id})
  assert.equal(c.view().bound,true)
  f.win=makeWindow()
  await c.poll()
  assert.equal(c.view().match.source,'manual')
  f.win=makeWindow('另一个会话')
  assert.equal(await c.checkedTarget(),null,'opening a stale association is refused before the next poll')
  await c.poll()
  assert.equal(c.target(),null)
  assert.equal(c.view().bound,false)
  c.pause()
  assert.equal(c.target(),null)
  c.stop()
})
test('stale async results and expired manual bindings never assign a different foreground window',async()=>{
  let win=makeWindow('codex://threads/'+id),finish
  const c=createContext({readWindow:()=>win,ownPid:99,selected:()=>null,notify:()=>{},search:async()=>({items:[]}),
    summary:()=>new Promise(resolve=>{finish=resolve})})
  const pending=c.poll()
  while(!finish)await new Promise(r=>setTimeout(r,0))
  win={id:'other',pid:43,appName:'编辑器',title:'别的窗口'}
  finish({provider:'codex',id,title:'私密',hasNote:true,todoCount:1})
  await pending
  assert.equal(c.target(),null)
  await c.poll()
  assert.equal(c.view().app,'编辑器')
  c.stop()
  const f=fixture()
  await f.context.poll();await f.context.choose()
  const token=f.context.view().token
  f.time=122000
  await assert.rejects(f.context.bind({token,provider:'codex',id}),/过期/)
  f.context.stop()
})
test('an older search response cannot replace the current manual picker results',async()=>{
  let finish
  const c=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},
    summary:async(provider,id)=>({provider,id}),
    search:query=>query==='slow'?new Promise(resolve=>{finish=resolve}):Promise.resolve({items:query==='new'?[{...row,id:other}]:[row]})})
  await c.poll();await c.choose()
  const slow=c.find('slow')
  await c.find('new')
  finish({items:[row]})
  await slow
  assert.deepEqual(c.view().choices.map(s=>s.id),[other])
  c.stop()
})
test('a missing foreground window clears any transient manual association',async()=>{
  const f=fixture(),c=f.context
  await c.poll();await c.choose()
  await c.bind({token:c.view().token,provider:'codex',id})
  await c.poll()
  assert.equal(c.view().match.source,'manual')
  f.win=null;await c.poll()
  assert.equal(c.target(),null)
  f.win=makeWindow();await c.poll()
  assert.equal(c.target(),null)
  c.stop()
})
test('Codex debug adapter requires a matching process, one eligible target and a local endpoint',async()=>{
  const state={port:9335,desktop:{processId:42}}
  const page={type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9335/devtools/page/abc'}
  let reads=0
  const opts={readState:async()=>state,readTargets:async()=>[page],readValue:async()=>{reads++;return id}}
  assert.equal(await currentCodex({pid:42},opts),id)
  assert.equal(await currentCodex({pid:43},opts),null)
  assert.equal(await currentCodex({pid:42},{...opts,readTargets:async()=>[page,page]}),null)
  assert.equal(await currentCodex({pid:42},{...opts,readTargets:async()=>[{...page,webSocketDebuggerUrl:'ws://example.com:9335/devtools/page/abc'}]}),null)
  assert.equal(await currentCodex({pid:42},{...opts,readValue:async()=>'not-a-thread'}),null)
  assert.equal(reads,1)
})
test('opening a debug-derived session rechecks the current Codex thread',async()=>{
  let current=id
  const c=createContext({readWindow:()=>makeWindow(),ownPid:99,selected:()=>null,notify:()=>{},debug:async()=>current,
    search:async()=>({items:[]}),summary:async(provider,id)=>({provider,id,title:'Fixture',hasNote:true,todoCount:1})})
  await c.poll()
  assert.equal((await c.checkedTarget()).session,id)
  current=other
  assert.equal(await c.checkedTarget(),null)
  c.stop()
})
test('Codex page selection rejects ambiguous or hidden thread markers',()=>{
  const node=(value,hidden=false)=>({closest:()=>hidden,getAttribute:()=>value})
  const run=nodes=>vm.runInNewContext(expression,{document:{querySelectorAll:selector=>selector==='[data-thread-id]'?nodes:[]}})
  assert.equal(run([node('thread/'+id)]),id)
  assert.equal(run([node('thread/'+id),node('thread/'+other)]),null)
  assert.equal(run([node('thread/'+id),node('thread/'+other,true)]),id)
  assert.equal(run([node('chatgpt: '+id)]),null)
  assert.equal(run([node('thread/'+id),node('chatgpt: '+other)]),null)
})
test('Codex adapter connects only to a disposable loopback CDP fixture',async t=>{
  const http=require('node:http'),crypto=require('node:crypto')
  let port,received
  const server=http.createServer((req,res)=>{
    assert.equal(req.url,'/json/list')
    res.end(JSON.stringify([{type:'page',url:'app://-/index.html',webSocketDebuggerUrl:`ws://127.0.0.1:${port}/devtools/page/fixture`}]))
  })
  server.on('upgrade',(req,socket)=>{
    const accept=crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
    socket.once('data',buffer=>{
      let length=buffer[1]&127,offset=2
      if(length===126){length=buffer.readUInt16BE(2);offset=4}
      const mask=buffer.subarray(offset,offset+4),bytes=Buffer.from(buffer.subarray(offset+4,offset+4+length))
      for(let i=0;i<bytes.length;i++)bytes[i]^=mask[i%4]
      received=JSON.parse(bytes.toString())
      const answer=Buffer.from(JSON.stringify({id:1,result:{result:{type:'string',value:id}}}))
      socket.write(Buffer.concat([Buffer.from([0x81,answer.length]),answer]))
      socket.end()
    })
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  port=server.address().port
  t.after(()=>server.close())
  const result=await currentCodex({pid:42},{readState:async()=>({port,desktop:{processId:42}})})
  assert.equal(result,id)
  assert.equal(received.method,'Runtime.evaluate')
  assert.equal(received.params.expression,expression)
})
