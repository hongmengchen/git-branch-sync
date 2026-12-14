const { findHarness } = require('./harness-cli.cjs')
const { listCodexThreads, readCodexItems } = require('./codex-history.cjs')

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

function createHarnessHistory({ detect = findHarness, listCodex = listCodexThreads, readCodex = readCodexItems,
  loadClaude = () => import('@anthropic-ai/claude-agent-sdk') } = {}) {
  const catalogs = new Map()
  let refresh

  function list() {
    if (refresh) return refresh
    refresh = Promise.all(Object.entries(names).map(async ([id, name]) => {
      const cli = await detect(id)
      if (!cli.version) return { id, name, status: 'unavailable', message: cli.error, sessions: [] }
      try {
        const sessions = id === 'codex'
          ? (await listCodex(cli.file)).map(codexSession)
          : (await (await loadClaude()).listSessions()).map(claudeSession)
        sessions.sort((a, b) => b.updatedAt - a.updatedAt)
        catalogs.set(id, { cli, sessions: new Map(sessions.map(session => [session.id, session])) })
        return { id, name, status: 'ready', version: cli.version, sessions }
      } catch {
        return { id, name, status: 'error', version: cli.version, message: '无法读取会话。请刷新重试。', sessions: [] }
      }
    })).finally(() => { refresh = null })
    return refresh
  }

  async function read(provider, id, cursor = null) {
    const catalog = catalogs.get(provider)
    const session = catalog?.sessions.get(id)
    if (!session) throw new Error('找不到该会话。请刷新列表。')
    const numeric = Number.isSafeInteger(cursor) && cursor >= 0
    if (cursor !== null && !numeric && !(provider === 'codex' && typeof cursor === 'string' && cursor.length <= 4096)) {
      throw new Error('无法识别会话页码。')
    }
    if (provider === 'codex') {
      const page = await readCodex(catalog.cli.file, id, cursor, pageSize)
      return { messages: page.items.filter(Boolean).map(codexMessage), cursor: page.cursor ?? null }
    }

    const sdk = await loadClaude()
    const dir = session.workspace || undefined
    if (cursor === null && !await sdk.getSessionInfo(id, { dir })) throw new Error('Claude Code 会话已不存在。请刷新列表。')
    const offset = cursor ?? 0
    const page = await sdk.getSessionMessages(id, { dir, offset, limit: pageSize + 1, includeSystemMessages: true })
    return {
      messages: page.slice(0, pageSize).map(claudeMessage),
      cursor: page.length > pageSize ? offset + pageSize : null
    }
  }

  return { list, read }
}

module.exports = { createHarnessHistory }
