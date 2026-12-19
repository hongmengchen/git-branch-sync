import type { Launch } from './host'

const clients = new Map([
  ['codex', { name: 'Codex', action: 'resume' }],
  ['claude', { name: 'Claude Code', action: '--resume' }],
  ['agy', { name: 'Antigravity', action: '--resume' }]
])

// Only the host event can request a native resume. No free-form prompt,
// additional switches or executable paths. Rust verifies the session and cwd.
export function resumeRequest(payload: unknown): (Launch & { name: string }) | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return
  const { program, args, cwd } = payload as Record<string, unknown>
  if (typeof program !== 'string' || typeof cwd !== 'string' || !Array.isArray(args)) return
  const client = clients.get(program)
  if (!client || args.length !== 2 || args[0] !== client.action || typeof args[1] !== 'string'
    || !/^[a-z0-9_][a-z0-9_-]{0,127}$/i.test(args[1])) return
  if (cwd.length > 32767 || /[\x00-\x1f\x7f]/.test(cwd)
    || !/^(?:[a-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/i.test(cwd)) return
  return { name: client.name + ' · 继续会话', program, args: [args[0], args[1]], cwd }
}
