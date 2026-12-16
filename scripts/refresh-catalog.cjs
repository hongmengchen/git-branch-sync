// Pull from public releases with no write credentials in tool repositories.
const {download,unpack,validate}=require('../runtime/catalog.cjs')
const semver=require('semver')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {setTimeout:delay}=require('node:timers/promises')
async function latest(id,beta){
  const headers={Accept:'application/vnd.github+json'}
  if(process.env.GH_TOKEN)headers.Authorization='Bearer '+process.env.GH_TOKEN
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch('https://api.github.com/repos/hongmengchen/' + id + (beta?'/releases?per_page=50':'/releases/latest'),{
      headers,redirect:'error',signal:AbortSignal.timeout(30000)
    })
    if(response.ok){
      const rows=await response.json()
      const valid=r=>!r.draft&&r.prerelease===beta&&semver.valid(r.tag_name)&&!!semver.prerelease(r.tag_name)===beta&&
        (!beta||/^v[0-9]+\.[0-9]+\.[0-9]+-beta\.[0-9]+$/.test(r.tag_name))
      if(beta)return rows.filter(valid).sort((a,b)=>semver.rcompare(a.tag_name,b.tag_name))[0]
      if(!valid(rows))throw Error('Invalid stable release')
      return rows
    }
    if(attempt===2||![429,500,502,503,504].includes(response.status)){
      throw Error('Cannot read release '+id+' (HTTP '+response.status+')')
    }
    await delay(2000*(attempt+1))
  }
}
async function refresh(){
  const rows=validate(require('../plugins/index.json'))
  const preview=[]
  for(const beta of [false,true])for(const stable of rows){
    const item=beta?{...stable}:stable
    const release=await latest(item.id,beta)
    if(!release)continue
    const asset=release.assets.find(x=>x.name===item.id+'-plugin.zip')
    const version=semver.valid(release.tag_name)
    if(!version||!asset?.digest?.startsWith('sha256:'))throw Error('Missing version or checksum')
    if(!semver.gt(version,item.version))continue
    const url='https://github.com/hongmengchen/'+item.id+'/releases/download/v'+version+'/'+item.id+'-plugin.zip'
    if(asset.browser_download_url!==url)throw Error('Incorrect asset source')
    const next={...item,version,notes:(release.body||'').trim().slice(0,6000),sha256:asset.digest.slice(7)}
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'desk-index-'))
    try{
      const manifest=unpack(await download(next),next,root)
      if(manifest.protocol!==1||!manifest.platforms?.includes('win32-x64')||
        !['cli','tui'].every(k=>manifest.entries?.[k]?.file==='cli.cjs'&&manifest.entries[k].runtime==='node')||
        !fs.existsSync(path.join(root,'cli.cjs')))throw Error('Invalid native entry')
      if(item.nativeTui){
        const file=item.id+'_windows_amd64.exe'
        const exe=release.assets.find(a=>a.name===file)
        if(manifest.native?.file!==item.id+'.exe'||manifest.repository!=='hongmengchen/'+item.id||
          !exe?.digest||exe.digest!=='sha256:'+manifest.native.sha256||
          exe.digest!=='sha256:'+require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,manifest.native.file))).digest('hex'))
          throw Error('Terminal binary differs from release: '+item.id)
      }
      Object.assign(item,next,{name:manifest.name,description:manifest.description,contributes:manifest.contributes||item.contributes})
    if(beta)preview.push(item)
    }finally{fs.rmSync(root,{force:true,recursive:true})}
  }
  fs.writeFileSync('plugins/beta.json',JSON.stringify(preview,null,2)+'\n')
  fs.writeFileSync('plugins/index.json',JSON.stringify(rows,null,2)+'\n')
}
refresh().catch(e=>{console.error(e);process.exitCode=1})
