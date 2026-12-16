const test=require('node:test')
const assert=require('node:assert/strict')
const {panel}=require('./tray-panel.cjs')

test('tray routes sessions, keeps titles in a submenu and supports legacy plugins',()=>{
  const clicks=[]
  const tool={id:'viewer',contributes:{provides:'session'},views:true,preview:[
    {title:'A&B\n'+'很长'.repeat(60),agent:'claude',id:'one',updatedAt:1000}
  ]}
  const make=tools=>panel({product:'Desk',desk:true,open:(...args)=>clicks.push(args),tools,now:1501000})
  const menu=make([tool])
  menu.find(r=>r.label==='会话 · 最近更新').click()
  const item=menu.find(r=>r.label==='继续阅读').submenu[0]
  assert.match(item.label,/^A&&B .+… +· +claude +· +25m$/)
  item.click()
  assert.deepEqual(clicks,[['viewer','recent'],['viewer',null,{agent:'claude',id:'one'}]])
  assert.equal(make([]).some(r=>r.label==='继续阅读'),false)
  assert(make([{...tool,views:false}]).some(r=>r.label==='打开会话'))
})
