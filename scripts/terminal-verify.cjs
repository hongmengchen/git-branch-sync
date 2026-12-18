const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')

function extract(tarball,name){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desk-npm-'))
  try{
    const file=path.join(dir,'package.tgz');fs.writeFileSync(file,tarball)
    return execFileSync('tar',['-xOzf',file,'package/bin/'+name],{maxBuffer:100*1024*1024})
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

// New releases keep only the HD ZIP on GitHub. Compare its native binary to
// the published npm tarball; older releases may still supply the same exe.
async function verifyTerminal({id,version,release,manifest,root,fetchBytes,extractBinary=extract}){
  if(!/^[a-z][a-z0-9-]{1,55}$/.test(id))throw Error('Invalid terminal id')
  const native=manifest.native, name=id+'_windows_amd64.exe'
  const digest=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,id+'.exe'))).digest('hex')
  if(native?.file!==id+'.exe'||native.sha256!==digest||manifest.repository!=='hongmengchen/'+id)
    throw Error('Invalid terminal plugin binary: '+id)
  const legacy=release.assets.find(asset=>asset.name===name)
  if(legacy){
    if(legacy.digest!=='sha256:'+digest)throw Error('Terminal binary differs from release: '+id)
    return
  }
  const scoped='@hongmengchen/'+id
  const meta=JSON.parse((await fetchBytes('https://registry.npmjs.org/'+encodeURIComponent(scoped)+'/'+version,1e6)).toString('utf8'))
  if(meta.name!==scoped||meta.version!==version)throw Error('Invalid npm package version: '+id)
  const url=new URL(meta.dist?.tarball)
  if(url.protocol!=='https:'||url.hostname!=='registry.npmjs.org'||url.username||url.password||url.port)
    throw Error('Invalid npm tarball source: '+id)
  const integrity=meta.dist?.integrity
  if(typeof integrity!=='string'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity))throw Error('Invalid npm integrity: '+id)
  const tarball=await fetchBytes(url.href,150e6)
  const actual=crypto.createHash('sha512').update(tarball).digest()
  if(!crypto.timingSafeEqual(actual,Buffer.from(integrity.slice(7),'base64')))throw Error('npm integrity mismatch: '+id)
  const binary=extractBinary(tarball,name)
  if(crypto.createHash('sha256').update(binary).digest('hex')!==digest)throw Error('Terminal binary differs from npm: '+id)
}
module.exports={verifyTerminal,extract}
