const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {createLinked,relate}=require('./linked.cjs')
const main=path.resolve('sample'),wt=path.resolve('wt')
const trees=[{worktree:main,branch:'refs/heads/main'},{worktree:wt,branch:'refs/heads/topic'}]
const session=(provider,workspace=wt)=>({key:provider+':1',id:'1',provider,workspace,title:provider,updatedAt:123,recordedBranch:'topic'})
function fixture(rows,fail=false){
  const actions=[]
  const tool=createLinked({notify(){},call:async(role,method,...args)=>{
    if(method==='session.associations')return {rows:structuredClone(rows),errors:[]}
    if(method==='session.check')return rows.find(r=>r.provider===args[0]).revision||'r'
    if(method==='git.cleanup.roots')return {trees}
    if(method==='git.cleanup.preview')return {trees,main,token:'test',candidate:{id:'branch:topic',name:'topic',local:{worktree:wt},remotes:[]}}
    if(method==='harness-change'){
      actions.push(args[2])
      const s=rows.find(r=>r.provider===args[0])
      if(args[2]==='archive')s.archived=true
      else rows.splice(rows.indexOf(s),1)
      return true
    }
    assert.equal(method,'git.cleanup.execute')
    await tool.gate('linked-archive','test')
    await tool.gate('linked-check','test')
    actions.push('git')
    if(fail)throw Error('denied')
    return {}
  }})
  const review=()=>tool.review('session',{agent:'codex',id:'1'})
  const run=(ids=rows.map(s=>s.key))=>tool.execute({reviewId:tool.state.reviewId,ids,remotes:[],permanent:true})
  return {tool,actions,review,run}
}
test('shared sessions require the whole group and permanent deletion follows Git',async()=>{
 const rows=[session('codex'),session('claude',path.join(wt,'src'))]
 const {tool,actions,review,run}=fixture(rows)
 await review()
 assert.equal(tool.state.rows.length,2)
 await assert.rejects(run([rows[0].key]),/共享/)
 await run()
 assert.deepEqual(actions,['archive','archive','git','delete','delete'])
 assert.equal(tool.state.phase,'done')
})
test('changed group and read-only, busy, historical and pinned sessions fail closed',async()=>{
 for(const s of [session('antigravity'),{...session('claude'),live:'waiting'},{...session('claude'),pinned:true},{...session('claude'),recordedBranch:'old'}]){
   const {tool,review}=fixture([session('codex'),s])
   await review()
   assert.ok(tool.state.block)
 }
 const rows=[session('codex')]
 const {tool,review,actions,run}=fixture(rows)
 await review()
 rows.push(session('claude'))
 await run(['codex:1'])
 assert.equal(tool.state.phase,'error')
 assert.deepEqual(actions,[])
})
test('branch entry respects archives and stops before permanent deletion after a Git failure',async()=>{
 const {tool,actions,run}=fixture([{...session('codex'),archived:true}],true)
 await tool.review('git',{folder:main,id:'branch:topic'})
 await run()
 assert.deepEqual(actions,['git'])
 assert.equal(tool.state.text,'denied')
})
test('same branch elsewhere cannot join, detached tree matches by root',()=>{
 assert.equal(relate([session('codex',wt+'-other')],trees).size,0)
 const detached=[trees[0],{worktree:wt,detached:true,HEAD:'abcd'}]
 assert.ok(relate([{...session('codex'),recordedBranch:null}],detached).has('worktree:'+wt))
})

test('a changed transcript blocks the Git gate even at the same timestamp',async()=>{
 const rows=[session('codex')]
 const {tool,review,run,actions}=fixture(rows)
 await review()
 rows[0].revision='replacement'
 await run()
 assert.equal(tool.state.phase,'error')
 assert.match(tool.state.text,/重新审查/)
 assert.deepEqual(actions,[])
})
