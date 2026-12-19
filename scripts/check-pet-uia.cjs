const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const {createNativeObserver}=require('../runtime/pet-uia.cjs')
app.disableHardwareAcceleration()

// This visible synthetic window runs only on a disposable GitHub runner.
if(process.env.GITHUB_ACTIONS!=='true'){
  console.log('Native accessibility UI fixture runs on the isolated CI desktop only')
  app.exit(0)
}else app.whenReady().then(async()=>{
  app.accessibilitySupportEnabled=true
  const first='12345678-1234-1234-1234-123456789abc',second='12345678-1234-1234-1234-123456789def'
  const win=new BrowserWindow({width:420,height:300,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const html=`<html><body><div role="listbox" aria-label="Fixture sessions" aria-multiselectable="true">
    <div role="option" id="thread-${first}" aria-selected="true">First fixture</div>
    <div role="option" id="thread-${second}" aria-selected="false">Second fixture</div>
    </div></body></html>`
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
  win.showInactive()
  const observer=createNativeObserver({script:path.join(__dirname,'../runtime/pet-uia.ps1')})
  const raw=win.getNativeWindowHandle()
  const handle=raw.length===8?raw.readBigUInt64LE():BigInt(raw.readUInt32LE())
  const target={id:'0x'+handle.toString(16),pid:process.pid}
  const waitFor=async expected=>{
    for(let i=0;i<40;i++){
      const value=await observer.current(target)
      if(value===expected)return
      await delay(250)
    }
    assert.fail('Synthetic accessibility selection did not reach expected state')
  }
  try{
    await waitFor(first)
    await win.webContents.executeJavaScript(`document.getElementById('thread-${first}').setAttribute('aria-selected','false');document.getElementById('thread-${second}').setAttribute('aria-selected','true')`)
    await waitFor(second)
    await win.webContents.executeJavaScript(`document.getElementById('thread-${first}').setAttribute('aria-selected','true')`)
    await waitFor(null)
    await win.webContents.executeJavaScript(`document.getElementById('thread-${second}').setAttribute('aria-selected','false')`)
    await waitFor(first)
    assert.equal(await observer.current({...target,pid:target.pid+1}),null,'a different process cannot be associated')
    console.log('Native accessibility: selected ID, change, ambiguity and process checks passed')
  }finally{observer.stop();win.destroy()}
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
