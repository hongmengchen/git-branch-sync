// Use only the app's own status endpoint in a disposable hosted runner.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const {setTimeout:delay} = require('node:timers/promises')
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.platform !== 'win32') throw Error('Hosted Windows CI only')
const {_electron} = require('playwright-core')
const host = require('../package.json')
const tool = require('../plugins/index.json').find(x => x.contributes?.schedule)
async function launch(executablePath,version) {
  assert.ok(executablePath)
  const app = await _electron.launch({executablePath,timeout:45000})
  app.process().once('exit',code=>console.log('Main process exited',executablePath,code))
  app.process().stderr.on('data',data=>{
    if(/Error|quit|disconnect/i.test(String(data)))console.log(String(data).slice(0,300))
  })
  await app.evaluate(({app})=>{
    for(const event of ['before-quit','will-quit','quit'])app.on(event,()=>console.error('Lifecycle',event))
  })
  assert.equal(await app.evaluate(({app})=>app.getVersion()),version)
  const win = await app.firstWindow()
  for(let i=0;i<80;i++){
    await delay(500)
    const state = await win.evaluate(()=>window.host?.invoke('state'))
    if(!state || state.working || state.active!==tool.id)continue
    const current=state.tools.find(t=>t.id===tool.id)
    assert.equal(current.error,undefined)
    if(state.desk && process.env.BASELINE){
      assert.equal(current.current,'1.1.0')
      const hostCall=(...args)=>win.evaluate(a=>window.host.invoke(...a),args)
      await hostCall('setting','onExit',false)
      await hostCall('select','plugins')
      for(let tries=0;tries<10;tries++){
        await hostCall('discover')
        const row=(await hostCall('state')).tools.find(t=>t.id===tool.id)
        if(row.newer && row.version===tool.version){
          assert.equal(row.sha256,tool.sha256)
          console.log('Discovered verified release',row.id,row.version,row.sha256)
          break
        }
        if(tries===9)throw Error('New version missing from public index')
        await delay(10000)
      }
      await hostCall('install',tool.id)
      await hostCall('select',tool.id)
      const updated=(await hostCall('state')).tools.find(t=>t.id===tool.id)
      assert.equal(updated.current,tool.version)
      assert.equal(updated.error,undefined)
      console.log('In-app plugin update complete on Desk',version)
    }else assert.equal(current.current,tool.version)
    console.log(state.name,version,'ready')
    return app
  }
  throw Error('Scheduler not ready')
}
function clients(){
  const token=fs.readFileSync(path.join(process.env.LOCALAPPDATA,'hmck',tool.id,'endpoint'),'utf8')
  assert.match(token,/^[a-f0-9-]{36}$/)
  return new Promise((resolve,reject)=>{
    const socket=net.connect('\\\\.\\pipe\\hmck-'+token)
    socket.setTimeout(5000,()=>socket.destroy(Error('Status timed out')))
    socket.on('error',reject)
    socket.once('connect',()=>socket.write(JSON.stringify({protocol:1,id:'probe',method:'$status',args:[]})+'\n'))
    require('node:readline').createInterface({input:socket}).on('error',reject).on('line',line=>{
      const message=JSON.parse(line)
      if(message.id!=='probe')return
      socket.destroy()
      resolve(message.value.clients-1)
    })
  })
}
function fixture(){
  const root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'desk-sync-'))
  const source=path.join(root,'origin'),client=path.join(root,'client')
  const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8'}).trim()
  const commit=()=>git('-C',source,'-c','user.name=CI','-c','user.email=ci@example.com','commit','--allow-empty','-m','advance')
  git('init','-b','main',source)
  commit()
  git('clone',source,client)
  const config=path.join(require('node:os').homedir(),'.config','hmck',tool.id)
  fs.mkdirSync(config,{recursive:true})
  fs.writeFileSync(path.join(config,'settings.json'),JSON.stringify({repos:[{path:client,branch:'main',minutes:1,enabled:false}]}),{flag:'wx'})
  return async app=>{
    const invoke=method=>app.evaluate(async({webContents},[action,folder])=>{
      const wc=webContents.getAllWebContents().find(x=>x.getURL().includes('/git-branch-manager/')&&x.getURL().endsWith('/dist/index.html'))
      if(!wc)throw Error('Git view missing')
      return wc.executeJavaScript('window.desk.invoke('+JSON.stringify(action)+','+JSON.stringify(folder)+')')
    },[method,client])
    for(const action of ['sync','toggle','interval']){
      commit()
      const expected=git('-C',source,'rev-parse','HEAD')
      if(action!=='interval')await invoke(action)
      for(let i=0;i<90;i++){
        await delay(1000)
        const job=(await invoke('initial')).state.jobs[client]
        if(!job.busy && git('-C',client,'rev-parse','HEAD')===expected){
          console.log('Fast-forward verified',action,job.syncResult.message)
          break
        }
        if(i===89)throw Error('No fast-forward on '+action+' '+job.syncResult?.message)
      }
    }
    await invoke('toggle')
  }
}
async function run(){
  const sync=fixture()
  // Branch settings belong to the fixture, no personal repositories are loaded.
  const desk=await launch(process.env.DESK,process.env.BASELINE||host.version)
  assert.equal(await clients(),1)
  const git=await launch(process.env.BRANCH,tool.version)
  assert.equal(await clients(),2)
  await sync(desk)
  await desk.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
  await delay(800)
  assert.equal(await desk.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false)
  assert.equal(await clients(),2)
  console.log('Tray hide retained both clients')
  const deadline=setTimeout(()=>{console.error('Shutdown timed out',desk.process().exitCode,git.process().exitCode);process.exit(1)},45000)
  const closing=desk.close()
  await delay(5000)
  console.log('Owner exit code with another client connected',desk.process().exitCode)
  assert.equal(await clients(),1)
  const alive=await git.evaluate(async({webContents})=>{
    for(const wc of webContents.getAllWebContents()){
      if(wc.getURL().includes('/bundled/')){
        return wc.executeJavaScript("window.desk.invoke('initial').then(r=>!!r.state)")
      }
    }
    return false
  })
  assert.ok(alive)
  console.log('Second client reads from the scheduler after owner exit')
  await Promise.all([closing,git.close()])
  await delay(2500)
  await assert.rejects(clients(),{code:'ENOENT'})
  clearTimeout(deadline)
  console.log('Last exit released the scheduler')
}
run().then(()=>process.exit(0),err=>{console.error(err);process.exit(1)})
