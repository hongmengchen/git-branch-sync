import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { errorText, invoke, type Launch } from './host'

import type { TerminalOutput } from './terminalOutput'

export interface Tab extends Launch {
  id: string
  name: string
  output: TerminalOutput
  readonly done: boolean
  plugin?: boolean
  release?: () => void
  closing?: boolean
}
export default function TerminalPane({ tab, active, close, cycle, fail }: {
  tab: Tab; active: boolean; close: () => void; cycle: (delta: number) => void; fail: (reason: string) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const show = useRef<() => void>(undefined)
  const commands = useRef({ close, cycle })
  commands.current = { close, cycle }

  useEffect(() => {
    const el = element.current!
    const term = new Terminal({
      fontFamily: 'Cascadia Mono, Consolas, "Microsoft YaHei UI", monospace',
      fontSize: 14, cursorBlink: true, scrollback: 5000, allowProposedApi: false,
      theme: { background: '#15171c', foreground: '#e7e9ee', selectionBackground: '#425d82', cursor: '#78d5bb' }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    let disposed = false
    const writable = () => !disposed && !tab.done && !tab.closing
    const report = (error: unknown) => { if (writable()) fail(errorText(error)) }
    // Do not translate terminal output into OS links, notifications or clipboard writes.
    for (const code of [8, 9, 52, 777, 1337]) term.parser.registerOscHandler(code, () => true)
    const encoder = new TextEncoder()
    let writes = Promise.resolve()
    function write(input: Uint8Array) {
      if (!writable()) return
      writes = writes.then(async () => {
        for (let i = 0; i < input.length && writable(); i += 32768) {
          await invoke('pty_write', { id: tab.id, bytes: Array.from(input.subarray(i, i + 32768)) })
        }
      }).catch(report)
    }
    term.onData(input => write(encoder.encode(input)))
    term.onBinary(input => write(Uint8Array.from(input, char => char.charCodeAt(0))))
    let resize = Promise.resolve()
    term.onResize(({ cols, rows }) => {
      resize = resize.then(async () => {
        if (writable() && cols === term.cols && rows === term.rows) {
          await invoke('pty_resize', { id: tab.id, cols, rows })
        }
      }).catch(report)
    })
    const layout = () => { if (el.clientWidth && el.clientHeight) fit.fit() }
    term.attachCustomKeyEventHandler(e => {
      if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey || e.altKey || e.isComposing) return true
      const key = e.key.toLowerCase()
      if (key === 'c') {
        if (term.hasSelection()) {
          if (!navigator.clipboard) fail('此环境无法访问剪贴板。')
          else void navigator.clipboard.writeText(term.getSelection()).catch(report)
        }
      } else if (key === 'v' && writable()) {
        if (!navigator.clipboard) fail('此环境无法访问剪贴板。')
        else void navigator.clipboard.readText().then(text => { if (writable()) term.paste(text) }).catch(report)
      } else if (key === 'w') commands.current.close()
      else if (key === 'pageup' || key === 'pagedown') commands.current.cycle(key === 'pageup' ? -1 : 1)
      else if (['Equal', 'Minus', 'Digit0'].includes(e.code)) {
        const size = (term.options.fontSize ?? 14) + (e.code === 'Equal' ? 1 : -1)
        term.options.fontSize = e.code === 'Digit0' ? 14 : Math.max(10, Math.min(28, size))
        layout()
      } else return true
      e.preventDefault()
      return false
    })
    // The native side limits unparsed data to 32 frames. Only acknowledge
    // actual PTY bytes, including data queued before this pane mounted.
    let parsed = 0
    const detach = tab.output.attach((frame, complete) => {
      if (tab.done) term.options.disableStdin = true
      term.write(frame, () => {
        complete()
        if (typeof frame !== 'string' && ++parsed % 16 === 0 && !disposed && !tab.done) {
          void invoke('pty_write', { id: tab.id, bytes: [] }).catch(report)
        }
      })
    })
    const observer = new ResizeObserver(layout)
    observer.observe(el)
    show.current = () => { layout(); term.focus() }
    return () => {
      disposed = true
      observer.disconnect()
      detach()
      term.dispose()
    }
  }, [tab, fail])

  useEffect(() => { if (active) show.current?.() }, [active])
  return <div className="terminal-pane" hidden={!active} ref={element}/>
}
