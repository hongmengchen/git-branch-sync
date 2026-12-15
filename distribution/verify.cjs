const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const [repo,v,channel,dir]=process.argv.slice(2)
assert(['stable','beta'].includes(channel))
assert((channel==='stable'?/^\d+\.\d+\.\d+$/:/^\d+\.\d+\.\d+-beta\.\d+$/).test(v),'channel mismatch')
const product={'harness-desk':'Harness Desk','git-branch-manager':'Git Branch Manager','harness-sessions':'Harness Sessions','skill-stats':'Skill Stats'}[repo]
assert(product)
const setup=product.replaceAll(' ','-')+'-Setup-'+v+'.exe'
const names=[setup]
if(repo!=='harness-desk')names.push(repo+'-plugin.zip')
if(repo==='skill-stats')names.push('skill-stats.exe')
else names.push(setup+'.blockmap',channel==='beta'?'beta.yml':'latest.yml')
const read=f=>fs.readFileSync(path.join(dir,f))
const hashes=new Map(read('SHA256SUMS.txt').toString().trim().split(/\r?\n/).map(l=>{
 const match=/^([0-9a-f]{64})  ([\w.+-]+)$/.exec(l)
 assert(match,'invalid checksum entry');return [match[2],match[1]]
}))
for(const f of names){
 assert.equal(crypto.createHash('sha256').update(read(f)).digest('hex'),hashes.get(f),f)
}
if(repo!=='skill-stats'){
 const metadata=read(names.at(-1)).toString()
 assert(metadata.includes('version: '+v+'\n')||metadata.includes('version: '+v+'\r\n'))
 assert(metadata.includes('path: '+setup))
 assert(metadata.includes(crypto.createHash('sha512').update(read(setup)).digest('base64')))
}
if(channel==='stable'){
 const id='hongmengchen.'+product.replaceAll(' ','')
 const root=path.join(dir,'winget','manifests','h','hongmengchen',id.split('.')[1],v)
 fs.mkdirSync(root,{recursive:true})
 const url='https://github.com/hongmengchen/'+repo
 const manifest={PackageIdentifier:id,PackageVersion:v,PackageLocale:'en-US',Publisher:'hongmengchen',PackageName:product,
 License:'MIT',LicenseUrl:url+'/blob/main/LICENSE',PackageUrl:url,ShortDescription:product+' desktop developer tool for Windows.',
 InstallerType:'nullsoft',Scope:'user',UpgradeBehavior:'install',Installers:[{Architecture:'x64',InstallerUrl:url+'/releases/download/v'+v+'/'+setup,InstallerSha256:hashes.get(setup).toUpperCase()}],ManifestType:'singleton',ManifestVersion:'1.6.0'}
 const output=Object.entries(manifest).map(([key,value])=>key==='Installers'?'Installers:\n'+Object.entries(value[0]).map(([k,s],i)=>(i?'    ':'  - ')+k+': '+JSON.stringify(s)).join('\n'):key+': '+JSON.stringify(value)).join('\n')
 fs.writeFileSync(path.join(root,id+'.yaml'),output+'\n')
}
console.log(repo,v,channel,'verified',names)
