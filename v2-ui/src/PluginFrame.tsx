import { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { asset, errorText, invoke, subscribe, type Focus, type Plugin, type Settings } from './host'
import { Mark } from './brand'

type Props = {
  plugin: Plugin; active: boolean; foreground: boolean; theme: Settings['theme']; project: string; focus?: Focus
}
type Outbound = { type: 'hd:event'; event: string; value: unknown }
const event = (event: string, value: unknown): Outbound => ({ type: 'hd:event', event, value })

async function request(id: string, input: Record<string, unknown>) {
  if (input.type === 'hd:call' && typeof input.method === 'string' && Array.isArray(input.args)) {
    return invoke('hd_call', { id, method: input.method, args: input.args })
  }
  if (input.type === 'hd:route' && typeof input.kind === 'string') {
    if (input.kind.startsWith('linked.') && !['linked.review', 'linked.counts'].includes(input.kind)) {
      throw Error('请在主窗口确认关联清理。')
    }
    return invoke('hd_route', { id, kind: input.kind, data: input.data ?? null })
  }
  throw Error('插件请求格式无效')
}

export function PluginFrame(props: Props) {
  const [attempt, retry] = useState(0)
  const [error, fail] = useState('')
  const target = useMemo(() => {
    try { return asset(props.plugin.gui!) }
    catch (reason) { return errorText(reason) }
  }, [props.plugin.gui, attempt])
  if (error || typeof target === 'string') {
    return <div hidden={!props.active} className="empty">
      <Mark id={props.plugin.id} size={36}/>
      <strong>{props.plugin.name} 无法载入</strong>
      <p role="alert">{error || String(target)}</p>
      <button onClick={() => { fail(''); retry(n => n + 1) }}><RefreshCw/>重新载入</button>
    </div>
  }
  return <Frame key={attempt} {...props} target={target} fail={fail}/>
}

function Frame({ plugin, active, foreground, theme, project, focus, target, fail }: Props & {
  target: URL; fail: (error: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [loaded, ready] = useState(false)
  const send = useRef<(message: Outbound) => void>(() => {})
  const pending = useRef<Outbound[]>([])
  const { id } = plugin
  const { origin, href } = target
  // Attach the receiver before navigating. A child may issue its first request
  // inside a module script, before the iframe emits load.
  useEffect(() => {
    const element = frame.current!
    let live = true
    let complete = false
    const timeout = setTimeout(() => fail('载入超时，请检查插件文件。'), 20000)
    const post = (value: unknown) => element.contentWindow?.postMessage(value, origin)
    function onLoad() {
      clearTimeout(timeout)
      complete = true
      ready(true)
      for (const message of pending.current.splice(0)) post(message)
    }
    send.current = message => {
      if (complete) post(message)
      else {
        if (pending.current.length >= 128) pending.current.shift()
        pending.current.push(message)
      }
    }
    async function receive(e: MessageEvent) {
      if (e.origin !== origin || !e.source || e.source !== element.contentWindow) return
      const input = e.data
      if (!input || typeof input !== 'object' || !['hd:call', 'hd:route'].includes(input.type)) return
      const { requestId } = input
      if (typeof requestId !== 'string' && !Number.isSafeInteger(requestId)) return
      const reply = { type: 'hd:reply', requestId }
      try {
        const value = await request(id, input)
        if (live) post({ ...reply, value })
      } catch (reason) {
        if (live) post({ ...reply, error: errorText(reason) })
      }
    }
    window.addEventListener('message', receive)
    const off = subscribe('hd-plugin', payload => {
      if (payload.id === id) send.current(event(payload.event, payload.value))
    }, fail)
    element.addEventListener('load', onLoad)
    // Backend events emitted during the child's init call must already have a receiver.
    void off.ready.then(() => { if (live) element.src = href }, () => {})
    return () => {
      live = false
      clearTimeout(timeout)
      off.stop()
      element.removeEventListener('load', onLoad)
      window.removeEventListener('message', receive)
    }
  }, [id, origin, href, fail])

  useEffect(() => send.current(event('theme', theme)), [theme])
  useEffect(() => send.current(event('project', project)), [project])
  const visible = active && foreground
  useEffect(() => send.current(event('visibility', visible)), [visible])
  useEffect(() => {
    if (focus?.id === id) send.current(event('focus', focus.data ?? null))
  }, [focus, id])

  return <div className="plugin-frame" hidden={!active}>
    {!loaded && <div className="empty" role="status"><Mark id={id} size={32}/>正在载入 {plugin.name}…</div>}
    <iframe ref={frame} title={plugin.name} sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer" onError={() => fail('请检查插件文件并重试。')}/>
  </div>
}
