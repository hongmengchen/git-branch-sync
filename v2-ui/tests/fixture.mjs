import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const paths = [
  process.env.HD_TEST_CHROMIUM,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium'
]
export async function launch() {
  const executablePath = paths.find(p => p && existsSync(p))
  if (!executablePath) throw Error('请通过 HD_TEST_CHROMIUM 指定无头测试浏览器。')
  await mkdir('.tmp', { recursive: true })
  process.env.TMP = process.env.TEMP = process.env.TMPDIR = resolve('.tmp')
  return chromium.launch({ executablePath, headless: true, args: [
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'
  ] })
}

// No HTTP listener, installed plugin, real shell or existing browser profile.
function mockHost({ initialFailure, encodedPath }) {
  if (window !== top) return
  const listeners = new Map()
  const plugins = [
    ['git-branch-manager', 'Git Branch Manager', '分支'],
    ['harness-sessions', 'Harness Sessions', '会话'],
    ['skill-stats', 'Skill Stats', '统计'],
    ['sample', 'Example TUI', '样例']
  ].map(([id, name, label], i) => ({
    id, name, version: '2.0.0', gui: i < 3 ? id + '.html' : null, enabled: true, builtin: i < 3,
    locked: false, contributes: { label, background: i === 0 }, permissions: ['project.read']
  }))
  if (encodedPath) plugins[0].gui = encodedPath
  const state = { plugins, home: 'C:/tmp/home', settings: { theme: 'system', pet: true, autostart: false } }
  const calls = []
  let counter = 0
  window.emit = (name, payload) => listeners.get(name)?.forEach(cb => cb({ payload }))
  window.calls = calls
  window.fail = initialFailure ? { hd_state: '服务未启动' } : {}
  window.state = state
  window.__TAURI__ = {
    event: { async listen(name, fn) {
      const group = listeners.get(name) ?? new Set()
      group.add(fn)
      listeners.set(name, group)
      return () => group.delete(fn)
    } },
    core: {
      convertFileSrc: path => path === encodedPath ? 'https://asset.localhost/' + encodeURIComponent(path) : path.startsWith('https://') ? path : 'https://asset.localhost/' + path,
      async invoke(command, input) {
        const args = structuredClone(input)
        calls.push([command, args])
        if (window.fail[command]) throw Error(window.fail[command])
        const plugin = state.plugins.find(p => p.id === args?.id)
        switch (command) {
          case 'legacy_apps': return !args.id ? [{id:'harness-desk',name:'Harness Desk',version:'1.13.0',path:'fixture'}] : args.remove ? '卸载已完成' : '核验通过'
          case 'hd_linked': {
            if (args.action === 'state') return window.linked ?? null
            if (args.action !== 'execute') throw Error('不支持的关联操作')
            window.linked = { phase: 'done', busy: false, text: '模拟清理完成', steps: ['操作已复核'] }
            return null
          }
          case 'hd_state': return structuredClone(state)
          case 'hd_catalog': return [
            { id: 'git-branch-manager', name: 'Git Branch Manager', version: '2.1.0',
              permissions: ['project.read','project.write'], notes: '新增远程检查。\n修复更新提示。' },
            { id: 'skill-stats', name: 'Skill Stats', version: '1.0.2' },
            { id: 'demo', name: 'Demo', version: '1.0.0', permissions: [] }
          ]
          case 'hd_call': return { id: args.id, value: args.args }
          case 'hd_route': return args.kind
          case 'hd_select_folder': return 'C:/tmp/project'
          case 'hd_check': return { status: 'ok', message: '服务正常' }
          case 'hd_settings': state.settings = args.settings; return
          case 'hd_toggle': plugin.enabled = args.enabled; return
          case 'hd_lock': plugin.locked = args.locked; return
          case 'hd_install':
            if (!plugin) state.plugins.push({ ...args, name: 'Demo', enabled: false })
            else plugin.version = args.version
            return
          case 'hd_rollback': plugin.version = '2.0.0'; return
          case 'hd_uninstall': state.plugins = state.plugins.filter(p => p !== plugin); return
          case 'hd_import_preview': return [{ id: 'git', name: '仓库', count: 3 }, { id: 'session', name: '会话', count: 5 }]
          case 'hd_import': return '导入了 ' + args.ids.length + ' 项'
          case 'hd_update': return '已检查更新'
          case 'hd_focus': return
          case 'pty_open': {
            const id = 'tab-' + (++counter)
            const bytes = [...new TextEncoder().encode('测试终端 ' + id)]
            window.emit('hd-pty', { id, bytes: bytes.slice(0, 1) })
            window.emit('hd-pty', { id, bytes: bytes.slice(1) })
            if (window.exitEarly) window.emit('hd-pty', { id, exit: true })
            return id
          }
          case 'pty_close': case 'pty_write': case 'pty_resize': return
          default: throw Error('未声明的命令 ' + command)
        }
      }
    }
  }
}
const frame = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head>
  <body><input aria-label="编辑"><script>
  window.received = []
  addEventListener('message', e => received.push(e.data))
  window.send = (data) => parent.postMessage(data, 'https://tauri.localhost')
  send({type:'hd:call', requestId:0, id:'fake', method:'init', args:[]})
  </script></body></html>`

export async function setup(t, browser, { pet = false, initialFailure = false, encodedPath, width = 860, height = 560 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (encodedPath && url.origin === 'https://asset.localhost') {
      if (url.pathname.endsWith('/ui/index.html')) return route.fulfill({
        contentType: 'text/html',
        body: '<script src="./bridge-v2.js"></script><script type="module" src="./assets/main.js"></script>'
      })
      if (url.pathname.endsWith('/ui/bridge-v2.js')) return route.fulfill({
        contentType: 'text/javascript',
        body: process.env.HD_TEST_BRIDGE ? await readFile(process.env.HD_TEST_BRIDGE)
          : `window.desk={invoke: (method, ...args) => new Promise(resolve => {
                addEventListener('message', e => { if(e.data.requestId === 1) resolve(e.data.value) })
                parent.postMessage({type:'hd:call',method,args,requestId:1}, 'https://tauri.localhost')
             })}`
      })
      if (url.pathname.endsWith('/ui/assets/main.js')) return route.fulfill({
        contentType: 'text/javascript',
        body: `window.projects = []
          window.desk.on?.('project', value => projects.push(value))
          document.body.textContent = (await window.desk.invoke("relative", "ok")).id`
      })
      return route.abort()
    }
    if (url.origin === 'https://asset.localhost') return route.fulfill({ contentType: 'text/html', body: frame })
    if (url.origin !== 'https://tauri.localhost' || !/^\/(index\.html|assets\/[\w.-]+)$/.test(url.pathname)) return route.abort()
    const path = 'dist' + url.pathname
    const type = { js: 'text/javascript', css: 'text/css', png: 'image/png', html: 'text/html' }[path.split('.').pop()]
    return route.fulfill({ contentType: type, body: await readFile(path) })
  })
  await page.addInitScript(mockHost, { initialFailure, encodedPath })
  await page.goto('https://tauri.localhost/index.html' + (pet ? '?pet=1' : ''))
  return page
}
export const button = (p, name) => p.getByRole('button', { name, exact: true })
export async function shot(page, name) {
  if (process.env.HD_TEST_SCREENSHOTS) await page.screenshot({ path: '.tmp/' + name + '.png' })
}
export async function last(p, command) {
  return p.evaluate(key => window.calls.filter(([name]) => name === key).at(-1)?.[1], command)
}
