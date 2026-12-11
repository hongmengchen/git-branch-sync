const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('branchSync', {
  initial: () => ipcRenderer.invoke('initial'), choose: () => ipcRenderer.invoke('choose'), inspect: path => ipcRenderer.invoke('inspect', path),
  branches: (path, base) => ipcRenderer.invoke('branches', path, base),
  configure: config => ipcRenderer.invoke('configure', config), remove: path => ipcRenderer.invoke('remove', path), toggle: path => ipcRenderer.invoke('toggle', path), sync: path => ipcRenderer.invoke('sync', path),
  changes: path => ipcRenderer.invoke('changes', path), changeContent: (path, file, side) => ipcRenderer.invoke('change-content', path, file, side),
  changeAction: (path, file, action) => ipcRenderer.invoke('change-action', path, file, action),
  trashBatch: (path, files) => ipcRenderer.invoke('trash-batch', path, files),
  checkUpdate: () => ipcRenderer.invoke('check-update'), installUpdate: () => ipcRenderer.invoke('install-update'),
  updateSettings: updates => ipcRenderer.invoke('update-settings', updates),
  onState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('state', listener); return () => ipcRenderer.removeListener('state', listener) }
})
