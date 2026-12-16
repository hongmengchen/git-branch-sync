const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('pet',{
  listen(fn){
    for(const key of ['pack','place','state'])ipcRenderer.on('pet-'+key,(_,value)=>fn(key,value))
  },
  send:(key,value)=>ipcRenderer.send('pet-action',key,value)
})
