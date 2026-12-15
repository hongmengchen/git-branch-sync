const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createHash}=require('node:crypto')
const Zip=require('adm-zip')
const {select,fromNpm,urlFor}=require('./community.cjs')
const {unpack}=require('./catalog.cjs')
const [example]=require('../plugins/community.json')
function temp(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmck-web-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return root
}
test('select latest compatible web release and reject mutable Git refs',()=>{
  const newer={...example,version:'2.0.0',engines:{harnessDesk:'^9.0.0'}}
  const [selected]=select([newer,example])
  assert.equal(selected.version,example.version)
  assert.equal(selected.web,true)
  assert.throws(()=>urlFor({...example,source:{...example.source,commit:'main'}}))
})
test('community web bundles reject native backends',t=>{
  const zip=new Zip()
  zip.addFile('index.html',Buffer.from('demo'))
  zip.addFile('plugin.json',Buffer.from(JSON.stringify({...example,type:'web',methods:[],permissions:[],ui:'index.html',backend:'index.cjs'})))
  const bytes=zip.toBuffer()
  assert.throws(()=>unpack(bytes,{...example,web:true,sha256:createHash('sha256').update(bytes).digest('hex')},temp(t)),/清单/)
})
test('npm reads only the locked prebuilt archive',async t=>{
  const cwd=temp(t),dir=path.join(cwd,'package')
  fs.mkdirSync(dir)
  const payload=Buffer.from('prebuilt')
  fs.writeFileSync(path.join(dir,'plugin.zip'),payload)
  const file=path.join(cwd,'demo.tgz')
  await require('tar').create({cwd,file,gzip:true},['package/plugin.zip'])
  const bytes=fs.readFileSync(file)
  const integrity='sha512-'+createHash('sha512').update(bytes).digest('base64')
  assert.deepEqual(await fromNpm(bytes,integrity),payload)
  await assert.rejects(fromNpm(bytes,integrity+'0'),/完整性/)
  const src={kind:'npm',package:'@example/tool',integrity}
  assert.equal(urlFor({source:src,version:'1.2.3'}),'https://registry.npmjs.org/@example/tool/-/tool-1.2.3.tgz')
})
