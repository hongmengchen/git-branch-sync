import { useState } from 'react'
import { Download, Monitor, Moon, RefreshCw, Sun } from 'lucide-react'
import { invoke, type ImportSource, type LegacyApp, type Settings } from './host'
import { logo } from './brand'
import { Dialog, Notice, Switch, type Actions } from './shared'
import { version } from '../package.json'

type Props = Actions & {
  settings: Settings; update: string; setUpdate: (message: string) => void
  changed: (settings: Settings) => void
}

export function Preferences({ settings, changed, update, setUpdate, busy, run, error }: Props) {
  const [preview, show] = useState<ImportSource[]>()
  const [selected, select] = useState<string[]>([])
  const [imported, report] = useState('')
  const [apps, setApps] = useState<LegacyApp[]>()
  const [verification, verified] = useState('')
  const [target, setTarget] = useState<LegacyApp>()
  async function inspectLegacy(){
    const result=await invoke('legacy_apps',{id:null})
    if(Array.isArray(result)) setApps(result)
  }
  const save = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch }
    void run('settings', async () => {
      await invoke('hd_settings', { settings: next })
      changed(next)
    })
  }
  async function inspect() {
    await run('preview', async () => {
      const items = await invoke('hd_import_preview')
      select([])
      show(Array.isArray(items) ? items : [])
    })
  }
  async function migrate() {
    const ok = await run('import', async () => {
      report(await invoke('hd_import', { ids: selected }) || '已完成导入。')
    })
    if (ok) show(undefined)
  }
  const boolean = (key: 'autostart' | 'pet', label: string, description: string) =>
    <div className="setting row">
      <div className="grow"><strong>{label}</strong><p>{description}</p></div>
      <Switch label={label} checked={settings[key]} disabled={!!busy}
        change={checked => save({ [key]: checked })}/>
    </div>

  return <article className="page">
    <header className="page-title"><h1>设置</h1></header>
    <h3>通用</h3>
    <div className="setting row wrap"><strong className="grow">外观</strong>
      <div className="segments row">{([['system', '跟随系统', Monitor], ['light', '浅色', Sun], ['dark', '深色', Moon]] as const)
        .map(([theme, label, Icon]) => <button key={theme} aria-pressed={settings.theme === theme}
          disabled={!!busy} onClick={() => save({ theme })}><Icon/>{label}</button>)}</div>
    </div>
    {boolean('autostart', '开机自启', '登录系统时启动 Harness Desk。')}
    {boolean('pet', '桌面助手 · 砚青', '显示悬浮助手。收到提醒时，点击砚青可前往对应工具。')}
    <h3>数据迁移</h3>
    <div className="setting row"><div className="grow">
      <strong>从旧版导入</strong><p>按路径补齐关注仓库，其他数据按文件导入。保留新版已有设置。</p>
      {imported && <p role="status">{imported}</p>}
    </div><button onClick={inspect} disabled={!!busy}><Download/>{busy === 'preview' ? '读取中…' : '预览导入'}</button></div>
    <div className="setting row"><div className="grow">
      <strong>卸载旧版应用</strong>
      <p>请先导入并核对数据，再从托盘退出旧版。仅识别当前用户默认目录的旧版安装包。</p>
      {apps?.length===0 && <p role="status">没有找到可卸载的旧版应用。</p>}
    </div><button disabled={!!busy} onClick={()=>run('legacy',inspectLegacy)}>{busy==='legacy'?'检查中…':'检查旧版'}</button></div>
    {apps?.map(app=><div key={app.id} className="setting row">
      <div className="grow"><strong>{app.name} · {app.version}</strong></div>
      <button disabled={!!busy} onClick={()=>{verified('');setTarget(app)}}>核验迁移…</button>
    </div>)}
    {target && <Dialog title={verification ? "确认卸载旧版" : "核验迁移数据"} busy={!!busy} close={()=>setTarget(undefined)}>
      <div className="sheet-body"><strong>{target.name} · {target.version}</strong>
      <p style={{overflowWrap:'anywhere'}}>{target.path}</p>
      <p>将核对仓库路径、设置文件和笔记，备份旧配置后打开原卸载程序。新版设置优先，旧插件、授权和自动任务不会复制。请确认需要的数据已在新版可用。</p>
      {verification && <p role="status">{verification}</p>}
      <Notice error={error}/></div>
      <footer><button disabled={!!busy} onClick={()=>setTarget(undefined)}>取消</button>
      {!verification ? <button disabled={!!busy} onClick={()=>run('verify-legacy',async()=>{
        const message=await invoke('legacy_apps',{id:target.id})
        if(typeof message==='string') verified(message)
      })}>{busy?'核验中…':'开始核验'}</button> : <button disabled={!!busy} onClick={()=>run('retire',async()=>{
        const message=await invoke('legacy_apps',{id:target.id,remove:true})
        if(typeof message==='string') report(message)
        setTarget(undefined)
        await inspectLegacy()
      })}>{busy?'核验或卸载中…':'确认备份并卸载'}</button>}</footer>
    </Dialog>}
    <h3>应用更新</h3>
    <div className="setting row">
      <img src={logo} width={36} alt=""/>
      <div className="grow"><strong>Harness Desk</strong> <small>v{version}</small>
        <p role="status">{busy === 'update' ? '正在后台检查…' : update || '插件版本可在插件中心单独管理。'}</p>
      </div>
      <button disabled={!!busy} onClick={() => run('update', async () => {
        setUpdate(await invoke('hd_update') || '服务未返回更新信息。')
      })}><RefreshCw className={busy === 'update' ? 'spin' : ''}/>检查更新</button>
    </div>
    <p className="credits">砚青 · Yanqing © hongmengchen　CC BY 4.0</p>
    {preview && <Dialog title="从旧版导入" busy={!!busy} close={() => show(undefined)}>
      <div className="sheet-body">
        <p>{preview.length ? '仅导入选中的项目。请先核对数量，确认后会写入新版配置。' : '没有发现可导入的数据。'}</p>
        {preview.map(item => <label className="setting row" key={item.id}>
          <input type="checkbox" checked={selected.includes(item.id)} disabled={!!busy || !item.count}
            onChange={e => select(e.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))}/>
          <div className="grow" style={{minWidth:0}}><strong>{item.name}</strong>
            {item.paths?.map(path=><p key={path} style={{overflowWrap:'anywhere'}}>{path}</p>)}
          </div><small>{item.count} {item.unit || '个文件'}</small>
        </label>)}
        <Notice error={error}/>
      </div>
      <footer><button disabled={!!busy} onClick={() => show(undefined)}>取消</button>
        <button className="primary" onClick={migrate} disabled={!selected.length || !!busy}>
          {busy ? '导入中…' : '确认导入'}</button></footer>
    </Dialog>}
  </article>
}
