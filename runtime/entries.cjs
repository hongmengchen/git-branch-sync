const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const semver=require('semver')
const {createHash}=require('node:crypto')
const windows=process.platform==='win32'
const builtins=[
 {id:'lazygit',name:'LazyGit',command:'lazygit'},
 {id:'codex',name:'Codex',command:'codex'},
 {id:'claude',name:'Claude Code',command:'claude'},
 {id:'antigravity',name:'Antigravity CLI',command:'agy'}
]
function executable(command,env=process.env){
 if(typeof command!=='string'||!/^[\w.-]+$/.test(command)&&!path.isAbsolute(command))throw Error('需要可执行文件名或绝对路径')
 const dirs=path.isAbsolute(command)?[path.dirname(command)]:[...String(env.PATH||env.Path||'').split(path.delimiter),path.join(os.homedir(),'.local','bin')]
 let base=path.basename(command)
 if(windows&&!/\.exe$/i.test(base))base+='.exe'
 for(const dir of dirs){
 if(!path.isAbsolute(dir))continue
 const candidate=path.join(dir,base)
 try{
 if(!fs.statSync(candidate).isFile())continue
 fs.accessSync(candidate,fs.constants.X_OK)
 return fs.realpathSync.native(candidate)
 }catch{}
 }
 throw Error('未找到 '+base+'，请安装原生程序或配置绝对路径')
}
function envFor(env=process.env){
 const keys=/^(PATH|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|PATHEXT|LANG|LC_[A-Z_]+|COLORTERM|COMSPEC|HOMEDRIVE|HOMEPATH|SYSTEMDRIVE|PROGRAMFILES(?:\(X86\))?|PROGRAMW6432|XDG_(CONFIG|DATA|CACHE)_HOME|CODEX_HOME|CLAUDE_CONFIG_DIR|USER|USERNAME|SHELL)$/i
 return {...Object.fromEntries(Object.entries(env).filter(([k])=>keys.test(k))),TERM:'xterm-256color',COLORTERM:'truecolor'}
}
function argsFor(list=[]){
 if(!Array.isArray(list)||list.length>64||list.some(s=>typeof s!=='string'||/[\0\r\n]/.test(s)||s.length>4096))throw Error('参数必须是字符串数组')
 return list
}
function project(folder){
 if(!folder)return os.homedir()
 if(!path.isAbsolute(folder)||!fs.statSync(folder).isDirectory())throw Error('项目路径无效')
 return fs.realpathSync.native(folder)
}
function nodeEntry(root,manifest,mode,cwd,extra=[]){
 const spec=manifest.entries?.[mode]
 if(!spec||spec.runtime!=='node'||!/^[\w-]+\.cjs$/.test(spec.file)||manifest.protocol!==1||
 !manifest.platforms?.includes(process.platform+'-'+process.arch))throw Error('当前工具没有兼容的 '+mode+' 入口，请更新插件')
 const script=path.join(root,spec.file)
 if(!fs.statSync(script).isFile())throw Error('工具入口缺失')
 const args=[script,...argsFor(spec.args),...argsFor(extra)]
 if(cwd)args.push('--project',project(cwd))
 return {file:process.versions.electron?executable('node'):process.execPath,args,cwd:project(cwd),env:envFor()}
}
function external(entry,cwd,extra=[]){
 const file=executable(entry.command)
 if(/^(?:cmd|powershell|pwsh|wscript|cscript|sh|bash|zsh|mshta)(?:\.exe)?$/i.test(path.basename(file)))throw Error('不允许配置 shell 或脚本宿主')
 return {file,args:[...argsFor(entry.args),...argsFor(extra)],cwd:project(cwd),env:envFor()}
}
function localManifest(bytes){
 if(bytes.length>16384)throw Error('清单过大')
 const m=JSON.parse(bytes),spec=m.entries?.tui
 if(m.protocol!==1||!/^local-[a-z0-9-]{1,48}$/.test(m.id)||!semver.valid(m.version)||!semver.satisfies(require('../package.json').version,m.engines?.harnessDesk)||
 typeof m.name!=='string'||!m.name.trim()||m.name.length>64||typeof spec?.command!=='string'||spec.runtime!=='external'||m.backend||m.ui||
 Object.keys(m.entries).some(k=>k!=='tui')||m.permissions?.join(',')!=='terminal'||!m.platforms?.includes(process.platform+'-'+process.arch))throw Error('仅允许本地原生 TUI 清单')
 const result={id:m.id,name:m.name,command:spec.command,args:argsFor(spec.args),version:m.version,sha256:createHash('sha256').update(bytes).digest('hex')}
 external(result)
 return result
}
function sessionArgs(agent,id){
 if(!['codex','claude','antigravity'].includes(agent)||!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id))throw Error('无效的会话')
 return agent==='codex'?['resume',id]:['--resume',id]
}
module.exports={builtins,external,nodeEntry,project,envFor,localManifest,sessionArgs,executable}
