const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const [id,version,channel,dir]=process.argv.slice(2)
const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8'})
const repo='hongmengchen/'+id
assert.equal(process.env.GITHUB_REPOSITORY,repo)
assert.equal(process.env.GITHUB_REF,'refs/heads/main')
assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch')
const tag='v'+version
const items=fs.readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()).map(x=>x.name)
assert(items.every(x=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(x)))
const api=()=>JSON.parse(gh('api','repos/'+repo+'/releases/tags/'+tag))
const checksum=file=>require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')
let rel
try{rel=api()}catch(e){if(!String(e.stderr).includes('404'))throw e}
if(!rel){
 assert.equal(gh('api','repos/'+repo+'/commits/main','--jq','.sha').trim(),process.env.GITHUB_SHA,'main changed during build')
 const flags=channel==='beta'?['--prerelease','--latest=false']:[]
 gh('release','create',tag,...items.map(n=>path.join(dir,n)),'--repo',repo,'--target',process.env.GITHUB_SHA,'--title',tag,'--notes-file',require('./notes.cjs').file(version,'stage'),...flags)
 rel=api()
}
assert.equal(rel.prerelease,channel==='beta')
assert(!rel.draft)
assert.equal(gh('api','repos/'+repo+'/commits/'+tag,'--jq','.sha').trim(),process.env.GITHUB_SHA,'tag points to another commit')
const dest=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'verify-'))
gh('release','download',tag,'--repo',repo,'--dir',dest)
for(const asset of rel.assets){
 assert(items.includes(asset.name))
 const digest=checksum(path.join(dest,asset.name))
 assert.equal('sha256:'+digest,asset.digest)
 assert.equal(digest,checksum(path.join(dir,asset.name)))
}
assert.equal(rel.assets.length,items.length)
console.log('Verified public release',rel.html_url)
