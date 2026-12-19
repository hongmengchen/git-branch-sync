const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas')
const ctx=canvas.getContext('2d',{willReadFrequently:true})
const image=new Image()
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let state,pack,pos,pointer,grab,tip,action,frame=0,deadline=0,finished,pass,timeout
let pickerToken='',pickerTimer
const send=window.pet.send
const mode={done:'jumping',success:'jumping',working:'running',review:'review',failed:'failed',waiting:'waiting'}
const shown=()=>!$('card').hidden
function hit(x,y){
  if(!pos||!state)return false
  const box=canvas.getBoundingClientRect()
  const u=Math.floor((x-box.left)*192/box.width),v=Math.floor((y-box.top)*208/box.height)
  return u>=0&&v>=0&&u<192&&v<208&&ctx.getImageData(u,v,1,1).data[3]>48
}
function passthrough(){
  if(!pointer||grab)return
  const {x,y}=pointer
  const ignore=!document.elementFromPoint(x,y)?.closest('#card,#bubble')&&!hit(x,y)
  if(ignore!==pass){pass=ignore;send('pass',pass)}
}
function draw(){
  clearTimeout(timeout)
  if(!state||!pos||!image.naturalWidth)return
  const main=tip||state.items[0]
  const stamp=main?.id+':'+main?.status+':'+main?.at
  let name=pos.direction||mode[main?.status]||(!main&&!finished?'waving':'idle')
  if(['jumping','failed','review','waving'].includes(name)&&finished===stamp)name='idle'
  const still=state.reduced||reduce.matches
  let look=-1
  if(!still&&state.look&&name==='idle'&&pack.v===2&&pointer){
    const dx=pointer.x-pos.x,dy=pointer.y-pos.y,d=Math.hypot(dx,dy)
    if(d>state.size*.06 && d<180)look=(Math.round(Math.atan2(dx,-dy)*8/Math.PI)+16)%16
  }
  const s=pack.states.find(x=>x.id===name)
  const next=look>=0?'look'+look:name+':'+(s.once?stamp:'')
  const now=performance.now()
  if(action!==next||still){action=next;frame=0;deadline=now+s.durationsMs[0]}
  else if(now>=deadline){
    frame++
    if(frame>=s.durationsMs.length){
      if(s.once){finished=stamp;draw();return}
      frame=0
    }
    deadline=now+s.durationsMs[frame]
  }
  ctx.clearRect(0,0,192,208)
  ctx.drawImage(image,(look>=0?look%8:frame)*192,(look>=0?9+(look>>3):s.row)*208,192,208,0,0,192,208)
  passthrough()
  if(!document.hidden&&!still&&look<0)timeout=setTimeout(draw,Math.max(10,deadline-now))
}
function place(){
  if(!pos||!state)return
  const {size}=state
  Object.assign(canvas.style,{left:pos.x-size/2+'px',top:pos.y-size*13/24+'px',width:size+'px',height:size*13/12+'px',cursor:state.fixed?'pointer':'grab'})
  const above=pos.y>innerHeight/2
  for(const el of [$('card'),$('bubble')]){
    el.style[above?'top':'bottom']='auto'
    el.style[above?'bottom':'top']=(above?innerHeight-pos.y:pos.y)+size*.53+'px'
    el.style.maxHeight=Math.max(120,Math.max(innerHeight-pos.y,pos.y)-size*.53-10)+'px'
  }
  $('bubble').style[ pos.x>innerWidth/2?'left':'right' ]='auto'
  $('bubble').style[ pos.x>innerWidth/2?'right':'left' ]='10px'
}
function render(){
  if(!state)return
  document.querySelector('strong').textContent=state.name
  $('count').textContent=state.items.length+' 条消息'
  $('mute').textContent=state.mutedUntil>Date.now()?'恢复提醒':'暂停一小时'
  const context=state.context
  $('context').hidden=!state.awareness||!context
  if(context){
    $('context-app').textContent=context.unavailable?'当前应用暂不可用':context.app?'当前应用 · '+context.app:'尚未识别当前应用'
    const match=context.match
    const source={desk:'会话工具选中',automatic:'自动识别',manual:'手动关联'}[match?.source]
    const live={working:'进行中',waiting:'等待确认',failed:'执行失败',done:'本轮结束',cancelled:'已中断',unknown:'状态未知'}[match?.live]||'状态未知'
    const note=match?.hasNote?(match.todoCount==null?'笔记状态未知':match.todoCount?match.todoCount+' 项待办':'笔记无待办'):'暂无笔记'
    $('context-session').textContent=match?[source,match.title,live,note].filter(Boolean).join(' · '):context.bound?'已手动关联，返回原应用后生效':context.suggestion?'发现候选会话，请选择确认':'当前会话未确认'
    $('context-open').hidden=!match||context.choosing
    $('context-choose').hidden=!state.sessions||!context.canChoose
    $('context-choose').textContent=context.bound?'更换会话':'选择会话'
    $('context-unbind').hidden=!context.bound||context.choosing
    $('context-picker').hidden=!context.choosing
    const error=context.pickerError||context.queryError||''
    $('context-error').textContent=error
    $('context-error').hidden=!error
    if(context.choosing){
      if(pickerToken!==context.token){
        clearTimeout(pickerTimer);pickerToken=context.token;$('context-query').value=''
        requestAnimationFrame(()=>{if(state?.context?.token===pickerToken)$('context-query').focus()})
      }
      const results=$('context-results'),waiting=context.searching||context.searchQuery!==$('context-query').value
      results.replaceChildren()
      if(!waiting)for(const session of context.choices){
        const button=document.createElement('button'),title=document.createElement('span'),detail=document.createElement('small')
        title.textContent=session.title||'未命名会话'
        detail.textContent=[session.provider,session.workspace||'未知项目'].join(' · ')
        button.append(title,detail)
        button.onclick=()=>send('context-bind',{token:context.token,provider:session.provider,id:session.id})
        results.append(button)
      }
      $('context-hint').textContent=waiting?'正在搜索…':context.searchMore?'结果未全部显示，请输入更具体的名称。':!context.choices.length&&!error?'没有匹配的会话。':'切换应用内的会话后，请重新关联。'
    }else if(pickerToken){clearTimeout(pickerTimer);pickerToken=''}
  }
  tip=state.items.find(x=>x.bubble)
  if(!tip&&context?.bubble&&context.match)tip={context:true,source:'当前会话',label:context.match.todoCount+' 项待办',detail:context.match.title,status:context.match.live}
  $('bubble').hidden=shown()||!tip||!!grab
  $('summary').textContent=tip?[tip.source,tip.label,tip.detail].filter(Boolean).join(' · ')+(state.items.filter(x=>x.bubble).length>1?'  +'+(state.items.filter(x=>x.bubble).length-1):''):''
  $('summary').title=tip?'打开'+tip.source+' · '+tip.label:''
  const list=$('list'),scroll=$('card-content').scrollTop
  list.replaceChildren()
  if(!state.items.length){
    const p=document.createElement('p')
    p.textContent='有新进展时，我会在这里提醒你。'
    list.append(p)
  }
  for(const row of state.items){
    const b=document.createElement('button'),name=document.createElement('span'),label=document.createElement('small')
    name.textContent=[row.source,row.detail].filter(Boolean).join(' · ')
    label.textContent=row.label+(row.progress!=null?' '+row.progress+'%':'')
    b.className=row.status
    b.title=name.textContent+' · '+new Date(row.at).toLocaleTimeString()
    b.append(name,label)
    b.onclick=()=>jump(row.id)
    list.append(b)
  }
  $('card-content').scrollTop=scroll
  place();draw()
}
function toggle(){ if(shown()&&state?.context?.choosing)send('context-cancel');$('card').hidden=shown();render() }
function jump(id){ $('card').hidden=true;send('open',id);render() }
$('settings').onclick=()=>{toggle();send('settings')}
$('context-choose').onclick=()=>send('context-choose')
$('context-unbind').onclick=$('context-cancel').onclick=()=>send('context-cancel')
$('context-query').oninput=()=>{
  clearTimeout(pickerTimer)
  const token=state?.context?.token,query=$('context-query').value
  render()
  pickerTimer=setTimeout(()=>send('context-search',{token,query}),250)
}
$('context-query').onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();send('context-cancel')}}
$('context-open').onclick=()=>{toggle();send('context-open')}
$('read').onclick=()=>tip?.context?send('context-dismiss'):send('read',tip?.id)
$('summary').onclick=()=>tip?.context?send('context-open'):jump(tip?.id)
$('close').onclick=toggle
for(const key of ['clear','mute','disable'])$(key).onclick=()=>send(key)
canvas.onpointerdown=e=>{
  if(!hit(e.clientX,e.clientY)||e.button!==0)return
  grab={x:e.screenX,y:e.screenY}
  canvas.setPointerCapture(e.pointerId)
  if(!state.fixed)send('grab')
}
canvas.onpointermove=e=>{
  if(!grab||state.fixed)return
  if(Math.hypot(e.screenX-grab.x,e.screenY-grab.y)>4)grab.moved=true
  if(grab.moved)send('drag')
}
function drop(e){
  if(!grab)return
  const click=!grab.moved&&e.type==='pointerup'
  grab=null
  send('drop')
  if(click)toggle()
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=drop
document.oncontextmenu=e=>{e.preventDefault();toggle()}
document.onmousemove=e=>{
  pointer={x:e.clientX,y:e.clientY}
  passthrough()
  if(!grab&&state?.look && (action==='idle'||action?.startsWith('look')))draw()
}
document.documentElement.onmouseleave=()=>{pointer=null;if(!grab){pass=true;send('pass',true);draw()}}
document.onvisibilitychange=draw
reduce.onchange=draw
image.onload=()=>{if(image.naturalWidth!==1536||image.naturalHeight!==(pack.v===2?2288:1872))send('image-error');else draw()}
image.onerror=()=>send('image-error')
window.pet.listen((key,value)=>{
  if(key==='pack'){pack=value;image.src=value.url}
  if(key==='place'){pos=value;place();draw()}
  if(key==='state'){state=value;render()}
})
