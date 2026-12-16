const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const semver=require('semver')
const AdmZip=require('adm-zip')
const owner='hongmengchen'
const url='https://raw.githubusercontent.com/'+owner+'/harness-desk/main/plugins/index.json'
function validate(rows) {
  const ids=new Set()
  for(const item of rows) {
    if (!/^[a-z][a-z0-9-]{1,55}$/.test(item.id) || ids.has(item.id) ||
      !/^[a-f0-9]{64}$/.test(item.sha256) || !semver.valid(item.version) ||
      semver.valid(item.version)!==item.version || !item.name) throw Error('无效的官方目录')
    ids.add(item.id)
  }
  return rows
}
async function fetchBytes(address,limit=150e6,progress) {
  const result=await fetch(address,{signal:AbortSignal.timeout(120000)})
  if(!result.ok || !result.url.startsWith('https:')) throw Error('下载失败 HTTP '+result.status)
  return readBytes(result,limit,progress)
}
async function readBytes(result,limit,progress){
  const total=result.headers.get('content-encoding')?0:Number(result.headers.get('content-length'))||0
  if(total>limit)throw Error('下载超出大小限制')
  const chunks=[]
  let size=0
  for await (const chunk of result.body){
    size+=chunk.length
    if(size>limit) throw Error('下载超出大小限制')
    chunks.push(chunk)
    progress?.(size,total)
  }
  return Buffer.concat(chunks)
}
async function discover(){
 const stable=validate(JSON.parse(await fetchBytes(url,1e6))).filter(x=>!semver.prerelease(x.version))
 if(!semver.prerelease(require('../package.json').version))return stable
 const beta=validate(JSON.parse(await fetchBytes(url.replace('index.json','beta.json'),1e6)))
 return stable.map(row=>beta.find(b=>b.id===row.id&&semver.gt(b.version,row.version))||row)
}
function download({id,version},progress){
  return fetchBytes(`https://github.com/${owner}/${id}/releases/download/v${version}/${id}-plugin.zip`,150e6,progress)
}
function safe(name) {
  return typeof name==='string' && name.split('/').every(s=>s && !/[. ]$|[\\:\x00-\x1f]/.test(s) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))
}
function readManifest(root,id,version,web=false){
  const m=JSON.parse(fs.readFileSync(path.join(root,'plugin.json'),'utf8'))
  if(m.id!==id || m.version!==version || !semver.satisfies(require('../package.json').version,m.engines?.harnessDesk,{includePrerelease:true}) ||
    (web ? (m.type!=='web'||'backend' in m||m.ui!=='index.html'||!fs.statSync(path.join(root,m.ui)).isFile()) :
      ![m.ui,m.backend,m.icon].every(s=>safe(s)&&fs.statSync(path.join(root,s)).isFile())) ||
    !Array.isArray(m.methods) || !Array.isArray(m.permissions)) throw Error('插件清单无效或版本不兼容')
  if(web&&[...m.methods,...m.permissions].some(x=>x!=='clipboard.write'))throw Error('网页插件申请了不受支持的权限')
  return m
}
function unpack(bytes,item,root){
  validate([item])
  if(createHash('sha256').update(bytes).digest('hex')!==item.sha256) throw Error('插件 SHA256 校验失败')
  const archive=new AdmZip(bytes)
  const entries=archive.getEntries()
  let size=0
  if(entries.length>10000) throw Error('插件文件过多')
  for(const entry of entries){
    const name=entry.entryName
    size+=entry.header.size
    if(item.web&&(!['plugin.json','index.html'].includes(name)||size>1024*1024))throw Error('仅支持单文件网页插件')
    if(!safe(name.replace(/\/$/,'')) || size>400e6 || ((entry.attr>>>16)&0xf000)===0xa000) throw Error('插件包不安全')
    if(entry.isDirectory) continue
    const target=path.join(root,name)
    fs.mkdirSync(path.dirname(target),{recursive:true})
    fs.writeFileSync(target,entry.getData(),{flag:'wx'})
  }
  return readManifest(root,item.id,item.version,item.web)
}
module.exports={readBytes,fetchBytes,validate,discover,download,unpack,readManifest}
