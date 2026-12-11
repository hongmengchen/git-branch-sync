const { app, BrowserWindow, dialog, ipcMain, Tray, Menu } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('node:path')
const fs = require('node:fs/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { migrateSettings } = require('./settings.cjs')
const { listChanges, readChanges } = require('./changes.cjs')
const exec = promisify(execFile)
let win, tray, quitting = false
let config = { repos: [] }
const jobs = new Map()
let state = { history: [], update: 'idle', version: app.getVersion(), jobs: {} }
const notify = () => { state.jobs = Object.fromEntries([...jobs].map(([key, job]) => [key, { running: job.running, busy: job.busy, message: job.message }])); updateTray(); if (win && !win.isDestroyed()) win.webContents.send('state', { ...state }) }
const log = (repo, message) => { getJob(repo).message = message; state.history = [{ message, repo: repo.path, time: new Date().toISOString() }, ...state.history].slice(0, 100); notify() }
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json')
async function save() { await fs.mkdir(app.getPath('userData'), { recursive: true }); await fs.writeFile(settingsPath(), JSON.stringify(config, null, 2)) }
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
function getJob(repo) { if (!jobs.has(repo.path)) jobs.set(repo.path, { running: false, busy: false }); return jobs.get(repo.path) }
async function sync(repo) {
  const job = getJob(repo)
  if (job.busy) return
  job.busy = true; notify()
  try {
    const base = app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked')
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(base, 'electron', 'run-sync.ps1'), path.join(base, 'sync.ps1'), repo.path, repo.branch], { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 })
    log(repo, stdout.trim() || '检查完成。')
  } catch (error) { log(repo, `检查失败：${error.killed ? '连接超时。' : (error.stderr || error.message).trim()}`) }
  finally { job.busy = false; notify() }
}
function stop(repo) { const job = getJob(repo); clearInterval(job.timer); job.running = false; notify() }
ipcMain.handle('initial', async () => ({ config, state }))
ipcMain.handle('choose', async () => {
  const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: '选择 Git 仓库' })
  if (result.canceled) return null
  const info = await inspect(result.filePaths[0])
  const existing = config.repos.find(r => r.path.toLowerCase() === info.root.toLowerCase())
  if (existing) return { repo: existing, branches: info.branches, config }
  const repo = { path: info.root, branch: [info.defaultBranch, 'main', 'master', info.branches[0]].find(b => info.branches.includes(b)), minutes: 15 }
  config.repos.push(repo); await save(); log(repo, '仓库已添加，可以开始同步。')
  return { repo, branches: info.branches, config }
})
ipcMain.handle('inspect', async (_event, folder) => inspect(getRepo(folder).path))
ipcMain.handle('changes', async (_event, folder) => listChanges(getRepo(folder).path))
ipcMain.handle('change-content', async (_event, folder, file, side) => readChanges(getRepo(folder).path, file, side))
ipcMain.handle('configure', async (_event, changes) => {
  const repo = getRepo(changes.path), job = getJob(repo)
  if (job.running || job.busy) throw new Error('请先停止此仓库的同步，等待当前检查结束。')
  const info = await inspect(repo.path)
  if (!info.branches.includes(changes.branch)) throw new Error('请选择有效的本地分支。')
  const minutes = Number(changes.minutes)
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('检查间隔须为 1–1440 分钟。')
  Object.assign(repo, { branch: changes.branch, minutes }); await save(); return { ...repo }
})
ipcMain.handle('remove', async (_event, folder) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (job.running || job.busy) throw new Error('请先停止此仓库的同步，等待当前检查结束。')
  config.repos = config.repos.filter(r => r !== repo); jobs.delete(folder); await save(); notify(); return config
})
ipcMain.handle('toggle', async (_event, folder) => {
  const repo = getRepo(folder), job = getJob(repo)
  if (job.running) { stop(repo); log(repo, '定时同步已停止。'); return }
  if (job.busy) throw new Error('请等待当前检查结束。')
  job.running = true; job.timer = setInterval(() => sync(repo), repo.minutes * 60000); log(repo, `定时同步已启动，每 ${repo.minutes} 分钟检查。`); sync(repo)
})
ipcMain.handle('sync', async (_event, folder) => { const repo = getRepo(folder); if (getJob(repo).busy) throw new Error('正在检查，请稍候。'); sync(repo) })
ipcMain.handle('check-update', async () => { if (!app.isPackaged) { state.update = 'dev'; notify(); return } try { await autoUpdater.checkForUpdates() } catch (e) { state.update = 'error'; state.updateMessage = '无法检查更新，请检查网络后重试。'; notify() } })
ipcMain.handle('install-update', () => { if (state.update === 'downloaded') { quitting = true; autoUpdater.quitAndInstall() } })
autoUpdater.autoDownload = true
autoUpdater.on('checking-for-update', () => { state.update = 'checking'; notify() })
autoUpdater.on('update-available', info => { state.update = 'downloading'; state.updateVersion = info.version; notify() })
autoUpdater.on('update-not-available', () => { state.update = 'latest'; notify() })
autoUpdater.on('update-downloaded', info => { state.update = 'downloaded'; state.updateVersion = info.version; notify() })
autoUpdater.on('error', () => { state.update = 'error'; state.updateMessage = '无法检查更新，请检查网络后重试。'; notify() })
function showWindow() { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } }
function updateTray() {
  if (!tray) return
  const entries = config.repos.map(repo => {
    const job = getJob(repo)
    const status = job.busy ? '正在检查' : job.running ? '定时同步中' : '已停止'
    return { label: `${path.basename(repo.path)} · ${status}`, submenu: [{ label: repo.path, enabled: false }, { label: job.message || '暂无检查结果', enabled: false }, { label: '打开主窗口', click: showWindow }] }
  })
  tray.setContextMenu(Menu.buildFromTemplate([{ label: '打开 Branch Sync', click: showWindow }, { type: 'separator' }, ...(entries.length ? entries : [{ label: '尚未添加仓库', enabled: false }]), { type: 'separator' }, { label: '退出', click: () => app.quit() }]))
}
if (!app.requestSingleInstanceLock()) { app.quit() } else {
  app.on('second-instance', showWindow)
  app.on('before-quit', () => { quitting = true })
  app.whenReady().then(async () => {
    try { config = migrateSettings(JSON.parse(await fs.readFile(settingsPath(), 'utf8'))) } catch {}
    win = new BrowserWindow({ width: 1060, height: 730, minWidth: 850, minHeight: 620, backgroundColor: '#111318', title: 'Branch Sync', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
    win.on('close', event => { if (!quitting) { event.preventDefault(); win.hide() } })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    tray = new Tray(path.join(__dirname, '../assets/icon.ico'))
    tray.setToolTip('Branch Sync')
    updateTray()
    tray.on('click', () => tray.popUpContextMenu())
    tray.on('double-click', showWindow)
    await win.loadFile(path.join(__dirname, '../dist/index.html'))
    if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {})
  })
}
