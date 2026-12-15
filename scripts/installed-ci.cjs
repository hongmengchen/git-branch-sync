// Use only the app's own status endpoint in a disposable hosted runner.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const {setTimeout:delay} = require('node:timers/promises')
if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'win32') throw Error('Windows CI only')
const {_electron} = require('playwright-core')
const host = require('../package.json')
const tool = require('../plugins/index.json').find(x => x.contributes?.schedule)
async function launch(executablePath,version) {
  assert.ok(executablePath)
  const app = await _electron.launch({executablePath,timeout:45000})
  assert.equal(await app.evaluate(({app})=>app.getVersion()),version)
  const win = await app.firstWindow()
  for(let i=0;i<80;i++){
    await delay(500)
    const state = await win.evaluate(()=>window.host?.invoke('state'))
    if(!state || state.working || state.active!==tool.id)continue
    const current=state.tools.find(t=>t.id===tool.id)
    assert.equal(current.error,undefined)
    assert.equal(current.current,tool.version)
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
    socket.on('error',err=>err.code==='ENOENT'?resolve(0):reject(err))
    socket.once('connect',()=>socket.write(JSON.stringify({protocol:1,id:'probe',method:'$status',args:[]})+'\n'))
    require('node:readline').createInterface({input:socket}).on('line',line=>{
      const message=JSON.parse(line)
      if(message.id!=='probe')return
      socket.destroy()
      resolve(message.value.clients-1)
    })
  })
}
async function quit(app) {
  const closed=app.waitForEvent('close',{timeout:30000})
  await app.evaluate(({app})=>{setTimeout(()=>app.quit(),100)})
  await closed
  await delay(1500)
}
async function run(){
  const desk=await launch(process.env.DESK,host.version)
  assert.equal(await clients(),1)
  const git=await launch(process.env.BRANCH,tool.version)
  assert.equal(await clients(),2)
  await desk.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
  await delay(800)
  assert.equal(await desk.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false)
  assert.equal(await clients(),2)
  console.log('Tray hide retained both clients')
  await quit(desk)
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
  await quit(git)
  assert.equal(await clients(),0)
  console.log('Last exit released the scheduler')
}
run().then(()=>process.exit(0),err=>{console.error(err);process.exit(1)})
