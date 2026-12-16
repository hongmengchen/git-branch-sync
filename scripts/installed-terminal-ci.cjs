// Use the public Windows installer in a disposable VM. No real configuration or accounts.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const {setTimeout:delay} = require('node:timers/promises')
if (process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'win32') throw Error('Hosted Windows only')
const {_electron} = require('playwright-core')
const expected = require('../plugins/index.json').filter(row => row.nativeTui)
async function test(){
  assert.ok(expected.length)
  // Use the disposable runner's Windows profile, as in installed-ci.cjs.
  // Electron also uses Windows known folders outside HOME/APPDATA.
  const home=require('node:os').homedir()
  fs.writeFileSync(path.join(home,'.npmrc'),'# empty profile\n',{flag:'wx'})
  assert.ok(process.env.DESK)
  const app=await _electron.launch({executablePath:process.env.DESK,timeout:45000})
  try{
    const win=await app.firstWindow()
    const call=(...args)=>win.evaluate(args=>window.host.invoke(...args),args)
    // The guide verifies the binary asynchronously on each activation.
    // Wait for the visible result before asking Desk to stop that backend.
    async function verifiedGuide(id){
      for(let i=0;i<80;i++){
        const status=await app.evaluate(async ({webContents},id)=>{
          const guide=webContents.getAllWebContents().find(w=>w.getURL().includes('/'+id+'/'))
          return guide?.executeJavaScript("document.getElementById('status')?.textContent || ''")
        },id)
        if(status?.includes('程序校验通过')){
          const visible=await app.evaluate(async ({webContents},id)=>{
            const guide=webContents.getAllWebContents().find(w=>w.getURL().includes('/'+id+'/'))
            return guide.executeJavaScript("document.querySelector('header img')?.naturalWidth > 0")
          },id)
          assert.ok(visible,id+' header icon')
          return
        }
        if(status?.includes('无法验证'))throw Error(id+' '+status)
        await delay(150)
      }
      throw Error('Timed out verifying '+id)
    }
    await win.waitForFunction(()=>!!window.host)
    for(let n=0;n<80;n++){
      const s=await call('state')
      if(s.active&&!s.working)break
      await delay(400)
    }
    console.log('Desk version',await app.evaluate(({app})=>app.getVersion()))
    await call('setting','onExit',false)
    await call('select','plugins')
    for(let attempt=0;attempt<16;attempt++){
      await call('discover')
      const {tools}=await call('state')
      if(expected.every(row=>tools.some(t=>t.id===row.id&&t.sha256===row.sha256)))break
      if(attempt===15)throw Error('Published index has not propagated')
      await delay(15000)
    }
    for(const {id,name,version} of expected){
      console.log('Installing',id)
      await call('install',id)
      await call('select',id)
      const current=(await call('state')).tools.find(t=>t.id===id)
      assert.equal(current.current,version)
      assert.equal(current.error,undefined)
      assert.ok(current.enabled)
      assert.match(current.art,/^data:image\/svg\+xml;base64,/)
      const icon=Buffer.from(current.art.split(',')[1],'base64').toString()
      assert.ok(icon.includes('<title>'+name+'</title>') && !icon.includes('<text'),id+' navigation icon')
      await verifiedGuide(id)
      await win.getByRole('button',{name:'在终端打开',exact:true}).click()
      const pane=win.locator('.terminal-pane:not([hidden])')
      await win.waitForFunction(()=>document.querySelector('.terminal-pane:not([hidden]) .xterm-rows')?.textContent.includes('Harness Desk'),null,{timeout:15000})
      console.log('Terminal ready',id)
      await assert.rejects(call('disable',id),/关闭/)
      await call('select','plugins')
      await call('select','terminal')
      await pane.locator('.xterm-helper-textarea').focus()
      await win.keyboard.press('Escape')
      await win.waitForFunction(()=>document.querySelector('.terminal-pane:not([hidden]) .xterm-rows')?.textContent.match(/已退出\s*·\s*0/),null,{timeout:15000})
      await win.getByRole('button',{name:'关闭 '+name,exact:true}).click()
      await call('select','plugins')
      await call('lock',id)
      await assert.rejects(call('install',id),/锁定/)
      await call('unlock',id)
      await call('disable',id)
      await call('enable',id)
      await verifiedGuide(id)
      await call('remove',id)
      assert.ok(!(await call('state')).tools.find(t=>t.id===id).current)
      console.log(id,version,'verified discovery, install, embedded TUI, Esc, lock, disable, enable and removal')
    }
    assert.equal(fs.readFileSync(path.join(home,'.npmrc'),'utf8'),'# empty profile\n')
  }finally{
    await app.evaluate(({app})=>app.quit()).catch(()=>{})
    await app.close().catch(()=>{})
  }
}
test().then(()=>process.exit(0),err=>{console.error(err);process.exit(1)})
