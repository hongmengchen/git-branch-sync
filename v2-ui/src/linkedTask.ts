export interface SessionRow {
  key: string
  id?: string
  title?: string
  provider?: string
  workspace?: string
  archived?: boolean
  historical?: boolean
  live?: string
  pinned?: boolean
}
export interface LinkedTask {
  phase: 'scan' | 'ready' | 'protected' | 'running' | 'done' | 'error'
  text: string
  busy: boolean
  main?: string
  reviewId?: string
  rows?: SessionRow[]
  selected?: string[]
  block?: string
  name?: string
  local?: { worktree?: string } | null
  detached?: boolean
  remotes?: string[]
  permanent?: boolean
  steps?: string[]
  current?: { cwd?: string; command?: string }
}
export interface Selection {
  reviewId: string
  ids: string[]
  remotes: string[]
  permanent: boolean
}

function unique(values: string[]) {
  return values.every(value => typeof value === 'string' && value.length) &&
    new Set(values).size === values.length
}
export function canExecute(task: LinkedTask, selection: Selection) {
  const { reviewId, ids, remotes } = selection
  if (task.phase !== 'ready' || task.busy !== false || task.block ||
    !reviewId || reviewId !== task.reviewId || !Array.isArray(task.rows) ||
    !Array.isArray(task.remotes) || !unique(task.remotes)) return false
  const keys = task.rows.map(row => row.key)
  if (!unique(keys) || !unique(ids) || ids.length !== keys.length || !keys.every(key => ids.includes(key))) return false
  if (task.rows.some(row => row.pinned || row.historical || row.provider === 'antigravity' ||
    row.live === 'working' || row.live === 'waiting')) return false
  return (!!task.local || !!remotes.length) && unique(remotes) && remotes.every(r => task.remotes!.includes(r))
}
