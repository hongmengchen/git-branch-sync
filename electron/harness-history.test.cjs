const assert = require('node:assert/strict')
const test = require('node:test')
const { createHarnessHistory } = require('./harness-history.cjs')
const { createProjectIndex } = require('./harness-projects.cjs')

const detect = async name => ({ file: `${name}.exe`, version: '1.2.3' })

test('preserves Codex titles and archived sessions when Claude history is unavailable', async () => {
  const history = createHarnessHistory({
    detect,
    desktopProjects: async () => ({}),
    listCodex: async () => ({
      projects: [], threads: [{
        id: 'thread', name: 'Saved title', preview: 'Old prompt', cwd: 'C:\\project', updatedAt: 100, archived: true
      }]
    }),
    readCodex: async (_file, id, cursor) => {
      assert.equal(id, 'thread')
      assert.equal(cursor, 'opaque-cursor')
      return { items: [{ type: 'agentMessage', text: '<b>Saved reply</b>' }], cursor: null }
    },
    loadClaude: async () => { throw new Error('Unavailable') }
  })

  const { providers: [codex, claude] } = await history.list()
  assert.equal(claude.status, 'error')
  assert.equal(claude.version, '1.2.3')
  assert.deepEqual(codex.sessions, [
    { id: 'thread', title: 'Saved title', workspace: 'C:\\project', updatedAt: 100000, archived: true, nativeProject: null, projectId: null }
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
    desktopProjects: async () => ({}),
    loadClaude: async () => sdk
  })

  const { providers: [codex, claude] } = await history.list()
  assert.equal(codex.status, 'unavailable')
  assert.equal(claude.sessions[0].title, 'History title')
  const first = await history.read('claude', 'session')
  assert.equal(first.messages.length, 40)
  assert.equal(first.cursor, 40)
  const second = await history.read('claude', 'session', first.cursor)
  assert.deepEqual(second, { messages: [{ role: 'user', blocks: [{ text: 'Message 40' }] }], cursor: null })
  await assert.rejects(history.read('claude', 'session', 'unexpected'), /页码/)
})

test('prefers Codex project IDs and legacy assignments to workdir matching', () => {
  const index = createProjectIndex([
    { id: 'native', name: 'hmck', roots: [{ path: 'C:\\work' }] },
    { id: 'infra', name: '基础设施', roots: [{ path: 'C:\\work\\infra' }] }
  ], {
    projects: { legacy: { name: 'hmck', rootPaths: ['C:\\work'] } },
    mapping: { legacy: 'native' },
    assignments: { saved: { projectId: 'legacy' } },
    projectless: ['loose']
  })
  assert.deepEqual(index.projects.map(project => project.name), ['hmck', '基础设施'])
  assert.equal(index.projectFor('codex', { id: 'saved', workspace: 'D:\\isolated-checkout' }), 'codex:native')
  assert.equal(index.projectFor('codex', { id: 'loose', workspace: 'C:\\work' }), 'unassigned')
  assert.equal(index.projectFor('codex', { id: 'loose', workspace: '', nativeProject: 'native' }), 'codex:native')
  assert.equal(index.projectFor('claude', { workspace: 'c:/work/INFRA/subdir' }), 'codex:infra')
  assert.equal(index.projectFor('claude', { workspace: 'C:\\work-other' }), null)
})

test('the final-message view keeps the human prompt and confirmed replies only', async () => {
  const transcript = [
    { type: 'user', message: { content: '<system-reminder>Internal notice</system-reminder>\nPrompt' } },
    { type: 'user', message: { content: 'This session is being continued from a previous conversation that ran out of context. Tool summary follows.' } },
    { type: 'user', message: { content: '<task-notification>Background process done</task-notification>' } },
    { type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Progress' }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'Output' }] } },
    { type: 'assistant', parent_agent_id: 'agent', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Subagent result' }] } },
    { type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'Thinking' }, { type: 'text', text: 'Done' }] } }
  ]
  const history = createHarnessHistory({
    detect,
    desktopProjects: async () => ({}),
    listCodex: async () => ({ projects: [], threads: [{ id: 'thread' }] }),
    readTurns: async () => ({ cursor: null, turns: [
      { status: 'completed', items: [
        { type: 'userMessage', content: [{ type: 'text', text: '<environment_context>workdir</environment_context>' }, { type: 'text', text: 'Prompt' }] },
        { type: 'agentMessage', phase: 'commentary', text: 'Progress' },
        { type: 'commandExecution', command: 'git status' },
        { type: 'agentMessage', phase: 'partial_answer', text: 'Partial' },
        { type: 'agentMessage', phase: 'final_answer', text: 'Done' }
      ] },
      { status: 'completed', items: [{ type: 'agentMessage', phase: null, text: 'Legacy' }] },
      { status: 'inProgress', items: [{ type: 'agentMessage', phase: null, text: 'Still working' }] }
    ] }),
    loadClaude: async () => ({
      listSessions: async () => [{ sessionId: 'session' }], getSessionInfo: async () => ({}), getSessionMessages: async () => transcript
    })
  })
  await history.list()
  const texts = data => data.messages.flatMap(message => message.blocks.map(block => block.text))
  assert.deepEqual(texts(await history.read('codex', 'thread', null, true)), ['Prompt', 'Done', 'Legacy'])
  assert.deepEqual(texts(await history.read('claude', 'session', null, true)), ['Prompt', 'Done'])
})

test('reports linked Git worktrees and distinguishes live processes from historical turns', async () => {
  const gotDir = 'C:\\worktrees\\feature'
  const history = createHarnessHistory({
    detect,
    desktopProjects: async () => ({}),
    listCodex: async () => ({ projects: [], threads: [{ id: 'thread', cwd: gotDir }] }),
    codexState: async () => ({ status: { type: 'notLoaded' }, turn: 'interrupted' }),
    loadClaude: async () => ({ listSessions: async () => [{ sessionId: 'session', cwd: 'C:\\origin' }], getSessionInfo: async () => ({ fileSize: 30, lastModified: 101 }) }),
    claudeAgents: async () => [{ sessionId: 'session', status: 'busy', kind: 'background', pid: 42, cwd: gotDir }],
    git: async (directory, args) => {
      assert.equal(directory, gotDir)
      return args[0] === 'rev-parse' ? `${gotDir}\nC:\\origin\\.git\\worktrees\\feature\nC:\\origin\\.git` : 'feature'
    }
  })
  await history.list()
  const codex = await history.inspect('codex', 'thread')
  const claude = await history.inspect('claude', 'session')
  assert.equal(codex.live, 'unknown')
  assert.equal(codex.turn, 'interrupted')
  assert.equal(claude.live, 'working')
  assert.equal(claude.process.alive, true)
  assert.equal(claude.revision, '30:101')
  assert.deepEqual(claude.worktree, { linked: true, root: gotDir, branch: 'feature' })
})
