const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')

const sessionId='20000000-4444-4444-aaaa-111111111111'
exports.seed=legacy=>{
  // Optional integration with a local Codex CLI in the disposable smoke home.
  if(process.env.HD_TEST_CODEX==='1'){
    const timestamp=new Date().toISOString(), stamp=timestamp.slice(0,19).replaceAll(':','-')
    const folder=path.join(process.env.CODEX_HOME,'sessions',...stamp.slice(0,10).split('-'))
    fs.mkdirSync(folder,{recursive:true})
    const rows=[
      {type:'session_meta',payload:{id:sessionId,timestamp,cwd:folder,originator:'codex_exec',cli_version:'0.178.0',source:'cli',model_provider:'openai'}},
      {type:'event_msg',payload:{type:'task_started',turn_id:sessionId,started_at:Math.floor(Date.now()/1000)}},
      {type:'event_msg',payload:{type:'user_message',message:'fixture'}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'fixture'}]}},
      {type:'response_item',payload:{type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'Codex fixture response'}]}},
      {type:'event_msg',payload:{type:'agent_message',message:'Codex fixture response',phase:'final_answer'}},
      {type:'event_msg',payload:{type:'task_complete',turn_id:sessionId,last_agent_message:'Codex fixture response',completed_at:Math.floor(Date.now()/1000)}}
    ]
    fs.writeFileSync(path.join(folder,'rollout-'+stamp+'-'+sessionId+'.jsonl'),rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n')
  }
  fs.mkdirSync(path.dirname(legacy),{recursive:true})
  fs.writeFileSync(legacy,JSON.stringify({repos:[],updates:{autoDownload:false,autoInstall:true}}))
}
exports.run=async({win,live,host,catalog,desk,dir,config,legacy,installed,updateOnePlugin,previews,pet})=>{
  const state=()=>host('state')
  if(desk){
    assert.equal((await state()).settings.updates.autoDownload,false)
    assert.ok(catalog.filter(x=>x.builtin).every(x=>installed[x.id]?.enabled))
    if(pet){
      assert.equal(pet.state().enabled,false)
      await host('select','settings')
      await host('pet','enabled',true)
      pet.event('harness-sessions','测试会话',{taskId:'fixture',status:'failed'})
      assert.ok(pet.state().items.some(x=>x.source==='测试会话'))
      await host('pet','plugin-alert',{id:'harness-sessions',enabled:false})
      assert.ok(!pet.state().items.some(x=>x.source==='测试会话'))
      assert.equal(pet.state().pluginAlerts['harness-sessions'],false)
      assert.equal(JSON.parse(fs.readFileSync(path.join(config,'assistant','settings.json'),'utf8')).pluginAlerts['harness-sessions'],false)
      pet.event('harness-sessions','测试会话',{taskId:'fixture',status:'failed'})
      assert.ok(!pet.state().items.some(x=>x.source==='测试会话'))
      await host('pet','plugin-alert',{id:'harness-sessions',enabled:true})
      assert.notEqual(pet.state().pluginAlerts['harness-sessions'],false)
      pet.event('harness-sessions','测试会话',{taskId:'fixture',status:'failed'})
      assert.ok(pet.state().items.some(x=>x.source==='测试会话'))
      pet.event('harness-sessions','测试会话',{taskId:'fixture',status:'cancelled'})
      const overlay=pet.window()
      assert.ok(overlay,pet.state().notice)
      const js=script=>overlay.webContents.executeJavaScript(script)
      assert.equal(await js('typeof require'),'undefined')
      await host('pet','size',80)
      pet.tasks('git-branch-manager',[{id:'fixture',repo:'private-folder',processed:2,total:4}])
      const id=sessionId
      const folder=path.join(process.env.LOCALAPPDATA,'hmck','harness-sessions','codex-events')
      fs.mkdirSync(folder,{recursive:true})
      fs.writeFileSync(path.join(folder,id+'.json'),JSON.stringify({live:'waiting',at:Date.now()}))
      for(let i=0;i<60&&!(await js("document.getElementById('summary').innerText.includes('Codex') && image.naturalWidth===1536"));i++)await delay(80)
      assert.equal(await js("document.getElementById('summary').textContent"),'Codex · 等待确认')
      assert.equal(await js("document.querySelector('canvas').style.width"),'80px')
      assert.equal(await js("document.querySelector('#list').textContent.includes('50%')"),true)
      assert.equal(await js("document.querySelector('#list').textContent.includes('private-folder')"),false)
      assert.equal(await js("image.naturalWidth"),1536)
      assert.equal(await js("ctx.getImageData(0,0,192,208).data.some((n,i)=>i%4===3 && n>128)"),true)
      assert.equal(await js("hit(pos.x-39,pos.y-42)"),false)
      assert.equal(await js("hit(pos.x,pos.y)"),true)
      assert.equal(await js("document.getElementById('bubble').hidden"),false)
      assert.equal(await win.webContents.executeJavaScript("!!document.querySelector('.pet-intro input:checked')"),true)
      if(process.env.HD_PET_PREVIEW){
        async function capture(w,name){
          await w.webContents.executeJavaScript("document.getAnimations().forEach(a=>{if(a.effect.getTiming().iterations!==Infinity)a.finish()})")
          w.webContents.invalidate()
          await w.webContents.capturePage(undefined,{stayHidden:true})
          await delay(350)
          const png=await w.webContents.capturePage(undefined,{stayHidden:true})
          fs.writeFileSync(path.join(process.env.HD_PET_PREVIEW,name+'.png'),png.resize({width:w.getBounds().width}).toPNG())
        }
        await capture(overlay,'bubble')
        await js('toggle()')
        await capture(overlay,'inbox')
        await capture(win,'settings')
        await js('toggle()')
      }
      const sessionWC=live.get('harness-sessions').view.webContents
      await sessionWC.executeJavaScript("window.desk.on('project',ctx=>{window.selectedFromPet=ctx.id;window.petContext=ctx});void 0")
      await js("document.getElementById('summary').click()")
      for(let i=0;i<60&&(await state()).active!=='harness-sessions';i++)await delay(60)
      assert.equal((await state()).active,'harness-sessions')
      for(let i=0;i<40&&!(await sessionWC.executeJavaScript('window.selectedFromPet'));i++)await delay(50)
      assert.equal(await sessionWC.executeJavaScript('window.selectedFromPet'),id)
      assert.equal(await sessionWC.executeJavaScript('window.petContext.agent'),'codex')
      if(process.env.HD_TEST_CODEX==='1'){
        const read=()=>sessionWC.executeJavaScript("document.querySelector('.session-reader-scroll')?.innerText.includes('Codex fixture response')")
        for(let i=0;i<150&&!await read();i++)await delay(80)
        assert.ok(await read(),'Codex session body not loaded')
      }
      const logs=path.join(process.env.CLAUDE_CONFIG_DIR,'projects','fixture')
      fs.mkdirSync(logs,{recursive:true})
      const common={sessionId:id,cwd:logs,timestamp:new Date().toISOString(),isSidechain:false}
      const first=require('node:crypto').randomUUID()
      fs.writeFileSync(path.join(logs,id+'.jsonl'),[
        {...common,type:'user',uuid:first,parentUuid:null,message:{role:'user',content:'Fixture request'}},
        {...common,type:'assistant',uuid:require('node:crypto').randomUUID(),parentUuid:first,
          message:{role:'assistant',content:[{type:'text',text:'Fixture response'}],stop_reason:'end_turn'}}
      ].map(x=>JSON.stringify(x)).join('\n')+'\n')
      const claude=path.join(path.dirname(folder),'claude-events')
      for(const [live,label] of [['waiting','等待确认'],['done','本轮结束'],['failed','执行失败']]){
        fs.writeFileSync(path.join(claude,id+'.json'),JSON.stringify({live,at:Date.now()}))
        const expected='Claude Code · '+label
        for(let i=0;i<60&&await js("document.getElementById('summary').textContent")!==expected;i++)await delay(50)
        assert.equal(await js("document.getElementById('summary').textContent"),expected)
      }
      await js("document.getElementById('summary').click()")
      for(let i=0;i<60&&await sessionWC.executeJavaScript('window.petContext.agent')!=='claude';i++)await delay(50)
      assert.deepEqual(await sessionWC.executeJavaScript('window.petContext'),{agent:'claude',id,fromTray:true,fromPet:true})
      const opened=()=>sessionWC.executeJavaScript("document.querySelector('.session-reader-scroll')?.innerText.includes('Fixture response')")
      for(let i=0;i<150&&!await opened();i++)await delay(80)
      assert.equal(await opened(),true,'message must open the session body')
      const sessions=live.get('harness-sessions')
      if(sessions.manifest.methods.includes('session.reminder')){
        const source={provider:'claude',id,title:'Fixture'}
        const {revision}=await sessions.service.call('notebook','get',source)
        await sessions.service.call('notebook','save',source,{revision,body:'- [ ] private-note-body'})
        if(sessions.manifest.methods.includes('note-copy-image')){
          const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
          const src=await sessions.service.call('notebook','image',source,{ext:'png',base64:png})
          const {clipboard}=require('electron'),original=clipboard.write
          let copied=null
          const fake=async items=>{copied=Buffer.from(await (await items[0].getType('image/png')).arrayBuffer())}
          try{
            clipboard.write=fake
            assert.equal(clipboard.write,fake,'smoke must not modify the system clipboard')
            await sessions.service.call('note-copy-image',source,src,png)
            assert.equal(copied?.toString('base64'),png)
          }finally{clipboard.write=original}
          console.log('HD image clipboard host and session worker passed')
        }
        if(sessions.manifest.methods.includes('session.context')){
          await host('pet','awareness',true)
          const target={id:'0x100',pid:4242,appName:'Fixture Editor',title:'Fixture'}
          await pet.testForeground(target)
          for(let i=0;i<80&&!pet.state().context?.canChoose;i++)await delay(50)
          assert.equal(pet.state().context.app,'Fixture Editor')
          await js("if(document.getElementById('card').hidden)toggle()")
          for(let i=0;i<80&&await js("document.getElementById('context-choose').hidden");i++)await delay(50)
          assert.equal(await js("document.getElementById('context-app').textContent"),'当前应用 · Fixture Editor')
          const activeBeforePicker=(await state()).active
          await js("document.getElementById('context-choose').click()")
          for(let i=0;i<80&&!pet.state().context?.choosing;i++)await delay(50)
          assert.equal(pet.state().context.choosing,true)
          assert.equal((await state()).active,activeBeforePicker,'manual selection must not open HD settings')
          assert.equal(await js("document.getElementById('context-picker').hidden"),false)
          for(let i=0;i<100&&!pet.state().context?.choices.some(s=>s.provider==='claude'&&s.id===id);i++)await delay(50)
          assert.ok(pet.state().context.choices.some(s=>s.provider==='claude'&&s.id===id),'real session worker provides manual choices')
          for(let i=0;i<80&&!await js("!!document.querySelector('#context-results button')");i++)await delay(50)
          const searchUI=value=>js(`(()=>{const e=document.getElementById('context-query');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`)
          await searchUI('不存在的隔离会话')
          for(let i=0;i<100&&(pet.state().context.searchQuery!=='不存在的隔离会话'||pet.state().context.searching);i++)await delay(50)
          assert.equal(pet.state().context.choices.length,0,'manual picker filters the real session catalog')
          await searchUI('Fixture')
          for(let i=0;i<100&&!(await js("!![...document.querySelectorAll('#context-results button')].find(b=>b.textContent.includes('claude'))"));i++)await delay(50)
          assert.equal(await js("!![...document.querySelectorAll('#context-results button')].find(b=>b.textContent.includes('claude'))"),true)
          if(process.env.HD_PET_PREVIEW)fs.writeFileSync(path.join(process.env.HD_PET_PREVIEW,'picker.png'),(await overlay.webContents.capturePage()).toPNG())
          await js("[...document.querySelectorAll('#context-results button')].find(b=>b.textContent.includes('claude')).click()")
          for(let i=0;i<100&&!pet.state().context?.bound;i++)await delay(50)
          assert.equal(pet.state().context.bound,true)
          assert.equal((await state()).active,activeBeforePicker,'binding must stay in the desktop pet')
          await pet.testForeground(target)
          for(let i=0;i<100&&pet.state().context?.match?.source!=='manual';i++)await delay(50)
          assert.equal(pet.state().context.match.todoCount,1)
          assert.equal(pet.state().context.match.title,'')
          assert.ok(!JSON.stringify(pet.state()).includes('private-note-body'))
          for(let i=0;i<80&&!(await js("document.getElementById('context-session').textContent")).includes('手动关联');i++)await delay(50)
          assert.match(await js("document.getElementById('context-session').textContent"),/手动关联.*1 项待办/)
          await js("if(!document.getElementById('card').hidden)toggle()")
          for(let i=0;i<80&&!(await js("document.getElementById('summary').textContent")).includes('当前会话');i++)await delay(50)
          assert.equal(await js("document.getElementById('summary').textContent"),'当前会话 · 1 项待办')
          assert.equal(await js("document.getElementById('bubble').hidden"),false)
          await js("document.getElementById('summary').click()")
          for(let i=0;i<100&&(await state()).active!=='harness-sessions';i++)await delay(50)
          assert.equal((await state()).active,'harness-sessions')
          for(let i=0;i<100&&await sessionWC.executeJavaScript('window.petContext?.agent')!=='claude';i++)await delay(50)
          await sessionWC.executeJavaScript("Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});true")
          await sessionWC.executeJavaScript(`window.desk.invoke('pet-selection',{provider:'claude',id:${JSON.stringify(id)}})`)
          await pet.testForeground({id:'desk',pid:process.pid,appName:'Harness Desk',title:'Fixture Desk'})
          for(let i=0;i<100&&pet.state().context?.match?.source!=='desk';i++)await delay(50)
          assert.equal(pet.state().context.match?.source,'desk')
          assert.equal(pet.state().context.match.todoCount,1)
          await host('pet','awareness',false)
          console.log('Pet context: real worker, manual picker, selected session and private note summary passed')
        }
        const listed=await sessionWC.executeJavaScript("window.desk.invoke('notebook','list',{},null)")
        assert.equal(listed[0].items[0].done,false)
        const trigger=()=>fs.writeFileSync(path.join(claude,id+'.json'),JSON.stringify({live:'done',at:Date.now(),turnId:require('node:crypto').randomUUID()}))
        trigger()
        const bubble=()=>js("document.getElementById('summary').textContent")
        for(let i=0;i<100&&!(await bubble()).includes('1 项待办');i++)await delay(50)
        assert.match(await bubble(),/1 项待办/)
        assert.ok(!JSON.stringify(pet.state()).includes('private-note-body'))
        await js("document.getElementById('summary').click()")
        const task=()=>sessionWC.executeJavaScript("!!document.querySelector('.notebook:not([hidden]) input[type=checkbox]')")
        for(let i=0;i<100&&!await task();i++)await delay(50)
        assert.ok(await task(),'pet opens notes in the matching conversation')
        assert.equal(await sessionWC.executeJavaScript('window.petContext.focusNote'),true)
        await sessionWC.executeJavaScript("document.querySelector('.note-task input').click()")
        const remaining=()=>sessions.service.call('session.reminder','claude',id)
        for(let i=0;i<100&&await remaining();i++)await delay(50)
        assert.equal(await remaining(),null)
        trigger()
        for(let i=0;i<100&&!(await bubble()).includes('本轮结束');i++)await delay(50)
        assert.equal(await bubble(),'Claude Code · 本轮结束')
        await pet.action('read',pet.state().items.find(item=>item.source==='Claude Code').id)
        const agy={provider:'antigravity',id,title:'Fixture'}
        const initial=await sessions.service.call('notebook','get',agy)
        await sessions.service.call('notebook','save',agy,{revision:initial.revision,body:'private plain text'})
        const observer=require(path.join(__dirname,'../bundled/harness-sessions/electron/antigravity-hook.cjs'))
        await observer.record({conversationId:id,rootConversationId:id,hookEventName:'Stop',fullyIdle:true,terminationReason:'NO_TOOL_CALL'})
        for(let i=0;i<120&&!(await bubble()).includes('查看笔记');i++)await delay(50)
        assert.equal(await bubble(),'Antigravity · 本轮结束 · 查看笔记')
        for(let i=0;i<50&&await sessions.service.call('session.reminder','antigravity',id);i++)await delay(50)
        assert.equal(await sessions.service.call('session.reminder','antigravity',id),null,'plain revision prompted only once')
        console.log('Notes: real worker, private pet alert, deep link and task suppression passed')
      }
      await host('pet','enabled',false)
      assert.ok(overlay.isDestroyed())
      assert.equal(pet.state().items.length,0)
      console.log('Pet: hidden overlay, sprite, hook, privacy, progress, navigation and disposal passed')
    }
  }
  for(const {id} of catalog.filter(x=>installed[x.id]?.enabled)){
    await host('select',id)
    const t=live.get(id)
    assert.ok(t,(await state()).tools.find(x=>x.id===id).error||id)
    const wc=t.view.webContents
    assert.equal(await wc.executeJavaScript('typeof require'),'undefined')
    const text=await wc.executeJavaScript('document.body.innerText')
    console.log(id,text.slice(0,70))
    if(desk && t.manifest.contributes?.linkedCleanup===1){
      assert.equal(await wc.executeJavaScript('typeof window.desk.linked'),'function')
      await assert.rejects(wc.executeJavaScript("window.desk.invoke('session.associations')"))
      if(t.manifest.contributes?.provides==='session' && [...live.values()].some(x=>x.manifest.contributes?.provides==='git'&&x.manifest.contributes.linkedCleanup===1)){
        await wc.executeJavaScript("window.desk.linked('review',{agent:'codex',id:'missing-session'})")
        for(let i=0;i<40&&!await win.webContents.executeJavaScript("!!document.querySelector('.linked .error')");i++)await delay(100)
        assert.equal((await state()).linked.phase,'error')
        assert.ok(await win.webContents.executeJavaScript("!!document.querySelector('.linked .error')"))
        await host('select',id)
      }
    }
    if(t.manifest.entries?.tui&&t.manifest.methods.includes('GetStats')){
      const folder=path.join(process.env.CODEX_HOME,'sessions')
      fs.mkdirSync(folder,{recursive:true})
      const record={timestamp:new Date().toISOString(),type:'response_item',payload:{type:'function_call',call_id:'c1',name:'shell_command',arguments:JSON.stringify({command:'cat /local/skills/fixture-review/SKILL.md'})}}
      fs.writeFileSync(path.join(folder,'test.jsonl'),[
        {type:'session_meta',payload:{id:'synthetic',cwd:fs.realpathSync.native(folder)}},
        {type:'event_msg',payload:{type:'task_started',turn_id:'turn1'}},record,record
      ].map(row=>JSON.stringify(row)).join('\n'))
      // Disabled buttons ignore click() while the initial scan is in flight.
      const ready=()=>wc.executeJavaScript("!document.getElementById('refresh').disabled")
      for(let i=0;i<150&&!(await ready());i++)await delay(100)
      assert.ok(await ready(),'Initial scan did not finish')
      await wc.executeJavaScript("document.getElementById('refresh').click()")
      for(let i=0;i<50;i++){
        if(await wc.executeJavaScript("document.getElementById('total').textContent==='1'"))break
        await delay(100)
      }
      assert.equal(await wc.executeJavaScript("document.getElementById('total').textContent"),'1',
        await wc.executeJavaScript("document.getElementById('status').textContent"))
      const {execFileSync}=require('node:child_process')
      const cli=path.resolve(__dirname,'../bundled',id,'cli.cjs')
      const stats=JSON.parse(execFileSync('node',[cli,'rank','--project',fs.realpathSync.native(folder),'--json'],{encoding:'utf8',windowsHide:true}))
      assert.equal(stats.Total,1)
      assert.equal(stats.Ranks[0].Skill,'fixture-review')
      assert.equal(JSON.parse(execFileSync('node',[cli,'rank','--project',process.env.CODEX_HOME,'--json'],{encoding:'utf8',windowsHide:true})).Total,0)
    }
    if(t.manifest.entries?.tui){
      const tab=await host('terminal',id)
      await delay(1400)
      const view=win.webContents
      const read=()=>view.executeJavaScript("document.querySelector('.terminal-pane:not([hidden]) .xterm-rows')?.textContent || ''")
      let output=''
      for(let i=0;i<50;i++){
        output=await read()
        if(output.includes('搜索'))break
        await delay(200)
      }
      if(t.manifest.methods.includes('GetStats')){
        for(let i=0;i<60&&!output.includes('fixture-review');i++){await delay(100);output=await read()}
        assert.match(output,/1\s+fixture-review/)
        console.log('Three surfaces agree on one synthetic turn; adjacent project excluded')
      }
      assert.match(output,/搜索/,id+' terminal: '+output.slice(0,150))
      await host('select','settings')
      await host('select','terminal')
      assert.match(await read(),/搜索/)
      assert.equal(await host('close-terminal',tab),true)
      await host('select',id)
      console.log('Terminal navigation, keyboard surface and shutdown passed:',id)
    }
    if(t.manifest.contributes?.schedule){
      assert.ok(fs.existsSync(path.join(config,id,'settings.json')))
      assert.equal((await t.service.call('initial')).config.repos.length,0)
      assert.match(text,/同步/)
    }
    if(t.manifest.contributes?.migrateMode){
      assert.match(text,/本机会话/)
      await t.service.call('mode',false)
      assert.equal(await t.service.call('mode'),false)
      await t.service.call('harness-recent')
    }
    if(t.manifest.methods.includes('GetStats')){
      await t.service.call('Scan','','')
      assert.equal((await t.service.call('GetStats',{})).Total,t.manifest.entries?.tui?1:0)
      assert.match(text,/排行/)
    }
    await host('select','settings')
    for(const theme of ['dark','light','system'])await host('setting','theme',theme)
    win.setSize(980,650)
    await host('select',id)
    assert.equal(live.get(id).view.webContents,wc)
    assert.ok(t.view.getBounds().width>=880)
    if(desk){
      await host('select','plugins')
      for(let i=0;live.get(id)?.service.pending.size && i<150;i++)await delay(100)
      await host('disable',id)
      assert.equal(live.has(id),false)
      await host('enable',id)
      for(let i=0;live.get(id)?.service.pending.size && i<150;i++)await delay(100)
      await host('remove',id)
      assert.equal(live.has(id),false)
      await host('install',id)
      assert.ok(live.get(id))
    }
  }
  if(desk){
    // Only run explicitly supplied, checksum-pinned terminal packages in an isolated home.
    if(process.env.HD_TERMINAL_ZIPS){
      const home=process.env.USERPROFILE
      fs.writeFileSync(path.join(home,'.npmrc'),'# empty profile\n')
      const rows=catalog.filter(t=>t.nativeTui)
      assert.ok(rows.length)
      for(const entry of rows){
        const {id}=entry
        const bytes=fs.readFileSync(path.join(process.env.HD_TERMINAL_ZIPS,id+'-plugin.zip'))
        exports.download=()=>bytes
        await host('install',id)
        await host('select',id)
        const view=live.get(id).view.webContents
        const guide=()=>view.executeJavaScript('document.body.innerText')
        for(let i=0;i<60&&!(await guide()).includes('校验通过');i++)await delay(100)
        assert.match(await guide(),/程序校验通过/)
        const tab=await host('terminal',id)
        const wc=win.webContents
        const read=()=>wc.executeJavaScript("document.querySelector('.terminal-pane:not([hidden]) .xterm-rows')?.textContent || ''")
        for(let i=0;i<100&&!(await read()).includes('Harness Desk');i++)await delay(100)
        assert.match(await read(),/Harness Desk/)
        await assert.rejects(host('disable',id),/关闭/)
        await host('select','plugins')
        await host('select','terminal')
        await wc.executeJavaScript("window.host.send("+JSON.stringify(tab)+",{input:'\\x1b'})")
        for(let i=0;i<60&&!(await read()).includes('已退出');i++)await delay(100)
        assert.match(await read(),/已退出\s*·\s*0/)
        await host('select','plugins')
        await host('lock',id)
        await assert.rejects(host('install',id),/锁定/)
        await host('unlock',id)
        await host('disable',id)
        await host('enable',id)
        await host('remove',id)
        assert.equal(live.has(id),false)
        console.log(id,'embedded terminal, tab retention, Esc and lifecycle passed')
      }
    }
    // Exercise the real update transaction using a local protocol fixture.
    const entry={id:'sample-tool',name:'Example',version:'1.0.0'}
    catalog.push(entry)
    const Zip=require('adm-zip')
    function release(version,valid,permissions=[]){
      entry.version=version
      const z=new Zip()
      const m={...entry,engines:{harnessDesk:'^1'},methods:['version'],permissions,
        backend:'index.cjs',ui:'index.html',icon:'icon.svg'}
      z.addFile('plugin.json',Buffer.from(JSON.stringify(m)))
      z.addFile('index.html',Buffer.from('<body>test</body>'))
      z.addFile('icon.svg',Buffer.from('<svg/>'))
      z.addFile('index.cjs',Buffer.from(valid?
        "exports.start=async({handle})=>{handle('version',()=>require('./plugin.json').version)}":
        "exports.start=async()=>{throw Error('startup failed')}"))
      const bytes=z.toBuffer()
      entry.sha256=require('node:crypto').createHash('sha256').update(bytes).digest('hex')
      exports.download=()=>bytes
    }
    release('1.0.0',true)
    await host('install',entry.id)
    release('1.1.0',true)
    const power=require('electron').powerMonitor
    const idle=power.getSystemIdleTime,realReady=previews.ready
    try{
      power.getSystemIdleTime=()=>301
      await updateOnePlugin([entry])
      assert.equal(installed[entry.id].version,'1.0.0')
      await host('setting','autoPlugins',true)
      power.getSystemIdleTime=()=>20
      await updateOnePlugin([entry])
      assert.equal(installed[entry.id].version,'1.0.0')
      power.getSystemIdleTime=()=>301
      previews.record(entry.id,entry.version)
      await updateOnePlugin([entry])
      assert.equal(installed[entry.id].version,'1.0.0')
      previews.ready=()=>true
      await updateOnePlugin([entry])
      assert.equal((await state()).tools.find(t=>t.id===entry.id).progress.phase,'done')
      release('1.2.0',true,['copy'])
      await updateOnePlugin([entry])
      assert.match((await state()).tools.find(t=>t.id===entry.id).progress.text,/额外权限/)
      assert.equal(installed[entry.id].version,'1.1.0')
    }finally{
      power.getSystemIdleTime=idle
      previews.ready=realReady
      await host('setting','autoPlugins',false)
    }
    assert.equal(await live.get(entry.id).service.call('version'),'1.1.0')
    release('1.2.0',false)
    await assert.rejects(host('install',entry.id),/未切换版本/)
    assert.equal(await live.get(entry.id).service.call('version'),'1.1.0')
    assert.equal(installed[entry.id].version,'1.1.0')
    assert.equal((await state()).tools.find(t=>t.id===entry.id).progress.phase,'error')
    assert.equal((await state()).pluginJob,'')
    console.log('Plugin update and recovery passed')
    const example=catalog.find(x=>x.web)
    if(example){
      const fixture=path.resolve(__dirname,'../examples/text-count/plugin.zip')
      const original=fs.readFileSync(fixture)
      exports.download=()=>original
      await host('install',example.id)
      await host('select',example.id)
      const first=live.get(example.id).view.webContents
      assert.equal(await first.executeJavaScript('typeof require'),'undefined')
      assert.equal(await first.executeJavaScript('typeof desk.ready'),'function')
      assert.equal(await first.executeJavaScript("fetch('https://example.invalid').then(()=>false,()=>true)"),true)
      await assert.rejects(live.get(example.id).service.call('clipboard.write','test'),/未授权/)
      await host('select','plugins')
      await host('disable',example.id)
      assert.ok(first.isDestroyed())
      await host('enable',example.id)
      function webRelease(version,ok){
        const z=new Zip(original)
        const m=JSON.parse(z.readAsText('plugin.json'))
        m.version=example.version=version
        z.updateFile('plugin.json',Buffer.from(JSON.stringify(m)))
        if(!ok)z.updateFile('index.html',Buffer.from('<body>broken</body>'))
        const data=z.toBuffer()
        example.sha256=require('node:crypto').createHash('sha256').update(data).digest('hex')
        exports.download=()=>data
      }
      webRelease('1.1.0',true)
      await host('lock',example.id)
      await assert.rejects(host('install',example.id),/锁定/)
      await host('lock',example.id)
      await host('install',example.id)
      webRelease('1.2.0',false)
      await assert.rejects(host('install',example.id),/未切换版本/)
      assert.equal(live.get(example.id).manifest.version,'1.1.0')
      await host('remove',example.id)
      assert.equal(live.has(example.id),false)
      console.log('Web sandbox, permissions, lock, rollback and disposal passed')
    }
  }
  await delay(200)
  console.log('Smoke checks passed')
}

// Smoke-only: exercise a real checksum-pinned notification plugin without opening its UI.
exports.loginFixture=()=>{
  let state={openAtLogin:false}
  return {getLoginItemSettings:()=>state,setLoginItemSettings:opts=>{state=opts}}
}
exports.seedBackground=({catalog,installed,pluginDir,config})=>{
  assert.ok(path.basename(process.env.USERPROFILE).startsWith('hmck-test-'))
  assert.equal(path.join(process.env.USERPROFILE,'.config','hmck'),config)
  const entry=catalog.find(t=>t.nativeTui&&t.id===(process.env.HD_BACKGROUND_ID||'npm-token'))
  assert.ok(entry)
  const {id,version}=entry
  const fixture={...entry,sha256:process.env.HD_BACKGROUND_SHA256||entry.sha256}
  const manifest=require('./catalog.cjs').unpack(fs.readFileSync(process.env.HD_BACKGROUND_ZIP),fixture,path.join(pluginDir,id,version))
  assert.ok(manifest.contributes.events.includes('assistant'))
  installed[id]={version,local:true,enabled:true}
  const root=path.join(config,'assistant')
  fs.mkdirSync(root,{recursive:true})
  fs.writeFileSync(path.join(root,'settings.json'),JSON.stringify({enabled:true}))
  const dir=path.join(process.env.APPDATA,id)
  fs.mkdirSync(dir,{recursive:true})
  const exp=id==='argo-token'?Math.floor(Date.now()/1000)+600:1
  const token='fixture.'+Buffer.from(JSON.stringify({exp})).toString('base64url')+'.fixture'
  const home=process.env.USERPROFILE
  if(id==='argo-token'){
    fs.mkdirSync(path.join(home,'.argocd'),{recursive:true})
    fs.writeFileSync(path.join(home,'.argocd','token'),token)
    // This HTTP address must never be contacted by the background checker.
    fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({server:'http://example.invalid'}))
  }else if(id==='kube-token'){
    fs.mkdirSync(path.join(home,'.kube'),{recursive:true})
    fs.writeFileSync(path.join(home,'.kube','config'),JSON.stringify({users:[{name:'fixture',user:{token}}]}))
  }else fs.writeFileSync(path.join(dir,'last-refresh-failed'),'')
}
exports.checkBackground=async({win,live,host,pet,terminals})=>{
  const tool=[...live.values()].find(t=>t.service&&!t.view)
  assert.ok(tool)
  const {id,name}=tool.manifest
  await host('select','settings')
  for(let i=0;i<100;i++){
    if((await pet.window().webContents.executeJavaScript("document.querySelector('#list').textContent")).includes(name))break
    await delay(100)
  }
  assert.ok((await pet.window().webContents.executeJavaScript("document.querySelector('#list').textContent")).includes(name))
  const alert=pet.state().items.find(x=>x.source===name)
  assert.equal(alert.bubble,true)
  if(id==='argo-token')assert.equal(alert.label,'凭据即将到期')
  if(id==='kube-token')assert.equal(alert.label,'其他凭据异常')
  assert.equal(tool.view,undefined)
  assert.equal(win.isVisible(),false)
  const toggle=click=>win.webContents.executeJavaScript('document.querySelector("[aria-label=开机自启]").'+(click?'click()':'checked'))
  assert.equal(await toggle(false),false)
  for(const expected of [true,false]){
    await toggle(true)
    for(let i=0;i<30&&(await host('state')).autoStart!==expected;i++)await delay(50)
    assert.equal((await host('state')).autoStart,expected)
    await delay(80)
    assert.equal(await toggle(false),expected)
  }
  for(let attempt=0;attempt<2;attempt++){
    await host('select','settings')
    await pet.window().webContents.executeJavaScript(
      attempt?"document.querySelector('#list button').click()":"document.querySelector('#summary').click()")
    for(let i=0;i<100;i++){
      if((await host('state')).active==='terminal' && [...terminals.tabs.values()].some(r=>r.pid))break
      await delay(100)
    }
    assert.equal((await host('state')).active,'terminal')
    assert.equal(terminals.tabs.size,1)
    const [record]=terminals.tabs.values()
    assert.equal(record.tab.tool,id)
    assert.ok(record.pid)
    const selected="document.querySelector('.term-tab[data-on=true] button')?.textContent"
    for(let i=0;i<50&&(await win.webContents.executeJavaScript(selected))!==name;i++)await delay(100)
    assert.equal(await win.webContents.executeJavaScript(selected),name)
    const read=()=>win.webContents.executeJavaScript("document.querySelector('.terminal-pane:not([hidden]) .xterm-rows')?.textContent || ''")
    for(let i=0;i<100&&!(await read()).includes('Harness Desk');i++)await delay(100)
    assert.ok((await read()).includes('Harness Desk'),'Expected a running terminal tool, not just a tab')
    assert.equal(tool.view,undefined)
  }
  await terminals.shutdown(id)
  if(id==='argo-token'||id==='kube-token'){
    const file=id==='argo-token'?['.argocd','token']:['.kube','config']
    const fixtureFile=path.join(process.env.USERPROFILE,...file)
    assert.ok(/fixture\.[A-Za-z0-9_-]+\.fixture/.test(fs.readFileSync(fixtureFile,'utf8')))
    fs.unlinkSync(fixtureFile)
    for(let i=0;i<100&&pet.state().items.some(x=>x.source===name);i++)await delay(100)
    assert.ok(!pet.state().items.some(x=>x.source===name))
  }
  await host('select',id)
  assert.equal(live.get(id),tool)
  assert.ok(tool.view)
  assert.equal((await tool.service.call('$status')).clients,1)
  await host('select','settings')
  await host('disable',id)
  assert.equal(live.has(id),false)
  await delay(600)
  await host('enable',id)
  assert.ok(live.get(id).service&&!live.get(id).view)
  await host('disable',id)
  console.log(id,'headless check, pet click, terminal reuse, login toggle, lazy UI and shutdown passed')
}
