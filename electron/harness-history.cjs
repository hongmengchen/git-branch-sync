const { findHarness, listClaudeAgents } = require('./harness-cli.cjs')
const { listCodexHistory, readCodexItems, readCodexTurns, readCodexState } = require('./codex-history.cjs')
const { createProjectIndex, readDesktopProjects, directoryKey } = require('./harness-projects.cjs')

const pageSize = 40
const names = { codex: 'Codex', claude: 'Claude Code' }

function title(name, preview) {
  if (name?.trim()) return name.trim()
  const text = preview?.replace(/\s+/g, ' ').trim() || ''
  return text.length > 160 ? `${text.slice(0, 159)}…` : text || '未命名会话'
}

function codexSession(thread) {
  return {
    id: thread.id,
    title: title(thread.name, thread.preview),
    workspace: thread.cwd || '',
    nativeProject: thread.projectId || null,
    updatedAt: thread.updatedAt * 1000,
    archived: thread.archived
  }
}

function claudeSession(session) {
  return {
    id: session.sessionId,
    title: title(session.customTitle || session.summary, session.firstPrompt),
    workspace: session.cwd || '',
    updatedAt: session.lastModified
  }
}

function details(value) {
  return JSON.stringify(value, function (key, current) {
    // Attached media can contain large base64 payloads. Display their presence without loading them.
    if (key === 'data' && ['base64', 'image', 'audio'].includes(this.type)) return '[附件数据]'
    return current
  }, 2)
}

function contentBlocks(content) {
  if (typeof content === 'string') return [{ text: content }]
  if (!Array.isArray(content)) return []
  return content.flatMap(block => {
    if (!block || typeof block !== 'object') return []
    switch (block.type) {
      case 'text': return [{ text: block.text }]
      case 'image':
      case 'localImage':
      case 'document':
      case 'audio': return [{ text: '［附件］' }]
      case 'skill':
      case 'mention': return [{ text: block.name }]
      case 'thinking': return [{ label: '思考摘要', text: block.thinking }]
      case 'redacted_thinking': return []
      case 'tool_use': return [{ label: block.name || '工具调用', text: details(block.input) }]
      case 'tool_result': return [{ label: block.is_error ? '工具错误' : '工具结果', text: typeof block.content === 'string' ? block.content : details(block.content) }]
      default: return [{ label: block.type || '记录', text: details(block) }]
    }
  })
}

function codexMessage(item) {
  switch (item.type) {
    case 'userMessage': return { role: 'user', blocks: contentBlocks(item.content) }
    case 'agentMessage': return { role: 'assistant', blocks: [{ text: item.text }] }
    case 'plan': return { role: 'activity', blocks: [{ label: '计划', text: item.text }] }
    case 'reasoning': return { role: 'activity', blocks: [{ label: '推理摘要', text: item.summary?.join('\n\n') }] }
    case 'commandExecution': return { role: 'activity', blocks: [{ label: '命令', text: [item.command, item.aggregatedOutput].filter(Boolean).join('\n\n') }] }
    default: {
      const { id, type, ...fields } = item
      return { role: 'activity', blocks: [{ label: item.tool || type, text: details(fields) }] }
    }
  }
}

function claudeMessage(entry) {
  const message = entry.message
  if (entry.type === 'system') return { role: 'activity', blocks: [{ label: '系统记录', text: details(message) }] }
  return { role: entry.type, blocks: contentBlocks(message?.content ?? message) }
}

function userBlocks(content) {
  const generatedTags = /^[\t ]*<(system-reminder|environment_context|task-notification|local-command-(?:caveat|stdout|stderr))\b[^>]*>[\s\S]*?<\/\1>[\t ]*(?=\r?$)/gim
  const isContinuation = /^\s*This session is being continued from a previous conversation that ran out of context\./i
  return contentBlocks(content).filter(block => !block.label && !!block.text && !isContinuation.test(block.text))
    .map(block => ({ text: block.text.replace(generatedTags, '').trim() }))
    .filter(block => block.text)
}

function finalCodexMessages(turn) {
  const items = turn.items.filter(Boolean)
  const hasFinal = items.some(item => item.type === 'agentMessage' && item.phase === 'final_answer')
  // Older Codex transcripts can lack a phase. Require a completed turn ending with an answer.
  const last = items.at(-1)
  const fallback = !hasFinal && turn.status === 'completed' && last?.type === 'agentMessage' && !last.phase ? last : null
  return items.flatMap(item => {
    if (item.type === 'userMessage') {
      const blocks = userBlocks(item.content)
      return blocks.length ? [{ role: 'user', blocks }] : []
    }
    return item.type === 'agentMessage' && (item.phase === 'final_answer' || item === fallback) ? [codexMessage(item)] : []
  })
}

function finalClaudeMessage(entry) {
  if (entry.parent_tool_use_id || entry.parent_agent_id) return null
  const message = entry.message
  if (entry.type !== 'user' && !(entry.type === 'assistant' && ['end_turn', 'stop_sequence', 'max_tokens', 'refusal'].includes(message?.stop_reason))) return null
  const content = message?.content ?? message
  const blocks = entry.type === 'user' ? userBlocks(content) : contentBlocks(content).filter(block => !block.label && !!block.text)
  return blocks.length ? { role: entry.type, blocks } : null
}

function claudeActivity(entry) {
  if (!entry) return { live: 'unknown', process: null }
  const { kind, pid, state, status, waitingFor } = entry
  const live = ({ busy: 'working', waiting: 'waiting', idle: 'idle' })[status] ||
    ({ blocked: 'waiting', done: 'done', failed: 'failed', stopped: 'stopped', working: 'working' })[state] || 'unknown'
  return { live, process: { kind, alive: Number.isSafeInteger(pid) && pid > 0, waitingFor, state } }
}

async function readWorktree(git, directory) {
  if (!git || !directory) return null
  try {
    const output = await git(directory, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir'])
    const [root, gitDir, commonDir] = output.split(/\r?\n/)
    if (!root || !gitDir || !commonDir) return null
    const branch = await git(directory, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')
    return { root, branch, linked: directoryKey(gitDir) !== directoryKey(commonDir) }
  } catch {
    return null
  }
}

function createHarnessHistory({ detect = findHarness, listCodex = listCodexHistory, readCodex = readCodexItems,
  readTurns = readCodexTurns, codexState = readCodexState, claudeAgents = listClaudeAgents,
  desktopProjects = readDesktopProjects, git, loadClaude = () => import('@anthropic-ai/claude-agent-sdk') } = {}) {
  const catalogs = new Map()
  const worktrees = new Map()
  let refresh

  function list() {
    if (refresh) return refresh
    const loads = Object.entries(names).map(async ([id, name]) => {
      const cli = await detect(id)
      if (!cli.version) return { id, name, status: 'unavailable', message: cli.error, sessions: [] }
      try {
        const codex = id === 'codex' ? await listCodex(cli.file) : null
        const sessions = id === 'codex'
          ? codex.threads.map(codexSession)
          : (await (await loadClaude()).listSessions()).map(claudeSession)
        sessions.sort((a, b) => b.updatedAt - a.updatedAt)
        catalogs.set(id, { cli, sessions: new Map(sessions.map(session => [session.id, session])) })
        return { id, name, status: 'ready', version: cli.version, sessions, projects: codex?.projects }
      } catch {
        return { id, name, status: 'error', version: cli.version, message: '无法读取会话。请刷新重试。', sessions: [] }
      }
    })
    const desktop = desktopProjects()
    refresh = Promise.all(loads).then(async providers => {
      const index = createProjectIndex(providers.find(provider => provider.id === 'codex')?.projects, await desktop)
      return {
        projects: index.projects,
        providers: providers.map(({ projects, sessions, ...provider }) => ({
          ...provider,
          sessions: sessions.map(session => ({ ...session, projectId: index.projectFor(provider.id, session) }))
        }))
      }
    }).finally(() => { refresh = null })
    return refresh
  }

  function lookup(provider, id) {
    const catalog = catalogs.get(provider)
    const session = catalog?.sessions.get(id)
    if (!session) throw new Error('找不到该会话。请刷新列表。')
    return { catalog, session }
  }

  async function read(provider, id, cursor = null, finalOnly = false) {
    const { catalog, session } = lookup(provider, id)
    const numeric = Number.isSafeInteger(cursor) && cursor >= 0
    if (cursor !== null && !numeric && !(provider === 'codex' && typeof cursor === 'string' && cursor.length <= 4096)) {
      throw new Error('无法识别会话页码。')
    }
    if (provider === 'codex') {
      if (finalOnly) {
        const page = await readTurns(catalog.cli.file, id, cursor, 10)
        return { messages: page.turns.flatMap(finalCodexMessages), cursor: page.cursor ?? null }
      }
      const page = await readCodex(catalog.cli.file, id, cursor, pageSize)
      return { messages: page.items.filter(Boolean).map(codexMessage), cursor: page.cursor ?? null }
    }

    const sdk = await loadClaude()
    const dir = session.workspace || undefined
    if (cursor === null && !await sdk.getSessionInfo(id, { dir })) throw new Error('Claude Code 会话已不存在。请刷新列表。')
    let offset = cursor ?? 0
    if (finalOnly) {
      const batch = 160
      const messages = []
      // Raw offsets count tool records too. Cross empty batches without skipping visible messages.
      for (let i = 0; i < 6; i++) {
        const page = await sdk.getSessionMessages(id, { dir, offset, limit: batch + 1, includeSystemMessages: true })
        messages.push(...page.slice(0, batch).map(finalClaudeMessage).filter(Boolean))
        if (page.length <= batch) return { messages, cursor: null }
        offset += batch
        if (messages.length >= 20) break
      }
      return { messages, cursor: offset }
    }
    const page = await sdk.getSessionMessages(id, { dir, offset, limit: pageSize + 1, includeSystemMessages: true })
    return {
      messages: page.slice(0, pageSize).map(claudeMessage),
      cursor: page.length > pageSize ? offset + pageSize : null
    }
  }

  async function inspect(provider, id) {
    const { catalog, session } = lookup(provider, id)
    let directory = session.workspace
    let activity = { live: 'unknown', process: null }
    let revision = null
    let turn = null
    if (provider === 'codex') {
      const observed = await codexState(catalog.cli.file, id).catch(() => null)
      if (observed) {
        directory = observed.cwd || directory
        const status = observed.status?.type
        const waiting = observed.status?.activeFlags?.some(flag => flag === 'waitingOnApproval' || flag === 'waitingOnUserInput')
        activity = { live: status === 'active' ? (waiting ? 'waiting' : 'working') : status === 'idle' ? 'idle' : status === 'systemError' ? 'failed' : 'unknown', process: null }
        turn = observed.turn
        revision = observed.revision
      }
    } else {
      const [agents, info] = await Promise.all([
        claudeAgents(catalog.cli.file).catch(() => []),
        loadClaude().then(sdk => sdk.getSessionInfo(id, { dir: session.workspace || undefined })).catch(() => null)
      ])
      const agent = agents.find(entry => entry.sessionId === id)
      directory = agent?.cwd || directory
      activity = claudeActivity(agent)
      turn = ({ done: 'completed', failed: 'failed', stopped: 'stopped' })[agent?.state] || null
      if (info) revision = `${info.fileSize ?? ''}:${info.lastModified}`
    }
    if (!directory) return { ...activity, turn, revision, worktree: null }
    let cached = worktrees.get(directory)
    if (!cached || cached.expires < Date.now()) {
      cached = { expires: Date.now() + 30000, value: readWorktree(git, directory) }
      if (worktrees.size >= 200) worktrees.delete(worktrees.keys().next().value)
      worktrees.set(directory, cached)
    }
    return { ...activity, turn, revision, worktree: await cached.value }
  }

  return { list, read, inspect }
}

module.exports = { createHarnessHistory }
