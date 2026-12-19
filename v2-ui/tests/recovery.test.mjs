import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { launch, setup, button, shot, last } from './fixture.mjs'

let browser
before(async () => { browser = await launch() })
after(async () => browser?.close())

test('TUI 跳转复用运行中的终端，只切换新会话目录', async t => {
  const p = await setup(t, browser)
  await button(p, '样例').click()
  await p.locator('.xterm-rows').getByText(/测试终端/).first().waitFor()
  assert.deepEqual(await last(p, 'pty_open'), { program: 'sample', args: [], cwd: 'C:/tmp/home', cols: 80, rows: 24 })
  await button(p, '设置').click()
  await p.evaluate(() => emit('hd-focus', { id: 'sample', data: { program: 'unsafe', args: ['skipped'] } }))
  await p.locator('.xterm-rows').getByText(/测试终端/).first().waitFor()
  assert.equal(await p.evaluate(() => calls.filter(c => c[0] === 'pty_open').length), 1)
  await button(p, 'C:/tmp/home').click()
  await p.getByLabel('新建插件终端').selectOption('skill-stats')
  await p.getByText('2 个终端运行中').waitFor()
  assert.equal((await last(p, 'pty_open')).cwd, 'C:/tmp/project')
  assert.equal(await last(p, 'pty_close'), undefined)
  await p.keyboard.press('Control+Shift+PageUp')
  await p.locator('.term-path').getByText('C:/tmp/home').waitFor()
  await p.keyboard.press('Control+Shift+KeyW')
  await button(p, '取消').click()
  await shot(p, 'multiple')
  assert.ok(await p.locator('.launch').evaluate(el => el.scrollWidth === el.clientWidth))
})

test('离线、终端重试、目录恢复、安装失败保留旧版', async t => {
  const p = await setup(t, browser)
  await button(p, '插件').click()
  await p.evaluate(() => { fail.hd_catalog = '连接中断' })
  await button(p, '检查更新').click()
  await p.getByText(/目录刷新失败/).waitFor()
  await p.getByRole('article').getByText('Harness Sessions', { exact: true }).waitFor()
  await p.evaluate(() => { delete fail.hd_catalog; fail.hd_install = '校验失败' })
  await button(p, '检查更新').click()
  await button(p, '管理 Git Branch Manager').click()
  await button(p, '更新至 v2.1.0').click()
  await button(p, '确认更新').click()
  await p.locator('dialog').getByText('校验失败').waitFor()
  assert.equal(await p.evaluate(() => state.plugins[0].version), '2.0.0')
  await button(p, '取消').click()
  await button(p, '关闭对话框').click()
  await p.evaluate(() => { fail.pty_open = '本地程序不可用' })
  await button(p, '终端').click()
  await button(p, '新建终端 LazyGit').click()
  await p.getByText(/本地程序不可用/).waitFor()
  await p.evaluate(() => { delete fail.pty_open })
  await button(p, '新建终端 LazyGit').click()
  await p.getByText('1 个终端运行中').waitFor()
})

test('拒绝外域 iframe、错误回包、停用后不再处理请求与跳转', async t => {
  const p = await setup(t, browser)
  await p.frameLocator('iframe').getByLabel('编辑').waitFor()
  const git = p.frame({ url: /git-branch-manager.html$/ })
  await p.evaluate(() => {
    state.plugins[1].gui = 'https://example.invalid/plugin.html'
    fail.hd_call = '调用失败'
  })
  await git.evaluate(() => send({ type: 'hd:call', requestId: 44, method: 'read', args: [] }))
  await git.waitForFunction(() => received.some(m => m.requestId === 44 && m.error === '调用失败'))
  await button(p, '插件').click()
  await p.getByRole('switch', { name: '启用 Git Branch Manager' }).click()
  await p.locator('iframe').waitFor({ state: 'detached' })
  await button(p, '会话').click()
  await p.getByText('插件地址不属于受信的本地资源域。').waitFor()
  assert.equal(await p.locator('iframe').count(), 0)
  await p.evaluate(() => emit('hd-focus', { id: 'git-branch-manager' }))
  await p.getByText(/已停用，可在插件中心启用/).first().waitFor()
  assert.equal(await last(p, 'pty_open'), undefined)
})

test('连接失败后重试，缺少可选信息也能使用插件中心', async t => {
  const p = await setup(t, browser, { initialFailure: true })
  await button(p, '重新连接').waitFor()
  await p.evaluate(() => {
    delete fail.hd_state
    state.plugins = []
    delete state.settings
    delete state.home
  })
  await button(p, '重新连接').click()
  await button(p, '发现插件').click()
  await button(p, '管理 Demo').click()
  await p.getByText('当前版本暂无说明。').waitFor()
})


test('终端输出积压有界，恢复后仍接受字节和退出通知', async () => {
  const { TerminalOutput } = await import('../src/terminalOutput.ts')
  const output = new TerminalOutput()
  const bytes = Array(32768).fill(88)
  for (let i = 0; i < 200; i++) output.receive({ id: 'test', bytes })
  let size = 0
  const notes = []
  const detach = output.attach((frame, next) => {
    if (typeof frame === 'string') notes.push(frame)
    else size += frame.length
    next()
  })
  assert.equal(size, 4 * 1024 * 1024)
  assert.equal(notes.length, 1)
  assert.match(notes[0], /已跳过/)
  output.receive({ id: 'test', bytes: [13], exit: true })
  output.receive({ id: 'test', bytes: [10] })
  assert.equal(size, 4 * 1024 * 1024 + 1)
  assert.equal(output.done, true)
  assert.match(notes[1], /进程已退出/)
  detach()
})

test('模拟剪贴板粘贴中文，终端控制序列不能写入剪贴板', async t => {
  const p = await setup(t, browser)
  await p.evaluate(() => {
    window.copied = []
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => copied.push(text),
      readText: async () => '中文'
    } })
  })
  await button(p, '终端').click()
  await button(p, '新建终端 PowerShell').click()
  await p.locator('.xterm-rows').getByText(/测试终端/).first().waitFor()
  await p.evaluate(() => emit('hd-pty', {
    id: 'tab-1',
    bytes: Array.from(new TextEncoder().encode('\x1b]52;c;ZXhhbXBsZQ==\x07OK'))
  }))
  await p.locator('.xterm-rows').getByText(/OK/).first().waitFor()
  assert.deepEqual(await p.evaluate(() => copied), [])
  await p.keyboard.press('Control+Shift+KeyV')
  await p.waitForFunction(() => calls.some(([name]) => name === 'pty_write'))
  assert.equal(Buffer.from((await last(p, 'pty_write')).bytes).toString(), '中文')
})

test('仅宿主 hd-resume 可继续三种客户端的会话，参数逐项传递，不改变项目', async t => {
  const p = await setup(t, browser)
  await button(p, '会话').click()
  const cwd = 'C:\\tmp\\项目 A'
  const resume = payload => p.evaluate(data => emit('hd-resume', data), payload)
  const valid = { program: 'codex', cwd, args: ['resume', 'session-1'] }
  for (const invalid of [
    null, {}, { ...valid, program: 'powershell.exe' }, { ...valid, cwd: './relative' },
    { ...valid, args: ['--resume', 'session-1'] }, { ...valid, args: ['resume', '--help'] },
    { ...valid, args: ['resume', 'session-1', 'unexpected'] }, { ...valid, args: ['resume', 42] },
    { ...valid, args: 'resume session-1' }, { ...valid, cwd: 'C:/tmp/\n' }
  ]) await resume(invalid)
  await p.getByText(/无法继续会话/).waitFor()
  assert.equal(await last(p, 'pty_open'), undefined)
  await resume(valid)
  await p.getByText('1 个终端运行中').waitFor()
  assert.deepEqual(await last(p, 'pty_open'), { ...valid, cols: 80, rows: 24 })
  await button(p, '设置').click()
  await resume(valid)
  await button(p, 'Codex · 继续会话').waitFor()
  assert.equal(await p.evaluate(() => calls.filter(c => c[0] === 'pty_open').length), 1)
  for (const [i, program] of ['codex', 'claude', 'agy'].entries()) {
    const args = [program === 'codex' ? 'resume' : '--resume', 'session-2']
    await resume({ program, cwd, args })
    await p.getByText((i + 2) + ' 个终端运行中').waitFor()
    assert.deepEqual(await last(p, 'pty_open'), { program, args, cwd, cols: 80, rows: 24 })
  }
  await button(p, 'C:/tmp/home').waitFor()
})

test('插件正在启动、多标签运行、关闭失败时拒绝停用，最后退出后解除', async t => {
  const p = await setup(t, browser)
  await button(p, '终端').click()
  await p.evaluate(() => {
    const core = window.__TAURI__.core
    const invoke = core.invoke
    core.invoke = async (key, args) => {
      if (key === 'pty_open' && !window.proceed) await new Promise(resolve => { window.proceed = resolve })
      return invoke(key, args)
    }
  })
  const toggle = p.getByRole('switch', { name: '启用 Git Branch Manager' })
  const open = () => p.getByLabel('新建插件终端').selectOption('git-branch-manager')
  await open()
  await p.waitForFunction(() => !!window.proceed)
  await button(p, '插件').click()
  assert.ok(await toggle.isDisabled())
  await p.evaluate(() => proceed())
  await p.getByText('1 个终端运行中').waitFor()
  await button(p, '终端').click()
  await open()
  await p.getByText('2 个终端运行中').waitFor()
  await button(p, '插件').click()
  await button(p, '管理 Git Branch Manager').click()
  assert.ok(await button(p, '回退版本').isDisabled())
  assert.ok(await button(p, '更新至 v2.1.0').isDisabled())
  await button(p, '关闭对话框').click()
  await p.evaluate(() => emit('hd-pty', { id: 'tab-1', exit: true }))
  await p.getByText('1 个终端运行中').waitFor()
  assert.ok(await toggle.isDisabled())
  await button(p, '终端').click()
  await p.evaluate(() => { fail.pty_close = '关闭失败' })
  await button(p, '关闭 Git Branch Manager').last().click()
  await button(p, '关闭终端').click()
  await p.getByText('关闭失败').waitFor()
  await button(p, '插件').click()
  assert.ok(await toggle.isDisabled())
  assert.equal(await last(p, 'hd_toggle'), undefined)
  await p.evaluate(() => emit('hd-pty', { id: 'tab-2', exit: true }))
  await toggle.click()
  assert.deepEqual(await last(p, 'hd_toggle'), { id: 'git-branch-manager', enabled: false })
  await button(p, '终端').click()
  assert.equal(await button(p, '重新运行').count(), 0)
})

test('插件变更期间拒绝并发启动，启动失败和主动关闭均释放占用', async t => {
  const p = await setup(t, browser)
  await p.evaluate(() => { fail.pty_open = '启动失败' })
  await button(p, '样例').click()
  await p.getByText(/启动失败/).waitFor()
  await button(p, '插件').click()
  const toggle = p.getByRole('switch', { name: '启用 Example TUI' })
  assert.ok(await toggle.isEnabled())
  await p.evaluate(() => { delete fail.pty_open })
  await button(p, '样例').click()
  await button(p, '关闭 Example TUI').click()
  await button(p, '关闭终端').click()
  await button(p, '插件').click()
  assert.ok(await toggle.isEnabled())
  await p.evaluate(() => {
    const core = window.__TAURI__.core
    const invoke = core.invoke
    core.invoke = async (key, args) => {
      if (key === 'hd_toggle') await new Promise(resolve => { window.proceed = resolve })
      return invoke(key, args)
    }
  })
  await toggle.click()
  await p.waitForFunction(() => !!window.proceed)
  await button(p, '样例').click()
  await p.getByText(/正在变更/).waitFor()
  await p.evaluate(() => proceed())
  await button(p, '样例').waitFor({ state: 'detached' })
  assert.equal(await p.evaluate(() => calls.filter(c => c[0] === 'pty_open').length), 2)
})

test('每解析 16 个 PTY 数据帧归还一次额度，隐藏标签持续消费', async t => {
  const p = await setup(t, browser)
  await button(p, '终端').click()
  await button(p, '新建终端 PowerShell').click()
  await p.locator('.xterm-rows').getByText(/测试终端/).first().waitFor()
  // The mock host already sent two chunks before pty_open returned.
  await p.evaluate(() => {
    for (let i = 0; i < 13; i++) emit('hd-pty', { id: 'tab-1', bytes: [88] })
  })
  await p.locator('.xterm-rows').getByText(/X{13}/).first().waitFor()
  assert.equal(await last(p, 'pty_write'), undefined)
  await button(p, '插件').click()
  for (let n = 1; n <= 5; n++) {
    await p.evaluate(count => {
      for (let i = 0; i < count; i++) emit('hd-pty', { id: 'tab-1', bytes: [89] })
    }, n === 1 ? 1 : 16)
    await p.waitForFunction(expected => calls.filter(([key]) => key === 'pty_write').length === expected, n)
    assert.deepEqual(await last(p, 'pty_write'), { id: 'tab-1', bytes: [] })
  }
  await button(p, '终端').click()
  await p.locator('.xterm-rows').getByText(/YYYY/).first().waitFor()
})

test('Tauri 整段编码路径下的桥与模块均相对 ui/ 加载', async t => {
  for (const separator of ['\\', '/']) {
    const encodedPath = ['C:', '项目 A#%2F', 'ui', 'index.html'].join(separator)
    const p = await setup(t, browser, { encodedPath })
    await p.frameLocator('iframe').getByText('git-branch-manager').waitFor()
    const url = p.frame({ url: /ui\/index.html$/ }).url()
    assert.equal(url, 'https://asset.localhost/C%3A/' + encodeURIComponent('项目 A#%2F') + '/ui/index.html')
    assert.deepEqual(await last(p, 'hd_call'), { id: 'git-branch-manager', method: 'relative', args: ['ok'] })
    if (process.env.HD_TEST_BRIDGE) {
      const child = p.frame({ url })
      await button(p, '选择项目').click()
      await child.waitForFunction(() => projects.some(value => value.project === 'C:/tmp/project'))
      await p.evaluate(() => emit('hd-focus', {
        id: 'git-branch-manager', data: { provider: 'claude', id: 'session-abc', project: 'C:/tmp/resume' }
      }))
      await child.waitForFunction(() => projects.some(value =>
        value.project === 'C:/tmp/resume' && value.id === 'session-abc' && value.agent === 'claude'))
    }
  }
})

test('同一预览渠道按语义版本更新，旧版和已锁定项不触发更新', async t => {
  const p = await setup(t, browser)
  await button(p, '设置').click()
  await p.evaluate(() => {
    const core = window.__TAURI__.core
    const invoke = core.invoke
    state.plugins[0].version = '2.0.0-beta.2'
    state.plugins[1].version = '2.0.0-beta.11'
    state.plugins[2].locked = true
    core.invoke = (key, args) => key === 'hd_catalog'
      ? Promise.resolve(state.plugins.slice(0, 3).map(({ id, name }, i) => ({
        id, name, version: i === 2 ? '3.0.0-beta.1' : '2.0.0-beta.10'
      }))) : invoke(key, args)
  })
  await button(p, '插件').click()
  await p.getByRole('switch', { name: '启用 Example TUI' }).click()
  await button(p, '检查更新').click()
  await p.getByText('v2.0.0-beta.10', { exact: true }).waitFor()
  await button(p, '1 个插件可更新').waitFor()
  await button(p, '管理 Git Branch Manager').click()
  await button(p, '更新至 v2.0.0-beta.10').waitFor()
})
