const { createInterface } = require('node:readline')
const { spawnHarness } = require('./harness-cli.cjs')

const listPageSize = 100
const sourceKinds = ['cli', 'vscode', 'exec', 'appServer', 'unknown']

async function withAppServer(file, operation) {
  const child = spawnHarness(file, 'app-server', ['pipe', 'pipe', 'ignore'])
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let id = 0
  let stopped
  const pending = new Map()

  function stop(error) {
    stopped ||= error
    for (const receive of pending.values()) receive(error)
  }
  child.once('error', () => stop(new Error('无法启动 Codex App Server。')))
  child.once('exit', () => stop(new Error('Codex App Server 已退出。')))
  child.stdin.on('error', () => stop(new Error('与 Codex App Server 的连接已关闭。')))
  lines.on('close', () => stop(new Error('Codex App Server 的输出已关闭。')))
  lines.on('line', line => {
    let message
    try { message = JSON.parse(line) } catch { return }
    if (message?.error) {
      const error = new Error('Codex App Server 无法读取此历史记录。')
      error.itemsListUnsupported = message.error.code === -32601 ||
        (message.error.code === -32600 && message.error.message?.includes('unknown variant `thread/items/list`'))
      pending.get(message.id)?.(error)
    } else if (message && Object.hasOwn(message, 'result')) {
      pending.get(message.id)?.(null, message.result)
    }
  })

  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`)
  function call(method, params) {
    if (stopped) return Promise.reject(stopped)
    const requestId = ++id
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => stop(new Error('Codex App Server 读取超时。')), 30000)
      pending.set(requestId, (error, result) => {
        clearTimeout(timeout)
        pending.delete(requestId)
        if (error) reject(error)
        else resolve(result)
      })
      send({ id: requestId, method, params })
    })
  }

  try {
    await call('initialize', { clientInfo: { name: 'harness_desk', title: 'Harness Desk', version: '1' } })
    send({ method: 'initialized' })
    return await operation(call)
  } finally {
    child.stdin.end()
    lines.close()
    // Give both the native executable and installations with a shell shim time to exit on EOF.
    const timeout = setTimeout(() => child.kill(), 1000)
    timeout.unref()
    child.once('close', () => clearTimeout(timeout))
  }
}

function listCodexThreads(file) {
  return withAppServer(file, async call => {
    const threads = new Map()
    for (const archived of [false, true]) {
      const seenCursors = new Set()
      let cursor
      do {
        const page = await call('thread/list', {
          cursor, archived, limit: listPageSize, sortKey: 'updated_at', modelProviders: [], sourceKinds
        })
        for (const thread of page.data) threads.set(thread.id, { ...thread, archived })
        cursor = page.nextCursor
        if (cursor && seenCursors.has(cursor)) throw new Error('Codex 返回了重复的列表游标。')
        seenCursors.add(cursor)
      } while (cursor)
    }
    return [...threads.values()]
  })
}

function readCodexItems(file, threadId, cursor, limit) {
  return withAppServer(file, async call => {
    if (typeof cursor !== 'number') {
      try {
        const page = await call('thread/items/list', { threadId, cursor, limit })
        return { items: page.data.map(row => row.item), cursor: page.nextCursor }
      } catch (error) {
        if (cursor || !error.itemsListUnsupported) throw error
      }
    }
    // Older App Servers expose history as part of thread/read.
    const { thread } = await call('thread/read', { threadId, includeTurns: true })
    const items = thread.turns.flatMap(turn => turn.items)
    const offset = cursor ?? 0
    const end = offset + limit
    return { items: items.slice(offset, end), cursor: end < items.length ? end : null }
  })
}

module.exports = { listCodexThreads, readCodexItems }
