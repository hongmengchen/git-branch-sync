const fs=require('node:fs')
const path=require('node:path')
const {clipboard,dialog}=require('electron')

const policy="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'"

exports.mount=async function mount(tool,root,item,win,isActive){
  const {view,lifetime,manifest}=tool
  const wc=view.webContents
  const session=wc.session
  session.setPermissionCheckHandler(()=>false)
  session.webRequest.onBeforeRequest((req,done)=>done({cancel:!req.url.startsWith('data:')}))
  const prevent=e=>e.preventDefault()
  session.on('will-download',prevent)
  wc.on('will-redirect',prevent)
  wc.on('will-frame-navigate',prevent)
  lifetime.own(()=>{
    session.off('will-download',prevent)
    session.webRequest.onBeforeRequest(null)
    session.setPermissionCheckHandler(null)
    return session.clearStorageData()
  })
  tool.service={
    pending:new Map(),
    async call(method,text){
      if(method!=='clipboard.write'||!item.grants?.includes(method)||!manifest.permissions.includes(method)
         ||!isActive()||typeof text!=='string'||text.length>8192)throw Error('未授权')
      const {response}=await dialog.showMessageBox(win,{title:manifest.name,message:'允许复制以下内容到剪贴板？',
        detail:text,buttons:['取消','复制'],cancelId:0,defaultId:0})
      if(response!==1||!isActive()||!item.grants.includes(method))throw Error('已取消')
      clipboard.writeText(text)
    }
  }
  const ready=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('插件未报告就绪')),6000)
    tool.ready=()=>{clearTimeout(timeout);resolve()}
    lifetime.own(()=>{clearTimeout(timeout)})
  })
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8')
  const data='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">'+html
  await Promise.all([wc.loadURL('data:text/html;charset=utf-8;base64,'+Buffer.from(data).toString('base64')),ready])
}
