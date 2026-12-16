const assert=require('node:assert/strict')
const {test}=require('node:test')
const {EventEmitter}=require('node:events')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const {setImmediate:flush}=require('node:timers/promises')

test('terminal patches the status line while loading and keeps the selected result',async()=>{
  const input=Object.assign(new EventEmitter(),{isTTY:true,setRawMode(){},resume(){},pause(){}})
  let bytes=''
  const output=Object.assign(new EventEmitter(),{isTTY:true,rows:18,columns:90,write:s=>{bytes+=s}})
  const sandbox={exports:{},process:{stdin:input,stdout:output},require,setInterval,clearInterval}
  vm.runInNewContext(readFileSync(require.resolve('../sdk/terminal.cjs'),'utf8'),sandbox)
  const key=name=>input.emit('keypress',name,{name})
  let done,fail
  const session=sandbox.screen({home:'list',title:'Demo',hints:'Fixture',
    query:()=>new Promise((resolve,reject)=>{done=resolve;fail=reject}),
    rows:(_,items)=>items.map(label=>({label}))},{})
  try{
    done(['first','second'])
    await flush()
    key('down')
    assert.match(bytes,/› second/)
    bytes=''
    key('r')
    assert.match(bytes,/正在读取/)
    assert.ok(!bytes.includes('second')&&!bytes.includes('\x1b[2J'))
    done(['second','first'])
    await flush()
    assert.match(bytes,/› second/)
    bytes=''
    key('r')
    fail(Error('unavailable'))
    await flush()
    assert.match(bytes,/读取失败/)
    output.emit('resize')
    assert.match(bytes,/› second/)
  }finally{key('q');await session}
  assert.equal(output.listenerCount('resize'),0)
})
