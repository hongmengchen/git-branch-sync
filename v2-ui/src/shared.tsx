import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export function Dialog({ title, children, close, busy = false }: {
  title: string; children: ReactNode; close: () => void; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(<dialog ref={ref} aria-label={title} onCancel={event => {
    event.preventDefault()
    if (!busy) close()
  }} onClick={e => {
    if (e.target === ref.current && !busy) close()
  }}>
    <div className="sheet">
      <header className="row"><h2 className="grow">{title}</h2>
        <button disabled={busy} className="icon" onClick={close} aria-label="关闭对话框"><X/></button>
      </header>
      {children}
    </div>
  </dialog>, document.body)
}

export function Switch({ label, checked, change, disabled }: {
  label: string; checked: boolean; change: (value: boolean) => void; disabled?: boolean
}) {
  return <button role="switch" aria-label={label} aria-checked={!!checked} disabled={disabled}
    className="switch" onClick={() => change(!checked)}/>
}

export function Notice({ error, dismiss }: { error: string; dismiss?: () => void }) {
  return error ? <div className="notice row" role="alert"><span className="grow">{error}</span>
    {dismiss && <button className="icon" onClick={dismiss} aria-label="关闭提示"><X/></button>}
  </div> : null
}

export type Run = (key: string, work: () => Promise<unknown>, pluginId?: string) => Promise<boolean>
export type Actions = { run: Run; busy: string; error: string }
