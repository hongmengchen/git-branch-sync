const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('branchSync', {
  initial: () => ipcRenderer.invoke('initial'), choose: () => ipcRenderer.invoke('choose'), inspect: path => ipcRenderer.invoke('inspect', path),
  branches: (path, base, force) => ipcRenderer.invoke('branches', path, base, force), openBranch: (path, remote, name) => ipcRenderer.invoke('open-branch', path, remote, name),
  onBranchIndex: callback => { const listener = (_event, data) => callback(data); ipcRenderer.on('branch-index', listener); return () => ipcRenderer.removeListener('branch-index', listener) },
  cleanupToggle: (path, enabled) => ipcRenderer.invoke('cleanup-toggle', path, enabled), cleanupRefresh: path => ipcRenderer.invoke('cleanup-refresh', path), cleanupConfirm: (path, ids) => ipcRenderer.invoke('cleanup-confirm', path, ids),
  configure: config => ipcRenderer.invoke('configure', config), remove: path => ipcRenderer.invoke('remove', path), toggle: path => ipcRenderer.invoke('toggle', path), sync: path => ipcRenderer.invoke('sync', path),
  changes: path => ipcRenderer.invoke('changes', path), changeContent: (path, file, side) => ipcRenderer.invoke('change-content', path, file, side),
  changeAction: (path, file, action) => ipcRenderer.invoke('change-action', path, file, action),
  trashBatch: (path, files) => ipcRenderer.invoke('trash-batch', path, files),
  checkUpdate: () => ipcRenderer.invoke('check-update'), installUpdate: () => ipcRenderer.invoke('install-update'), openReleases: () => ipcRenderer.invoke('open-releases'),
  updateSettings: updates => ipcRenderer.invoke('update-settings', updates),
  onState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('state', listener); return () => ipcRenderer.removeListener('state', listener) }
})

contextBridge.exposeInMainWorld('harnessHistory', {
  list: () => ipcRenderer.invoke('harness-list'),
  recent: () => ipcRenderer.invoke('harness-recent'),
  more: (provider, cursor, search) => ipcRenderer.invoke('harness-more', provider, cursor, search),
  read: (provider, id, cursor, finalOnly) => ipcRenderer.invoke('harness-read', provider, id, cursor, finalOnly),
  inspect: (provider, id) => ipcRenderer.invoke('harness-inspect', provider, id),
  copyRef: ref => ipcRenderer.invoke('harness-copy-ref', ref),
  openLink: href => ipcRenderer.invoke('harness-open-link', href)
})
