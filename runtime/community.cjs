const {createHash}=require('node:crypto')
const {gunzipSync}=require('node:zlib')
const semver=require('semver')
const {validate,fetchBytes}=require('./catalog.cjs')
const limit=4*1024*1024
const version=require('../package.json').version
const registry='https://raw.githubusercontent.com/hongmengchen/harness-desk/main/plugins/community.json'

function urlFor({source,version}){
  if(source?.kind==='git' && /^[\w-]+\/[\w.-]+$/.test(source.repo) &&
    /^[0-9a-f]{40}$/.test(source.commit) && /^[\w-]+(\/[\w-]+)*$/.test(source.directory)){
    return `https://raw.githubusercontent.com/${source.repo}/${source.commit}/${source.directory}/plugin.zip`
  }
  if(source?.kind==='npm' && /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(source.package) &&
      /^sha512-[A-Za-z0-9+/]{86}==$/.test(source.integrity) && semver.valid(version)===version){
    const name=source.package
    return `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`
  }
  throw Error('社区插件需要锁定 Git 提交或 npm 版本与完整性')
}
function select(rows){
  const items=new Map()
  for(const row of rows){
    validate([row])
    urlFor(row)
    if(!semver.satisfies(version,row.engines?.harnessDesk))continue
    const previous=items.get(row.id)
    if(!previous||semver.gt(row.version,previous.version)){
      items.set(row.id,{...row,web:true,builtin:false,contributes:{label:row.contributes?.label}})
    }
  }
  return [...items.values()]
}
async function discover(){
  return select(JSON.parse(await fetchBytes(registry,500000)))
}
async function fromNpm(bytes,integrity){
  if('sha512-'+createHash('sha512').update(bytes).digest('base64')!==integrity)throw Error('npm 完整性验证失败')
  // Only read the prebuilt ZIP. No extraction to disk and no npm lifecycle scripts.
  const input=gunzipSync(bytes,{maxOutputLength:limit*2})
  let contents
  for(const entry of require('tar').entriesSync(input,{strict:true,codecs:[]})){
    if(entry.path!=='package/plugin.zip')continue
    if(contents||entry.type!=='File'||entry.size>limit)throw Error('不支持的 npm 包')
    contents=Buffer.from(entry.bytes())
  }
  if(!contents)throw Error('npm 缺少 plugin.zip')
  return contents
}
async function download(row,progress){
  const bytes=await fetchBytes(urlFor(row),limit,progress)
  return row.source.kind==='npm'?fromNpm(bytes,row.source.integrity):bytes
}
module.exports={select,discover,download,fromNpm,urlFor}
