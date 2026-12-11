const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('branchSync', {
  initial: () => ipcRenderer.invoke('initial'), choose: () => ipcRenderer.invoke('choose'), inspect: () => ipcRenderer.invoke('inspect'),
  configure: config => ipcRenderer.invoke('configure', config), toggle: () => ipcRenderer.invoke('toggle'), sync: () => ipcRenderer.invoke('sync'),
  checkUpdate: () => ipcRenderer.invoke('check-update'), installUpdate: () => ipcRenderer.invoke('install-update'),
  onState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('state', listener); return () => ipcRenderer.removeListener('state', listener) }
})
