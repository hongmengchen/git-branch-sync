// Pull from public releases with no write credentials in tool repositories.
const {download,unpack,validate}=require('../runtime/catalog.cjs')
const semver=require('semver')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {setTimeout:delay}=require('node:timers/promises')
async function latest(id){
  const headers={Accept:'application/vnd.github+json'}
  if(process.env.GH_TOKEN)headers.Authorization='Bearer '+process.env.GH_TOKEN
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch('https://api.github.com/repos/hongmengchen/'+id+'/releases/latest',{
      headers,redirect:'error',signal:AbortSignal.timeout(30000)
    })
    if(response.ok)return response.json()
    if(attempt===2||![429,500,502,503,504].includes(response.status)){
      throw Error('Cannot read release '+id+' (HTTP '+response.status+')')
    }
    await delay(2000*(attempt+1))
  }
}
async function refresh(){
  const rows=validate(require('../plugins/index.json'))
  for(const item of rows){
    const release=await latest(item.id)
    const asset=release.assets.find(x=>x.name===item.id+'-plugin.zip')
    const version=semver.valid(release.tag_name)
    if(!version||!asset?.digest?.startsWith('sha256:'))throw Error('Missing version or checksum')
    if(!semver.gt(version,item.version))continue
    const next={...item,version,sha256:asset.digest.slice(7)}
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'desk-index-'))
    try{
      const manifest=unpack(await download(next),next,root)
      Object.assign(item,next,{name:manifest.name,description:manifest.description,contributes:manifest.contributes||item.contributes})
    }finally{fs.rmSync(root,{force:true,recursive:true})}
  }
  fs.writeFileSync('plugins/index.json',JSON.stringify(rows,null,2)+'\n')
}
refresh().catch(e=>{console.error(e);process.exitCode=1})
