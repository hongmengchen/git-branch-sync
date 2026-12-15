// Pull from public releases with no write credentials in tool repositories.
const {download,unpack,validate}=require('../runtime/catalog.cjs')
const semver=require('semver')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
async function refresh(){
  const rows=validate(require('../plugins/index.json'))
  for(const item of rows){
    const response=await fetch('https://api.github.com/repos/hongmengchen/'+item.id+'/releases/latest')
    if(!response.ok)throw Error('Cannot read release '+item.id)
    const release=await response.json()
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
