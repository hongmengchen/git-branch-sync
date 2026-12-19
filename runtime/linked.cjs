const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')

function key(p){
  let absolute=path.resolve(p)
  try{absolute=fs.realpathSync.native(absolute)}catch{}
  return process.platform==='win32'?absolute.replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^\\\\\?\\/,'').toLowerCase():absolute
}
function relate(rows,trees){
  const byId=new Map(), dirs=new Map()
  const roots=trees.map(t=>({...t,path:key(t.worktree)})).sort((a,b)=>b.path.length-a.path.length)
  function add(id,row,historical){
    if(!byId.has(id))byId.set(id,new Map())
    byId.get(id).set(row.key,{...row,historical,canonical:row.workspace?key(row.workspace):''})
  }
  for(const row of rows){
    for(const dir of row.roots?.length?row.roots:[row.workspace]){
      if(!dir||!path.isAbsolute(dir))continue
      if(!dirs.has(dir)){
        const p=key(dir)
        const tree=roots.find(t=>t.path===p||p.startsWith(t.path+path.sep))
        let nested=false
        if(tree)for(let cur=p;cur!==tree.path && cur!==path.dirname(cur);cur=path.dirname(cur)){
          if(fs.existsSync(path.join(cur,'.git'))){nested=true;break}
        }
        dirs.set(dir,nested?null:tree)
      }
      const tree=dirs.get(dir)
      if(!tree)continue
      const current=tree.branch?.slice(11), recorded=row.recordedBranch
      const main=tree.worktree===trees[0].worktree
      const id=tree.detached?'worktree:'+tree.worktree:'branch:'+current
      if(!main || !recorded || current===recorded)add(id,row,!!recorded && recorded!==current)
      if(recorded && recorded!==current)add('branch:'+recorded,row,true)
    }
  }
  return byId
}
function assertGroup(plan,ids){
  if(!Array.isArray(ids)||new Set(ids).size!==plan.rows.length||ids.length!==plan.rows.length||
    plan.rows.some(r=>!ids.includes(r.key)))throw Error('请保留共享资源，或选中全部关联会话后重新审查')
  if(plan.block)throw Error(plan.block)
}
const fingerprint=rows=>JSON.stringify(rows.map(s=>JSON.stringify([s.key,s.canonical,s.recordedBranch,s.archived,s.updatedAt,s.title,s.pinned,s.historical])).sort())
function createLinked({call,notify}){
  let state, plan, stage
  function publish(next){state={...state,...next};notify()}
  const sessions=async()=>{
    const {rows,errors=[]}=await call('session','session.associations')
    if(errors.length)throw Error('会话索引不完整，已停止清理 · '+errors.join('、'))
    return rows
  }
  const group=(p,rows)=>[...(relate(rows,p.trees).get(p.candidate.id)?.values()||[])]
  async function counts(folder){
    const {trees}=await call('git','git.cleanup.roots',folder)
    return Object.fromEntries([...relate(await sessions(),trees)].map(([id,map])=>[id,{total:map.size,
      active:[...map.values()].some(s=>['working','waiting'].includes(s.live))}]))
  }
  async function check(rows,revisions){
    for(const s of rows){
      if(s.provider==='antigravity')throw Error('包含只读 Antigravity 会话，已保护共享资源')
      if(s.historical)throw Error('会话记录分支与当前工作树不一致，请核对历史关联')
      if(s.pinned)throw Error('请先在 Codex 中核对并取消置顶')
      if(['working','waiting'].includes(s.live))throw Error('会话仍在运行或等待输入')
      const current=await call('session','session.check',s.provider,s.id,s.updatedAt)
      if(typeof current!=='string'||!current)throw Error('无法核实会话版本，请更新会话插件')
      if(revisions.has(s.key)&&revisions.get(s.key)!==current)throw Error('会话内容发生变化，请重新审查')
      revisions.set(s.key,current)
    }
  }
  async function review(source,data){
    if(state?.busy)throw Error('请先完成当前审查')
    plan=null
    state={phase:'scan',busy:true,text:'正在匹配会话、工作树和远端引用…',steps:[]}
    notify()
    try{
      const rows=await sessions()
      let folder,id,subject,roots
      if(source==='session'){
        subject=rows.find(r=>r.provider===data.agent && r.id===data.id)
        if(!subject?.workspace)throw Error('未找到会话工作目录')
        folder=subject.workspace
      }else{
        roots=await call('git','git.cleanup.roots',data.folder)
        folder=data.folder
        id=data.id
      }
      let p
      try{p=await call('git','git.cleanup.preview',folder,id)}
      catch(e){
        if(!roots)throw e
        const related=[...(relate(rows,roots.trees).get(id)?.values()||[])]
        publish({phase:'protected',busy:false,text:e.message,rows:related,main:folder})
        return
      }
      const related=group(p,rows)
      if(subject && subject.recordedBranch && subject.recordedBranch!==p.candidate.name)
        throw Error('会话记录分支与当前工作树不一致，已保护资源')
      if(subject&&!related.some(r=>r.key===subject.key))throw Error('工作树已切换，无法确认会话归属')
      let block=p.readOnly||!p.token ? p.block || '关联审查仅供查看，当前分支服务未授权执行。' : ''
      const revisions=new Map()
      if(!block)try{await check(related,revisions)}catch(e){block=e.message}
      const reviewId=randomUUID()
      plan={...p,rows:related,block,reviewId,revisions}
      const {name,local,detached,remotes}=p.candidate
      publish({phase:'ready',busy:false,reviewId,text:'审查清理范围',rows:related,block,main:p.main,name,local,detached,
        selected:subject?[subject.key]:[],remotes:remotes.map(r=>r.remote)})
    }catch(e){publish({phase:'error',busy:false,text:e.message})}
  }
  function line(text){publish({text,steps:[...state.steps,text]})}
  async function execute({reviewId,ids,remotes,permanent}){
    const p=plan
    if(!p||state.busy||p.reviewId!==reviewId||typeof permanent!=='boolean')throw Error('审查已失效')
    assertGroup(p,ids)
    plan=null
    publish({busy:true,phase:'running',text:'等待系统确认…',permanent})
    let expected=p.rows
    const refresh=async()=>{
      const current=group(p,await sessions())
      if(fingerprint(current)!==fingerprint(expected))throw Error('关联会话发生变化，请重新审查')
      await check(current,p.revisions)
    }
    const change=async(s,action)=>{
      if(!await call('session','harness-change',s.provider,s.id,action,s.updatedAt))throw Error('已取消，后续步骤未执行')
      line((action==='delete'?'已永久删除 · ':'已归档 · ')+s.title)
    }
    try{
      stage={token:p.token,archive:async()=>{
        await refresh()
        for(const s of p.rows.filter(s=>!s.archived)){
          await change(s,'archive')
          p.revisions.delete(s.key)
          const current=group(p,await sessions())
          const updated=current.find(r=>r.key===s.key)
          if(!updated?.archived || updated.canonical!==s.canonical || updated.title!==s.title ||
            fingerprint(current.filter(r=>r.key!==s.key))!==fingerprint(expected.filter(r=>r.key!==s.key)))throw Error('归档结果或关联组发生变化，请复核')
          expected=current
        }
        await refresh()
        stage.archived=true
        line('会话已复核，正在检查 Git 资源')
        return true
      },check:async()=>{await refresh();stage.checked=true;return true}}
      const result=await call('git','git.cleanup.execute',p.token,remotes)
      if(!stage.archived || !result || (!result.removedByAgent && !stage.checked))throw Error('无法确认关联任务结果')
      line(result.removedByAgent?'工作树已由原应用移除':'Git 清理完成')
      if(permanent)for(const s of [...expected]){
        await refresh()
        await change(s,'delete')
        expected=expected.filter(r=>r.key!==s.key)
      }
      publish({phase:'done',text:'清理完成',busy:false,current:null})
    }catch(e){publish({phase:'error',busy:false,text:e.message,current:null})}
    finally{stage=null}
  }
  return {review,counts,execute,get state(){return state},
    progress(items){
      if(!stage)return
      const current=items.find(t=>!t.ended && key(t.repo)===key(state.main))?.current
      if(current)publish({current,text:current.label||'正在检查 Git 状态'})
    },
    async gate(action,token){
      if(!stage||stage.token!==token)throw Error('无效审查')
      if(action==='linked-archive'&&!stage.started){stage.started=true;return stage.archive()}
      if(action==='linked-check'&&stage.archived&&!stage.checked)return stage.check()
      throw Error('清理顺序异常')
    }}
}
module.exports={createLinked,relate,assertGroup}
