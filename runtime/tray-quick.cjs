const path=require('node:path')
const {BrowserWindow,ipcMain,screen}=require('electron')
function position(icon,area,width,height){
  const x=Math.max(area.x,Math.min(area.x+area.width-width,Math.round(icon.x+icon.width/2-width/2)))
  const above=icon.y-height-8, below=icon.y+icon.height+8
  const y=Math.max(area.y,Math.min(area.y+area.height-height,above>=area.y?above:below))
  return {x,y}
}
function createQuickPanel({tray,state,action,harden},deps={BrowserWindow,ipcMain,screen}){
  const {BrowserWindow,ipcMain,screen}=deps
  let panel,ready=false,pending=false,lastBlur=0
  function valid(event){return panel&&!panel.isDestroyed()&&event.sender===panel.webContents&&event.senderFrame===event.sender.mainFrame}
  ipcMain.handle('quick:state',event=>{if(!valid(event))throw Error('无效窗口');return state()})
  ipcMain.handle('quick:act',async(event,...args)=>{if(!valid(event))throw Error('无效窗口');if(args[0]==='hide'){panel.hide();return}await action(...args);panel.hide()})
  function refresh(){if(ready&&panel&&!panel.isDestroyed())panel.webContents.send('quick:update',state())}
  function create(){
    if(panel&&!panel.isDestroyed())return
    panel=new BrowserWindow({width:390,height:550,show:false,frame:false,resizable:false,skipTaskbar:true,alwaysOnTop:true,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'tray-quick-preload.cjs')}})
    harden(panel.webContents)
    panel.on('blur',()=>{if(panel?.isVisible()){lastBlur=Date.now();panel.hide()}})
    panel.on('closed',()=>{panel=null;ready=false;pending=false})
    panel.webContents.once('did-finish-load',()=>{ready=true;refresh();if(pending){pending=false;reveal()}})
    panel.loadFile(path.join(__dirname,'tray-quick.html')).catch(()=>{pending=false;panel?.destroy()})
  }
  function reveal(){
    if(!panel||panel.isDestroyed())return
    let icon=tray.getBounds()
    if(!icon.width&&!icon.height){const point=screen.getCursorScreenPoint();icon={...point,width:1,height:1}}
    const display=screen.getDisplayNearestPoint({x:icon.x+Math.floor(icon.width/2),y:icon.y+Math.floor(icon.height/2)})
    const area=display.workArea,width=Math.min(390,area.width),height=Math.min(550,area.height)
    panel.setBounds({...position(icon,area,width,height),width,height})
    refresh();panel.show();panel.focus()
  }
  function toggle(){
    if(panel?.isVisible()){panel.hide();return}
    if(Date.now()-lastBlur<250)return
    create();if(ready)reveal();else pending=true
  }
  function hide(){pending=false;if(panel&&!panel.isDestroyed())panel.hide()}
  function dispose(){hide();ipcMain.removeHandler('quick:state');ipcMain.removeHandler('quick:act');panel?.destroy();panel=null}
  return {toggle,hide,refresh,dispose,window:()=>panel}
}
module.exports={position,createQuickPanel}
