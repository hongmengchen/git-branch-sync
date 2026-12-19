import gt from 'semver/functions/gt'
import valid from 'semver/functions/valid'
import type { Usage } from './usage'
import { useState, useSyncExternalStore } from 'react'
import { ArrowRight, Check, ChevronRight, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import { Mark } from './brand'
import { invoke, type Check as Result, type Entry, type Plugin } from './host'
import { Dialog, Notice, Switch, type Actions } from './shared'
import './plugins.css'

type Props = Actions & {
  usage: Usage
  plugins: Plugin[]
  catalog: Entry[]
  index: ReturnType<typeof indexPlugins>
  checking: boolean
  checked: string
  catalogError: string
  refresh: () => void
  initial?: string
  open: (plugin: Plugin) => void
}

// Rust selects the stable or preview feed. Compare versions within that feed.
function newer(entry?: Entry, installed?: Plugin) {
  const next = valid(entry?.version)
  const current = valid(installed?.version)
  return !!next && !!current && gt(next, current)
}

export function indexPlugins(plugins: Plugin[], catalog: Entry[]) {
  const entries = new Map(catalog.map(t => [t.id, t]))
  const installed = new Map(plugins.map(t => [t.id, t]))
  const upgrades = new Set(plugins.filter(t => newer(entries.get(t.id), t)).map(t => t.id))
  const updates = plugins.filter(t => !t.locked && upgrades.has(t.id))
  return { entries, installed, upgrades, updates }
}
const statuses = new Map([['ok', '正常'], ['expiring', '即将过期'], ['invalid', '已失效'], ['unknown', '待核实']])
const verbs = { install: '安装', update: '更新', rollback: '回退', uninstall: '卸载' }
type Operation = keyof typeof verbs
const filters = ['已安装', '发现', '可更新'] as const
type Filter = typeof filters[number]

export function Plugins(props: Props) {
  const { plugins, catalog, initial, checking, checked, catalogError, refresh, busy, run, open } = props
  const inUse = useSyncExternalStore(props.usage.subscribe, props.usage.snapshot)
  const [filter, choose] = useState<Filter>(initial === 'updates' ? '可更新' : '已安装')
  const [query, search] = useState('')
  const [selected, select] = useState(initial === 'updates' ? '' : initial)
  const { entries, installed, upgrades, updates } = props.index
  const list = filter === '已安装' ? plugins : filter === '发现' ? catalog : updates
  const results = list.filter(t => [t.id, t.name, installed.get(t.id)?.contributes?.label].join(' ')
    .toLowerCase().includes(query.trim().toLowerCase()))
  const selectedItem = selected && (installed.get(selected) || entries.get(selected))
  return <article className="page">
    <header className="page-title row">
      <div className="grow"><h1>插件中心</h1>
        <p role="status">{checking ? '正在检查官方目录…' : checked ? '上次检查 ' + checked : '本地插件'}
          {'　'}{plugins.filter(t => t.enabled).length} 个已启用</p>
      </div>
      <button onClick={refresh} disabled={checking || !!busy}>
        <RefreshCw className={checking ? 'spin' : ''}/>检查更新
      </button>
    </header>
    <Notice error={catalogError}/>
    <div className="filters row">
      {filters.map((label, i) => <button key={label} aria-pressed={filter === label} onClick={() => choose(label)}>
        {label}<small>{[plugins, catalog, updates][i].length}</small>
      </button>)}
      <div className="grow"/>
      <label className="search row"><Search size={15}/><input type="search" value={query}
        aria-label="搜索插件" placeholder="搜索名称或 ID" onChange={e => search(e.target.value)}/></label>
    </div>
    {!results.length && <div className="empty compact">
      {query ? <>没有匹配的插件<button onClick={() => search('')}>清空搜索</button></>
        : checking && filter !== '已安装' ? '正在获取插件目录…'
        : filter === '已安装' ? <>还没有安装插件<button onClick={() => choose('发现')}>发现插件</button></>
        : catalogError ? '无法确认目录，请重新检查。' : filter === '可更新' ? '暂无可用更新' : '目录暂时为空'}
    </div>}
    {results.map(item => {
      const p = installed.get(item.id), entry = entries.get(item.id), upgrade = upgrades.has(item.id)
      const running = inUse.has(item.id)
      return <section key={item.id} className="plugin-item row">
        <Mark id={item.id} size={36}/>
        <div className="grow">
          <div className="row wrap"><strong>{item.name}</strong>{p?.builtin && <span className="tag">内置</span>}
            {p?.locked && <span className="tag">已锁定</span>}
          </div>
          <div className="row wrap meta">
            <span>v{p?.version ?? item.version}</span>
            {upgrade && <span className="accent row"><ArrowRight size={13}/>v{entry?.version}</span>}
            {p && <span>{p.enabled ? '已启用' : '已停用'}</span>}
            {p?.contributes?.background && <span>后台服务</span>}
            {p?.error && <span className="warning">{p.error}</span>}
            {running && <span className="accent">请先关闭此插件的终端</span>}
          </div>
        </div>
        {p?.enabled && <button className="plain open-tool" onClick={() => open(p)}>打开</button>}
        {p && <Switch label={'启用 ' + p.name} checked={p.enabled} disabled={!!busy || running}
          change={enabled => void run('toggle', () => invoke('hd_toggle', { id: p.id, enabled }), p.id)}/>}
        <button className={!p || (upgrade && !p.locked && !running) ? 'primary' : ''}
          onClick={() => select(item.id)} aria-label={'管理 ' + item.name}>
          {!p ? '安装' : upgrade && !p.locked && !running ? '更新' : '管理'}<ChevronRight/>
        </button>
      </section>
    })}
    {selectedItem && <Details {...props} running={inUse.has(selectedItem.id)} key={JSON.stringify([selectedItem.id, entries.get(selectedItem.id)])} p={installed.get(selectedItem.id)}
      entry={entries.get(selectedItem.id)} close={() => select('')}/>}
  </article>
}

function Details({ p, entry, busy, run, close, error, running }: Actions & {
  running: boolean; p?: Plugin; entry?: Entry; close: () => void
}) {
  const [op, confirm] = useState<Operation>()
  const [check, result] = useState<Result>()
  const { id, name } = (p ?? entry)!
  const canInstall = !!entry && (!p || (newer(entry, p) && !p.locked))
  const current = p?.permissions ?? []
  const next = entry?.permissions ?? []
  const extra = canInstall ? next.filter(value => !current.includes(value)) : []
  async function apply(action: Operation) {
    const ok = await run(action === 'update' ? 'plugin-update' : action, () => {
      if (action === 'uninstall') return invoke('hd_uninstall', { id })
      if (action === 'rollback') return invoke('hd_rollback', { id })
      if (!entry || !canInstall) throw Error('此版本不可安装，请重新检查。')
      return invoke('hd_install', { id, version: entry.version })
    }, id)
    if (ok) close()
  }
  return <Dialog title={name} close={close} busy={!!busy}>
    <div className="sheet-body">
      <div className="row"><Mark id={id} size={34}/><div className="grow"><strong>{id}</strong>
        <p>{p ? (p.builtin ? '内置' : '已安装') + ' v' + p.version : '尚未安装'}
          {entry && <span>　目录 v{entry.version}</span>}</p></div>
      </div>
      {p && <>
        <div className="setting row"><div className="grow"><strong>锁定当前版本</strong>
          <p>锁定后无法更新，需要先解除锁定。</p></div>
          <Switch label="锁定当前版本" disabled={!!busy || !!op} checked={p.locked}
            change={locked => void run('lock', () => invoke('hd_lock', { id, locked }))}/>
        </div>
        <div className="setting row">
          <div className="grow"><strong>{p.gui ? '图形界面' : '终端入口'}</strong>
            {check && <p role="status">{statuses.get(check.status) ?? check.status}　{check.message}</p>}
          </div>
          <button disabled={!!busy || !p.enabled} onClick={() => run('check', async () => result(await invoke('hd_check', { id })))}>
            <Check/>{busy === 'check' ? '检查中…' : '检查状态'}
          </button>
        </div>
      </>}
      <h3 className="row"><ShieldCheck size={16}/>声明的权限</h3>
      <div className="row wrap">
        {current.map(permission => <code key={permission}>{permission}</code>)}
        {extra.map(permission => <code className="accent" key={permission}>新增 {permission}</code>)}
        {!extra.length && !current.length && <p>未声明权限</p>}
      </div>
      {entry && <><h3>v{entry.version} 更新说明</h3>
        <div className="notes">{entry.notes?.trim() || '当前版本暂无说明。'}</div></>}
      {running && <p role="status" className="warning">请先关闭此插件的所有终端，再变更或移除版本。</p>}
      <Notice error={error}/>
    </div>
    {op && <p className="warning" role="status">
      {op === 'uninstall' ? '卸载将移除当前插件。请先保存工作，并确认已备份重要配置。'
        : op === 'rollback' ? '将尝试恢复上一个可用版本。请先保存当前工作。'
        : <>{op === 'update' && <>更新后将关闭旧版页面，请先保存工作。<br/></>}
          请核对版本和权限。受信任的本机程序能以当前用户身份运行。</>}
    </p>}
    <footer>{op ? <>
      <button disabled={!!busy} onClick={() => confirm(undefined)}>取消</button>
      <button className={op === 'uninstall' ? 'danger' : 'primary'} disabled={!!busy || running}
        onClick={() => apply(op)}>{busy ? '处理中…' : '确认' + verbs[op]}</button>
    </> : <>
      {p && !p.builtin && <button className="plain warning" disabled={!!busy || p.locked || running} onClick={() => confirm('uninstall')}>卸载</button>}
      <div className="grow"/>
      {p && <button disabled={!!busy || p.locked || running} onClick={() => confirm('rollback')}>回退版本</button>}
      {canInstall && <button className="primary" disabled={!!busy || running} onClick={() => confirm(p ? 'update' : 'install')}>
        {p ? '更新至' : '安装'} v{entry.version}
      </button>}
    </>}</footer>
  </Dialog>
}
