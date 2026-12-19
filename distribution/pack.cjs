// Materialize a new, explicitly allow-listed package directory. Never npm publish a checkout.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [repo,version,source,portable,out]=process.argv.slice(2)
const host='harness-desk'
assert([host,'skill-stats','harness-sessions','git-branch-manager'].includes(repo))
assert(/^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version))
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const src=path.resolve(source)
const identity=read(path.join(src,repo===host?'package.json':'plugin.json'))
assert.equal(identity.id||identity.name,repo)
assert.equal(identity.version,version)
const base=path.resolve(portable)
if(repo!==host)assert.deepEqual(read(path.join(base,'plugin.json')),identity)
for(const name of repo===host?[host,'hd-sdk','create-hd-plugin']:[repo]){
 const dir=path.resolve(out,name)
 fs.mkdirSync(dir,{recursive:true})
 assert.equal(fs.readdirSync(dir).length,0,'use a fresh output directory')
 const files=[]
 function copy(folder,file,target=file){
 const f=path.join(folder,file)
 assert(fs.lstatSync(f).isFile())
 assert(/^[\w./-]+$/.test(target)&&!target.includes('..'))
 fs.mkdirSync(path.dirname(path.join(dir,target)),{recursive:true})
 // Git may check out source text as CRLF on Windows. Keep release
 // inputs byte-for-byte, including native binaries and the plugin's JS files.
 const dest=path.join(dir,target)
 if(folder===src){
  assert(file==='LICENSE'||/\.(cjs|ts)$/.test(file),'Unexpected checkout input')
  fs.writeFileSync(dest,fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n'))
 }else fs.copyFileSync(f,dest)
 files.push(target)
 }
 const pkg={name:'@hongmengchen/'+name,version,license:'MIT',description:name+' for Harness Desk',files,
 repository:{type:'git',url:'git+https://github.com/hongmengchen/'+repo+'.git'},
 engines:{node:'>=24'},publishConfig:{access:'public',registry:'https://registry.npmjs.org/'}}
 copy(src,'LICENSE')
 if(name===host){
 copy(base,'resources/runtime/hd.cjs','runtime/hd.cjs')
 pkg.bin={hd:'runtime/hd.cjs'}
 }else if(name==='hd-sdk'){
 copy(src,'sdk/index.cjs','index.cjs');copy(src,'sdk/index.d.ts','index.d.ts');copy(src,'plugin-api.ts')
 pkg.main='index.cjs';pkg.types='index.d.ts'
 }else if(name==='create-hd-plugin'){
 copy(src,'sdk/create.cjs','create.cjs');copy(src,'sdk/index.cjs','index.cjs')
 pkg.bin={[name]:'create.cjs'}
 }else{
 pkg.os=['win32'];pkg.cpu=['x64']
 pkg.bin={[name]:'cli.cjs'}
 for(const file of ['plugin.json','cli.cjs','runtime/terminal.cjs'])copy(base,file)
 if(name==='skill-stats'){
 copy(base,'backend.cjs');copy(base,'stats-worker.exe')
 }else{
 for(const file of ['runtime/worker.cjs','runtime/service.cjs'])copy(base,file)
 const modules=name==='harness-sessions'?['backend','codex-history','harness-cli','harness-history','harness-pagination','harness-projects']:
 ['backend','branch-index','branch-url','branches','changes','cleanup','legacy-sync','scheduler','settings','sync','tray-status']
 if(name==='git-branch-manager'){
   for(const [method,mod] of [['review-requests','review-requests'],['cleanup-scan-v2','cleanup-plan'],
     ['open-project','open-project'],['repo-logos','repo-logo']])
     if(identity.methods?.includes(method))modules.push(mod)
   if(identity.methods?.includes('cleanup-scan-v2'))for(const mod of ['repo-identity','worktree-evidence'])
     if(fs.existsSync(path.join(base,'electron',mod+'.cjs')))modules.push(mod)
 }
 if(name==='git-branch-manager' && fs.existsSync(path.join(base,'electron/cleanup-tasks.cjs'))){
   modules.push('cleanup-tasks')
   copy(base,'skills/git-branch-review/SKILL.md')
 }
 for(const mod of modules)copy(base,'electron/'+mod+'.cjs')
 if(name==='harness-sessions' && fs.existsSync(path.join(base,'electron/line-index.wasm')))copy(base,'electron/line-index.wasm')
 if(name==='harness-sessions'){
 // A CLI client may start the shared worker before the desktop client.
 if(identity.methods?.includes('harness-overview'))copy(base,'electron/session-overview.cjs')
 if(identity.methods?.includes('open-project'))copy(base,'electron/open-project.cjs')
 if(identity.methods?.includes('codex-hooks'))copy(base,'electron/codex-hook-settings.cjs')
 if(identity.methods?.includes('claude-hooks'))copy(base,'electron/claude-hook.cjs')
 if(identity.methods?.includes('antigravity-hooks'))copy(base,'electron/antigravity-hook.cjs')
 if(identity.methods?.includes('notebook')){
   copy(base,'electron/notebook.cjs')
   copy(base,'electron/note-markdown.mjs')
   const notices=path.join(base,'third-party-licenses')
   if(fs.existsSync(notices))for(const file of fs.readdirSync(notices)){
     if(/^parser--[a-zA-Z0-9._-]+\.txt$/.test(file))copy(base,'third-party-licenses/'+file)
   }
 }
 // Keep retries of pre-1.3 packages byte-identical.
 if(fs.existsSync(path.join(base,'electron/codex-index.cjs'))){
   for(const mod of ['codex-index','codex-hook','antigravity'])copy(base,'electron/'+mod+'.cjs')
 }
 const dep='@anthropic-ai/claude-agent-sdk'
 pkg.dependencies={[dep]:read(path.join(src,'package-lock.json')).packages['node_modules/'+dep].version}
 const file=path.join(dir,'electron/harness-history.cjs')
 const history=fs.readFileSync(file,'utf8')
 assert(history.includes('./sdk.mjs'))
 fs.writeFileSync(file,history.replace('./sdk.mjs',dep))
 }else{copy(base,'sync.ps1');copy(base,'electron/run-sync.ps1')}
 }
 }
 const info=name==='hd-sdk'?'Use defineTerminal({id:"local-example", name:"Git",command:"git",args:["status"]}) and serialize().':name==='create-hd-plugin'?'Run create-hd-plugin local-example to write a terminal manifest.':'Run '+Object.keys(pkg.bin)[0]+' --help for commands.'
 fs.writeFileSync(path.join(dir,'README.md'),'# '+pkg.name+'\n\n'+info+'\n\n[Documentation](https://github.com/hongmengchen/'+repo+') · MIT\n')
 for(const target of Object.values(pkg.bin||{})){
 const file=path.join(dir,target)
 assert(fs.readFileSync(file,'utf8').startsWith('#!/usr/bin/env node'))
 fs.chmodSync(file,0o755)
 }
 fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify(pkg,null,2)+'\n')
 console.log(pkg.name,version,files.length)
}
