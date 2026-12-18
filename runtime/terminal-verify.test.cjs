const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {verifyTerminal}=require('../scripts/terminal-verify.cjs')

test('official terminal ZIP is checked against GitHub assets or the exact npm package',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desk-terminal-test-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const binary=Buffer.from('verified executable'),tarball=Buffer.from('npm package')
  fs.writeFileSync(path.join(root,'npm-token.exe'),binary)
  const sha256=crypto.createHash('sha256').update(binary).digest('hex')
  const integrity='sha512-'+crypto.createHash('sha512').update(tarball).digest('base64')
  const manifest={repository:'hongmengchen/npm-token',native:{file:'npm-token.exe',sha256}}
  const meta={name:'@hongmengchen/npm-token',version:'1.2.3',dist:{tarball:'https://registry.npmjs.org/package.tgz',integrity}}
  const calls=[]
  const fetchBytes=async url=>{calls.push(url);return url.endsWith('/1.2.3')?Buffer.from(JSON.stringify(meta)):tarball}
  const args={id:'npm-token',version:'1.2.3',release:{assets:[]},manifest,root,fetchBytes,extractBinary:()=>binary}
  await verifyTerminal(args)
  assert.equal(calls.length,2)
  await assert.rejects(verifyTerminal({...args,extractBinary:()=>Buffer.from('different')}),/differs from npm/)
  meta.dist.integrity='sha512-'+crypto.createHash('sha512').update('other').digest('base64')
  await assert.rejects(verifyTerminal(args),/integrity mismatch/)
  meta.dist.integrity=integrity;meta.dist.tarball='https://example.com/package.tgz'
  await assert.rejects(verifyTerminal(args),/Invalid npm tarball source/)
  await verifyTerminal({...args,release:{assets:[{name:'npm-token_windows_amd64.exe',digest:'sha256:'+sha256}]},fetchBytes:()=>{throw Error('unexpected fetch')}})
  await assert.rejects(verifyTerminal({...args,release:{assets:[{name:'npm-token_windows_amd64.exe',digest:'sha256:bad'}]}}),/differs from release/)
})
