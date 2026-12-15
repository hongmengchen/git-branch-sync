const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {createHash}=require('node:crypto')
const Zip=require('adm-zip')
const {validate,unpack}=require('./catalog.cjs')
const {connect}=require('./service.cjs')

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmck-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  return root
}
test('refuse unknown repositories, tampering and incompatible hosts',t=>{
  const dir=fixture(t)
  const zip=new Zip()
  const item={id:'sample-tool',version:'1.0.0',name:'Example'}
  zip.addFile('plugin.json',Buffer.from(JSON.stringify({...item,engines:{harnessDesk:'^2'}})))
  const bytes=zip.toBuffer()
  item.sha256=createHash('sha256').update(bytes).digest('hex')
  assert.throws(()=>validate([{...item,id:'someone/else'}]))
  assert.throws(()=>validate([item,item]))
  assert.throws(()=>unpack(Buffer.alloc(1),item,dir),/SHA256/)
  assert.throws(()=>unpack(bytes,item,dir),/版本不兼容/)
})

test('two clients share one scheduler and reject mismatched versions',async t=>{
  const root=fixture(t)
  const manifest={id:'git-branch-manager',version:'1.0.0',methods:['state','toggle'],backend:'test.cjs'}
  fs.writeFileSync(path.join(root,'plugin.json'),JSON.stringify(manifest))
  fs.writeFileSync(path.join(root,'test.cjs'),`exports.start=async ({handle})=>{
    let enabled=false
    handle('state',()=>[process.pid,enabled])
    handle('toggle',()=>{enabled=!enabled})
  }`)
  const opts={root,manifest,cache:root,dir:root,legacy:root,worker:path.join(__dirname,'worker.cjs'),event(){},failed(){}}
  const [a,b]=await Promise.all([connect(opts),connect(opts)])
  try{
    assert.deepEqual(await a.call('$status'),{clients:2,busy:false,protocol:1})
    await a.call('toggle')
    assert.deepEqual(await a.call('state'),await b.call('state'))
    assert.equal((await b.call('state'))[1],true)
    await assert.rejects(b.call('other'),/未授权/)
    await assert.rejects(connect({...opts,manifest:{...manifest,version:'1.1.0'}}),/不同版本/)
    a.close()
    await new Promise(resolve=>setTimeout(resolve,500))
    assert.equal((await b.call('$status')).clients,1)
    assert.equal((await b.call('state'))[1],true)
  }finally{a.close();b.close()}
})
