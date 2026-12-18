const {app,BrowserWindow,ipcMain,nativeTheme}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {setTimeout:delay}=require('node:timers/promises')
app.disableHardwareAcceleration()
const state={name:'Harness Desk',version:'1.8.0',desk:true,active:'settings',working:'',update:'idle',updateText:'',running:0,launchers:[],autoStart:false,
 settings:{theme:'system',updates:{autoDownload:false,autoInstall:false,autoPlugins:false}},
 tools:[{id:'harness-sessions',name:'Harness Sessions',enabled:true,current:'1.14.0',contributes:{}},{id:'kube-token',name:'Kube Token',enabled:true,current:'0.9.5',contributes:{}}],
 pet:{name:'砚青',enabled:true,look:true,fixed:false,reduced:false,private:true,waiting:true,failed:true,completed:true,size:112,sessions:true,items:[],mutedUntil:0,pluginAlerts:{}}}
let last,lastAction
ipcMain.handle('host',(event,action,key,value)=>{
 if(action==='state')return state
 if(action==='update-download'){lastAction=action;return}
 if(action==='pet'&&key==='plugin-alert'){last=value;if(value.enabled)delete state.pet.pluginAlerts[value.id];else state.pet.pluginAlerts[value.id]=false;event.sender.send('state',state)}
})
app.whenReady().then(async()=>{
 nativeTheme.themeSource='dark'
 const win=new BrowserWindow({width:1200,height:780,show:false,webPreferences:{offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'../runtime/preload.cjs')}})
 await win.loadFile(path.join(__dirname,'../shell/index.html'))
 const js=s=>win.webContents.executeJavaScript(s)
 for(let i=0;i<100&&!(await js("!!document.querySelector('[data-settings=general]')"));i++)await delay(50)
 assert.equal(await js("document.querySelector('[data-settings=general]').getAttribute('aria-selected')"),'true')
 await js("document.querySelector('[data-settings=personalization]').click()")
 assert.equal(await js("document.querySelector('#settings-panel-personalization').hidden"),false)
 const selector='input[aria-label="接收 Kube Token 的提醒"]'
 assert.equal(await js(`document.querySelector('${selector}').checked`),true)
 await js(`document.querySelector('${selector}').click()`)
 for(let i=0;i<50&&!last;i++)await delay(20)
 assert.deepEqual(last,{id:'kube-token',enabled:false})
 for(let i=0;i<50&&await js(`document.querySelector('${selector}').checked`);i++)await delay(20)
 assert.equal(await js(`document.querySelector('${selector}').checked`),false)
 assert.equal(await js("document.querySelector('input[aria-label=\"接收 Harness Sessions 的提醒\"]').checked"),true)
 await js("document.querySelector('[data-settings=personalization]').focus();document.querySelector('[data-settings=personalization]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))")
 assert.equal(await js("document.activeElement.dataset.settings"),'updates')
 assert.equal(await js("document.querySelector('#settings-panel-updates').hidden"),false)
 assert.equal(await js("!!document.querySelector('[data-update-recovery]')"),false)
 state.update='error';state.updateText='更新失败';win.webContents.send('state',state)
 for(let i=0;i<50&&!await js("!!document.querySelector('[data-update-recovery]')");i++)await delay(20)
 assert.match(await js("document.querySelector('[data-update-recovery]').textContent"),/GitHub.*安装包/)
 await js("document.querySelector('[data-update-recovery]').click()")
 for(let i=0;i<50&&!lastAction;i++)await delay(20)
 assert.equal(lastAction,'update-download')
 win.webContents.send('settings-section','personalization')
 for(let i=0;i<50&&await js("document.querySelector('#settings-panel-personalization').hidden");i++)await delay(20)
 if(process.env.HD_SETTINGS_PREVIEW){await delay(200);fs.writeFileSync(process.env.HD_SETTINGS_PREVIEW,(await win.webContents.capturePage()).toPNG())}
 const {createPet}=require('../runtime/pet.cjs')
 let saved={}
 const config={root:app.getPath('temp'),cache:app.getPath('temp'),read:()=>saved,save:(_file,value)=>{saved=JSON.parse(JSON.stringify(value))},notify:()=>{},open:()=>{},win,smoke:true,canReadSessions:()=>false,canConfigurePlugin:id=>id==='kube-token',harden:()=>{}}
 let pet=createPet(config)
 assert.notEqual(pet.state().pluginAlerts['kube-token'],false)
 await pet.change('plugin-alert',{id:'kube-token',enabled:false})
 assert.equal(saved.pluginAlerts['kube-token'],false)
 await assert.rejects(pet.change('plugin-alert',{id:'unknown',enabled:false}),/无效/)
 pet.dispose()
 pet=createPet(config)
 assert.equal(pet.state().pluginAlerts['kube-token'],false)
 await pet.change('plugin-alert',{id:'kube-token',enabled:true})
 assert.notEqual(saved.pluginAlerts['kube-token'],false)
 pet.dispose()
 console.log('Settings UI and persisted plugin preferences verified')
 win.destroy();app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
