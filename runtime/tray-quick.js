let state,tab='overview'
const content=document.getElementById('content')
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=String(text);return node}
const age=at=>{const n=Math.floor((Date.now()-at)/60000);return !Number.isFinite(n)||at<=0?'':n<1?'刚刚':n<60?n+' 分钟前':n<1440?Math.floor(n/60)+' 小时前':Math.floor(n/1440)+' 天前'}
async function act(action,id,extra){try{await window.quick.act(action,id,extra)}catch(e){const p=el('p','error',e.message.replace(/^Error invoking remote method '[^']+': Error: /,''));content.prepend(p)}}
function section(title,rows,empty,count){
 const section=el('section'),h=el('h2',null,title);if(count!=null)h.append(el('span',null,count));section.append(h)
 if(!rows.length){section.append(el('p','empty',empty));content.append(section);return}
 const list=el('ul');for(const row of rows){const li=el('li'),button=el('button','row');button.type='button';button.dataset.key=JSON.stringify([row.action,row.id,row.extraId]);button.title=row.tip||row.title
 if(row.art){const img=el('img');img.src=row.art;img.alt='';button.append(img)}else button.append(el('span','icon',row.icon||'·'))
 const text=el('span','text');text.append(el('span','title',row.title));if(row.detail)text.append(el('span','detail',row.detail));button.append(text)
 if(row.extra)button.append(el('span','extra',row.extra));button.append(el('span','arrow','›'));button.addEventListener('click',()=>act(row.action,row.id,row.extraId));li.append(button);list.append(li)}section.append(list);content.append(section)
}
function render(){if(!state)return;const scroll=content.scrollTop,focus=document.activeElement?.dataset?.key;document.getElementById('version').textContent='v'+state.version;document.getElementById('status').textContent=state.tools.length+' 个插件已启用 · '+state.running+' 个定时任务';content.replaceChildren()
 const tools=state.tools.map(t=>({title:t.label,detail:t.error?'启动失败 · 点击查看':t.description||'打开工具',art:t.art,icon:t.label?.slice(0,1),action:'tool',id:t.id}))
 const sessions=state.sessions.map(s=>({title:s.title,detail:({codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'})[s.agent]||s.agent,extra:age(s.updatedAt),icon:'◌',action:'session',id:s.tool,extraId:{id:s.id,agent:s.agent}}))
 const repos=state.repos.map(r=>({title:r.name,detail:r.status,extra:r.running?'定时开启':'',icon:'⑂',action:'repo',id:r.id}))
 const alerts=state.alerts.map(a=>({title:a.source+' · '+a.label,detail:a.detail,extra:age(a.at),icon:'•',action:'alert',id:a.id}))
 if(tab==='overview'){section('工具',tools,'暂无已启用的工具');if(alerts.length)section('砚青提醒',alerts,'');section('最近会话',sessions.slice(0,3),'打开会话工具后显示最近记录')}
 if(tab==='sessions')section('最近会话',sessions,'暂无最近会话，请打开会话工具查看')
 if(tab==='sync')section('仓库同步',repos,'暂无已关注的仓库',state.running+' 个定时任务')
 content.scrollTop=scroll;if(focus)Array.from(content.querySelectorAll('[data-key]')).find(x=>x.dataset.key===focus)?.focus({preventScroll:true})
}
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{tab=b.dataset.tab;for(const x of document.querySelectorAll('[data-tab]'))x.setAttribute('aria-pressed',String(x===b));render()})
document.getElementById('open').addEventListener('click',()=>act('show'))
document.getElementById('settings').addEventListener('click',()=>act('settings'))
window.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();act('hide')}})
let serialized=''
function update(value){const next=JSON.stringify(value);if(next===serialized)return;serialized=next;state=value;render()}
window.quick.watch(update);window.quick.state().then(update).catch(e=>content.append(el('p','error',e.message)))
