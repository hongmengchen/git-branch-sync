// Synchronous interlock for this WebView. A plugin reservation starts before
// the first await in pty_open and ends on exit or a successful close. Hosts
// still need to enforce their own cross-window and cross-process guards.
export class Usage {
  private sessions = new Map<symbol, string>()
  private changing = new Set<string>()
  private listeners = new Set<() => void>()
  private active: ReadonlySet<string> = new Set()
  snapshot = () => this.active
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private notify() {
    this.active = new Set(this.sessions.values())
    for (const listener of this.listeners) listener()
  }

  reserve(id: string) {
    if (this.changing.has(id)) throw Error('插件正在变更，请稍后再启动终端。')
    const token = Symbol()
    this.sessions.set(token, id)
    this.notify()
    return () => { if (this.sessions.delete(token)) this.notify() }
  }

  async change<T>(id: string, work: () => Promise<T>) {
    if (this.active.has(id)) throw Error('此插件的终端仍在运行。请先关闭对应终端。')
    this.changing.add(id)
    try { return await work() }
    finally { this.changing.delete(id) }
  }
}
