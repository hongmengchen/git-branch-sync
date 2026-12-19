import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, setup, button } from './fixture.mjs'

test('xterm 消费后逐终端回执，早发、后台与跨批中文不丢失', async t => {
  const browser = await launch()
  t.after(() => browser.close())
  // fixture cleanup must run before the browser is closed.
  await t.test('超过 4 MiB 仍有序交付，空回执与真实输入分开', async t => {
    const p = await setup(t, browser)
    await button(p, '终端').click()
    await p.evaluate(() => {
      const api = window.__TAURI__.core
      const invoke = api.invoke
      window.stream = { sent: 0, consumed: 0, peak: 0 }
      const text = new TextEncoder().encode('完整输出')
      const payload = Array(32768).fill(0)
      const id = 'tab-1'
      function pump() {
        while (stream.sent < 160 && stream.sent - stream.consumed < 32) {
          const i = ++stream.sent
          stream.peak = Math.max(stream.peak, i - stream.consumed)
          // The mock pty_open already sent two fragments of its greeting.
          const bytes = i === 159 ? [...text.slice(0, 2)] : i === 160 ? [...text.slice(2)] : payload
          emit('hd-pty', { id, bytes })
        }
      }
      api.invoke = async (name, args) => {
        const reply = await invoke(name, args)
        if (name === 'pty_open' && reply === id) {
          stream.sent = 2
          pump()
        }
        if (name === 'pty_write' && args.id === id && !args.bytes.length) {
          stream.consumed += 16
          if (stream.sent < 160) setTimeout(pump, 1)
        }
        return reply
      }
    })
    await button(p, '新建终端 PowerShell').click()
    await button(p, '设置').click()
    await p.waitForFunction(() => stream.consumed === 160, null, { timeout: 15000 })
    await button(p, '终端').click()
    await p.locator('.xterm-rows').getByText(/完整输出/).first().waitFor()
    assert.equal(await p.getByText(/已跳过部分内容/).count(), 0)
    assert.deepEqual(await p.evaluate(() => window.stream), { sent: 160, consumed: 160, peak: 32 })
    assert.equal(await p.evaluate(() => calls.filter(([key, args]) =>
      key === 'pty_write' && (args.id !== 'tab-1' || args.bytes.length > 0)).length), 0)
  })
})
