import { useEffect, useState, type CSSProperties } from 'react'
import atlas from '../../assets/pet/yanqing-v2.png'
import manifest from '../../assets/pet/manifest.json'
import { errorText, invoke, subscribe, type Alert } from './host'
import './pet.css'

export function Dragon({ pose }: { pose: string }) {
  const state = manifest.states.find(state => state.id === pose) ?? manifest.states[0]
  const [index, frame] = useState(0)
  useEffect(() => {
    let timer: number
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const run = () => {
      clearTimeout(timer)
      let i = 0
      const tick = () => {
        frame(i)
        if (document.hidden || reduced.matches) return
        const ms = state.durationsMs[i]
        i = (i + 1) % state.durationsMs.length
        if (i || state.suggestedPlayback === 'loop') timer = window.setTimeout(tick, ms)
      }
      tick()
    }
    run()
    document.addEventListener('visibilitychange', run)
    reduced.addEventListener('change', run)
    return () => {
      clearTimeout(timer)
      reduced.removeEventListener('change', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [state])
  const style: CSSProperties = {
    backgroundImage: `url("${atlas}")`,
    backgroundSize: `${manifest.columns * 100}% ${manifest.rows * 100}%`,
    backgroundPosition: `${(index % state.durationsMs.length) * 100 / (manifest.columns - 1)}% ${state.row * 100 / (manifest.rows - 1)}%`,
    aspectRatio: `${manifest.cell.width}/${manifest.cell.height}`
  }
  return <span className="dragon" style={style} role="img" aria-label={'砚青 · ' + state.label}/>
}

export function Pet() {
  const [note, set] = useState<Alert>()
  const [error, fail] = useState('')
  const [hover, over] = useState(false)
  const [busy, wait] = useState(false)
  useEffect(() => subscribe('hd-alert', payload => { set(payload); fail('') }, fail).stop, [])
  async function open() {
    wait(true)
    try {
      await invoke('hd_focus', { id: note?.id ?? '', data: note?.data ?? null })
      set(current => current === note ? undefined : current)
      fail('')
    } catch (reason) { fail(errorText(reason)) }
    finally { wait(false) }
  }
  const tip = error || (note ? [note.title, note.message].filter(Boolean).join(' · ') : '')
  return <button className="pet" disabled={busy} onClick={open}
    aria-label={tip || '打开 Harness Desk'} title={tip || '砚青 · 打开 Harness Desk'}
    onMouseEnter={() => over(true)} onMouseLeave={() => over(false)}>
    <Dragon pose={error ? 'failed' : busy ? 'running' : note ? 'waiting' : hover ? 'waving' : 'idle'}/>
    {tip && <span role="status" className="bubble">{tip}</span>}
  </button>
}
