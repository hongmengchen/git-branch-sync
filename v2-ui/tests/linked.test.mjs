import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { launch, setup, button, shot } from './fixture.mjs'

let browser
before(async () => { browser = await launch() })
after(async () => browser?.close())

const ready = {
  phase: 'ready', reviewId: 'sample-1', text: '审查清理范围', busy: false,
  rows: [
    { key: 'a', title: '调整项目配置', provider: 'codex' },
    { key: 'b', title: '筛选记录', provider: 'claude', archived: true }
  ],
  selected: ['a'], name: 'feature/example', main: 'C:/tmp/main',
  local: { worktree: 'C:/tmp/worktree' }, remotes: ['origin', 'mirror'], steps: []
}
const task = (p, patch) => p.evaluate(value => {
  window.linked = value
  emit('hd-plugin', { id: 'harness-desk', event: 'linked', value })
}, { ...ready, ...patch })
const calls = p => p.evaluate(() => window.calls.filter(([name]) => name === 'hd_linked').map(([,args]) => args))
async function create(t) {
  const p = await setup(t, browser)
  await p.frameLocator('iframe').getByLabel('编辑').waitFor()
  await p.waitForFunction(() => window.calls.some(([key]) => key === 'hd_linked'))
  return p
}

test('整组选择、远端自愿勾选、明确永久删除、执行后回读结果', async t => {
  const p = await create(t)
  const field = p.frameLocator('iframe').getByLabel('编辑')
  await field.fill('原页面保活')
  await task(p)
  const remote = p.getByLabel('删除远端 origin/feature/example')
  const review = button(p, '复核清理范围')
  assert.ok(await remote.isDisabled())
  assert.ok(await review.isDisabled())
  await button(p, '整组选择').click()
  assert.equal(await remote.isChecked(), false)
  await remote.check()
  await p.getByLabel('永久删除', { exact: true }).check()
  await review.click()
  await shot(p, 'linked')
  assert.deepEqual(await calls(p), [{ action: 'state', data: null }])
  await button(p, '确认清理并永久删除').click()
  await p.getByText('模拟清理完成').waitFor()
  assert.deepEqual((await calls(p)).slice(1), [
    { action: 'execute', data: { reviewId: 'sample-1', ids: ['a', 'b'], remotes: ['origin'], permanent: true } },
    { action: 'state', data: null }
  ])
  await button(p, '返回工具').click()
  assert.equal(await field.inputValue(), '原页面保活')
})

test('插件不可直接执行，保护、阻断与新审查均不沿用旧确认', async t => {
  const p = await create(t)
  const git = p.frame({ url: /git-branch-manager.html$/ })
  await git.evaluate(() => send({ type: 'hd:route', requestId: 22, kind: 'linked.execute', data: {} }))
  await git.waitForFunction(() => received.some(m => m.requestId === 22 && m.error))
  assert.equal(await p.evaluate(() => calls.some(([name]) => name === 'hd_route')), false)
  await task(p, { phase: 'protected', text: '工作树有变更' })
  await p.getByText('工作树有变更').waitFor()
  assert.equal(await button(p, '复核清理范围').count(), 0)
  await task(p, { block: '会话仍在运行' })
  await p.getByText('会话仍在运行').waitFor()
  assert.ok(await button(p, '复核清理范围').isDisabled())
  await task(p, { reviewId: 'sample-2', selected: ['a', 'b'] })
  await button(p, '复核清理范围').click()
  await button(p, '确认清理').waitFor()
  await task(p, { reviewId: 'sample-3' })
  await button(p, '复核清理范围').waitFor()
  assert.ok(await button(p, '复核清理范围').isDisabled())
  assert.deepEqual(await calls(p), [{ action: 'state', data: null }])
})

test('扫描可转后台，失败后保护同一审查不被重复执行', async t => {
  const p = await create(t)
  await task(p, { phase: 'scan', busy: true, reviewId: null, text: '扫描中' })
  await button(p, '转入后台').click()
  await task(p, { rows: [], selected: [], local: null })
  await button(p, '关联清理 · 待核对').click()
  const review = button(p, '复核清理范围')
  assert.ok(await review.isDisabled())
  await p.getByLabel('删除远端 mirror/feature/example').check()
  await review.click()
  await p.evaluate(() => { fail.hd_linked = '审查已失效' })
  await button(p, '确认清理').click()
  await p.getByText('审查已失效').waitFor()
  assert.equal(await button(p, '确认清理').count(), 0)
  await p.getByText(/该审查已提交/).waitFor()
  assert.equal(await review.count(), 0)
  assert.deepEqual((await calls(p)).slice(-2), [
    { action: 'execute', data: { reviewId: 'sample-1', ids: [], remotes: ['mirror'], permanent: false } },
    { action: 'state', data: null }
  ])
})
