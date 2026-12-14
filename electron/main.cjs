const { app, BrowserWindow, clipboard, dialog, ipcMain, Tray, Menu, shell, nativeImage, powerMonitor } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { promisify } = require('node:util')
const { pathToFileURL } = require('node:url')
const { createSettingsStore } = require('./settings.cjs')
const { listChanges, readPreview, prepareChange, applyChange, prepareTrashBatch, applyTrashBatch } = require('./changes.cjs')
const { trayEntries } = require('./tray-status.cjs')
const { createScheduler } = require('./scheduler.cjs')
const { syncBranch } = require('./sync.cjs')
const { listBranches } = require('./branches.cjs')
const { createBranchIndex } = require('./branch-index.cjs')
const { branchUrl } = require('./branch-url.cjs')
const { scanCleanup, removeCandidate } = require('./cleanup.cjs')
const { canAutoInstall } = require('./update-policy.cjs')
const { createHarnessHistory } = require('./harness-history.cjs')
if (process.platform === 'darwin') process.env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', process.env.PATH || ''].join(path.delimiter)

// Keep repository settings, the branch index and updater state across the product rename.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const userData = path.join(app.getPath('appData'), 'Branch Sync')
  mkdirSync(userData, { recursive: true })
  app.setPath('userData', userData)
}
const exec = promisify(execFile)
let win, tray, quitting = false
let config = { repos: [], updates: { autoDownload: true, autoInstall: false } }
const jobs = new Map()
let state = { history: [], update: 'idle', version: app.getVersion(), jobs: {} }
const notify = () => { state.jobs = Object.fromEntries([...jobs].map(([key, job]) => [key, { running: job.running, busy: job.busy, message: job.message, cleanup: job.cleanup }])); updateTray(); if (win && !win.isDestroyed()) win.webContents.send('state', { ...state }) }
const log = (repo, message) => { getJob(repo).message = message; state.history = [{ message, repo: repo.path, time: new Date().toISOString() }, ...state.history].slice(0, 100); notify() }
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json')
let settingsStore, branchIndex
let settingsWriting = 0, updatingSettings = false, downloadInProgress = false
async function save() { settingsWriting++; try { return await settingsStore.save(config) } finally { settingsWriting-- } }
async function git(folder, args) {
  const { stdout } = await exec('git', ['-C', folder, ...args], { timeout: 20000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })
  return stdout.trim()
}
async function inspect(folder) {
  const root = await git(folder, ['rev-parse', '--show-toplevel'])
  const branches = (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'])).split(/\r?\n/).filter(Boolean)
  if (!branches.length) throw new Error('仓库没有可用的本地分支。')
  let defaultBranch = ''
  try { defaultBranch = (await git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).replace(/^origin\//, '') } catch {}
  return { root, branches, defaultBranch }
}
function getRepo(folder) { const repo = config.repos.find(r => r.path === folder); if (!repo) throw new Error('找不到该仓库。'); return repo }
function getJob(repo) { return scheduler.jobFor(repo) }
async function sync(repo) {
  const job = getJob(repo)
  if (job.busy || quitting) return
  job.busy = true; job.syncing = true; notify()
  try {
    let message
    if (process.platform === 'win32') {
      const base = app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked')
      const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(base, 'electron', 'run-sync.ps1'), path.join(base, 'sync.ps1'), repo.path, repo.branch], { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 })
      message = stdout.trim() || '检查完成。'
    } else message = await syncBranch(repo.path, repo.branch)
    job.syncResult = { message, time: new Date().toISOString() }; log(repo, message)
  } catch (error) { const message = `检查失败：${error.killed ? '连接超时。' : (error.stderr || error.message).trim()}`; job.syncResult = { message, time: new Date().toISOString() }; log(repo, message) }
  finally { job.busy = false; job.syncing = false; notify(); branchIndex?.refreshKnown(repo) }
}
const scheduler = createScheduler({ jobs, save, sync, log, notify })
const harnessHistory = createHarnessHistory({ git })
const rendererFile = path.join(__dirname, '../dist/index.html')
const rendererUrl = pathToFileURL(rendererFile).href

function requireAppWindow(event) {
  const frame = event.senderFrame
  if (!win || win.isDestroyed() || event.sender !== win.webContents || !frame || frame.parent || frame.url !== rendererUrl) {
    throw new Error('此页面无法读取本机会话。')
  }
}

ipcMain.handle('harness-list', event => {
  requireAppWindow(event)
  return harnessHistory.list()
})
ipcMain.handle('harness-recent', event => {
  requireAppWindow(event)
  return harnessHistory.recent()
})
ipcMain.handle('harness-more', (event, provider, cursor, search) => {
  requireAppWindow(event)
  return harnessHistory.more(provider, cursor, search)
})
ipcMain.handle('harness-read', (event, provider, id, cursor, finalOnly) => {
  requireAppWindow(event)
  return harnessHistory.read(provider, id, cursor, finalOnly === true)
})
ipcMain.handle('harness-inspect', (event, provider, id) => {
  requireAppWindow(event)
  return harnessHistory.inspect(provider, id)
})
ipcMain.handle('harness-copy-ref', (event, ref) => {
  requireAppWindow(event)
  if (typeof ref !== 'string' || !ref || ref.length > 4096 || /[\u0000-\u0020\u007f]/.test(ref)) throw new Error('无法复制该引用。')
  clipboard.writeText(ref)
})
ipcMain.handle('harness-open-link', async (event, href) => {
  requireAppWindow(event)
  const url = typeof href === 'string' && href.length <= 2048 && /^https?:\/\//i.test(href) ? URL.parse(href) : null
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('无法打开该链接。')
  await shell.openExternal(url.href)
})
ipcMain.handle('initial', async () => ({ config, state, platform: process.platform }))
ipcMain.handle('choose', async () => {
  const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: '选择 Git 仓库' })
  if (result.canceled) return null
  const info = await inspect(result.filePaths[0])
  const existing = config.repos.find(r => process.platform === 'win32' ? r.path.toLowerCase() === info.root.toLowerCase() : r.path === info.root)
  if (existing) return { repo: existing, branches: info.branches, config }
  const repo = { path: info.root, branch: [info.defaultBranch, 'main', 'master', info.branches[0]].find(b => info.branches.includes(b)), minutes: 15, enabled: false }
  config.repos.push(repo); await save(); log(repo, '仓库已添加，可以开始同步。')
  branchIndex.refreshKnown(repo)
  return { repo, branches: info.branches, config }
})
ipcMain.handle('inspect', async (_event, folder) => inspect(getRepo(folder).path))
ipcMain.handle('branches', async (_event, folder, base, force) => {
  const repo = getRepo(folder)
  if (typeof base !== 'string' || base.length > 1024) throw new Error('无效的对比基准。')
  const result = branchIndex.snapshot(repo, base)
  if (force || !result.data) branchIndex.refresh(repo, base)
  return branchIndex.snapshot(repo, base)
})
ipcMain.handle('open-branch', async (_event, folder, remote, name) => {
  const repo = getRepo(folder)
  if (typeof remote !== 'string' || typeof name !== 'string' || !remote || remote.startsWith('-') || name.length > 1024) throw new Error('无效的远程分支。')
  const remotes = (await git(repo.path, ['remote'])).split(/\r?\n/)
  if (!remotes.includes(remote)) throw new Error('远程仓库不存在。')
  await git(repo.path, ['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${name}`])
  const url = branchUrl(await git(repo.path, ['remote', 'get-url', '--', remote]), name)
  if (!url) throw new Error('暂不支持此远程仓库的网站链接（支持 GitHub 和 GitLab.com）。')
  await shell.openExternal(url)
})
async function refreshCleanup(repo) {
  const job = getJob(repo)
  if (!repo.cleanupEnabled || job.busy || quitting) return
  job.busy = true
  job.cleanup = { ...job.cleanup, scanning: true, error: '' }; notify()
  try { const result = await scanCleanup(repo.path, repo.branch); job.cleanup = { ...job.cleanup, ...result, scannedAt: Date.now(), scanning: false } }
  catch (error) { job.cleanup = { ...job.cleanup, candidates: [], scannedAt: Date.now(), scanning: false, error: (error.stderr || error.message).trim() } }
  finally { job.busy = false; notify() }
}
ipcMain.handle('cleanup-toggle', async (_event, folder, enabled) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (typeof enabled !== 'boolean' || job.busy || job.pending) throw new Error('仓库正在处理任务，请稍候。')
  const previous = repo.cleanupEnabled
  job.pending = true; repo.cleanupEnabled = enabled
  try { await save() } catch (error) { repo.cleanupEnabled = previous; throw error } finally { job.pending = false }
  if (enabled) refreshCleanup(repo); else { job.cleanup = null; notify() }
  return { ...repo }
})
ipcMain.handle('cleanup-refresh', async (_event, folder) => { const repo = getRepo(folder); if (!repo.cleanupEnabled) throw new Error('请先开启清理候选检查。'); await refreshCleanup(repo) })
ipcMain.handle('cleanup-confirm', async (_event, folder, ids) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (!repo.cleanupEnabled || job.busy || job.pending || !Array.isArray(ids) || !ids.length || ids.length > (job.cleanup?.candidates?.length || 0) || new Set(ids).size !== ids.length) throw new Error('选择无效或仓库正在处理任务。')
  const candidates = ids.map(id => job.cleanup?.candidates?.find(item => item.id === id))
  if (candidates.some(item => !item)) throw new Error('候选列表已变化，请刷新后重新选择。')
  job.busy = true; notify()
  try {
    const detail = candidates.map(item => `${item.name}：${[item.local && '本地', ...item.remotes.map(remote => `远程 ${remote.remote}`)].filter(Boolean).join('、')}${item.local?.worktree ? '；删除 worktree：' + item.local.worktree : ''}`).join('\n')
    const result = await dialog.showMessageBox(win, { type: 'warning', title: '确认清理分支', message: `确定将以下 ${candidates.length} 项加入删除队列？`, detail: detail + '\n\n远程分支会从服务器删除，worktree 目录会被删除；执行前再次检查，无法保证可恢复。', buttons: ['取消', '确认加入队列'], defaultId: 0, cancelId: 0, noLink: true })
    if (result.response !== 1) { job.busy = false; notify(); return false }
    job.cleanup.queue = candidates.map(item => ({ ...item, status: '等待中' })); notify()
    ;(async () => {
      for (const item of job.cleanup.queue) {
        item.status = '删除中'; notify()
        try { await removeCandidate(repo.path, repo.branch, item); item.status = '已删除'; log(repo, `已清理分支：${item.name}`) }
        catch (error) { item.status = '失败'; item.error = (error.stderr || error.message).trim(); notify() }
      }
      job.busy = false; notify(); branchIndex.refreshKnown(repo); await refreshCleanup(repo)
    })().catch(error => { job.busy = false; job.cleanup.error = error.message; notify() })
    return true
  } catch (error) { job.busy = false; notify(); throw error }
})
ipcMain.handle('changes', async (_event, folder) => listChanges(getRepo(folder).path))
ipcMain.handle('change-content', async (_event, folder, file, side) => readPreview(getRepo(folder).path, file, side))
ipcMain.handle('change-action', async (_event, folder, file, action) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (job.busy) throw new Error('仓库正在检查，请稍候。')
  job.busy = true; notify()
  try {
    const prepared = await prepareChange(repo.path, file, action)
    const descriptions = {
      trash: ['移入回收站', '未跟踪文件将被移入回收站，可从回收站还原。'],
      discard: ['丢弃未暂存改动', '文件将恢复为暂存区版本。未暂存的内容无法通过软件恢复，已暂存的内容保留。'],
      unstage: ['取消暂存', '文件将从暂存区移除对应改动，工作区内容保留。']
    }
    const [label, detail] = descriptions[action]
    const result = await dialog.showMessageBox(win, { type: 'warning', title: label, message: `确定对以下文件执行“${label}”吗？`, detail: `${file}\n\n${detail}`, buttons: ['取消', label], defaultId: 0, cancelId: 0, noLink: true })
    if (result.response !== 1) return false
    await applyChange(repo.path, file, action, prepared.fingerprint, full => shell.trashItem(full))
    log(repo, `${label}：${file}`)
    return true
  } finally { job.busy = false; notify() }
})
ipcMain.handle('trash-batch', async (_event, folder, files) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (job.busy) throw new Error('仓库正在检查，请稍候。')
  job.busy = true; notify()
  try {
    const prepared = await prepareTrashBatch(repo.path, files)
    const names = files.slice(0, 15).join('\n') + (files.length > 15 ? `\n……另有 ${files.length - 15} 个文件` : '')
    const result = await dialog.showMessageBox(win, { type: 'warning', title: '批量移入回收站', message: `确定将 ${files.length} 个文件移入回收站吗？`, detail: `${names}\n\n已跟踪文件会在工作区显示为删除，暂存区不会改变。文件可从回收站还原。`, buttons: ['取消', '移入回收站'], defaultId: 0, cancelId: 0, noLink: true })
    if (result.response !== 1) return null
    const outcome = await applyTrashBatch(repo.path, prepared, full => shell.trashItem(full))
    if (outcome.moved.length) log(repo, `已将 ${outcome.moved.length} 个文件移入回收站。`)
    return outcome
  } finally { job.busy = false; notify() }
})
ipcMain.handle('configure', async (_event, changes) => {
  const repo = getRepo(changes.path), job = getJob(repo)
  if (job.running || job.busy || job.pending) throw new Error('请先停止此仓库的同步，等待当前检查结束。')
  const info = await inspect(repo.path)
  if (!info.branches.includes(changes.branch)) throw new Error('请选择有效的本地分支。')
  const minutes = Number(changes.minutes)
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('检查间隔须为 1–1440 分钟。')
  Object.assign(repo, { branch: changes.branch, minutes }); await save(); return { ...repo }
})
ipcMain.handle('remove', async (_event, folder) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (job.running || job.busy || job.pending) throw new Error('请先停止此仓库的同步，等待当前检查结束。')
  config.repos = config.repos.filter(r => r !== repo); jobs.delete(folder); await save(); notify(); return config
})
ipcMain.handle('toggle', async (_event, folder) => {
  await scheduler.toggle(getRepo(folder))
})
ipcMain.handle('sync', async (_event, folder) => { const repo = getRepo(folder); if (getJob(repo).busy) throw new Error('正在检查，请稍候。'); sync(repo) })
ipcMain.handle('update-settings', async (_event, updates) => {
  if (updatingSettings) throw new Error('正在保存设置，请稍候。')
  if (typeof updates?.autoDownload !== 'boolean' || typeof updates?.autoInstall !== 'boolean') throw new Error('更新设置无效。')
  updatingSettings = true
  const previous = config.updates
  config.updates = { autoDownload: updates.autoDownload, autoInstall: updates.autoInstall }
  try { await save() } catch (error) { config.updates = previous; throw new Error('无法保存设置：' + error.message) } finally { updatingSettings = false }
  if (config.updates.autoDownload && state.update === 'available') downloadUpdate()
  return config.updates
})
async function downloadUpdate() {
  if (downloadInProgress || state.update !== 'available') return
  downloadInProgress = true; state.update = 'downloading'; state.updateProgress = null; state.updateErrorPhase = ''; state.updateMessage = ''; notify()
  try { await autoUpdater.downloadUpdate() } catch { state.update = 'error'; state.updateErrorPhase = 'download'; state.updateMessage = '下载更新失败，请检查网络后重试。'; notify() } finally { downloadInProgress = false }
}
ipcMain.handle('open-releases', () => shell.openExternal('https://github.com/hongmengchen/git-branch-sync/releases/latest'))
ipcMain.handle('check-update', async () => { if (!app.isPackaged) { state.update = 'dev'; notify(); return } if (process.platform === 'darwin') { await shell.openExternal('https://github.com/hongmengchen/git-branch-sync/releases/latest'); return } if (state.update === 'error' && state.updateErrorPhase === 'download') state.update = 'available'; if (state.update === 'available') return downloadUpdate(); try { await autoUpdater.checkForUpdates() } catch (e) { state.update = 'error'; state.updateErrorPhase = 'check'; state.updateMessage = '无法检查更新，请检查网络后重试。'; notify() } })
ipcMain.handle('install-update', () => { if (state.update === 'downloaded' || (state.update === 'error' && state.updateErrorPhase === 'install')) { if (settingsWriting || [...jobs.values()].some(job => job.busy || job.pending)) throw new Error('请等待同步或文件操作完成后再安装更新。'); quitting = true; autoUpdater.quitAndInstall(false, true) } })
autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false
autoUpdater.on('checking-for-update', () => { state.update = 'checking'; state.updateErrorPhase = ''; state.updateMessage = ''; notify() })
autoUpdater.on('update-available', info => { state.update = 'available'; state.updateVersion = info.version; notify(); if (config.updates.autoDownload) downloadUpdate() })
autoUpdater.on('update-not-available', () => { state.update = 'latest'; notify() })
autoUpdater.on('update-downloaded', info => { state.update = 'downloaded'; state.updateVersion = info.version; notify() })
autoUpdater.on('download-progress', progress => { if (state.update === 'downloading' && Number.isFinite(progress.percent)) { state.updateProgress = Math.max(0, Math.min(100, progress.percent)); notify() } })
autoUpdater.on('error', () => { state.updateErrorPhase = quitting ? 'install' : state.update === 'downloading' ? 'download' : 'check'; quitting = false; state.update = 'error'; state.updateMessage = state.updateErrorPhase === 'install' ? '无法启动安装程序，请重试或前往版本页面下载安装。' : state.updateErrorPhase === 'download' ? '下载更新失败，请检查网络后重试。' : '检查更新失败，请检查网络后重试。'; notify() })
function showWindow() { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } }
function updateTray() {
  if (!tray) return
  const entries = trayEntries(config.repos, jobs, showWindow)
  tray.setContextMenu(Menu.buildFromTemplate([{ label: `打开 ${app.getName()}`, click: showWindow }, { type: 'separator' }, ...(entries.length ? entries : [{ label: '尚未添加仓库', enabled: false }]), { type: 'separator' }, { label: '退出', click: () => app.quit() }]))
}
if (!app.requestSingleInstanceLock()) { app.quit() } else {
  app.on('second-instance', showWindow)
  app.on('activate', showWindow)
  app.on('before-quit', () => { quitting = true })
  app.whenReady().then(async () => {
    settingsStore = createSettingsStore(settingsPath())
    try { config = await settingsStore.load() } catch {}
    branchIndex = createBranchIndex({ file: path.join(app.getPath('userData'), 'branch-index.json'), list: listBranches, publish: (folder, base, result) => { if (win && !win.isDestroyed()) win.webContents.send('branch-index', { folder, base, result }) } })
    await branchIndex.load()
    const icon = path.join(__dirname, '../assets/icon.ico')
    win = new BrowserWindow({ width: 1060, height: 730, minWidth: 850, minHeight: 620, backgroundColor: '#111318', title: app.getName(), icon, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
    win.on('close', event => { if (!quitting) { event.preventDefault(); win.hide() } })
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const trayIcon = process.platform === 'darwin' ? nativeImage.createFromPath(path.join(__dirname, '../assets/trayTemplate.png')) : icon
    tray = new Tray(trayIcon)
    tray.setToolTip(app.getName())
    updateTray()
    tray.on('click', () => tray.popUpContextMenu())
    tray.on('double-click', showWindow)
    await win.loadFile(rendererFile)
    // CI needs proof that Electron reached the loaded window, not just that a
    // process exists (Gatekeeper can hold a process before its code runs).
    if (process.env.BRANCH_SYNC_SMOKE_TEST === '1') console.log('BRANCH_SYNC_WINDOW_LOADED')
    scheduler.restore(config.repos)
    for (const repo of config.repos) branchIndex.refreshKnown(repo)
    setInterval(() => { if (!quitting) for (const repo of config.repos) branchIndex.refreshKnown(repo) }, 15 * 60000).unref()
    setInterval(() => { for (const repo of config.repos) if (repo.cleanupEnabled && Date.now() - (getJob(repo).cleanup?.scannedAt || 0) >= (repo.minutes || 15) * 60000) refreshCleanup(repo) }, 60000).unref()
    for (const repo of config.repos) if (repo.cleanupEnabled) refreshCleanup(repo)
    setInterval(() => {
      if (canAutoInstall({ platform: process.platform, packaged: app.isPackaged, downloaded: state.update === 'downloaded', enabled: config.updates.autoInstall, windowVisible: win && !win.isDestroyed() && win.isVisible(), idleSeconds: powerMonitor.getSystemIdleTime(), jobs: jobs.values(), settingsWriting, quitting })) {
        quitting = true; autoUpdater.quitAndInstall(true, true)
      }
    }, 30000).unref()
    if (app.isPackaged && process.platform === 'darwin') { state.update = 'manual'; notify() }
    else if (app.isPackaged) {
      autoUpdater.checkForUpdates().catch(() => {})
      setInterval(() => { if (!quitting && ['idle', 'latest', 'error'].includes(state.update)) autoUpdater.checkForUpdates().catch(() => {}) }, 4 * 60 * 60 * 1000).unref()
    }
  })
}
