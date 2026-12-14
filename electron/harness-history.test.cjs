const assert = require('node:assert/strict')
const test = require('node:test')
const { createHarnessHistory } = require('./harness-history.cjs')

const detect = async name => ({ file: `${name}.exe`, version: '1.2.3' })

test('preserves Codex titles and archived sessions when Claude history is unavailable', async () => {
  const history = createHarnessHistory({
    detect,
    listCodex: async () => [{
      id: 'thread', name: 'Saved title', preview: 'Old prompt', cwd: 'C:\\project', updatedAt: 100, archived: true
    }],
    readCodex: async (_file, id, cursor) => {
      assert.equal(id, 'thread')
      assert.equal(cursor, 'opaque-cursor')
      return { items: [{ type: 'agentMessage', text: '<b>Saved reply</b>' }], cursor: null }
    },
    loadClaude: async () => { throw new Error('Unavailable') }
  })

  const [codex, claude] = await history.list()
  assert.equal(claude.status, 'error')
  assert.equal(claude.version, '1.2.3')
  assert.deepEqual(codex.sessions, [
    { id: 'thread', title: 'Saved title', workspace: 'C:\\project', updatedAt: 100000, archived: true }
  ])
  assert.deepEqual(await history.read('codex', 'thread', 'opaque-cursor'), {
    messages: [{ role: 'assistant', blocks: [{ text: '<b>Saved reply</b>' }] }], cursor: null
  })
  await assert.rejects(history.read('codex', 'unlisted'), /找不到/)
})

test('reads Claude messages with the saved project and advances the offset without duplicates', async () => {
  const session = { sessionId: 'session', cwd: 'C:\\project', summary: 'History title', lastModified: 100000 }
  const transcript = Array.from({ length: 41 }, (_, index) => ({ type: 'user', message: { content: `Message ${index}` } }))
  const sdk = {
    listSessions: async () => [session],
    getSessionInfo: async (id, { dir }) => id === session.sessionId && dir === session.cwd ? session : undefined,
    getSessionMessages: async (id, options) => {
      assert.equal(id, session.sessionId)
      assert.equal(options.dir, session.cwd)
      return transcript.slice(options.offset, options.offset + options.limit)
    }
  }
  const history = createHarnessHistory({
    detect: async name => name === 'claude' ? detect(name) : { error: '未检测到 CLI。' },
    loadClaude: async () => sdk
  })

  const [codex, claude] = await history.list()
  assert.equal(codex.status, 'unavailable')
  assert.equal(claude.sessions[0].title, 'History title')
  const first = await history.read('claude', 'session')
  assert.equal(first.messages.length, 40)
  assert.equal(first.cursor, 40)
  const second = await history.read('claude', 'session', first.cursor)
  assert.deepEqual(second, { messages: [{ role: 'user', blocks: [{ text: 'Message 40' }] }], cursor: null })
  await assert.rejects(history.read('claude', 'session', 'unexpected'), /页码/)
})
