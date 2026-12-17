const test=require('node:test')
const assert=require('node:assert/strict')
const {position}=require('./tray-quick.cjs')
test('positions tray panel on screen for bottom, top, and secondary monitors',()=>{
  const size=[390,550],area={x:0,y:0,width:1920,height:1040}
  assert.deepEqual(position({x:1850,y:1040,width:24,height:24},area,...size),{x:1530,y:482})
  assert.deepEqual(position({x:0,y:0,width:24,height:24},area,...size),{x:0,y:32})
  assert.deepEqual(position({x:-1900,y:900,width:24,height:24},{x:-1920,y:0,width:1920,height:1040},...size),{x:-1920,y:342})
})

test('panel toggles, hides on blur and accepts IPC only from its own main frame',async()=>{
  const {EventEmitter}=require('node:events'), handlers=new Map(), actions=[]
  let window
  class FakeWindow extends EventEmitter{
    constructor(){super();window=this;this.visible=false;this.webContents=new EventEmitter();this.webContents.mainFrame={};this.webContents.send=()=>{}}
    isDestroyed(){return false} isVisible(){return this.visible} show(){this.visible=true} hide(){this.visible=false}
    focus(){} setBounds(value){this.bounds=value} destroy(){} loadFile(){return Promise.resolve()}
  }
  const ipcMain={handle:(key,fn)=>handlers.set(key,fn),removeHandler:key=>handlers.delete(key)}
  const screen={getDisplayNearestPoint:()=>({workArea:{x:0,y:0,width:1920,height:1040}})}
  const {createQuickPanel}=require('./tray-quick.cjs')
  const panel=createQuickPanel({tray:{getBounds:()=>({x:1850,y:1040,width:24,height:24})},state:()=>({ok:true}),action:async(...args)=>actions.push(args),harden:()=>{}},{BrowserWindow:FakeWindow,ipcMain,screen})
  panel.toggle();window.webContents.emit('did-finish-load')
  assert.equal(window.visible,true);assert.equal(window.bounds.x,1530)
  const state=handlers.get('quick:state'),act=handlers.get('quick:act')
  assert.throws(()=>state({sender:{},senderFrame:{}}),/无效窗口/)
  const event={sender:window.webContents,senderFrame:window.webContents.mainFrame}
  assert.deepEqual(state(event),{ok:true})
  await act(event,'tool','example');assert.deepEqual(actions,[['tool','example']]);assert.equal(window.visible,false)
  panel.toggle();assert.equal(window.visible,true);window.emit('blur');assert.equal(window.visible,false)
  panel.toggle();assert.equal(window.visible,false,'tray click immediately after blur does not reopen')
  panel.dispose();assert.equal(handlers.size,0)
})
