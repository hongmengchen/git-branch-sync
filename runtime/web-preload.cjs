const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desk',{
  ready:()=>ipcRenderer.invoke('web-ready'),
  invoke:(method,text)=>{
    if(method!=='clipboard.write'||!navigator.userActivation.isActive||typeof text!=='string'||text.length>8192){
      return Promise.reject(Error('请在当前页面点击按钮完成操作'))
    }
    return ipcRenderer.invoke('plugin',method,text)
  }
})
