const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('branchSync', {
  initial: () => ipcRenderer.invoke('initial'), choose: () => ipcRenderer.invoke('choose'), inspect: path => ipcRenderer.invoke('inspect', path),
  configure: config => ipcRenderer.invoke('configure', config), remove: path => ipcRenderer.invoke('remove', path), toggle: path => ipcRenderer.invoke('toggle', path), sync: path => ipcRenderer.invoke('sync', path),
  checkUpdate: () => ipcRenderer.invoke('check-update'), installUpdate: () => ipcRenderer.invoke('install-update'),
  onState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('state', listener); return () => ipcRenderer.removeListener('state', listener) }
})
