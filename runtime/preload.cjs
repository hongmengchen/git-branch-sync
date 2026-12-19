const {ipcRenderer,contextBridge}=require('electron')
contextBridge.exposeInMainWorld('host',{
  invoke:(action,id,value)=>ipcRenderer.invoke('host',action,id,value),
  ack:(id,seq)=>ipcRenderer.send('terminal-ack',id,seq),
  send:(id,data)=>ipcRenderer.send('terminal-input',id,data),
  listen:fn=>{const listener=(_,value)=>fn(value);ipcRenderer.on('terminal',listener);return ()=>ipcRenderer.off('terminal',listener)},
  settings:fn=>{const listener=(_,value)=>fn(value);ipcRenderer.on('settings-section',listener);return ()=>ipcRenderer.off('settings-section',listener)},
  watch:fn=>ipcRenderer.on('state',(_,state)=>fn(state))
})
