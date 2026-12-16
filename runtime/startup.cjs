// Protocol 1 assistant plugins predate the explicit background flag.
function onStartup(item,manifest){
  if(!item?.enabled || item.web || manifest.type==='web' || !manifest.backend)return false
  const c=manifest.contributes
  return c?.background===true || (c?.background===undefined && c?.events?.includes('assistant')===true)
}

function loginItem(app,available){
  const options={path:process.execPath,args:['--start-in-tray']}
  function read(){
    if(!available)return null
    try{
      const state=app.getLoginItemSettings(options)
      return state.openAtLogin && state.executableWillLaunchAtLogin!==false
    }catch{return null}
  }
  return {read,set(enabled){
    if(!available || typeof enabled!=='boolean')throw Error('请在 Windows 安装版中设置开机自启')
    app.setLoginItemSettings({...options,openAtLogin:enabled,enabled})
    if(read()!==enabled)throw Error('请在 Windows 设置的「启动应用」中核对 Harness Desk')
  }}
}
module.exports={onStartup,loginItem}
