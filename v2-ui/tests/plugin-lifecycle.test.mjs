import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { launch, setup, button } from './fixture.mjs'

let browser
before(async () => { browser = await launch() })
after(async () => browser?.close())

const gitFrame = 'iframe[title="Git Branch Manager"]'
const gitRow = p => p.locator('.plugin-item').filter({ hasText: 'Git Branch Manager' })

test('更新只卸载旧页面，重开按需加载新版本，其他插件保持编辑状态', async t => {
  const p = await setup(t, browser)
  await p.frameLocator(gitFrame).getByLabel('编辑').waitFor()
  await button(p, '会话').click()
  const field = p.frameLocator('iframe[title="Harness Sessions"]').getByLabel('编辑')
  await field.fill('未提交的筛选')
  await button(p, '1 个插件可更新').click()
  await button(p, '管理 Git Branch Manager').press('Enter')
  await button(p, '更新至 v2.1.0').click()
  await p.getByRole('dialog').getByText(/更新后将关闭旧版页面/).waitFor()
  await button(p, '确认更新').click()
  await p.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await button(p, '1 个插件可更新').count(), 0)
  assert.equal(await p.locator(gitFrame).count(), 0)
  await p.getByText('暂无可用更新').waitFor()
  await p.getByRole('button', { name: /^已安装/ }).click()
  await gitRow(p).getByText('v2.1.0', { exact: true }).waitFor()
  await button(p, '会话').click()
  assert.equal(await field.inputValue(), '未提交的筛选')
  await button(p, '分支').click()
  await p.frameLocator(gitFrame).getByLabel('编辑').waitFor()
  await p.waitForFunction(() => calls.filter(([cmd, args]) =>
    cmd === 'hd_call' && args.id === 'git-branch-manager' && args.method === 'init').length === 2)
})

test('锁定后状态栏与可更新列表一致，仍可在已安装管理版本', async t => {
  const p = await setup(t, browser)
  await button(p, '1 个插件可更新').click()
  await button(p, '管理 Git Branch Manager').click()
  await p.getByRole('switch', { name: '锁定当前版本' }).click()
  await button(p, '关闭对话框').click()
  assert.equal(await button(p, '1 个插件可更新').count(), 0)
  assert.equal(await gitRow(p).count(), 0)
  await p.getByRole('button', { name: /^已安装/ }).click()
  await gitRow(p).getByText('已锁定').waitFor()
})

test('桌面窗口隐藏和恢复只切换当前插件可见性，保留页面与输入', async t => {
  const p = await setup(t, browser)
  const field = p.frameLocator(gitFrame).getByLabel('编辑')
  await field.fill('示例')
  const git = p.frame({ url: /git-branch-manager.html$/ })
  const visibility = hidden => p.evaluate(value => {
    Object.defineProperty(document, 'hidden', { value, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await git.waitForFunction(() => received.some(m => m.event === 'visibility' && m.value))
  await visibility(true)
  await git.waitForFunction(() => received.some(m => m.event === 'visibility' && !m.value))
  await visibility(false)
  await git.waitForFunction(() => received.filter(m => m.event === 'visibility' && m.value).length === 2)
  assert.equal(await field.inputValue(), '示例')
  await button(p, '设置').click()
  await git.waitForFunction(() => received.filter(m => m.event === 'visibility').length === 4)
  await visibility(true)
  await visibility(false)
  await button(p, '分支').click()
  await git.waitForFunction(() => received.filter(m => m.event === 'visibility').at(-1).value)
  assert.deepEqual(await git.evaluate(() => received.filter(m => m.event === 'visibility').map(m => m.value)),
    [true, false, true, false, true])
})
