import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, FolderGit2, GitBranch, Link2, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react'
import { errorText, invoke, subscribe } from './host'
import { canExecute, type LinkedTask, type Selection, type SessionRow } from './linkedTask'
import { Dialog, Notice } from './shared'
import './linked.css'

function toggle(list: string[], id: string) {
  return list.includes(id) ? list.filter(item => item !== id) : [...list, id]
}
function status(row: SessionRow) {
  if (row.historical) return '历史关联'
  if (row.pinned) return '已置顶'
  if (row.archived) return '已归档'
  return row.live === 'working' ? '运行中' : row.live === 'waiting' ? '等待输入' : '未归档'
}

function Review({ task, submit, pending }: {
  task: LinkedTask; submit: (selection: Selection) => void; pending: boolean
}) {
  const rows = task.rows ?? []
  const [ids, pick] = useState(task.selected ?? [])
  const [remotes, choose] = useState<string[]>([])
  const [permanent, remove] = useState(false)
  const [confirm, ask] = useState(false)
  const controls = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (confirm) controls.current?.scrollIntoView({ block: 'nearest' })
  }, [confirm])
  const args = { reviewId: task.reviewId ?? '', ids, remotes, permanent }
  const all = rows.every(row => ids.includes(row.key)) && rows.length === ids.length
  const editable = task.phase === 'ready' && !task.block && !task.busy && !pending
  const allowed = !pending && canExecute(task, args)
  function change(next: string[]) {
    pick(next)
    choose([])
    remove(false)
    ask(false)
  }
  return <>
    <div className="row">
      <h2 className="grow">{task.phase === 'protected' ? '已保护' : '关联会话'} · {rows.length} 个</h2>
      {editable && !!rows.length && <button disabled={confirm} onClick={() => change(all ? [] : rows.map(row => row.key))}>
        {all ? '取消全选' : '整组选择'}</button>}
    </div>
    {rows.map(row => <label className="session-row row" key={row.key} title={[row.workspace, row.id].filter(Boolean).join(' · ')}>
      {task.phase === 'ready' && <input type="checkbox" disabled={!editable || confirm}
        checked={ids.includes(row.key)} onChange={() => change(toggle(ids, row.key))}/>}
      <small>{row.provider}</small><strong className="grow">{row.title || row.id || row.key}</strong>
      <small>{status(row)}</small>
    </label>)}
    {task.phase === 'ready' && <>
      {!!rows.length && <div className="row wrap mode">
        <label><input type="radio" name="disposition" disabled={!editable || confirm}
          checked={!permanent} onChange={() => remove(false)}/>归档会话</label>
        <label><input type="radio" name="disposition" disabled={!editable || confirm}
          checked={permanent} onChange={() => remove(true)}/>永久删除</label>
      </div>}
      <h2>Git 资源</h2>
      <div className="row resource"><GitBranch size={16}/><strong className="grow">{task.name || '分离的工作树'}</strong>
        <small>{!editable || !all ? '保留' : task.local ? '清理本地' : '仅远端'}</small>
      </div>
      {task.local?.worktree && <code>{task.local.worktree}</code>}
      {task.remotes?.map(remote => <label className="row resource" key={remote}>
        <input type="checkbox" disabled={!editable || !all || confirm}
          checked={remotes.includes(remote)} onChange={() => choose(toggle(remotes, remote))}/>
        删除远端 {remote}/{task.name}
      </label>)}
      <p>{task.block || (!all ? '必须选中整组关联会话，才能清理共享资源。'
        : !task.local && !remotes.length ? '请选择要清理的远端分支。'
        : '执行前将复核工作树和提交。Codex 归档可能同时移除托管工作树。')}</p>
      {permanent && <p className="warning">Git 清理成功后将永久删除选中的会话及可能关联的子会话。此操作无法撤销。</p>}
      {confirm && allowed && <div className="summary" role="alert">
        请再次核对范围。将{permanent ? '永久删除' : '归档'} {ids.length} 个会话，
        {task.local ? '清理本地资源，' : ''}删除 {remotes.length} 个远端分支。
      </div>}
      <footer ref={controls}>
        {confirm && <button disabled={pending} onClick={() => ask(false)}>返回修改</button>}
        <button className={confirm ? 'danger' : 'primary'} disabled={!allowed}
          onClick={() => confirm ? submit(args) : ask(true)}>
          {pending ? '正在提交…' : !confirm ? '复核清理范围' : permanent ? '确认清理并永久删除' : '确认清理'}
        </button>
      </footer>
    </>}
  </>
}

function readState() {
  return invoke('hd_linked', { action: 'state', data: null })
}

// The dock stays mounted across all pages. Never let a slower state read
// replace a newer scan, progress event or result.
export function Linked() {
  const [task, set] = useState<LinkedTask | null>(null)
  const [visible, show] = useState(false)
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const latest = useRef<LinkedTask | null>(null)
  const epoch = useRef(0)
  const sending = useRef(false)
  const used = useRef('')
  function accept(next: LinkedTask | null, announce: boolean) {
    const previous = latest.current
    epoch.current++
    latest.current = next
    set(next)
    if (!next) { show(false); return }
    if (announce && (next.phase === 'scan' && previous?.phase !== 'scan' ||
      next.phase === 'ready' && next.reviewId !== previous?.reviewId && previous?.phase !== 'scan' ||
      !previous)) {
      fail('')
      show(true)
    }
  }
  async function refresh(silent = false) {
    const version = epoch.current
    try {
      const state = await readState()
      if (epoch.current === version) {
        if (!state && sending.current) {
          fail('未读到清理结果，请返回原工具复核。')
          return
        }
        accept(state, false)
      }
    } catch (e) {
      if (!silent && epoch.current === version) fail(errorText(e))
    }
  }
  useEffect(() => {
    const events = subscribe('hd-plugin', message => {
      if (message.id === 'harness-desk' && message.event === 'linked') {
        accept(message.value as LinkedTask | null, true)
      }
    }, fail)
    void refresh(true)
    return () => { epoch.current++; events.stop() }
  }, [])

  async function execute(selection: Selection) {
    const current = latest.current
    if (!current || sending.current || used.current === selection.reviewId || !canExecute(current, selection)) return
    sending.current = true
    used.current = selection.reviewId
    wait(true)
    fail('')
    try {
      await invoke('hd_linked', { action: 'execute', data: selection })
    } catch (e) { fail(errorText(e)) }
    finally {
      await refresh()
      sending.current = false
      wait(false)
    }
  }

  if (!task) return null
  const busy = pending || task.busy
  const stale = !!task.reviewId && task.reviewId === used.current && task.phase === 'ready' && !pending
  return <>
    <button className="accent" onClick={() => show(true)}>
      <Link2/>关联清理 · {busy ? '进行中' : task.phase === 'done' ? '已完成' : '待核对'}
    </button>
    {visible && <Dialog title="关联清理" close={() => show(false)}>
      <div className="sheet-body linked">
        {task.main && <div className="row"><FolderGit2 size={16}/><code>{task.main}</code></div>}
        <div className={'row summary ' + task.phase} role="status">
          {busy ? <LoaderCircle className="spin" size={16}/> : <ShieldCheck size={16}/>}
          <span className="grow">{task.text}</span>
        </div>
        <Notice error={error}/>
        {stale && <p className="warning">该审查已提交，请返回原工具核对结果并重新审查。</p>}
        {!stale && (task.phase === 'ready' || task.phase === 'protected') &&
          <Review key={task.reviewId ?? task.phase} task={task} pending={pending} submit={execute}/>}
        {task.phase === 'running' && <progress aria-label="清理进度" value={task.steps?.length || 0}
          max={2 + (task.rows?.filter(r => !r.archived).length ?? 0) + (task.permanent ? task.rows?.length ?? 0 : 0)}/>}
        {task.steps?.map((text, i) => <div className="row resource" key={i}><Check size={14}/>{text}</div>)}
        {task.current && <pre>{task.current.cwd}{'\n'}{task.current.command}</pre>}
        {task.phase === 'error' && <p className="warning">后续操作已停止，已完成的步骤不会自动撤销。请核对后重新审查。</p>}
      </div>
      <footer><button disabled={pending} onClick={() => refresh()}><RefreshCw/>刷新状态</button>
        <button onClick={() => show(false)}>{busy ? '转入后台' : '返回工具'}</button></footer>
    </Dialog>}
  </>
}
