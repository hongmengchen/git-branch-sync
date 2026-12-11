const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('node:path')
const fs = require('node:fs/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const exec = promisify(execFile)
let win, timer, running = false, busy = false
let config = { path: '', branch: '', minutes: 15 }
let state = { running: false, busy: false, message: '选择一个 Git 仓库开始。', history: [], update: 'idle', version: app.getVersion() }
const notify = () => { if (win && !win.isDestroyed()) win.webContents.send('state', { ...state }) }
const log = message => { state.message = message; state.history = [{ message, time: new Date().toISOString() }, ...state.history].slice(0, 30); notify() }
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
async function sync() {
  if (busy || !config.path || !config.branch) return
  busy = true; state.busy = true; state.message = '正在检查远程更新…'; notify()
  try {
    const script = path.join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'electron', 'run-sync.ps1')
    const syncFile = path.join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'sync.ps1')
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, syncFile, config.path, config.branch], { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 })
    log(stdout.trim() || '检查完成。')
  } catch (error) { log(`检查失败：${error.killed ? '连接超时。' : (error.stderr || error.message).trim()}`) }
  finally { busy = false; state.busy = false; notify() }
}
function stop() { clearInterval(timer); running = false; state.running = false; notify() }
ipcMain.handle('initial', async () => ({ config, state }))
ipcMain.handle('choose', async () => {
  if (running || busy) throw new Error('请先停止同步，等待当前检查结束。')
  const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: '选择 Git 仓库' })
  if (result.canceled) return null
  const repo = await inspect(result.filePaths[0])
  config.path = repo.root
  config.branch = [repo.defaultBranch, 'main', 'master', repo.branches[0]].find(b => repo.branches.includes(b))
  await save(); log('仓库已打开，可以开始同步。')
  return { ...repo, config }
})
ipcMain.handle('inspect', async () => config.path ? inspect(config.path) : null)
ipcMain.handle('configure', async (_event, changes) => {
  if (running || busy) throw new Error('请先停止同步，等待当前检查结束。')
  const repo = await inspect(config.path)
  if (!repo.branches.includes(changes.branch)) throw new Error('请选择有效的本地分支。')
  const minutes = Number(changes.minutes)
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('检查间隔须为 1–1440 分钟。')
  config = { path: repo.root, branch: changes.branch, minutes }; await save(); return config
})
ipcMain.handle('toggle', async () => {
  if (running) { stop(); log('定时同步已停止。'); return }
  if (!config.path || !config.branch) throw new Error('请先选择仓库和分支。')
  running = true; state.running = true; timer = setInterval(sync, config.minutes * 60000); log(`定时同步已启动，每 ${config.minutes} 分钟检查。`); sync()
})
ipcMain.handle('sync', async () => { if (!config.path) throw new Error('请先选择仓库。'); sync() })
ipcMain.handle('check-update', async () => { if (!app.isPackaged) { state.update = 'dev'; notify(); return } try { await autoUpdater.checkForUpdates() } catch (e) { state.update = 'error'; state.updateMessage = '无法检查更新，请检查网络后重试。'; notify() } })
ipcMain.handle('install-update', () => { if (state.update === 'downloaded') autoUpdater.quitAndInstall() })
autoUpdater.autoDownload = true
autoUpdater.on('checking-for-update', () => { state.update = 'checking'; notify() })
autoUpdater.on('update-available', info => { state.update = 'downloading'; state.updateVersion = info.version; notify() })
autoUpdater.on('update-not-available', () => { state.update = 'latest'; notify() })
autoUpdater.on('update-downloaded', info => { state.update = 'downloaded'; state.updateVersion = info.version; notify() })
autoUpdater.on('error', e => { state.update = 'error'; state.updateMessage = '无法检查更新，请检查网络后重试。'; notify() })
app.whenReady().then(async () => {
  try { config = { ...config, ...JSON.parse(await fs.readFile(settingsPath(), 'utf8')) } } catch {}
  win = new BrowserWindow({ width: 1060, height: 730, minWidth: 850, minHeight: 620, backgroundColor: '#111318', title: 'Branch Sync', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  await win.loadFile(path.join(__dirname, '../dist/index.html'))
  if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {})
})
app.on('window-all-closed', () => { stop(); app.quit() })
