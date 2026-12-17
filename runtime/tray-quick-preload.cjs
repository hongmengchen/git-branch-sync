const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('quick',{state:()=>ipcRenderer.invoke('quick:state'),act:(action,id,extra)=>ipcRenderer.invoke('quick:act',action,id,extra),watch:cb=>ipcRenderer.on('quick:update',(_e,value)=>cb(value))})
